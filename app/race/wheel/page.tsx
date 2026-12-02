"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMultiplayer } from "@/hooks/useMultiplayer";

type WheelInput = {
  steer: number;
  throttle: number;
  brake: boolean;
};

const EMPTY_INPUT: WheelInput = { steer: 0, throttle: 0, brake: false };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeAngle(value: number): number {
  let angle = value;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

/**
 * Phone steering wheel for split-screen racing.
 *
 * Opened from one of the two QR codes on the desktop. It joins the shared relay
 * room, then streams steer/throttle/brake at 20 Hz. No camera or WebRTC is
 * needed, so this page is intentionally tiny and touch-first.
 */
export default function RaceWheelPage() {
  const multiplayer = useMultiplayer({ localStream: null });
  const { phase, error, joinRoom, sendRelay } = multiplayer;
  const [code, setCode] = useState<string | null>(null);
  const [player, setPlayer] = useState(1);
  const [input, setInput] = useState<WheelInput>(EMPTY_INPUT);
  const inputRef = useRef<WheelInput>(EMPTY_INPUT);
  const joinAttempted = useRef(false);
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startAngle: number;
    startSteer: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  const updateInput = useCallback((next: Partial<WheelInput>) => {
    setInput((current) => {
      const value = { ...current, ...next };
      inputRef.current = value;
      return value;
    });
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search);
      setCode((params.get("room") ?? "").toUpperCase());
      setPlayer(params.get("player") === "2" ? 2 : 1);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!code || joinAttempted.current) return;
    if (phase !== "idle") return;
    joinAttempted.current = true;
    joinRoom(code, `Wheel ${player}`);
  }, [code, joinRoom, phase, player]);

  useEffect(() => {
    if (phase !== "ready") return;
    const timer = window.setInterval(() => {
      sendRelay({
        t: "race-input",
        steer: inputRef.current.steer,
        throttle: inputRef.current.throttle,
        brake: inputRef.current.brake,
      });
    }, 50);
    return () => window.clearInterval(timer);
  }, [phase, sendRelay]);

  function retryJoin(): void {
    if (!code) return;
    joinAttempted.current = true;
    joinRoom(code, `Wheel ${player}`);
  }

  function wheelAngle(event: React.PointerEvent<HTMLDivElement>): number {
    const rect = wheelRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return Math.atan2(
      event.clientY - (rect.top + rect.height / 2),
      event.clientX - (rect.left + rect.width / 2),
    );
  }

  function onWheelDown(event: React.PointerEvent<HTMLDivElement>): void {
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic/withdrawn pointers may not support capture.
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startAngle: wheelAngle(event),
      startSteer: inputRef.current.steer,
    };
    setDragging(true);
  }

  function onWheelMove(event: React.PointerEvent<HTMLDivElement>): void {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const delta = normalizeAngle(wheelAngle(event) - drag.startAngle);
    updateInput({
      steer: clamp(drag.startSteer + delta / 1.85, -1, 1),
    });
  }

  function endWheel(event: React.PointerEvent<HTMLDivElement>): void {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    updateInput({ steer: 0 });
  }

  function holdPedal(
    event: React.PointerEvent<HTMLButtonElement>,
    kind: "throttle" | "brake",
  ): void {
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic/withdrawn pointers may not support capture.
    }
    updateInput(
      kind === "throttle" ? { throttle: 1 } : { brake: true },
    );
  }

  function releasePedal(
    event: React.PointerEvent<HTMLButtonElement>,
    kind: "throttle" | "brake",
  ): void {
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer already released.
    }
    updateInput(
      kind === "throttle" ? { throttle: 0 } : { brake: false },
    );
  }

  const connected = phase === "ready";
  const status =
    phase === "error"
      ? error ?? "Could not reach the race host."
      : connected
        ? "Connected — hold GAS and steer."
        : code
          ? "Connecting to the race…"
          : "Missing room code. Scan the QR code again.";

  return (
    <main className="fixed inset-0 flex touch-none select-none flex-col overflow-hidden bg-[#05070f] text-white [padding:env(safe-area-inset-top)_env(safe-area-inset-right)_env(safe-area-inset-bottom)_env(safe-area-inset-left)]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_28%,rgba(34,211,238,0.14),transparent_45%),radial-gradient(circle_at_50%_100%,rgba(244,63,94,0.16),transparent_45%)]" />

      <header className="relative z-10 flex items-start justify-between gap-3 px-5 pt-5">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.35em] text-cyan-300/70">
            Sentio Race Wheel
          </div>
          <div className="mt-1 text-2xl font-black tracking-tight">
            Player {player}
          </div>
        </div>
        <div className="text-right font-mono text-[10px] uppercase tracking-[0.2em]">
          <div
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
              connected
                ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
                : "border-amber-400/40 bg-amber-400/10 text-amber-200"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                connected ? "bg-emerald-400" : "animate-pulse bg-amber-400"
              }`}
            />
            {connected ? "Connected" : "Waiting"}
          </div>
          <div className="mt-2 text-white/45">Room {code || "—"}</div>
        </div>
      </header>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center px-4">
        <div
          ref={wheelRef}
          role="slider"
          aria-label="Steering wheel"
          aria-valuemin={-1}
          aria-valuemax={1}
          aria-valuenow={Number(input.steer.toFixed(2))}
          tabIndex={0}
          onPointerDown={onWheelDown}
          onPointerMove={onWheelMove}
          onPointerUp={endWheel}
          onPointerCancel={endWheel}
          className="relative flex h-[clamp(15rem,52vh,24rem)] w-[clamp(15rem,52vh,24rem)] items-center justify-center rounded-full border border-white/15 bg-[radial-gradient(circle_at_35%_25%,#27272a,#09090b_65%)] shadow-[inset_0_0_40px_rgba(0,0,0,0.9),0_30px_80px_rgba(0,0,0,0.55)]"
          style={{ touchAction: "none" }}
        >
          <div className="absolute inset-4 rounded-full border border-white/10" />
          {Array.from({ length: 24 }).map((_, index) => (
            <span
              key={index}
              className="absolute left-1/2 top-1/2 h-1.5 w-2.5 rounded-full bg-white/20"
              style={{
                transform: `rotate(${index * 15}deg) translateY(calc(clamp(15rem, 52vh, 24rem) / -2 + 0.9rem))`,
              }}
            />
          ))}
          <div
            className={`relative flex h-[86%] w-[86%] items-center justify-center rounded-full border transition-transform ${
              dragging ? "duration-0" : "duration-200"
            } ${
              connected
                ? "border-cyan-300/30 shadow-[0_0_50px_rgba(34,211,238,0.16)]"
                : "border-white/10"
            }`}
            style={{
              transform: `rotate(${input.steer * 125}deg)`,
              background:
                "radial-gradient(circle at 50% 42%, #18181b 0%, #09090b 62%, #030305 100%)",
            }}
          >
            <div className="absolute top-[8%] h-[26%] w-[14%] rounded-full bg-cyan-300/80 shadow-[0_0_24px_rgba(34,211,238,0.65)]" />
            <div className="absolute left-[10%] top-1/2 h-[18%] w-[26%] -translate-y-1/2 rounded-full bg-white/10" />
            <div className="absolute right-[10%] top-1/2 h-[18%] w-[26%] -translate-y-1/2 rounded-full bg-white/10" />
            <div className="flex h-[32%] w-[32%] items-center justify-center rounded-full border border-white/15 bg-black/60">
              <span
                className="font-mono text-lg font-bold text-white/70"
                style={{ transform: `rotate(${-input.steer * 125}deg)` }}
              >
                {input.steer > 0.05 ? "R" : input.steer < -0.05 ? "L" : "·"}
              </span>
            </div>
          </div>
        </div>

        <p className="mt-4 max-w-[19rem] text-center text-[11px] leading-relaxed text-white/45">
          Drag the wheel to steer. Hold GAS with your other thumb. Release the
          wheel and it centers itself.
        </p>
      </div>

      <div className="relative z-10 grid grid-cols-[1fr_1.25fr] gap-3 px-5 pb-6 pt-2">
        <button
          type="button"
          aria-label="Brake"
          onPointerDown={(event) => holdPedal(event, "brake")}
          onPointerUp={(event) => releasePedal(event, "brake")}
          onPointerCancel={(event) => releasePedal(event, "brake")}
          onLostPointerCapture={() => updateInput({ brake: false })}
          className={`h-24 rounded-2xl border text-sm font-black uppercase tracking-[0.22em] transition active:scale-[0.98] ${
            input.brake
              ? "border-rose-300 bg-rose-500/80 text-white shadow-[0_0_40px_rgba(244,63,94,0.55)]"
              : "border-rose-400/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          Brake
        </button>
        <button
          type="button"
          aria-label="Accelerate"
          onPointerDown={(event) => holdPedal(event, "throttle")}
          onPointerUp={(event) => releasePedal(event, "throttle")}
          onPointerCancel={(event) => releasePedal(event, "throttle")}
          onLostPointerCapture={() => updateInput({ throttle: 0 })}
          className={`h-24 rounded-2xl border text-base font-black uppercase tracking-[0.25em] transition active:scale-[0.98] ${
            input.throttle > 0
              ? "border-cyan-200 bg-cyan-400/90 text-[#041016] shadow-[0_0_50px_rgba(34,211,238,0.65)]"
              : "border-cyan-300/35 bg-cyan-400/10 text-cyan-100"
          }`}
        >
          Gas
        </button>
      </div>

      <div className="relative z-10 px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] text-center font-mono text-[10px] uppercase tracking-[0.2em] text-white/35">
        {status}
      </div>

      {phase === "error" && (
        <button
          type="button"
          onClick={retryJoin}
          className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2 rounded-full border border-white/20 bg-white/10 px-5 py-2 text-xs font-semibold text-white"
        >
          Retry connection
        </button>
      )}
    </main>
  );
}
