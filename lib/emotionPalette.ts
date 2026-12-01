import type { EmotionLabel } from "@/lib/engineProfiles";

/** Static class names so Tailwind can see every label colour at build time. */
export const EMOTION_DOT_CLASS: Record<EmotionLabel, string> = {
  calm: "bg-sky-400 light:bg-sky-600",
  focused: "bg-cyan-400 light:bg-teal-600",
  neutral: "bg-zinc-400 light:bg-stone-500",
  frustrated: "bg-orange-400 light:bg-orange-600",
  stressed: "bg-red-400 light:bg-red-600",
  confident: "bg-emerald-400 light:bg-emerald-600",
};

export const EMOTION_TEXT_CLASS: Record<EmotionLabel, string> = {
  calm: "text-sky-300 light:text-sky-700",
  focused: "text-cyan-300 light:text-teal-700",
  neutral: "text-zinc-300 light:text-stone-700",
  frustrated: "text-orange-300 light:text-orange-700",
  stressed: "text-red-300 light:text-red-700",
  confident: "text-emerald-300 light:text-emerald-700",
};
