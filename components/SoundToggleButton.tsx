"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  isSoundMuted,
  subscribeSoundMuted,
  toggleSoundMuted,
} from "@/lib/audio";

export interface SoundToggleButtonProps {
  className?: string;
  size?: "default" | "sm" | "lg" | "icon";
  variant?: "ghost" | "outline" | "secondary";
  showLabel?: boolean;
}

export default function SoundToggleButton({
  className = "",
  size = "sm",
  variant = "outline",
  showLabel = false,
}: SoundToggleButtonProps) {
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    setMuted(isSoundMuted());
    return subscribeSoundMuted(setMuted);
  }, []);

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      silent
      className={className}
      onClick={() => toggleSoundMuted()}
      title={muted ? "Sound muted — click to enable" : "Sound on — click to mute"}
      aria-label={muted ? "Enable sound effects" : "Mute sound effects"}
      aria-pressed={!muted}
    >
      <span
        className={`text-sm leading-none ${
          muted
            ? "text-rose-400 light:text-rose-600"
            : "text-emerald-400 light:text-emerald-700"
        }`}
      >
        {muted ? "🔇" : "🔊"}
      </span>
      {showLabel && (
        <span className="text-xs">{muted ? "Muted" : "SFX"}</span>
      )}
    </Button>
  );
}
