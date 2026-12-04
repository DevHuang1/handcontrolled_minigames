"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  isValidRoomCode,
  multiplayerHealthUrlFromWsUrl,
  normalizeRoomCode,
  parseServerMessage,
  resolveMultiplayerWsUrl,
  type MultiplayerPhase,
  type MultiplayerServerMessage,
  type PlayerColor,
  type SignalPayload,
} from "@/lib/multiplayer";
import {
  isHumanEmoteKind,
  type HumanEmoteKind,
} from "@/lib/humanEmotes";

type MoveMessage = Extract<MultiplayerServerMessage, { type: "move" }>;

type UseMultiplayerOptions = {
  /** The arena camera stream, shared with the opponent over WebRTC. */
  localStream: MediaStream | null;
  /** Both seats are filled (or a reconnect landed): enter the arena. */
  onReady?: (fen: string) => void;
  onRemoteMove?: (message: MoveMessage) => void;
  onSync?: (fen: string, message?: string) => void;
  onReset?: (fen: string) => void;
  onResign?: (by: PlayerColor) => void;
  onRemoteEmote?: (kind: HumanEmoteKind, from: PlayerColor) => void;
  /** Game-specific host-authoritative messages for the minigames. */
  onRelay?: (payload: Record<string, unknown>, from: PlayerColor) => void;
  /** Open a low-latency WebRTC DataChannel for high-rate relay frames. */
  dataRelay?: boolean;
  /** Keep controller-room names (e.g. "Wheel 1") out of the player name. */
  persistName?: boolean;
};

type HelloMessage =
  | { type: "create"; name: string }
  | { type: "join"; room: string; name: string; token?: string };

type Session = {
  room: string;
  color: PlayerColor;
  token: string;
  name: string;
};

const TOKEN_PREFIX = "sentio-mp-token:";
const NAME_KEY = "sentio-mp-name";
const EMOTION_THROTTLE_MS = 1200;
const HEARTBEAT_INTERVAL_MS = 4000;
const INITIAL_CONNECT_RETRY_DELAYS_MS = [1200, 2400, 4000] as const;

function describeServerHost(wsUrl: string): string {
  try {
    return new URL(wsUrl).host;
  } catch {
    return wsUrl;
  }
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
];

function tokenKey(room: string): string {
  return `${TOKEN_PREFIX}${room}`;
}

function readToken(room: string): string | null {
  try {
    return window.sessionStorage.getItem(tokenKey(room));
  } catch {
    return null;
  }
}

function storeToken(room: string, token: string): void {
  try {
    window.sessionStorage.setItem(tokenKey(room), token);
  } catch {
    // Private mode — reconnect will simply start a fresh seat.
  }
}

function storeName(name: string): void {
  try {
    window.localStorage.setItem(NAME_KEY, name);
  } catch {
    // Ignore storage failures.
  }
}

export function storedMultiplayerName(): string {
  try {
    const stored = window.localStorage.getItem(NAME_KEY) ?? "";
    // Older builds saved phone-wheel peers ("Wheel 1") as the player name.
    // Treat those as empty so a human is not pre-named after their controller.
    return /^Wheel \d+$/i.test(stored) ? "" : stored;
  } catch {
    return "";
  }
}

