import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type SeatInput = {
  steer: number;
  throttle: number;
  brake: boolean;
  boost: boolean;
};

type Seat = {
  seat: number;
  clientId: string;
  name: string;
  kind: "phone" | "browser";
  phoneSeenAt: number;
  input: SeatInput;
  inputAt: number;
  ready: boolean;
  gyro: boolean;
  gyroReady: boolean;
  carId: string;
};

type RoomConfig = {
  trackId: string;
  envId: string;
  targetLaps: number;
};

type RelayRoom = {
  mode: "local" | "online";
  hostSeenAt: number;
  started: boolean;
  raceKey: number;
  config: RoomConfig | null;
  snapshot: unknown;
  snapshotAt: number;
  seats: Map<number, Seat>;
  updatedAt: number;
  hostListeners: Set<(payload: string) => void>;
};

const ROOM_CODE = /^[A-Z0-9]{4,10}$/;
const MAX_SEATS = 6;
const ROOM_TTL_MS = 180_000;
const CONNECTION_TIMEOUT_MS = 8_000;
const MAX_ROOMS = 80;
const NO_STORE = { "Cache-Control": "no-store" };

const store = globalThis as typeof globalThis & {
  __raceSixRelayRooms?: Map<string, RelayRoom>;
};
const rooms = (store.__raceSixRelayRooms ??= new Map<string, RelayRoom>());

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeRoom(raw: unknown): string | null {
  const room = String(raw ?? "").trim().toUpperCase();
  return ROOM_CODE.test(room) ? room : null;
}

function sanitizeInput(raw: unknown): SeatInput {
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

function sanitizeName(raw: unknown, seat: number): string {
  const trimmed = typeof raw === "string" ? raw.trim().slice(0, 24) : "";
  return trimmed || `Player ${seat + 1}`;
}

function sanitizeConfig(raw: unknown): RoomConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const trackId = typeof value.trackId === "string" ? value.trackId.slice(0, 48) : "";
  const envId = typeof value.envId === "string" ? value.envId.slice(0, 48) : "";
  const targetLaps = Number(value.targetLaps);
  if (!trackId || !envId) return null;
  return {
    trackId,
    envId,
    targetLaps: Number.isFinite(targetLaps)
      ? Math.max(1, Math.min(50, Math.round(targetLaps)))
      : 10,
  };
}

function pruneSeats(room: RelayRoom, now: number): void {
  for (const [seat, player] of room.seats) {
    if (now - player.phoneSeenAt > CONNECTION_TIMEOUT_MS) {
      room.seats.delete(seat);
    }
  }
}

function cleanup(now: number): void {
  for (const [code, room] of rooms) {
    pruneSeats(room, now);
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
      mode: "local",
      hostSeenAt: 0,
      started: false,
      raceKey: 0,
      config: null,
      snapshot: null,
      snapshotAt: 0,
      seats: new Map(),
      updatedAt: now,
      hostListeners: new Set(),
    };
    rooms.set(code, room);
  }
  if (!room.hostListeners) room.hostListeners = new Set();
  room.updatedAt = now;
  return room;
}

function serializeSeats(room: RelayRoom, now: number, includeInput: boolean) {
  return [...room.seats.values()]
    .filter((seat) => now - seat.phoneSeenAt <= CONNECTION_TIMEOUT_MS)
    .sort((a, b) => a.seat - b.seat)
    .map((seat) => ({
      seat: seat.seat,
      name: seat.name,
      kind: seat.kind,
      connected: true,
      ready: seat.ready,
      gyro: seat.gyro,
      gyroReady: seat.gyroReady,
      carId: seat.carId,
      ...(includeInput ? { input: seat.input, inputAt: seat.inputAt } : {}),
    }));
}

function hostPayload(room: RelayRoom, now: number) {
  const seats = serializeSeats(room, now, true);
  return {
    ok: true,
    mode: room.mode,
    hostConnected: now - room.hostSeenAt <= CONNECTION_TIMEOUT_MS,
    started: room.started,
    raceKey: room.raceKey,
    config: room.config,
    seats,
    connectedCount: seats.length,
  };
}

