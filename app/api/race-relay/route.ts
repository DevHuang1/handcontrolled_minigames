import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RelayInput = {
  steer: number;
  throttle: number;
  brake: boolean;
  boost: boolean;
};

type RelayStatus = {
  ready: boolean;
  gyro: boolean;
  gyroReady: boolean;
};

type RelayRoom = {
  hostSeenAt: number;
  phoneSeenAt: number;
  input: RelayInput;
  inputAt: number;
  status: RelayStatus;
  updatedAt: number;
  listeners: Set<(payload: string) => void>;
};

const ROOM_CODE = /^[A-Z0-9]{4,10}$/;
const ROOM_TTL_MS = 120_000;
const PHONE_TIMEOUT_MS = 2_500;
const MAX_ROOMS = 80;
const NO_STORE = { "Cache-Control": "no-store" };

const store = globalThis as typeof globalThis & {
  __raceRelayRooms?: Map<string, RelayRoom>;
};
const rooms = (store.__raceRelayRooms ??= new Map<string, RelayRoom>());

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeRoom(raw: unknown): string | null {
  const room = String(raw ?? "").trim().toUpperCase();
  return ROOM_CODE.test(room) ? room : null;
}

function sanitizeInput(raw: unknown): RelayInput {
  const value =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const steer = Number(value.steer);
  const throttle = Number(value.throttle);
  return {
    steer: Number.isFinite(steer) ? clamp(steer, -1, 1) : 0,
    throttle: Number.isFinite(throttle) ? clamp(throttle, 0, 1) : 0,
    brake: value.brake === true,
    boost: value.boost === true,
  };
}

function cleanup(now: number): void {
  for (const [code, room] of rooms) {
    if (now - room.updatedAt > ROOM_TTL_MS) rooms.delete(code);
  }
  while (rooms.size > MAX_ROOMS) {
    const oldest = rooms.keys().next().value;
    if (typeof oldest !== "string") break;
    rooms.delete(oldest);
  }
}

function ensureRoom(code: string, now: number): RelayRoom {
  let room = rooms.get(code);
  if (!room) {
    room = {
      hostSeenAt: 0,
      phoneSeenAt: 0,
      input: { steer: 0, throttle: 0, brake: false, boost: false },
      inputAt: 0,
      status: { ready: false, gyro: false, gyroReady: false },
      updatedAt: now,
      listeners: new Set(),
    };
    rooms.set(code, room);
  }
  if (!room.status) room.status = { ready: false, gyro: false, gyroReady: false };
  if (!room.listeners) room.listeners = new Set();
  room.updatedAt = now;
  return room;
}

/**
 * Tiny same-origin relay for the solo/practice phone wheel.
 *
 * Split-screen and online racing still use the authoritative multiplayer
 * WebSocket server. Solo practice should not require that backend just to turn
 * a phone into a steering wheel, so the host polls this in-memory room and the
 * phone posts controls at ~20 Hz.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const roomCode = normalizeRoom(url.searchParams.get("room"));
  const role = url.searchParams.get("role") === "phone" ? "phone" : "host";
  if (!roomCode) {
    return NextResponse.json(
      { error: "Invalid room code." },
      { status: 400, headers: NO_STORE },
    );
  }

  const now = Date.now();
  cleanup(now);
  const room = ensureRoom(roomCode, now);
  if (role === "phone") {
    room.phoneSeenAt = now;
    return NextResponse.json(
      {
        ok: true,
        hostConnected: now - room.hostSeenAt <= PHONE_TIMEOUT_MS,
      },
      { headers: NO_STORE },
    );
  }

  room.hostSeenAt = now;
  const phoneConnected = now - room.phoneSeenAt <= PHONE_TIMEOUT_MS;
  if (!phoneConnected) {
    room.input = { steer: 0, throttle: 0, brake: false, boost: false };
    room.status = { ready: false, gyro: false, gyroReady: false };
  }
  if (url.searchParams.get("stream") === "1") {
    const encoder = new TextEncoder();
    let listener: ((payload: string) => void) | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const push = (json: string) => {
          try {
            controller.enqueue(encoder.encode(`data: ${json}\n\n`));
          } catch {
            if (listener) room.listeners.delete(listener);
            if (heartbeat) clearInterval(heartbeat);
          }
        };
        listener = push;
        room.listeners.add(push);
        push(
          JSON.stringify({
            ok: true,
            phoneConnected,
            input: phoneConnected ? room.input : null,
            status: phoneConnected ? room.status : null,
          }),
        );
        heartbeat = setInterval(() => {
          const t = Date.now();
          room.hostSeenAt = t;
          room.updatedAt = t;
          const connected = t - room.phoneSeenAt <= PHONE_TIMEOUT_MS;
          push(
            JSON.stringify({
              ok: true,
              phoneConnected: connected,
              input: connected ? room.input : null,
              status: connected ? room.status : null,
            }),
          );
        }, 1000);
      },
      cancel() {
        if (listener) room.listeners.delete(listener);
        if (heartbeat) clearInterval(heartbeat);
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  }
  return NextResponse.json(
    {
      ok: true,
      phoneConnected,
      input: phoneConnected ? room.input : null,
      status: phoneConnected ? room.status : null,
    },
    { headers: NO_STORE },
  );
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON." },
      { status: 400, headers: NO_STORE },
    );
  }
  const value =
    payload && typeof payload === "object"
      ? (payload as Record<string, unknown>)
      : {};
  const roomCode = normalizeRoom(value.room);
  if (!roomCode) {
    return NextResponse.json(
      { error: "Invalid room code." },
      { status: 400, headers: NO_STORE },
    );
  }

  const now = Date.now();
  cleanup(now);
  const room = ensureRoom(roomCode, now);
  const role = value.role === "host" ? "host" : "phone";
  if (role === "host") {
    room.hostSeenAt = now;
  } else {
    room.phoneSeenAt = now;
    if (value.input && typeof value.input === "object") {
      room.input = sanitizeInput(value.input);
      room.inputAt = now;
    }
    if (value.status && typeof value.status === "object") {
      const s = value.status as Record<string, unknown>;
      room.status = {
        ready: s.ready === true,
        gyro: s.gyro === true,
        gyroReady: s.gyroReady === true,
      };
    }
    if (room.listeners.size > 0) {
      const serialized = JSON.stringify({
        ok: true,
        phoneConnected: true,
        input: room.input,
        status: room.status,
      });
      for (const notify of room.listeners) notify(serialized);
    }
  }
  return NextResponse.json(
    {
      ok: true,
      hostConnected: now - room.hostSeenAt <= PHONE_TIMEOUT_MS,
      phoneConnected: now - room.phoneSeenAt <= PHONE_TIMEOUT_MS,
    },
    { headers: NO_STORE },
  );
}
