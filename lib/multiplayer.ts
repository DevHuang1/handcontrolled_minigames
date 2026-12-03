/**
 * Shared types and pure helpers for the human-vs-human 3D arena.
 *
 * The transport is a plain JSON WebSocket that the FastAPI backend exposes at
 * /ws/multiplayer. Moves are validated server-side with python-chess and
 * broadcast back to both clients; camera feeds travel peer-to-peer over
 * WebRTC, with the same socket acting as the signalling relay.
 */

import { isHumanEmoteKind, type HumanEmoteKind } from "./humanEmotes";

export type PlayerColor = "w" | "b";

export type MultiplayerPhase =
  | "idle"
  | "connecting"
  | "waiting"
  | "ready"
  | "reconnecting"
  | "error";

export type PeerInfo = {
  name: string;
  color: PlayerColor;
  connected?: boolean;
};

export type SignalPayload =
  | { kind: "offer" | "answer"; sdp: RTCSessionDescriptionInit }
  | { kind: "ice"; candidate: RTCIceCandidateInit };

export type MultiplayerServerMessage =
  | {
      type: "created" | "joined";
      room: string;
      color: PlayerColor;
      token: string;
      fen: string;
      peer: PeerInfo | null;
    }
  | { type: "peer-joined"; name: string; color: PlayerColor; connected?: boolean }
  | { type: "peer-left"; color: PlayerColor }
  | { type: "move"; uci: string; san: string; fen: string; by: PlayerColor }
  | { type: "sync"; fen: string; message?: string }
  | { type: "reset"; fen: string }
  | { type: "resign"; by: PlayerColor }
  | { type: "signal"; from: PlayerColor; payload: SignalPayload }
  | {
      type: "emotion";
      from: PlayerColor;
      emotion: string;
      scores: Record<string, number> | null;
    }
  | { type: "emote"; from: PlayerColor; kind: HumanEmoteKind }
  | {
      type: "relay";
      from: PlayerColor;
      payload: Record<string, unknown>;
    }
  | { type: "room-closed"; message?: string }
  | { type: "error"; message: string }
  | { type: "pong" };

export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 6;

/** Uppercase a typed code and drop separators such as spaces or dashes. */
export function normalizeRoomCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isValidRoomCode(input: string): boolean {
  const code = normalizeRoomCode(input);
  return (
    code.length === ROOM_CODE_LENGTH &&
    [...code].every((char) => ROOM_CODE_ALPHABET.includes(char))
  );
}

function secureRandomInt(max: number): number {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.getRandomValues) {
    const buffer = new Uint32Array(1);
    // Reject the tiny modulo bias by only accepting values below the largest
    // multiple of `max` that fits in 32 bits.
    const limit = Math.floor(0x100000000 / max) * max;
    let value = 0;
    do {
      cryptoApi.getRandomValues(buffer);
      value = buffer[0];
    } while (value >= limit);
    return value % max;
  }
  return Math.floor(Math.random() * max);
}

