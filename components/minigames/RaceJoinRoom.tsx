"use client";

import { useEffect, useRef, useState } from "react";
import RaceConsoleFrame from "@/components/minigames/RaceConsoleFrame";
import { Button } from "@/components/ui/button";
import { playUiClick } from "@/lib/audio";
import type { MultiplayerPhase } from "@/lib/multiplayer";
import {
  buildRaceWheelUrl,
  inferRaceRoomKind,
  isValidRaceRoomCode,
  isValidTwoPlayerCode,
  normalizeRaceRoomCode,
  type RaceRoomKind,
} from "@/lib/raceRooms";

type RaceJoinRoomProps = {
  initialCode: string | null;
  defaultName: string;
  hostOrigin: string;
  phase: MultiplayerPhase;
  error: string | null;
  onJoinTwoPlayer: (code: string, name: string) => void;
  onJoinSixOnline?: (code: string, name: string) => void;
  onBack: () => void;
};

const QR_OPTIONS = {
  margin: 1,
  width: 300,
  errorCorrectionLevel: "M" as const,
  color: { dark: "#05070f", light: "#f8fafc" },
};

export default function RaceJoinRoom({
  initialCode,
  defaultName,
  hostOrigin,
  phase,
  error,
  onJoinTwoPlayer,
  onJoinSixOnline,
  onBack,
}: RaceJoinRoomProps) {
  const [name, setName] = useState(defaultName);
  const [code, setCode] = useState(() =>
    normalizeRaceRoomCode(initialCode ?? ""),
  );
  const [kind, setKind] = useState<RaceRoomKind>(() =>
    initialCode ? inferRaceRoomKind(normalizeRaceRoomCode(initialCode)) : "two",
  );
  const kindTouchedRef = useRef(false);
  const autoJoinedRef = useRef<string | null>(null);
  const [sixQr, setSixQr] = useState<string | null>(null);
  const [sixQrError, setSixQrError] = useState<string | null>(null);

  // When arriving via an invite link, join the room automatically instead of
  // stopping on the manual join form.
  useEffect(() => {
    const clean = normalizeRaceRoomCode(initialCode ?? "");
    if (!clean || autoJoinedRef.current === clean) return;
    const inferred = inferRaceRoomKind(clean);
    if (inferred === "two" && isValidTwoPlayerCode(clean) && phase === "idle") {
      autoJoinedRef.current = clean;
      onJoinTwoPlayer(clean, (defaultName || "Player").trim() || "Player");
    } else if (
      inferred === "six" &&
      isValidRaceRoomCode(clean) &&
      onJoinSixOnline
    ) {
      autoJoinedRef.current = clean;
      onJoinSixOnline(clean, (defaultName || "Player").trim() || "Player");
    }
  }, [defaultName, initialCode, onJoinSixOnline, onJoinTwoPlayer, phase]);

  const wheelUrl =
    kind === "six" && isValidRaceRoomCode(code) && hostOrigin
      ? buildRaceWheelUrl(hostOrigin, code, { six: true, local: true })
      : "";

  useEffect(() => {
    if (!wheelUrl) {
      const frame = window.requestAnimationFrame(() => {
        setSixQr(null);
        setSixQrError(null);
      });
      return () => window.cancelAnimationFrame(frame);
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void import("qrcode")
        .then((mod) => mod.default.toDataURL(wheelUrl, QR_OPTIONS))
        .then((value) => {
          if (!cancelled) {
            setSixQr(value);
            setSixQrError(null);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSixQr(null);
            setSixQrError("Could not build the controller QR.");
          }
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [wheelUrl]);

  const busy =
    kind === "two" &&
    (phase === "connecting" || phase === "reconnecting");
  const connected = kind === "two" && phase === "ready";
  const valid =
    kind === "two" ? isValidTwoPlayerCode(code) : isValidRaceRoomCode(code);
  const canJoin =
    valid &&
    !busy &&
    !connected &&
    (kind === "six" ? Boolean(wheelUrl) : true);
  const showTwoPlayerError = kind === "two" && phase === "error" && error;

  function changeCode(value: string): void {
    const next = normalizeRaceRoomCode(value);
    setCode(next);
    if (!kindTouchedRef.current && next.length >= 4) {
      setKind(inferRaceRoomKind(next));
    }
  }

  function chooseKind(next: RaceRoomKind): void {
    playUiClick();
    setKind(next);
    kindTouchedRef.current = true;
  }

  function submit(): void {
    if (!canJoin) return;
    if (kind === "two") {
      onJoinTwoPlayer(code, name);
      return;
    }
    playUiClick();
    if (onJoinSixOnline) {
      onJoinSixOnline(code, name);
      return;
    }
    if (wheelUrl) window.location.assign(wheelUrl);
  }

  const accent = kind === "six" ? "#34d399" : "#22d3ee";

  return (
    <RaceConsoleFrame
      eyebrow="Multiplayer"
      title="Join Room"
      subtitle="Enter the code from your friend's screen. Two-player rooms open with a wheel check-in; six-player rooms open the phone controller grid."
      accent={accent}
      statusLabel={kind === "six" ? "6-player party" : "2-player online"}
      statusTone={kind === "six" ? "success" : "info"}
      backLabel="Racing modes"
      onBack={onBack}
      contentClassName="justify-center"
    >
      <div className="grid gap-4 lg:grid-cols-[1.35fr_0.85fr]">
        <div className="rounded-3xl border border-white/12 bg-black/45 p-4 shadow-[0_24px_80px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:p-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              aria-pressed={kind === "two"}
              onClick={() => chooseKind("two")}
              className={`relative overflow-hidden rounded-2xl border p-4 text-left transition ${
                kind === "two"
                  ? "border-cyan-300/70 bg-[linear-gradient(135deg,rgba(34,211,238,0.22),rgba(8,47,73,0.4))] shadow-[0_0_40px_rgba(34,211,238,0.16)]"
                  : "border-white/10 bg-white/[0.03] hover:border-white/30 hover:bg-white/[0.06]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-3xl">🏎️</span>
                <span
                  className={`rounded-full px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.18em] ${
                    kind === "two"
                      ? "bg-cyan-300/20 text-cyan-100"
                      : "bg-white/10 text-white/45"
                  }`}
                >
                  2 player
                </span>
              </div>
              <div className="mt-4 text-lg font-black tracking-tight text-white">
                Head-to-head
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-white/50">
                Two screens, two phone wheels, one winner.
              </p>
            </button>

            <button
              type="button"
              aria-pressed={kind === "six"}
              onClick={() => chooseKind("six")}
              className={`relative overflow-hidden rounded-2xl border p-4 text-left transition ${
                kind === "six"
                  ? "border-emerald-300/70 bg-[linear-gradient(135deg,rgba(52,211,153,0.22),rgba(6,78,59,0.4))] shadow-[0_0_40px_rgba(52,211,153,0.16)]"
                  : "border-white/10 bg-white/[0.03] hover:border-white/30 hover:bg-white/[0.06]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-3xl">🏁</span>
                <span
                  className={`rounded-full px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.18em] ${
                    kind === "six"
                      ? "bg-emerald-300/20 text-emerald-100"
                      : "bg-white/10 text-white/45"
                  }`}
                >
                  6 player
                </span>
              </div>
              <div className="mt-4 text-lg font-black tracking-tight text-white">
                Party grid
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-white/50">
                Take the next seat on the host&apos;s six-car screen.
              </p>
            </button>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_auto]">
            <label className="block">
              <span className="mb-1.5 block font-mono text-[9px] uppercase tracking-[0.2em] text-white/40">
                Your name
              </span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={24}
                placeholder="Player"
                className="h-12 w-full rounded-xl border border-white/15 bg-black/40 px-3 text-sm text-white outline-none placeholder:text-white/25 focus:border-cyan-300/60"
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block font-mono text-[9px] uppercase tracking-[0.2em] text-white/40">
                Room code or invite link
              </span>
              <input
                value={code}
                onChange={(event) => changeCode(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") submit();
                }}
                maxLength={160}
                placeholder={kind === "two" ? "ABC234" : "AB234"}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                aria-label="Room code or invite link"
                className="h-14 w-full rounded-xl border border-white/15 bg-black/45 px-4 text-center font-mono text-xl font-bold uppercase tracking-[0.32em] text-white outline-none placeholder:text-base placeholder:font-normal placeholder:tracking-[0.12em] placeholder:text-white/20 focus:border-cyan-300/60"
              />
            </label>
          </div>

          <Button
            variant="accent"
            disabled={!canJoin}
            onClick={submit}
            className="mt-4 h-14 w-full rounded-xl text-sm font-black uppercase tracking-[0.18em]"
          >
            {kind === "two"
              ? busy
                ? "Joining room…"
                : connected
                  ? "Connected"
                  : "Join 2-player room"
              : onJoinSixOnline
                ? "Join 6-player online room"
                : "Open 6-player wheel"}
          </Button>

          {kind === "six" && onJoinSixOnline && wheelUrl && (
            <Button
              variant="outline"
              onClick={() => {
                playUiClick();
                window.location.assign(wheelUrl);
              }}
              className="mt-2.5 h-11 w-full rounded-xl font-mono text-[10px] uppercase tracking-[0.14em]"
            >
              Or open phone wheel controller (local party)
            </Button>
          )}

          {code && !valid && (
            <p className="mt-3 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-amber-300">
              {kind === "two"
                ? "Two-player codes are six characters (no I, O, 0, or 1)."
                : "Six-player codes are 4–10 letters or numbers."}
            </p>
          )}

          {kind === "two" && busy && (
            <p className="mt-3 rounded-xl border border-cyan-400/25 bg-cyan-400/10 px-3 py-2 text-center text-xs text-cyan-100">
              Joining the room. Once the host is connected you will go straight
              to the wheel scan screen.
            </p>
          )}

          {showTwoPlayerError && (
            <p className="mt-3 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3 py-2 text-center text-xs text-rose-200">
              {error}
            </p>
          )}
        </div>

        <aside className="flex flex-col justify-between rounded-3xl border border-white/12 bg-black/35 p-4 backdrop-blur-xl sm:p-5">
          {kind === "two" ? (
            <>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-cyan-300/80">
                  Wheel check-in
                </div>
                <div className="mt-3 space-y-3">
                  {[
                    ["01", "Join the room", "Connect to your friend's host."],
                    ["02", "Scan your wheel", "Each driver gets a personal QR."],
                    [
                      "03",
                      "Ready up",
                      "Host starts only when both wheels are ready.",
                    ],
                  ].map(([step, title, copy]) => (
                    <div key={step} className="flex gap-3">
                      <span className="font-mono text-[10px] text-cyan-300/70">
                        {step}
                      </span>
                      <div>
                        <div className="text-sm font-bold text-white">
                          {title}
                        </div>
                        <p className="text-[11px] leading-relaxed text-white/45">
                          {copy}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-4 rounded-2xl border border-cyan-300/20 bg-cyan-400/[0.06] p-3 font-mono text-[9px] uppercase tracking-[0.16em] text-cyan-100/70">
                Car choice · gyro check · ready gate
              </div>
            </>
          ) : (
            <div className="text-center">
              <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-emerald-300/80">
                Party controller
              </div>
              <div className="mx-auto mt-3 flex h-44 w-44 items-center justify-center rounded-2xl border border-white/20 bg-white p-2 shadow-2xl">
                {sixQr ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={sixQr}
                    alt="QR code for the six-player phone wheel"
                    className="h-full w-full rounded-xl"
                  />
                ) : (
                  <span className="px-2 text-center font-mono text-[9px] uppercase tracking-[0.14em] text-[#05070f]/50">
                    {wheelUrl ? "Building QR…" : "Enter the party code"}
                  </span>
                )}
              </div>
              <p className="mt-3 text-xs leading-relaxed text-white/55">
                Scan with the phone that will drive. It takes the next free seat
                and opens the gyro wheel. You can also open the wheel on this
                device.
              </p>
              {sixQrError && (
                <p className="mt-2 text-[11px] text-rose-300">{sixQrError}</p>
              )}
            </div>
          )}
        </aside>
      </div>
    </RaceConsoleFrame>
  );
}
