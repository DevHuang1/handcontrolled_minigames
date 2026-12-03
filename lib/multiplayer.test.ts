import { describe, expect, it } from "vitest";
import {
  buildInviteLink,
  extractRoomCode,
  gameFromSearch,
  generateRoomCode,
  isUci,
  isValidRoomCode,
  moveToUci,
  multiplayerHealthUrlFromWsUrl,
  normalizeRoomCode,
  parseServerMessage,
  resolveMultiplayerWsUrl,
  roomCodeFromSearch,
  splitUci,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from "./multiplayer";

const HOST = { protocol: "http:", hostname: "localhost", port: "3000" };

describe("multiplayer room codes", () => {
  it("generates plausible codes from the unambiguous alphabet", () => {
    let cursor = 0;
    const code = generateRoomCode((max) => {
      cursor = (cursor + 1) % max;
      return cursor;
    });
    expect(code).toHaveLength(ROOM_CODE_LENGTH);
    for (const char of code) expect(ROOM_CODE_ALPHABET).toContain(char);
  });

  it("normalizes typed codes and validates them", () => {
    expect(normalizeRoomCode("ab-cd 23")).toBe("ABCD23");
    expect(isValidRoomCode("ABCDEF")).toBe(true);
    expect(isValidRoomCode("abcdef")).toBe(true);
    expect(isValidRoomCode("ABC")).toBe(false);
    expect(isValidRoomCode("ABCDE0")).toBe(false);
    expect(isValidRoomCode("ABCDE!")).toBe(false);
  });

  it("rejects ambiguous letters from the alphabet", () => {
    for (const char of "IO01") {
      expect(ROOM_CODE_ALPHABET).not.toContain(char);
    }
  });

  it("reads a room code out of an invite link", () => {
    expect(roomCodeFromSearch("?mp=abc234")).toBe("ABC234");
    expect(roomCodeFromSearch("?mp=ABC234")).toBe("ABC234");
    expect(roomCodeFromSearch("?mp=nope")).toBeNull();
    expect(roomCodeFromSearch("")).toBeNull();
  });

  it("builds an invite link without dropping existing query params", () => {
    expect(buildInviteLink("https://x.test", "/", "abc234")).toBe(
      "https://x.test/?mp=ABC234",
    );
    expect(buildInviteLink("https://x.test", "/", "abc234", "racing")).toBe(
      "https://x.test/?game=racing&mp=ABC234",
    );
    expect(buildInviteLink("https://x.test", "/play?a=1", "ABC234")).toBe(
      "https://x.test/play?a=1&mp=ABC234",
    );
  });

  it("reads game id and extracts room codes from pasted links", () => {
    expect(gameFromSearch("?game=racing&mp=ABC234")).toBe("racing");
    expect(gameFromSearch("?mp=ABC234")).toBeNull();
    expect(extractRoomCode("?game=racing&mp=abc234")).toBe("ABC234");
    expect(extractRoomCode("ab-cd 23")).toBe("ABCD23");
  });
});

describe("multiplayer move helpers", () => {
  it("formats chess.js moves as UCI", () => {
    expect(moveToUci({ from: "e2", to: "e4" })).toBe("e2e4");
    expect(moveToUci({ from: "e7", to: "e8", promotion: "q" })).toBe("e7e8q");
  });

  it("validates and splits UCI strings", () => {
    expect(isUci("e2e4")).toBe(true);
    expect(isUci("e7e8q")).toBe(true);
    expect(isUci("e7e8k")).toBe(false);
    expect(isUci("z2e4")).toBe(false);
    expect(splitUci("g7g8n")).toEqual({
      from: "g7",
      to: "g8",
      promotion: "n",
    });
    expect(splitUci("nope")).toBeNull();
  });
});

describe("multiplayer socket URL", () => {
  it("honours an explicit override", () => {
    expect(
      resolveMultiplayerWsUrl(HOST, "wss://example.test/ws"),
    ).toBe("wss://example.test/ws");
  });

  it("reaches the local FastAPI backend on port 8000", () => {
    expect(resolveMultiplayerWsUrl(HOST)).toBe(
      "ws://localhost:8000/ws/multiplayer",
    );
    expect(
      resolveMultiplayerWsUrl({
        protocol: "http:",
        hostname: "127.0.0.1",
        port: "3000",
      }),
    ).toBe("ws://127.0.0.1:8000/ws/multiplayer");
  });

  it("uses the same origin when the app is proxied in production", () => {
    expect(
      resolveMultiplayerWsUrl({
        protocol: "https:",
        hostname: "sentio.example",
        port: "",
      }),
    ).toBe("wss://sentio.example/ws/multiplayer");
  });

  it("derives an HTTP(S) health URL from a WebSocket URL", () => {
    expect(
      multiplayerHealthUrlFromWsUrl("wss://example.test/ws/multiplayer"),
    ).toBe("https://example.test/health");
    expect(
      multiplayerHealthUrlFromWsUrl("ws://localhost:8000/ws/multiplayer"),
    ).toBe("http://localhost:8000/health");
    expect(multiplayerHealthUrlFromWsUrl("not-a-url")).toBeNull();
  });
});

describe("multiplayer server message parsing", () => {
  it("parses the room handshake", () => {
    const message = parseServerMessage(
      JSON.stringify({
        type: "joined",
        room: "ABC234",
        color: "b",
        token: "tok",
        fen: "start-fen",
        peer: { name: "Ada", color: "w", connected: true },
      }),
    );
    expect(message).toEqual({
      type: "joined",
      room: "ABC234",
      color: "b",
      token: "tok",
      fen: "start-fen",
      peer: { name: "Ada", color: "w", connected: true },
    });
  });

  it("parses moves and rejects malformed ones", () => {
    const message = parseServerMessage(
      JSON.stringify({
        type: "move",
        uci: "e2e4",
        san: "e4",
        fen: "after",
        by: "w",
      }),
    );
    expect(message).toMatchObject({ type: "move", uci: "e2e4", by: "w" });
    expect(
      parseServerMessage(
        JSON.stringify({
          type: "move",
          uci: "e2e9",
          san: "e4",
          fen: "after",
          by: "w",
        }),
      ),
    ).toBeNull();
  });

  it("round-trips WebRTC signalling payloads", () => {
    const offer = parseServerMessage(
      JSON.stringify({
        type: "signal",
        from: "w",
        payload: { kind: "offer", sdp: { type: "offer", sdp: "v=0" } },
      }),
    );
    expect(offer).toMatchObject({
      type: "signal",
      from: "w",
      payload: { kind: "offer", sdp: { type: "offer", sdp: "v=0" } },
    });
    const ice = parseServerMessage(
      JSON.stringify({
        type: "signal",
        from: "b",
        payload: { kind: "ice", candidate: { candidate: "candidate:1" } },
      }),
    );
    expect(ice).toMatchObject({
      type: "signal",
      payload: { kind: "ice", candidate: { candidate: "candidate:1" } },
    });
    expect(
      parseServerMessage(
        JSON.stringify({
          type: "signal",
          from: "b",
          payload: { kind: "bogus" },
        }),
      ),
    ).toBeNull();
  });

  it("parses host-authoritative game relays", () => {
    expect(
      parseServerMessage(
        JSON.stringify({
          type: "relay",
          from: "w",
          payload: { t: "state", board: ["........"] },
        }),
      ),
    ).toEqual({
      type: "relay",
      from: "w",
      payload: { t: "state", board: ["........"] },
    });
    expect(
      parseServerMessage(
        JSON.stringify({ type: "relay", from: "w", payload: "nope" }),
      ),
    ).toBeNull();
  });

  it("parses emote relays and rejects unknown emotes", () => {
    expect(
      parseServerMessage(
        JSON.stringify({ type: "emote", from: "b", kind: "wave" }),
      ),
    ).toEqual({ type: "emote", from: "b", kind: "wave" });
    expect(
      parseServerMessage(
        JSON.stringify({ type: "emote", from: "b", kind: "dab" }),
      ),
    ).toBeNull();
    expect(
      parseServerMessage(
        JSON.stringify({ type: "emote", from: "w", kind: "salute" }),
      ),
    ).toEqual({ type: "emote", from: "w", kind: "salute" });
  });

  it("parses emotion, sync, reset and fatal messages", () => {
    expect(
      parseServerMessage(
        JSON.stringify({
          type: "emotion",
          from: "w",
          emotion: "focused",
          scores: { focused: 0.7, calm: 0.2 },
        }),
      ),
    ).toMatchObject({ type: "emotion", emotion: "focused" });
    expect(
      parseServerMessage(
        JSON.stringify({ type: "sync", fen: "f", message: "Not your turn." }),
      ),
    ).toMatchObject({ type: "sync", message: "Not your turn." });
    expect(
      parseServerMessage(JSON.stringify({ type: "reset", fen: "f" })),
    ).toMatchObject({ type: "reset" });
    expect(
      parseServerMessage(JSON.stringify({ type: "room-closed" })),
    ).toMatchObject({ type: "room-closed" });
    expect(
      parseServerMessage(JSON.stringify({ type: "error", message: "Full" })),
    ).toMatchObject({ type: "error", message: "Full" });
  });

  it("returns null for garbage", () => {
    expect(parseServerMessage("not json")).toBeNull();
    expect(parseServerMessage("{}")).toBeNull();
    expect(parseServerMessage(JSON.stringify({ type: "nope" }))).toBeNull();
  });
});
