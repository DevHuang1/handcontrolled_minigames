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
  /** Comfort-zone margins matching the tracker's mapping (defaults 0.14). */
  marginX?: number;
  marginY?: number;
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
  marginX = 0.14,
  marginY = 0.14,
}: HandCamPreviewProps) {
  const overlayRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let disposed = false;
    let lastDrawnAt = 0;
    const trail: { x: number; y: number; at: number }[] = [];
    let lastTrailAt = 0;

    function draw(now = performance.now()) {
      if (disposed || !canvas || !ctx) return;
      raf = requestAnimationFrame(draw);
      // Hand inference runs at ~30 Hz; drawing the tiny 21-point preview at
      // the same rate avoids a pointless 120 Hz canvas redraw.
      if (now - lastDrawnAt < 33) return;
      lastDrawnAt = now;

      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.clearRect(0, 0, w, h);

      // Subtle dashed box showing the ergonomic comfort zone for this game.
      const mx = w * marginX;
      const my = h * marginY;
      ctx.save();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.32)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(mx, my, w - mx * 2, h - my * 2);
      ctx.restore();

      const frame = frameRef.current;
      if (!frame.active || !frame.landmarks || frame.landmarks.length < 21) {
        trail.length = 0;
        return;
      }

      const color = GESTURE_COLORS[frame.gesture] ?? "#38bdf8";
      const quality = Math.max(0, Math.min(1, frame.quality));
      const qualityColor =
        quality > 0.72 ? "#34d399" : quality > 0.48 ? "#fbbf24" : "#fb7185";
      const pts = frame.landmarks;

      // Mirror X to match the `scale-x-[-1]` video element.
      const toX = (x: number) => (1 - x) * w;
      const toY = (y: number) => y * h;

      // Fading palm trail makes tracking visible even on a small preview.
      if (frame.palm) {
        const now = frame.at || performance.now();
        if (now - lastTrailAt > 38) {
          lastTrailAt = now;
          trail.push({ x: frame.palm.x, y: frame.palm.y, at: now });
          while (trail.length > 16) trail.shift();
        }
        while (trail.length > 0 && now - trail[0].at > 420) trail.shift();
        for (let i = 0; i < trail.length; i += 1) {
          const point = trail[i];
          const t = (i + 1) / trail.length;
          ctx.fillStyle = `rgba(56, 189, 248, ${0.05 + t * 0.28})`;
          ctx.beginPath();
          ctx.arc(toX(point.x), toY(point.y), 0.7 + t * 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Glowing 21-point skeleton.
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 8;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.moveTo(toX(pts[a].x), toY(pts[a].y));
        ctx.lineTo(toX(pts[b].x), toY(pts[b].y));
      }
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = "rgba(248, 250, 252, 0.92)";
      for (let i = 0; i < pts.length; i += 1) {
        const radius = i === 8 ? 2.8 : 1.5;
        ctx.beginPath();
        ctx.arc(toX(pts[i].x), toY(pts[i].y), radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Index fingertip halo, the point/draw anchor.
      const tipX = toX(pts[8].x);
      const tipY = toY(pts[8].y);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(tipX, tipY, 5.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      if (frame.palm) {
        const px = toX(frame.palm.x);
        const py = toY(frame.palm.y);
        ctx.strokeStyle = "rgba(15, 23, 42, 0.7)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(px, py, 6.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = qualityColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(
          px,
          py,
          6.5,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * quality,
        );
        ctx.stroke();
      }

      // Quality + latency pill.
      const label = `${Math.round(quality * 100)}%${
        frame.latencyMs ? ` · ${frame.latencyMs}ms` : ""
      }`;
      ctx.save();
      ctx.font = "600 9px ui-monospace, SFMono-Regular, monospace";
      const pillW = ctx.measureText(label).width + 12;
      ctx.fillStyle = "rgba(2, 6, 23, 0.72)";
      ctx.beginPath();
      ctx.roundRect(4, 4, pillW, 14, 7);
      ctx.fill();
      ctx.fillStyle = qualityColor;
      ctx.fillText(label, 10, 14);

      if (frame.gesture !== "none" && frame.gestureScore > 0) {
        const gestureLabel = `${frame.gesture.toUpperCase()} ${Math.round(
          frame.gestureScore * 100,
        )}%`;
        const gestureW = ctx.measureText(gestureLabel).width + 12;
        ctx.fillStyle = "rgba(2, 6, 23, 0.72)";
        ctx.beginPath();
        ctx.roundRect(w - gestureW - 4, 4, gestureW, 14, 7);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.fillText(gestureLabel, w - gestureW + 2, 14);
      } else if (frame.handCount > 1) {
        ctx.fillStyle = "rgba(2, 6, 23, 0.72)";
        ctx.beginPath();
        ctx.roundRect(w - 28, 4, 24, 14, 7);
        ctx.fill();
        ctx.fillStyle = "#fbbf24";
        ctx.fillText("2H", w - 20, 14);
      }
      ctx.restore();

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
  }, [frameRef, marginX, marginY]);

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