export function generateRoomCode(
  randomInt: (max: number) => number = secureRandomInt,
): string {
  let code = "";
  for (let index = 0; index < ROOM_CODE_LENGTH; index += 1) {
    code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

/** Build the UCI string the server expects from a chess.js move. */
export function moveToUci(move: {
  from: string;
  to: string;
  promotion?: string | null;
}): string {
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}

const UCI_PATTERN = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

export function isUci(value: unknown): value is string {
  return typeof value === "string" && UCI_PATTERN.test(value);
}

export function splitUci(uci: string): {
  from: string;
  to: string;
  promotion?: string;
} | null {
  if (!isUci(uci)) return null;
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length === 5 ? uci[4] : undefined,
  };
}

type LocationLike = Pick<Location, "protocol" | "hostname" | "port">;

/**
 * Resolve the room socket. An explicit NEXT_PUBLIC_MULTIPLAYER_WS_URL always
 * wins; otherwise local development and the docker-compose frontend (port
 * 3000) reach the FastAPI backend on port 8000, and deployments that proxy
 * /ws through the same origin use that origin.
 */
export function resolveMultiplayerWsUrl(
  locationLike: LocationLike,
  explicitUrl?: string,
): string {
  const override = explicitUrl?.trim();
  if (override) return override;

  const isHttps = locationLike.protocol === "https:";
  const wsProtocol = isHttps ? "wss:" : "ws:";
  const rawHostname = locationLike.hostname;
  const hostname =
    rawHostname.includes(":") && !rawHostname.startsWith("[")
      ? `[${rawHostname}]`
      : rawHostname;
  const localHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
  const directBackend =
    localHosts.has(rawHostname) || locationLike.port === "3000";

  if (directBackend) {
    return `${wsProtocol}//${hostname}:8000/ws/multiplayer`;
  }
  return `${wsProtocol}//${hostname}${locationLike.port ? `:${locationLike.port}` : ""}/ws/multiplayer`;
}

/**
 * Derive the HTTP(S) /health endpoint from a multiplayer WebSocket URL so the
 * client can wake a sleeping backend container (e.g. Railway) before retrying.
 */
export function multiplayerHealthUrlFromWsUrl(wsUrl: string): string | null {
  try {
    const parsed = new URL(wsUrl);
    if (parsed.protocol === "wss:") {
      parsed.protocol = "https:";
    } else if (parsed.protocol === "ws:") {
      parsed.protocol = "http:";
    } else {
      return null;
    }
    parsed.pathname = "/health";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Shareable link that pre-fills the join code (and game) in the multiplayer lobby. */
export function buildInviteLink(
  origin: string,
  pathname: string,
  roomCode: string,
  gameId?: string,
): string {
  const base = `${origin}${pathname}`;
  const params = new URLSearchParams();
  if (gameId) params.set("game", gameId);
  params.set("mp", normalizeRoomCode(roomCode));
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}${params.toString()}`;
}

export function roomCodeFromSearch(search: string): string | null {
  const value = new URLSearchParams(search).get("mp");
  return value && isValidRoomCode(value) ? normalizeRoomCode(value) : null;
}

export function gameFromSearch(search: string): string | null {
  const value = new URLSearchParams(search).get("game")?.trim();
  return value ? value : null;
}

/**
 * Extract a room code from either direct typing/pasting (e.g. "abc-234") or a
 * full invite URL containing an mp= query parameter.
 */
export function extractRoomCode(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/(?:^|[?&])mp=([A-Za-z0-9-\s]+)/i);
  if (match?.[1]) {
    return normalizeRoomCode(match[1]).slice(0, ROOM_CODE_LENGTH);
  }
  return normalizeRoomCode(trimmed).slice(0, ROOM_CODE_LENGTH);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function asColor(value: unknown): PlayerColor | null {
  return value === "w" || value === "b" ? value : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function parsePeer(value: unknown): PeerInfo | null {
  const record = asRecord(value);
  if (!record) return null;
  const name = asString(record.name) ?? "Opponent";
  const color = asColor(record.color);
  if (!color) return null;
  return {
    name,
    color,
    connected: typeof record.connected === "boolean" ? record.connected : undefined,
  };
}

function parseScores(value: unknown): Record<string, number> | null {
  const record = asRecord(value);
  if (!record) return null;
  const scores: Record<string, number> = {};
  for (const [key, raw] of Object.entries(record)) {
    if (typeof raw === "number" && Number.isFinite(raw)) scores[key] = raw;
  }
  return scores;
}

export function parseServerMessage(
  raw: string | unknown,
): MultiplayerServerMessage | null {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const record = asRecord(value);
  if (!record) return null;
  const type = asString(record.type);

  switch (type) {
    case "created":
    case "joined": {
      const room = asString(record.room);
      const color = asColor(record.color);
      const token = asString(record.token);
      const fen = asString(record.fen);
      if (!room || !color || !token || !fen) return null;
      return {
        type,
        room,
        color,
        token,
        fen,
        peer: parsePeer(record.peer),
      };
    }
    case "peer-joined": {
      const color = asColor(record.color);
      if (!color) return null;
      return {
        type,
        name: asString(record.name) ?? "Opponent",
        color,
        connected:
          typeof record.connected === "boolean" ? record.connected : true,
      };
    }
    case "peer-left": {
      const color = asColor(record.color);
      return color ? { type, color } : null;
    }
    case "move": {
      const uci = asString(record.uci);
      const san = asString(record.san);
      const fen = asString(record.fen);
      const by = asColor(record.by);
      if (!isUci(uci) || !san || !fen || !by) return null;
      return { type, uci, san, fen, by };
    }
    case "sync": {
      const fen = asString(record.fen);
      if (!fen) return null;
      return { type, fen, message: asString(record.message) ?? undefined };
    }
    case "reset": {
      const fen = asString(record.fen);
      return fen ? { type, fen } : null;
    }
    case "resign": {
      const by = asColor(record.by);
      return by ? { type, by } : null;
    }
    case "signal": {
      const from = asColor(record.from);
      const payload = asRecord(record.payload);
      if (!from || !payload) return null;
      const kind = asString(payload.kind);
      if (kind === "ice") {
        const candidate = asRecord(payload.candidate);
        if (!candidate) return null;
        return {
          type,
          from,
          payload: {
            kind: "ice",
            candidate: candidate as RTCIceCandidateInit,
          },
        };
      }
      if (kind === "offer" || kind === "answer") {
        const sdp = asRecord(payload.sdp);
        if (!sdp) return null;
        return {
          type,
          from,
          payload: {
            kind,
            sdp: sdp as unknown as RTCSessionDescriptionInit,
          },
        };
      }
      return null;
    }
    case "emotion": {
      const from = asColor(record.from);
      const emotion = asString(record.emotion);
      if (!from || !emotion) return null;
      return { type, from, emotion, scores: parseScores(record.scores) };
    }
    case "emote": {
      const from = asColor(record.from);
      const kind = record.kind;
      if (!from || !isHumanEmoteKind(kind)) return null;
      return { type, from, kind };
    }
    case "relay": {
      const from = asColor(record.from);
      const payload = asRecord(record.payload);
      if (!from || !payload) return null;
      return { type, from, payload };
    }
    case "room-closed":
      return { type, message: asString(record.message) ?? undefined };
    case "error": {
      const message = asString(record.message);
      return message ? { type, message } : null;
    }
    case "pong":
      return { type };
    default:
      return null;
  }
}