function guestPayload(room: RelayRoom, now: number, includeSnapshot: boolean) {
  const seats = serializeSeats(room, now, false);
  return {
    ok: true,
    mode: room.mode,
    hostConnected: now - room.hostSeenAt <= CONNECTION_TIMEOUT_MS,
    started: room.started,
    raceKey: room.raceKey,
    config: room.config,
    seats,
    connectedCount: seats.length,
    ...(includeSnapshot ? { snapshot: room.snapshot, snapshotAt: room.snapshotAt } : {}),
  };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const roomCode = normalizeRoom(url.searchParams.get("room"));
  if (!roomCode) {
    return NextResponse.json(
      { error: "Invalid room code." },
      { status: 400, headers: NO_STORE },
    );
  }

  const now = Date.now();
  cleanup(now);
  const role = url.searchParams.get("role");

  if (role === "guest") {
    const room = rooms.get(roomCode);
    if (!room) {
      return NextResponse.json(
        { error: "Room not found." },
        { status: 404, headers: NO_STORE },
      );
    }
    const clientId = String(url.searchParams.get("clientId") ?? "").slice(0, 80);
    const seatNumber = Number(url.searchParams.get("seat"));
    if (clientId && Number.isInteger(seatNumber)) {
      const seat = room.seats.get(seatNumber);
      if (seat && seat.clientId === clientId) {
        seat.phoneSeenAt = now;
        room.updatedAt = now;
      }
    }
    return NextResponse.json(guestPayload(room, now, true), { headers: NO_STORE });
  }

  const room = ensureRoom(roomCode, now);
  room.hostSeenAt = now;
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
            if (listener) room.hostListeners.delete(listener);
            if (heartbeat) clearInterval(heartbeat);
          }
        };
        listener = push;
        room.hostListeners.add(push);
        push(JSON.stringify(hostPayload(room, now)));
        heartbeat = setInterval(() => {
          const t = Date.now();
          room.hostSeenAt = t;
          room.updatedAt = t;
          pruneSeats(room, t);
          push(JSON.stringify(hostPayload(room, t)));
        }, 1000);
      },
      cancel() {
        if (listener) room.hostListeners.delete(listener);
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
  return NextResponse.json(hostPayload(room, now), { headers: NO_STORE });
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

  if (value.role === "host") {
    const room = ensureRoom(roomCode, now);
    room.hostSeenAt = now;
    if (value.mode === "online" || value.mode === "local") {
      room.mode = value.mode;
    }
    const nextConfig = sanitizeConfig(value.config);
    if (nextConfig) {
      room.config = nextConfig;
    }
    // Keep seat 0 reserved for the host in online 6-player mode
    if (value.hostSeat && typeof value.hostSeat === "object") {
      const hs = value.hostSeat as Record<string, unknown>;
      const hostClientId = String(hs.clientId ?? "host").slice(0, 80);
      const existing = room.seats.get(0);
      room.seats.set(0, {
        seat: 0,
        clientId: hostClientId,
        name: sanitizeName(hs.name, 0),
        kind: "browser",
        phoneSeenAt: now,
        input: existing?.input ?? { steer: 0, throttle: 0, brake: false, boost: false },
        inputAt: existing?.inputAt ?? now,
        ready: hs.ready === true,
        gyro: hs.gyro === true,
        gyroReady: hs.gyroReady === true,
        carId: typeof hs.carId === "string" ? hs.carId.slice(0, 40) : (existing?.carId ?? ""),
      });
    }
    if (value.action === "start") {
      room.started = true;
      room.raceKey += 1;
      room.snapshot = null;
      room.snapshotAt = 0;
    } else if (value.action === "rematch") {
      room.started = true;
      room.raceKey += 1;
      room.snapshot = null;
      room.snapshotAt = 0;
    } else if (value.action === "lobby") {
      room.started = false;
      room.snapshot = null;
      room.snapshotAt = 0;
    } else if (value.action === "leave") {
      rooms.delete(roomCode);
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }
    if (value.snapshot && typeof value.snapshot === "object") {
      room.snapshot = value.snapshot;
      room.snapshotAt = now;
    }
    return NextResponse.json(hostPayload(room, now), { headers: NO_STORE });
  }

  const clientId = String(value.clientId ?? "").slice(0, 80);
  if (!clientId) {
    return NextResponse.json(
      { error: "Missing controller id." },
      { status: 400, headers: NO_STORE },
    );
  }

  const isBrowserGuest = value.kind === "browser" || value.role === "guest";
  const room = isBrowserGuest ? rooms.get(roomCode) : ensureRoom(roomCode, now);
  if (!room) {
    return NextResponse.json(
      { error: "Room not found. Ask the host for the 5-character code." },
      { status: 404, headers: NO_STORE },
    );
  }
  room.updatedAt = now;

  if (value.action === "register") {
    pruneSeats(room, now);
    let seat = [...room.seats.values()].find(
      (candidate) => candidate.clientId === clientId,
    );
    if (!seat) {
      const used = new Set(room.seats.keys());
      const startSeat = room.mode === "online" ? 1 : 0;
      const free = Array.from(
        { length: MAX_SEATS - startSeat },
        (_, index) => index + startSeat,
      ).find((index) => !used.has(index));
      if (free === undefined) {
        return NextResponse.json(
          { error: "That six-player room is full." },
          { status: 409, headers: NO_STORE },
        );
      }
      seat = {
        seat: free,
        clientId,
        name: sanitizeName(value.name, free),
        kind: isBrowserGuest ? "browser" : "phone",
        phoneSeenAt: now,
        input: { steer: 0, throttle: 0, brake: false, boost: false },
        inputAt: now,
        ready: false,
        gyro: false,
        gyroReady: false,
        carId: typeof value.carId === "string" ? value.carId.slice(0, 40) : "",
      };
      room.seats.set(free, seat);
    } else {
      if (typeof value.name === "string" && value.name.trim()) {
        seat.name = sanitizeName(value.name, seat.seat);
      }
      if (typeof value.carId === "string" && value.carId) {
        seat.carId = value.carId.slice(0, 40);
      }
    }
    seat.phoneSeenAt = now;
    room.updatedAt = now;
    return NextResponse.json(
      {
        ...guestPayload(room, now, isBrowserGuest),
        seat: seat.seat,
        player: seat.seat + 1,
      },
      { headers: NO_STORE },
    );
  }

  const seatNumber = Number(value.seat);
  const seat = room.seats.get(seatNumber);
  if (!seat || seat.clientId !== clientId) {
    return NextResponse.json(
      { error: "Seat expired. Rejoin the room." },
      { status: 409, headers: NO_STORE },
    );
  }

  if (value.action === "leave") {
    room.seats.delete(seatNumber);
    room.updatedAt = now;
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }

  seat.phoneSeenAt = now;
  room.updatedAt = now;
  if (value.input && typeof value.input === "object") {
    seat.input = sanitizeInput(value.input);
    seat.inputAt = now;
  }
  if (value.status && typeof value.status === "object") {
    const status = value.status as Record<string, unknown>;
    if (typeof status.ready === "boolean") seat.ready = status.ready;
    if (typeof status.gyro === "boolean") seat.gyro = status.gyro;
    if (typeof status.gyroReady === "boolean") seat.gyroReady = status.gyroReady;
    if (typeof status.carId === "string") {
      seat.carId = status.carId.slice(0, 40);
    }
    if (typeof status.name === "string" && status.name.trim()) {
      seat.name = sanitizeName(status.name, seat.seat);
    }
  }

  if (room.hostListeners.size > 0) {
    const serialized = JSON.stringify(hostPayload(room, now));
    for (const notify of room.hostListeners) notify(serialized);
  }

  return NextResponse.json(
    guestPayload(room, now, isBrowserGuest),
    { headers: NO_STORE },
  );
}
