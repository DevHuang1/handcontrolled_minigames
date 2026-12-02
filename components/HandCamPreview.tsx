"use client";

import { useEffect, useRef, type RefObject } from "react";
import { HAND_CONNECTIONS } from "@/lib/handGesture";
import type {
  HandGesture,
  HandTrackerFrame,
  HandTrackerStatus,
} from "@/hooks/useHandTracker";

type HandCamPreviewProps = {
  videoRef: RefObject<HTMLVideoElement | null>;
  frameRef: RefObject<HandTrackerFrame>;
  status: HandTrackerStatus;
  handActive: boolean;
  gesture: HandGesture;
  /** Preview height class (defaults to h-24). */
  heightClass?: string;
};

const GESTURE_COLORS: Record<HandGesture, string> = {
  none: "#38bdf8",
  fist: "#fbbf24",
  palm: "#34d399",
  point: "#a78bfa",
};

function gestureLabel(
  status: HandTrackerStatus,
  handActive: boolean,
  gesture: HandGesture,
): string {
  if (status === "unavailable") return "off";
  if (status !== "ready") return "loading";
  if (!handActive) return "no hand";
  if (gesture === "fist") return "fist";
  if (gesture === "palm") return "palm";
  if (gesture === "point") return "point";
  return "hand";
}

/**
 * Compact mirrored webcam preview with a real-time 21-point hand skeleton and
 * ergonomic tracking-zone overlay driven from `frameRef` without React re-renders.
 */
export default function HandCamPreview({
  videoRef,
  frameRef,
  status,
  handActive,
  gesture,
  heightClass = "h-24",
}: HandCamPreviewProps) {
  const overlayRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let disposed = false;

    function draw() {
      if (disposed || !canvas || !ctx) return;
      raf = requestAnimationFrame(draw);

      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.clearRect(0, 0, w, h);

      // Subtle dashed box showing the 72% ergonomic comfort zone (14% margin).
      const mx = w * 0.14;
      const my = h * 0.14;
      ctx.save();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.32)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(mx, my, w - mx * 2, h - my * 2);
      ctx.restore();

      const frame = frameRef.current;
      if (!frame.active || !frame.landmarks || frame.landmarks.length < 21) {
        return;
      }

      const color = GESTURE_COLORS[frame.gesture] ?? "#38bdf8";
      const pts = frame.landmarks;

      // Mirror X to match the `scale-x-[-1]` video element.
      const toX = (x: number) => (1 - x) * w;
      const toY = (y: number) => y * h;

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.moveTo(toX(pts[a].x), toY(pts[a].y));
        ctx.lineTo(toX(pts[b].x), toY(pts[b].y));
      }
      ctx.stroke();

      ctx.fillStyle = "#f8fafc";
      for (let i = 0; i < pts.length; i += 1) {
        const radius = i === 8 ? 3 : 1.7;
        ctx.beginPath();
        ctx.arc(toX(pts[i].x), toY(pts[i].y), radius, 0, Math.PI * 2);
        ctx.fill();
      }

      if (frame.palm) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(toX(frame.palm.x), toY(frame.palm.y), 5.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Live vertical depth gauge along the right edge (0 = far, 0.5 = neutral, 1 = close/pushed)
      const barW = 5;
      const barH = Math.max(24, h - 16);
      const barX = w - barW - 5;
      const barY = 8;
      ctx.fillStyle = "rgba(15, 23, 42, 0.65)";
      ctx.fillRect(barX, barY, barW, barH);

      const fillH = Math.max(2, Math.min(1, frame.depth) * barH);
      const pushing = frame.depthVelocity > 0.55;
      ctx.fillStyle = pushing ? "#fbbf24" : "#38bdf8";
      ctx.fillRect(barX, barY + barH - fillH, barW, fillH);

      // Neutral center tick
      ctx.fillStyle = "rgba(248, 250, 252, 0.65)";
      ctx.fillRect(barX - 1, barY + barH * 0.5 - 0.5, barW + 2, 1);
    }

    draw();
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [frameRef]);

  const label = gestureLabel(status, handActive, gesture);

  return (
    <div className="rounded-xl border border-zinc-700/60 bg-black/55 p-1.5 backdrop-blur-sm light:border-stone-300 light:bg-[#fffdf8]/90">
      <div className={`relative w-full overflow-hidden rounded-md ${heightClass}`}>
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="h-full w-full scale-x-[-1] object-cover"
        />
        <canvas
          ref={overlayRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
      </div>
      <div className="flex items-center justify-between px-1 pt-1 text-[10px] text-zinc-400 light:text-stone-600">
        <span className="uppercase tracking-wider">Camera</span>
        <span
          className={
            handActive
              ? "font-medium text-emerald-300 light:text-teal-700"
              : undefined
          }
        >
          {label}
        </span>
      </div>
    </div>
  );
}
