"use client";

import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";

type PrologMove = {
  uci: string;
  san: string;
};

type PrologFactor = {
  key: string;
  value: number;
  label: string;
  detail: string;
};

type PrologAssessment = {
  phase: string;
  score: number;
  verdict: string;
  plan?: string;
  factors: PrologFactor[];
};

type PrologAdvice = {
  priority: number;
  category: string;
  text: string;
  evidence?: string;
  suggestedMove?: PrologMove | null;
};

type PrologCandidate = PrologMove & {
  score: number;
  category: string;
  reason: string;
};

type PrologThreat = {
  severity: string;
  category: string;
  text: string;
  square?: string;
};

type PrologMeta = {
  engine?: string;
  factsAsserted?: number;
  legalMoves?: number;
  elapsedMs?: number;
};

const CATEGORY_VARIANT: Record<
  string,
  "destructive" | "warning" | "info" | "success" | "default"
> = {
  safety: "destructive",
  tactics: "warning",
  opening: "info",
  strategy: "success",
  endgame: "default",
};

const CATEGORY_LABELS: Record<string, string> = {
  safety: "Safety",
  tactics: "Tactics",
  opening: "Opening",
  strategy: "Strategy",
  endgame: "Endgame",
};

const EVIDENCE_LABELS: Record<string, string> = {
  king_in_check: "check",
  hanging_piece: "hanging piece",
  pinned_piece: "pin",
  fork_available: "fork",
  free_material: "free material",
  exposed_king: "king zone",
  king_safety: "castling",
  development: "development",
  queen_timing: "queen timing",
  center_control: "center",
  king_activation: "king activity",
  passed_pawn: "passed pawn",
  material: "material",
};

/** Scales used to draw the six assessment bars; Prolog returns raw values. */
const FACTOR_SCALE: Record<string, number> = {
  material: 600,
  center: 60,
  development: 60,
  king_safety: 80,
  mobility: 40,
  pawns: 80,
};

const SEVERITY_DOT: Record<string, string> = {
  danger: "bg-rose-400",
  warning: "bg-amber-400",
  opportunity: "bg-emerald-400",
  info: "bg-sky-400",
};

function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

function factorWidth(key: string, value: number): number {
  if (value === 0) return 0;
  const scale = FACTOR_SCALE[key] ?? 100;
  return Math.max(4, Math.min(100, Math.round((Math.abs(value) / scale) * 100)));
}

function factorColor(value: number): string {
  if (value > 0) return "bg-emerald-400";
  if (value < 0) return "bg-rose-400";
  return "bg-zinc-500";
}

/**
 * Logician panel — symbolic chess reasoning from prolog/ai_system.pl.
 *
 * The backend asserts the current position, its attacks, legal moves, pawn
 * structure, pins and king zones into SWI-Prolog. The knowledge base then
 * scores candidate moves, profiles the position and explains threats. This
 * panel renders that reasoning instead of a flat list of canned tips.
 */
