"use client";

import type { Ref } from "react";
import type { SidebarTab } from "@/hooks/useSidebarPreferences";
import { SIDEBAR_TABS } from "@/lib/sidebarTabs";

export interface CollapsedControllerRailProps {
  railRef: Ref<HTMLDivElement>;
  railLabelRef: Ref<HTMLSpanElement>;
  railStatusRef: Ref<HTMLSpanElement>;
  statusMessage: string;
  activeTab: SidebarTab;
  onSelectTab: (tab: SidebarTab) => void;
}

/**
 * Collapsed sidebar: a labelled icon rail that still shows every section.
 * Selecting an icon opens the sidebar on that section, so the collapsed state
 * is navigable instead of a mystery panel.
 */
export default function CollapsedControllerRail({
  railRef,
  railLabelRef,
  railStatusRef,
  statusMessage,
  activeTab,
  onSelectTab,
}: CollapsedControllerRailProps) {
  return (
    <div
      ref={railRef}
      className="mt-3 flex flex-1 flex-row items-center justify-center gap-3 lg:flex-col lg:justify-start"
    >
      <span
        ref={railLabelRef}
        className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500 lg:[writing-mode:vertical-rl] light:text-teal-800/80"
      >
        Sections
      </span>

      <nav
        aria-label="Sidebar sections"
        className="flex flex-row items-center gap-1 lg:flex-col"
      >
        {SIDEBAR_TABS.map((tab) => {
          const current = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              title={`${tab.label}: ${tab.description}`}
              aria-current={current ? "page" : undefined}
              onClick={() => onSelectTab(tab.id)}
              className={`grid h-8 w-8 place-items-center rounded-lg text-base transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/50 ${
                current
                  ? "bg-amber-500/15 ring-1 ring-inset ring-amber-500/30 light:bg-amber-600/10 light:ring-amber-600/30"
                  : "text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100 light:text-stone-600 light:hover:bg-stone-200/70 light:hover:text-stone-900"
              }`}
            >
              <span aria-hidden="true">{tab.icon}</span>
              <span className="sr-only">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <span
        ref={railStatusRef}
        className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.8)] lg:mt-auto light:bg-emerald-600 light:shadow-[0_0_10px_rgba(5,150,105,0.35)]"
        title={statusMessage}
      />
    </div>
  );
}
