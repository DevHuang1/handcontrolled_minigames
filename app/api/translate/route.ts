import { NextResponse } from "next/server";
import {
  buildTranslationPrompt,
  cleanTranslationOutput,
  MAX_TRANSLATE_CHARS,
  resolveTranslationLanguages,
  type TranslationDomain,
  type TranslationLanguage,
} from "@/lib/translate";

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_PRIMARY_MODEL = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
const GEMINI_FALLBACK_MODEL = "gemini-2.5-flash";

const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_BASE_URL =
  process.env.COACH_GROQ_BASE_URL ?? "https://api.groq.com/openai/v1";
const GROQ_MODEL =
  process.env.TRANSLATE_GROQ_MODEL ??
  process.env.COACH_GROQ_MODEL ??
  "openai/gpt-oss-120b";

const COACH_LLM_ENABLED = process.env.COACH_LLM_ENABLED === "true";
const COACH_LLM_BASE_URL =
  process.env.COACH_LLM_BASE_URL ?? "http://127.0.0.1:1234/v1";
const COACH_LLM_MODEL = process.env.COACH_LLM_MODEL ?? "qwen2.5-7b-instruct";
const COACH_LLM_API_KEY = process.env.COACH_LLM_API_KEY;

async function translateWithGeminiModel(
  model: string,
  systemContent: string,
  userContent: string,
): Promise<string | null> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": GEMINI_API_KEY as string,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemContent }] },
      contents: [{ role: "user", parts: [{ text: userContent }] }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 2048,
      },
    }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    const errText = await response.text();
    const err = new Error(`Gemini translate error (${response.status}): ${errText}`);
    (err as Error & { status?: number }).status = response.status;
    throw err;
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const raw = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("");
  const cleaned = cleanTranslationOutput(raw);
  return cleaned || null;
}

async function translateWithGemini(
  systemContent: string,
  userContent: string,
): Promise<string | null> {
  if (!GEMINI_API_KEY) return null;
  try {
    return await translateWithGeminiModel(
      GEMINI_PRIMARY_MODEL,
      systemContent,
      userContent,
    );
  } catch (error) {
    const status = (error as Error & { status?: number }).status;
    if (status === 404 && GEMINI_PRIMARY_MODEL !== GEMINI_FALLBACK_MODEL) {
      return await translateWithGeminiModel(
        GEMINI_FALLBACK_MODEL,
        systemContent,
        userContent,
      );
    }
    throw error;
  }
}

async function translateWithOpenAICompatible(params: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  systemContent: string;
  userContent: string;
  isReasoningModel?: boolean;
}): Promise<string | null> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (params.apiKey) headers.Authorization = `Bearer ${params.apiKey}`;

  const body: Record<string, unknown> = {
    model: params.model,
    temperature: 0.15,
    max_tokens: 1800,
    messages: [
      { role: "system", content: params.systemContent },
      { role: "user", content: params.userContent },
    ],
  };
  if (params.isReasoningModel) {
    body.reasoning_effort = "low";
  }

  const response = await fetch(`${params.baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    throw new Error(
      `Translate provider error (${response.status}): ${await response.text()}`,
    );
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const raw = data.choices?.[0]?.message?.content ?? "";
  const cleaned = cleanTranslationOutput(raw);
  return cleaned || null;
}

type TranslateRequest = {
  text?: string;
  targetLang?: TranslationLanguage;
  domain?: TranslationDomain;
};

export async function POST(request: Request) {
  let payload: TranslateRequest;
  try {
    payload = (await request.json()) as TranslateRequest;
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body." }, { status: 400 });
  }

  const text = typeof payload?.text === "string" ? payload.text.trim() : "";
  if (!text) {
    return NextResponse.json(
      { detail: "Text to translate must be non-empty." },
      { status: 400 },
    );
  }
  if (text.length > MAX_TRANSLATE_CHARS) {
    return NextResponse.json(
      { detail: `Text too long (max ${MAX_TRANSLATE_CHARS} characters).` },
      { status: 413 },
    );
  }

  const domain: TranslationDomain =
    payload.domain === "general" ? "general" : "chess";
  const { sourceLang, targetLang } = resolveTranslationLanguages(
    text,
    payload.targetLang,
  );

  // If the text is already in the requested language, return it cleanly.
  if (sourceLang === targetLang) {
    return NextResponse.json({
      translatedText: text.normalize("NFC"),
      sourceLang,
      targetLang,
      provider: "passthrough",
    });
  }

  const { systemContent, userContent } = buildTranslationPrompt({
    text,
    targetLang,
    domain,
  });

  const tiers: Array<{ name: string; run: () => Promise<string | null> }> = [];
  if (GEMINI_API_KEY) {
    tiers.push({
      name: "gemini",
      run: () => translateWithGemini(systemContent, userContent),
    });
  }
  if (GROQ_API_KEY) {
    tiers.push({
      name: "groq",
      run: () =>
        translateWithOpenAICompatible({
          baseUrl: GROQ_BASE_URL,
          apiKey: GROQ_API_KEY,
          model: GROQ_MODEL,
          systemContent,
          userContent,
          isReasoningModel: GROQ_MODEL.includes("gpt-oss"),
        }),
    });
  }
  if (COACH_LLM_ENABLED) {
    tiers.push({
      name: "local-llm",
      run: () =>
        translateWithOpenAICompatible({
          baseUrl: COACH_LLM_BASE_URL,
          apiKey: COACH_LLM_API_KEY,
          model: COACH_LLM_MODEL,
          systemContent,
          userContent,
        }),
    });
  }

  if (tiers.length === 0) {
    return NextResponse.json(
      {
        detail:
          "No translation provider is configured. Add GEMINI_API_KEY, GROQ_API_KEY, or enable COACH_LLM_ENABLED.",
      },
      { status: 503 },
    );
  }

  for (const tier of tiers) {
    try {
      const translated = await tier.run();
      if (translated) {
        return NextResponse.json({
          translatedText: translated,
          sourceLang,
          targetLang,
          provider: tier.name,
        });
      }
    } catch (error) {
      console.warn(
        `[translate] ${tier.name} tier failed:`,
        error instanceof Error ? error.message : error,
      );
    }
  }

  return NextResponse.json(
    { detail: "Translation failed across all configured providers." },
    { status: 502 },
  );
}