export function useMultiplayer(options: UseMultiplayerOptions) {
  const [phase, setPhase] = useState<MultiplayerPhase>("idle");
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [color, setColor] = useState<PlayerColor | null>(null);
  const [peerName, setPeerName] = useState<string | null>(null);
  const [peerConnected, setPeerConnected] = useState(false);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [peerEmotion, setPeerEmotion] = useState<{
    emotion: string;
    scores: Record<string, number> | null;
  } | null>(null);
  const [mediaState, setMediaState] = useState<string>("idle");
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fen, setFen] = useState<string | null>(null);

  const callbacksRef = useRef(options);
  useEffect(() => {
    callbacksRef.current = options;
    dataRelayRef.current = Boolean(options.dataRelay);
  }, [options]);

  const sessionRef = useRef<Session | null>(null);
  const fenRef = useRef<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const dataRelayRef = useRef(Boolean(options.dataRelay));
  const politeRef = useRef(false);
  const localStreamRef = useRef<MediaStream | null>(options.localStream);
  const peerConnectedRef = useRef(false);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const makingOfferRef = useRef(false);
  const ignoreOfferRef = useRef(false);
  const settingRemoteAnswerRef = useRef(false);
  const lastEmotionRef = useRef<{ at: number; emotion: string } | null>(null);
  const helloRef = useRef<HelloMessage | null>(null);
  const intentionalCloseRef = useRef(false);
  const fatalErrorRef = useRef(false);
  const reconnectAttemptsRef = useRef(0);
  const initialConnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const heartbeatTimerRef = useRef<number | null>(null);
  const pingSentAtRef = useRef<number | null>(null);

  const connectRef = useRef<(hello: HelloMessage) => void>(() => {});
  const handleMessageRef = useRef<(message: MultiplayerServerMessage) => void>(
    () => {},
  );
  const scheduleReconnectRef = useRef<() => void>(() => {});

  const send = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const attachDataChannel = useCallback((dc: RTCDataChannel) => {
    dcRef.current = dc;
    dc.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      try {
        const parsed = JSON.parse(event.data) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const from: PlayerColor =
            sessionRef.current?.color === "w" ? "b" : "w";
          callbacksRef.current.onRelay?.(
            parsed as Record<string, unknown>,
            from,
          );
        }
      } catch {
        // Ignore malformed datachannel payloads.
      }
    };
    dc.onclose = () => {
      if (dcRef.current === dc) dcRef.current = null;
    };
  }, []);

  const closePeer = useCallback(() => {
    const dc = dcRef.current;
    dcRef.current = null;
    if (dc) {
      dc.onopen = null;
      dc.onclose = null;
      dc.onmessage = null;
      try {
        dc.close();
      } catch {
        // Already closed.
      }
    }
    const pc = pcRef.current;
    pcRef.current = null;
    if (pc) {
      pc.onnegotiationneeded = null;
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.ondatachannel = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // Already closed.
      }
    }
    makingOfferRef.current = false;
    ignoreOfferRef.current = false;
    settingRemoteAnswerRef.current = false;
    pendingCandidatesRef.current = [];
    setRemoteStream(null);
    setMediaState("idle");
  }, []);

  const ensurePeer = useCallback(() => {
    if (pcRef.current) return pcRef.current;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pcRef.current = pc;

    pc.ondatachannel = (event) => {
      attachDataChannel(event.channel);
    };

    const stream = localStreamRef.current;
    if (stream) {
      for (const track of stream.getVideoTracks()) {
        try {
          pc.addTrack(track, stream);
        } catch {
          // Track already attached (renegotiation).
        }
      }
    }

    if (dataRelayRef.current && sessionRef.current?.color === "w") {
      try {
        const dc = pc.createDataChannel("relay", {
          // Race frames carry their own sequence/timestamp, so unordered is
          // safe and avoids head-of-line stalls when a packet is dropped.
          ordered: false,
          maxRetransmits: 0,
        });
        attachDataChannel(dc);
      } catch {
        // Fallback to WebSocket relay if DataChannel creation fails.
      }
    }

    pc.onnegotiationneeded = async () => {
      try {
        makingOfferRef.current = true;
        await pc.setLocalDescription();
        send({
          type: "signal",
          payload: { kind: "offer", sdp: pc.localDescription },
        });
      } catch {
        // A pending answer or closed connection can reject this; the next
        // negotiation event retries with the fresh state.
      } finally {
        makingOfferRef.current = false;
      }
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate) return;
      send({
        type: "signal",
        payload: {
          kind: "ice",
          candidate: event.candidate.toJSON
            ? event.candidate.toJSON()
            : event.candidate,
        },
      });
    };

    pc.ontrack = (event) => {
      const incoming = event.streams[0];
      setRemoteStream(incoming ?? new MediaStream([event.track]));
    };

    pc.onconnectionstatechange = () => {
      setMediaState(pc.connectionState);
      if (pc.connectionState === "failed") {
        // Keep the room alive: moves still work even without face video.
        setRemoteStream(null);
      }
    };

    return pc;
  }, [attachDataChannel, send]);

  const handleSignal = useCallback(
    async (payload: SignalPayload) => {
      const pc = ensurePeer();
      if (payload.kind === "ice") {
        if (pc.remoteDescription) {
          try {
            await pc.addIceCandidate(payload.candidate);
          } catch {
            // Stale candidates after a renegotiation are safe to ignore.
          }
        } else {
          pendingCandidatesRef.current.push(payload.candidate);
        }
        return;
      }

      const readyForOffer =
        !makingOfferRef.current &&
        (pc.signalingState === "stable" || settingRemoteAnswerRef.current);
      const offerCollision = payload.kind === "offer" && !readyForOffer;
      // The guest is polite so one glare cannot deadlock both sides.
      ignoreOfferRef.current = !politeRef.current && offerCollision;
      if (ignoreOfferRef.current) return;

      settingRemoteAnswerRef.current = payload.kind === "answer";
      try {
        await pc.setRemoteDescription(payload.sdp);
      } catch {
        if (!ignoreOfferRef.current) {
          setError("The camera handshake failed. Try leaving and rejoining.");
        }
        return;
      } finally {
        settingRemoteAnswerRef.current = false;
      }

      if (payload.kind === "offer") {
        await pc.setLocalDescription();
        send({
          type: "signal",
          payload: { kind: "answer", sdp: pc.localDescription },
        });
      }

      for (const candidate of pendingCandidatesRef.current) {
        try {
          await pc.addIceCandidate(candidate);
        } catch {
          // Ignore candidates that arrived too late.
        }
      }
      pendingCandidatesRef.current = [];
    },
    [ensurePeer, send],
  );

  const handleServerMessage = useCallback(
    (message: MultiplayerServerMessage) => {
      switch (message.type) {
        case "created":
        case "joined": {
          const hello = helloRef.current;
          const name =
            hello && "name" in hello && hello.name ? hello.name : "Player";
          const session: Session = {
            room: message.room,
            color: message.color,
            token: message.token,
            name,
          };
          sessionRef.current = session;
          storeToken(message.room, message.token);
          politeRef.current = message.color === "b";
          reconnectAttemptsRef.current = 0;
          fenRef.current = message.fen;
          setRoomCode(message.room);
          setColor(message.color);
          setFen(message.fen);
          setError(null);
          setPeerName(message.peer?.name ?? null);
          const connected = Boolean(message.peer?.connected);
          peerConnectedRef.current = connected;
          setPeerConnected(connected);
          setPhase(connected ? "ready" : "waiting");
          if (connected) {
            ensurePeer();
            callbacksRef.current.onReady?.(message.fen);
          }
          break;
        }
        case "peer-joined": {
          peerConnectedRef.current = true;
          setPeerConnected(true);
          setPeerName(message.name);
          setPhase("ready");
          ensurePeer();
          if (fenRef.current) {
            callbacksRef.current.onReady?.(fenRef.current);
          }
          break;
        }
        case "peer-left": {
          peerConnectedRef.current = false;
          setPeerConnected(false);
          setPhase("waiting");
          setPeerEmotion(null);
          closePeer();
          break;
        }
        case "move":
          fenRef.current = message.fen;
          callbacksRef.current.onRemoteMove?.(message);
          break;
        case "sync":
          fenRef.current = message.fen;
          callbacksRef.current.onSync?.(message.fen, message.message);
          break;
        case "reset":
          fenRef.current = message.fen;
          setFen(message.fen);
          callbacksRef.current.onReset?.(message.fen);
          break;
        case "resign":
          callbacksRef.current.onResign?.(message.by);
          break;
        case "signal":
          void handleSignal(message.payload);
          break;
        case "emotion":
          setPeerEmotion({
            emotion: message.emotion,
            scores: message.scores,
          });
          break;
        case "emote":
          callbacksRef.current.onRemoteEmote?.(message.kind, message.from);
          break;
        case "relay":
          callbacksRef.current.onRelay?.(message.payload, message.from);
          break;
        case "room-closed":
          fatalErrorRef.current = true;
          setError(message.message ?? "The room closed.");
          setPhase("error");
          peerConnectedRef.current = false;
          setPeerConnected(false);
          closePeer();
          break;
        case "error":
          fatalErrorRef.current = true;
          setError(message.message);
          setPhase("error");
          break;
        case "pong": {
          if (pingSentAtRef.current !== null) {
            const rtt = Math.max(1, Math.round(performance.now() - pingSentAtRef.current));
            pingSentAtRef.current = null;
            setPingMs((prev) => (prev === null ? rtt : Math.round(prev * 0.65 + rtt * 0.35)));
          }
          break;
        }
      }
    },
    [closePeer, ensurePeer, handleSignal],
  );

  useEffect(() => {
    handleMessageRef.current = handleServerMessage;
  }, [handleServerMessage]);

  const scheduleReconnect = useCallback(() => {
    if (reconnectTimerRef.current !== null) return;
    const session = sessionRef.current;
    if (!session) return;
    if (reconnectAttemptsRef.current >= 6) {
      setPhase("error");
      setError("Lost connection to the room. Create or join a new room.");
      return;
    }
    const attempt = reconnectAttemptsRef.current;
    reconnectAttemptsRef.current += 1;
    setPhase("reconnecting");
    const delay = Math.min(8000, 700 * 2 ** attempt);
    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = null;
      const current = sessionRef.current;
      if (!current) return;
      connectRef.current({
        type: "join",
        room: current.room,
        name: current.name,
        token: current.token,
      });
    }, delay);
  }, []);

  useEffect(() => {
    scheduleReconnectRef.current = scheduleReconnect;
  }, [scheduleReconnect]);

  const clearHeartbeat = useCallback(() => {
    if (heartbeatTimerRef.current !== null) {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
  }, []);

  const connect = useCallback(
    (hello: HelloMessage) => {
      intentionalCloseRef.current = false;
      fatalErrorRef.current = false;
      clearHeartbeat();
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      const previous = wsRef.current;
      wsRef.current = null;
      if (previous) {
        try {
          previous.close(1000, "switch");
        } catch {
          // Already closing.
        }
      }
      closePeer();
      peerConnectedRef.current = false;
      setPeerConnected(false);
      setPeerName(null);
      setPeerEmotion(null);
      pendingCandidatesRef.current = [];
      fenRef.current = null;
      helloRef.current = hello;

      let ws: WebSocket;
      const url = resolveMultiplayerWsUrl(
        window.location,
        process.env.NEXT_PUBLIC_MULTIPLAYER_WS_URL,
      );
      const hostLabel = describeServerHost(url);
      try {
        ws = new WebSocket(url);
      } catch {
        setPhase("error");
        setError(
          `Could not reach the multiplayer server (${hostLabel}). Check that the backend is online.`,
        );
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        initialConnectAttemptsRef.current = 0;
        ws.send(JSON.stringify(hello));
        const sendPing = () => {
          if (wsRef.current === ws && ws.readyState === 1) {
            try {
              pingSentAtRef.current = performance.now();
              ws.send(JSON.stringify({ type: "ping" }));
            } catch {
              // Ignore transient send errors; onclose handles recovery.
            }
          }
        };
        sendPing();
        clearHeartbeat();
        heartbeatTimerRef.current = window.setInterval(sendPing, HEARTBEAT_INTERVAL_MS);
      };
      ws.onmessage = (event) => {
        const raw = typeof event.data === "string" ? event.data : "";
        const message = parseServerMessage(raw);
        if (message) handleMessageRef.current(message);
      };
      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        wsRef.current = null;
        clearHeartbeat();
        if (intentionalCloseRef.current || fatalErrorRef.current) return;
        if (sessionRef.current) {
          scheduleReconnectRef.current();
          return;
        }
        const retryIndex = initialConnectAttemptsRef.current;
        if (retryIndex < INITIAL_CONNECT_RETRY_DELAYS_MS.length) {
          initialConnectAttemptsRef.current += 1;
          setPhase("connecting");
          const healthUrl = multiplayerHealthUrlFromWsUrl(url);
          if (healthUrl && typeof fetch === "function") {
            void fetch(healthUrl, { mode: "no-cors", cache: "no-store" }).catch(
              () => {
                // Best-effort wake ping for sleeping containers (e.g. Railway).
              },
            );
          }
          const delay = INITIAL_CONNECT_RETRY_DELAYS_MS[retryIndex];
          reconnectTimerRef.current = window.setTimeout(() => {
            reconnectTimerRef.current = null;
            if (intentionalCloseRef.current || fatalErrorRef.current) return;
            const pendingHello = helloRef.current;
            if (pendingHello) connectRef.current(pendingHello);
          }, delay);
          return;
        }
        setPhase("error");
        setError(
          `Could not reach the multiplayer server (${hostLabel}). The backend may be waking up, offline, or misconfigured.`,
        );
      };
      ws.onerror = () => {
        // The close handler owns the retry/error path.
      };
    },
    [clearHeartbeat, closePeer],
  );

  useEffect(() => {
    connectRef.current = connect;
  }, [connect]);

  // Keep the WebRTC sender in sync when the arena stream arrives late or is
  // replaced after a 3D remount.
  useEffect(() => {
    localStreamRef.current = options.localStream;
    const pc = pcRef.current;
    if (!pc) return;
    const stream = options.localStream;
    if (!stream) return;
    const incoming = new Set(stream.getVideoTracks());
    for (const sender of pc.getSenders()) {
      if (sender.track && !incoming.has(sender.track)) {
        try {
          pc.removeTrack(sender);
        } catch {
          // Sender already detached.
        }
      }
    }
    for (const track of incoming) {
      if (!pc.getSenders().some((sender) => sender.track === track)) {
        try {
          pc.addTrack(track, stream);
        } catch {
          // Ignore duplicate addTrack during renegotiation.
        }
      }
    }
  }, [options.localStream]);

  const createRoom = useCallback(
    (name: string) => {
      const trimmed = name.trim() || "Player";
      if (callbacksRef.current.persistName !== false) storeName(trimmed);
      setError(null);
      setPhase("connecting");
      sessionRef.current = null;
      initialConnectAttemptsRef.current = 0;
      connectRef.current({ type: "create", name: trimmed });
    },
    [],
  );

  const joinRoom = useCallback((code: string, name: string) => {
    const room = normalizeRoomCode(code);
    if (!isValidRoomCode(room)) {
      setPhase("error");
      setError("Enter the six-character room code from your friend.");
      return;
    }
    const trimmed = name.trim() || "Player";
    if (callbacksRef.current.persistName !== false) storeName(trimmed);
    setError(null);
    setPhase("connecting");
    sessionRef.current = null;
    initialConnectAttemptsRef.current = 0;
    const token = readToken(room) ?? undefined;
    connectRef.current({ type: "join", room, name: trimmed, token });
  }, []);

  const leaveRoom = useCallback(() => {
    intentionalCloseRef.current = true;
    clearHeartbeat();
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    const session = sessionRef.current;
    if (session) {
      try {
        window.sessionStorage.removeItem(tokenKey(session.room));
      } catch {
        // Ignore storage failures.
      }
    }
    sessionRef.current = null;
    helloRef.current = null;
    fenRef.current = null;
    reconnectAttemptsRef.current = 0;
    initialConnectAttemptsRef.current = 0;
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      try {
        ws.close(1000, "leave");
      } catch {
        // Already closed.
      }
    }
    closePeer();
    peerConnectedRef.current = false;
    lastEmotionRef.current = null;
    setPhase("idle");
    setRoomCode(null);
    setColor(null);
    setPeerName(null);
    setPeerConnected(false);
    setPeerEmotion(null);
    pingSentAtRef.current = null;
    setPingMs(null);
    setError(null);
    setFen(null);
    setMediaState("idle");
  }, [clearHeartbeat, closePeer]);

  const sendMove = useCallback(
    (uci: string) => {
      send({ type: "move", uci });
    },
    [send],
  );

  const sendEmotion = useCallback(
    (emotion: string, scores: Record<string, number> | null) => {
      if (!peerConnectedRef.current) return;
      const previous = lastEmotionRef.current;
      const now = Date.now();
      if (
        previous &&
        previous.emotion === emotion &&
        now - previous.at < EMOTION_THROTTLE_MS
      ) {
        return;
      }
      lastEmotionRef.current = { at: now, emotion };
      send({
        type: "emotion",
        emotion,
        scores: scores
          ? Object.fromEntries(
              Object.entries(scores).map(([key, value]) => [
                key,
                Math.round(value * 1000) / 1000,
              ]),
            )
          : null,
      });
    },
    [send],
  );

  const sendEmote = useCallback(
    (kind: string) => {
      if (!isHumanEmoteKind(kind)) return;
      send({ type: "emote", kind });
    },
    [send],
  );

  const sendRelay = useCallback(
    (payload: Record<string, unknown>) => {
      const dc = dcRef.current;
      const isStreamFrame =
        payload.t === "race-input" || payload.t === "race-snapshot";
      // High-rate race frames are replaceable: if the transport is backed up,
      // drop the old frame instead of adding latency to the next one.
      const OVERLOAD_BYTES = 6_000;
      if (isStreamFrame && dc && dc.readyState === "open") {
        if (dc.bufferedAmount > OVERLOAD_BYTES) return;
        try {
          dc.send(JSON.stringify(payload));
          return;
        } catch {
          // Fall through to WebSocket relay.
        }
      }
      const ws = wsRef.current;
      if (
        isStreamFrame &&
        ws &&
        ws.readyState === 1 &&
        ws.bufferedAmount > OVERLOAD_BYTES * 2
      ) {
        return;
      }
      send({ type: "relay", payload });
    },
    [send],
  );

  const resetRoom = useCallback(() => {
    send({ type: "reset" });
  }, [send]);

  const resign = useCallback(() => {
    send({ type: "resign" });
  }, [send]);

  useEffect(() => {
    return () => {
      intentionalCloseRef.current = true;
      clearHeartbeat();
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) {
        try {
          ws.close(1000, "unmount");
        } catch {
          // Already closed.
        }
      }
      const dc = dcRef.current;
      dcRef.current = null;
      if (dc) {
        try {
          dc.close();
        } catch {
          // Already closed.
        }
      }
      const pc = pcRef.current;
      pcRef.current = null;
      if (pc) {
        try {
          pc.close();
        } catch {
          // Already closed.
        }
      }
    };
  }, [clearHeartbeat]);

  return {
    phase,
    roomCode,
    color,
    peerName,
    peerConnected,
    remoteStream,
    peerEmotion,
    mediaState,
    pingMs,
    error,
    fen,
    createRoom,
    joinRoom,
    leaveRoom,
    sendMove,
    sendEmotion,
    sendEmote,
    sendRelay,
    resetRoom,
    resign,
  } as const;
}

export type UseMultiplayerResult = ReturnType<typeof useMultiplayer>;
