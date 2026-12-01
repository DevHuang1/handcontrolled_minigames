"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  DEFAULT_AVATAR_STYLES,
  HUMAN_AVATAR_OPTIONS,
  ROBOT_AVATAR_OPTIONS,
  type AvatarOption,
  type AvatarStyles,
} from "@/lib/avatarStyles";

type AvatarStudioProps = {
  open: boolean;
  styles: AvatarStyles;
  onChange: (styles: AvatarStyles) => void;
  onClose: () => void;
  multiplayerActive: boolean;
};

function OptionCard<T extends string>({
  option,
  selected,
  onSelect,
}: {
  option: AvatarOption<T>;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={`group flex w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
        selected
          ? "border-violet-400/80 bg-violet-500/10 shadow-[0_0_0_1px_rgba(167,139,250,0.45)] light:border-violet-500 light:bg-violet-50"
          : "border-zinc-700/70 bg-zinc-900/40 hover:border-zinc-500 hover:bg-zinc-800/50 light:border-stone-300 light:bg-white/60 light:hover:border-stone-400 light:hover:bg-stone-50"
      }`}
    >
      <span className="mt-0.5 flex shrink-0 -space-x-1.5">
        {option.swatches.map((color) => (
          <span
            key={color}
            className="h-6 w-6 rounded-full border border-white/20 shadow-sm"
            style={{ backgroundColor: color }}
          />
        ))}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold">{option.label}</span>
          {selected && <Badge variant="accent">Equipped</Badge>}
        </span>
        <span className="mt-0.5 block text-[11px] leading-relaxed text-zinc-400 light:text-stone-600">
          {option.blurb}
        </span>
      </span>
    </button>
  );
}

/**
 * Page-level avatar picker. It lives outside Simulation3D on purpose: changing
 * a style remounts the arena (the procedural rigs are rebuilt with the new
 * palette), and this panel must stay open across that rebuild. Hand/pointer
 * input is locked in the arena while the studio is open.
 */
export default function AvatarStudio({
  open,
  styles,
  onChange,
  onClose,
  multiplayerActive,
}: AvatarStudioProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm light:bg-stone-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="avatar-studio-title"
    >
      <Card className="max-h-[90vh] w-full max-w-3xl overflow-y-auto border-zinc-700/70 bg-[#0b0d14]/95 text-zinc-100 shadow-2xl light:border-stone-300 light:bg-[#fffdf8] light:text-stone-900">
        <CardContent className="p-5">
          <div className="mb-1 flex items-start justify-between gap-4">
            <div>
              <h2
                id="avatar-studio-title"
                className="text-lg font-semibold tracking-tight"
              >
                Avatar studio
              </h2>
              <p className="mt-1 text-xs text-zinc-400 light:text-stone-600">
                Swap the 3D models in the arena. The player rig, hand tracking
                and opponent animation stay identical — only the characters
                change.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-[11px] text-zinc-400 light:text-stone-600"
                onClick={() => onChange({ ...DEFAULT_AVATAR_STYLES })}
              >
                Reset
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close avatar studio"
                onClick={onClose}
                className="h-7 w-7 text-zinc-400 light:text-stone-600"
              >
                ×
              </Button>
            </div>
          </div>

          <section className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400 light:text-stone-500">
                You
              </h3>
              <Badge variant="outline">Human rig</Badge>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {HUMAN_AVATAR_OPTIONS.map((option) => (
                <OptionCard
                  key={option.id}
                  option={option}
                  selected={styles.player === option.id}
                  onSelect={() =>
                    onChange({ ...styles, player: option.id })
                  }
                />
              ))}
            </div>
          </section>

          <section className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400 light:text-stone-500">
                Opponent
              </h3>
              <Badge variant="outline">Sentio rig</Badge>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {ROBOT_AVATAR_OPTIONS.map((option) => (
                <OptionCard
                  key={option.id}
                  option={option}
                  selected={styles.opponent === option.id}
                  onSelect={() =>
                    onChange({ ...styles, opponent: option.id })
                  }
                />
              ))}
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-zinc-500 light:text-stone-600">
              {multiplayerActive
                ? "In multiplayer you see your opponent's camera instead of an avatar, so this choice applies to solo games against Sentio."
                : "The Sentio AI takes this body in the solo arena."}
            </p>
          </section>

          <p className="mt-4 rounded-md border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-[11px] text-zinc-500 light:border-stone-200 light:bg-stone-50 light:text-stone-600">
            Switching models rebuilds the arena behind this panel. Hand
            tracking and the camera reconnect automatically; your game state is
            untouched.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
