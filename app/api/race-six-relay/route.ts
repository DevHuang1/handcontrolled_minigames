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
  phoneSeenAt: number;
  input: SeatInput;
  inputAt: number;
  ready: boolean;
  gyro: boolean;
  gyroReady: boolean;
  carId: string;
};

type RelayRoom = {
  hostSeenAt: number;
  seats: Map<number, Seat>;
  updatedAt: number;
};

const ROOM_CODE = /^[A-Z0-9]{4,10}$/;
const MAX_SEATS = 6;
const ROOM_TTL_MS = 120_000;
const CONNECTION_TIMEOUT_MS = 4_000;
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
    room = { hostSeenAt: 0, seats: new Map(), updatedAt: now };
    rooms.set(code, room);
  }
  room.updatedAt = now;
  return room;
}

function hostPayload(room: RelayRoom, now: number) {
  const seats = [...room.seats.values()]
    .filter((seat) => now - seat.phoneSeenAt <= CONNECTION_TIMEOUT_MS)
    .sort((a, b) => a.seat - b.seat)
    .map((seat) => ({
      seat: seat.seat,
      connected: true,
      ready: seat.ready,
      gyro: seat.gyro,
      gyroReady: seat.gyroReady,
      carId: seat.carId,
      input: seat.input,
      inputAt: seat.inputAt,
    }));
  return {
    ok: true,
    hostConnected: now - room.hostSeenAt <= CONNECTION_TIMEOUT_MS,
    seats,
    connectedCount: seats.length,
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
  const room = ensureRoom(roomCode, now);
  room.hostSeenAt = now;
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
  const room = ensureRoom(roomCode, now);

  if (value.role === "host") {
    room.hostSeenAt = now;
    return NextResponse.json(hostPayload(room, now), { headers: NO_STORE });
  }

  const clientId = String(value.clientId ?? "").slice(0, 80);
  if (!clientId) {
    return NextResponse.json(
      { error: "Missing controller id." },
      { status: 400, headers: NO_STORE },
    );
  }

  if (value.action === "register") {
    pruneSeats(room, now);
    let seat = [...room.seats.values()].find(
      (candidate) => candidate.clientId === clientId,
    );
    if (!seat) {
      const used = new Set(room.seats.keys());
      const free = Array.from({ length: MAX_SEATS }, (_, index) => index).find(
        (index) => !used.has(index),
      );
      if (free === undefined) {
        return NextResponse.json(
          { error: "That six-player room is full." },
          { status: 409, headers: NO_STORE },
        );
      }
      seat = {
        seat: free,
        clientId,
        phoneSeenAt: now,
        input: { steer: 0, throttle: 0, brake: false, boost: false },
        inputAt: now,
        ready: false,
        gyro: false,
        gyroReady: false,
        carId: "",
      };
      room.seats.set(free, seat);
    }
    seat.phoneSeenAt = now;
    room.updatedAt = now;
    return NextResponse.json(
      {
        ok: true,
        seat: seat.seat,
        player: seat.seat + 1,
        hostConnected: now - room.hostSeenAt <= CONNECTION_TIMEOUT_MS,
      },
      { headers: NO_STORE },
    );
  }

  const seatNumber = Number(value.seat);
  const seat = room.seats.get(seatNumber);
  if (!seat || seat.clientId !== clientId) {
    return NextResponse.json(
      { error: "Seat expired. Scan the room QR again." },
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
    seat.ready = status.ready === true;
    seat.gyro = status.gyro === true;
    seat.gyroReady = status.gyroReady === true;
    if (typeof status.carId === "string") {
      seat.carId = status.carId.slice(0, 40);
    }
  }

  return NextResponse.json(
    {
      ok: true,
      hostConnected: now - room.hostSeenAt <= CONNECTION_TIMEOUT_MS,
    },
    { headers: NO_STORE },
  );
}
