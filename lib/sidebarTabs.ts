import type { SidebarTab } from "@/hooks/useSidebarPreferences";

export type SidebarTabMeta = {
  id: SidebarTab;
  label: string;
  icon: string;
  description: string;
};

/**
 * Single source of truth for the controller sidebar's sections.
 *
 * The expanded tab grid and the collapsed icon rail both read from this list so
 * labels, icons, and explanations cannot drift apart. Keep the order: the first
 * four tabs are shown in the top row, the remaining three in the bottom row.
 */
export const SIDEBAR_TABS: readonly SidebarTabMeta[] = [
  {
    id: "game",
    label: "Moves",
    icon: "♟️",
    description: "Move list, captures, and the opening being played.",
  },
  {
    id: "coach",
    label: "Coach",
    icon: "💬",
    description: "Chat with the AI coach about your position and plans.",
  },
  {
    id: "speech",
    label: "Voice",
    icon: "🎙️",
    description: "Speak a move or ask a question in Burmese or English.",
  },
  {
    id: "logician",
    label: "Rules",
    icon: "🧠",
    description: "Rule-based chess advice from the Prolog knowledge base.",
  },
  {
    id: "benchmarks",
    label: "Analysis",
    icon: "📊",
    description: "Search benchmark results behind the adaptive engine.",
  },
  {
    id: "replay",
    label: "Replay",
    icon: "⏮️",
    description: "Open the replay board and step through past games.",
  },
  {
    id: "3d",
    label: "3D Arena",
    icon: "🕶️",
    description: "Open the immersive 3D board and play with clicks or gestures.",
  },
];

/** Metadata for the active tab, falling back to the first section. */
export function sidebarTabMeta(id: SidebarTab): SidebarTabMeta {
  return SIDEBAR_TABS.find((tab) => tab.id === id) ?? SIDEBAR_TABS[0];
}