export default function LogicianPanel({
  fen,
  active,
  onPlayMove,
  canPlayMove = false,
}: {
  fen: string;
  /** Whether this tab is currently visible; fetches only when active. */
  active: boolean;
  /** Optional: play a candidate move on the board. */
  onPlayMove?: (uci: string) => void;
  canPlayMove?: boolean;
}) {
  const [advice, setAdvice] = useState<PrologAdvice[]>([]);
  const [assessment, setAssessment] = useState<PrologAssessment | null>(null);
  const [candidates, setCandidates] = useState<PrologCandidate[]>([]);
  const [threats, setThreats] = useState<PrologThreat[]>([]);
  const [meta, setMeta] = useState<PrologMeta | null>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [detail, setDetail] = useState<string>("");
  const [isLoading, setIsLoading] = useState(false);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    if (!active) return;

    const seq = ++requestSeqRef.current;
    const timer = window.setTimeout(() => {
      void (async () => {
        setIsLoading(true);
        try {
          const response = await fetch("/api/prolog", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fen }),
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
          });
          if (!response.ok) throw new Error("Logician service unavailable.");
          const data = (await response.json()) as {
            available?: boolean;
            detail?: string;
            assessment?: PrologAssessment | null;
            advice?: PrologAdvice[];
            candidates?: PrologCandidate[];
            threats?: PrologThreat[];
            meta?: PrologMeta;
          };
          // Ignore stale responses.
          if (seq !== requestSeqRef.current) return;
          setAvailable(data.available ?? false);
          setDetail(data.detail ?? "");
          setAssessment(data.assessment ?? null);
          setAdvice(data.advice ?? []);
          setCandidates(data.candidates ?? []);
          setThreats(data.threats ?? []);
          setMeta(data.meta ?? null);
        } catch (error) {
          if (seq !== requestSeqRef.current) return;
          setAvailable(false);
          setDetail(
            error instanceof Error ? error.message : "Logician unavailable.",
          );
          setAssessment(null);
          setAdvice([]);
          setCandidates([]);
          setThreats([]);
          setMeta(null);
        } finally {
          if (seq === requestSeqRef.current) setIsLoading(false);
        }
      })();
    }, 350);

    return () => window.clearTimeout(timer);
  }, [fen, active]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-2.5 flex items-center justify-between">
        <p className="text-sm font-semibold text-zinc-200 light:text-stone-900">
          The Logician
        </p>
        <Badge
          variant={
            available === null
              ? "warning"
              : available
                ? "success"
                : "destructive"
          }
          className="text-[10px]"
          title={detail || "Rule-based reasoning via prolog/ai_system.pl"}
        >
          {available === null
            ? "Checking…"
            : available
              ? "Prolog Active"
              : "Unavailable"}
        </Badge>
      </div>

      {available === false ? (
        <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 text-xs leading-relaxed text-zinc-400 light:border-stone-300/80 light:bg-stone-50 light:text-stone-700">
          <p className="font-semibold text-zinc-300 light:text-stone-800">
            Prolog reasoning is not available.
          </p>
          <p className="mt-1">{detail}</p>
          {detail.toLowerCase().includes("unreachable") ? (
            <p className="mt-2">
              Start the Python backend in a separate terminal:{" "}
              <code className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[10px] text-amber-300 light:bg-stone-200/70 light:text-amber-800">
                cd backend && ./start-backend.sh
              </code>
            </p>
          ) : (
            <p className="mt-2">
              To enable it: install{" "}
              <code className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[10px] text-amber-300 light:bg-stone-200/70 light:text-amber-800">
                swi-prolog
              </code>{" "}
              (e.g.{" "}
              <code className="font-mono text-[10px]">
                brew install swi-prolog
              </code>
              ) and run{" "}
              <code className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[10px] text-amber-300 light:bg-stone-200/70 light:text-amber-800">
                pip install pyswip python-chess
              </code>{" "}
              in the backend venv, then restart the backend.
            </p>
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 chat-scroll">
          {isLoading && !assessment && advice.length === 0 ? (
            <p className="text-xs italic text-zinc-500 light:text-stone-600">
              Asserting board facts and scoring legal moves…
            </p>
          ) : null}

          {assessment && (
            <section className="rounded-lg border border-zinc-800/80 bg-zinc-950/40 p-3 light:border-stone-300/80 light:bg-[#fffdf8]/80">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Badge variant="accent" className="text-[9px] uppercase">
                    {assessment.phase}
                  </Badge>
                  <span
                    className="font-mono text-[10px] font-semibold text-zinc-400 light:text-stone-700"
                    title="Composite score from material, center, development, king safety, mobility and pawn structure"
                  >
                    {signed(assessment.score)} symbolic
                  </span>
                </div>
                <span className="font-mono text-[9px] uppercase tracking-wider text-zinc-500 light:text-stone-600">
                  {assessment.factors.length} factors
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-200 light:text-stone-900">
                {assessment.verdict}
              </p>

              <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2">
                {assessment.factors.map((factor) => (
                  <div key={factor.key} title={factor.detail}>
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="truncate text-[10px] text-zinc-400 light:text-stone-700">
                        {factor.label}
                      </span>
                      <span className="shrink-0 font-mono text-[9px] text-zinc-500 light:text-stone-600">
                        {signed(factor.value)}
                      </span>
                    </div>
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-900 light:bg-stone-200/80">
                      <div
                        className={`h-full rounded-full transition-[width] duration-300 ${factorColor(factor.value)}`}
                        style={{
                          width: `${factorWidth(factor.key, factor.value)}%`,
                        }}
                      />
                    </div>
                    <p className="mt-0.5 truncate text-[9px] text-zinc-500 light:text-stone-600">
                      {factor.detail}
                    </p>
                  </div>
                ))}
              </div>

              {assessment.plan && (
                <p className="mt-2.5 border-t border-zinc-800/70 pt-2 text-[10px] leading-relaxed text-zinc-400 light:border-stone-300/80 light:text-stone-700">
                  <span className="font-semibold text-amber-400 light:text-amber-800">
                    Plan:
                  </span>{" "}
                  {assessment.plan}
                </p>
              )}
            </section>
          )}

          {candidates.length > 0 && (
            <section className="rounded-lg border border-zinc-800/80 bg-zinc-950/40 p-3 light:border-stone-300/80 light:bg-[#fffdf8]/80">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-200 light:text-stone-900">
                  Candidate moves
                </span>
                <span className="font-mono text-[9px] uppercase tracking-wider text-zinc-500 light:text-stone-600">
                  Prolog scored
                </span>
              </div>
              <div className="space-y-1">
                {candidates.map((candidate) => (
                  <button
                    key={candidate.uci}
                    type="button"
                    disabled={!canPlayMove || !onPlayMove}
                    title={
                      canPlayMove
                        ? `Play ${candidate.san}`
                        : `Suggested move: ${candidate.san}`
                    }
                    onClick={() => onPlayMove?.(candidate.uci)}
                    className="w-full rounded-md border border-zinc-800/70 bg-zinc-900/50 px-2 py-1.5 text-left transition-colors hover:border-amber-500/40 hover:bg-amber-500/5 disabled:cursor-default disabled:hover:border-zinc-800/70 disabled:hover:bg-zinc-900/50 light:border-stone-300/80 light:bg-[#fffdf8]/85 light:hover:border-amber-400 light:hover:bg-amber-50 light:disabled:hover:border-stone-300 light:disabled:hover:bg-stone-100/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-amber-400 light:text-amber-800">
                        {candidate.san}
                      </span>
                      <span className="font-mono text-[9px] text-zinc-500 light:text-stone-600">
                        +{candidate.score}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10px] leading-relaxed text-zinc-400 light:text-stone-700">
                      {candidate.reason}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {threats.length > 0 && (
            <section className="rounded-lg border border-amber-500/20 bg-amber-950/10 p-3 light:border-amber-300/80 light:bg-amber-50/60">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-300 light:text-amber-800">
                  Threats &amp; opportunities
                </span>
                <span className="font-mono text-[9px] uppercase tracking-wider text-amber-400/70 light:text-amber-800/70">
                  {threats.length}
                </span>
              </div>
              <div className="space-y-1">
                {threats.map((threat) => (
                  <div
                    key={`${threat.severity}-${threat.text}`}
                    className="flex items-start gap-2 text-[10px] leading-relaxed text-zinc-300 light:text-stone-800"
                  >
                    <span
                      className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${SEVERITY_DOT[threat.severity] ?? "bg-zinc-400"}`}
                    />
                    <span className="first-letter:uppercase">
                      {threat.text}
                      {threat.square && threat.square !== "none" ? (
                        <span className="ml-1 font-mono text-zinc-500 light:text-stone-600">
                          {threat.square}
                        </span>
                      ) : null}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {advice.map((item) => (
            <section
              key={`${item.priority}-${item.text}`}
              className="rounded-lg border border-zinc-800/80 bg-zinc-900/70 p-3 light:border-stone-300/80 light:bg-[#fffdf8]"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <Badge
                  variant={CATEGORY_VARIANT[item.category] ?? "muted"}
                  className="text-[9px] uppercase"
                >
                  {CATEGORY_LABELS[item.category] ?? item.category}
                </Badge>
                {item.evidence && (
                  <span className="font-mono text-[9px] uppercase tracking-wider text-zinc-500 light:text-stone-600">
                    {EVIDENCE_LABELS[item.evidence] ?? item.evidence}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-200 light:text-stone-900">
                {item.text}
              </p>
              {item.suggestedMove && (
                <button
                  type="button"
                  disabled={!canPlayMove || !onPlayMove}
                  onClick={() => onPlayMove?.(item.suggestedMove!.uci)}
                  className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 font-mono text-[10px] font-semibold text-amber-300 transition-colors hover:border-amber-400 hover:bg-amber-500/20 disabled:cursor-default disabled:opacity-60 light:border-amber-300/80 light:text-amber-800 light:hover:bg-amber-100"
                  title={
                    canPlayMove
                      ? `Play ${item.suggestedMove.san}`
                      : `Suggested move: ${item.suggestedMove.san}`
                  }
                >
                  ▶ Try {item.suggestedMove.san}
                </button>
              )}
            </section>
          ))}

          {!isLoading && !assessment && advice.length === 0 && (
            <p className="text-xs italic text-zinc-500 light:text-stone-600">
              No symbolic findings for this position — play on!
            </p>
          )}
          {isLoading && (assessment !== null || advice.length > 0) ? (
            <p className="text-[10px] italic text-zinc-600 light:text-stone-600">
              Recomputing board facts…
            </p>
          ) : null}
        </div>
      )}

      <p className="mt-2 border-t border-zinc-800 pt-2 text-[10px] leading-relaxed text-zinc-600 light:border-stone-200/80 light:text-stone-600">
        Rule-based reasoning from{" "}
        <span className="font-mono">prolog/ai_system.pl</span> — symbolic AI
        alongside the Stockfish search.
        {meta && meta.factsAsserted != null && meta.legalMoves != null ? (
          <span className="mt-0.5 block font-mono text-[9px] text-zinc-500 light:text-stone-600">
            {meta.engine ?? "Prolog"} · {meta.factsAsserted} facts ·{" "}
            {meta.legalMoves} legal moves
            {meta.elapsedMs != null ? ` · ${meta.elapsedMs} ms` : ""}
          </span>
        ) : null}
      </p>
    </div>
  );
}
