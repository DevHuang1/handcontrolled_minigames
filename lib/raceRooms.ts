export type RaceRoomKind = "two" | "six";

const SIX_CODE = /^[A-Z0-9]{5}$/;
const TWO_CODE = /^[A-HJ-NP-Z2-9]{6}$/;

function sanitizeCode(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 10);
}

/**
 * Normalize a typed room code or a pasted invite/controller link. Two-player
 * rooms use `?mp=CODE`; phone-controller links use `?room=CODE`.
 */
export function normalizeRaceRoomCode(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";

  const direct = trimmed.match(/[?&](?:mp|room)=([^&\s]+)/i);
  if (direct?.[1]) {
    try {
      return sanitizeCode(decodeURIComponent(direct[1]));
    } catch {
      return sanitizeCode(direct[1]);
    }
  }

  try {
    const url = new URL(trimmed);
    const value = url.searchParams.get("mp") ?? url.searchParams.get("room");
    if (value) return sanitizeCode(value);
  } catch {
    // Not a URL, so treat the input as a typed code.
  }

  return sanitizeCode(trimmed);
}

export function isValidRaceRoomCode(code: string): boolean {
  return SIX_CODE.test(code);
}

/**
 * The six-player relay generates five-character codes and the online
 * two-player room server generates six-character codes. Keep the routing
 * obvious: six characters is a head-to-head room, anything else is a
 * phone-controller seat in a party room.
 */
export function inferRaceRoomKind(code: string): RaceRoomKind {
  return code.length === 6 ? "two" : "six";
}

export function isValidTwoPlayerCode(code: string): boolean {
  return TWO_CODE.test(code);
}

export function buildRaceWheelUrl(
  origin: string,
  code: string,
  options: { six?: boolean; local?: boolean; player?: number } = {},
): string {
  const params = new URLSearchParams();
  params.set("room", code);
  if (options.six) params.set("six", "1");
  if (options.local) params.set("local", "1");
  if (options.player) params.set("player", String(options.player));
  const base = origin.replace(/\/+$/, "");
  return `${base}/race/wheel?${params.toString()}`;
}
