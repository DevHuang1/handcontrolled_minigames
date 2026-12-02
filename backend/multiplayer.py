"""Multiplayer rooms for the 3D hand arena.

Two browsers meet in a six-character room. The first connection creates the
room and plays White; the second joins as Black. Moves are validated here with
python-chess so both clients stay on the same position even if one of them
tries an illegal move, and WebRTC signalling is relayed through the same
socket so the players can share their camera feeds peer-to-peer.

The room registry lives in memory, so this service must run as a single
uvicorn worker (the Dockerfile does) and rooms disappear when the process
restarts. That is deliberate: rooms are casual games, not accounts.
"""

from __future__ import annotations

import asyncio
import json
import secrets
import time
from dataclasses import dataclass, field
from typing import Any

import chess
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

router = APIRouter()

# Excludes I, O, 0 and 1 so codes survive being read aloud or typed by hand.
ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
ROOM_CODE_LENGTH = 6
MAX_ROOMS = 500
MAX_NAME_LENGTH = 24
RECONNECT_GRACE_SECONDS = 120
MAX_SIGNAL_BYTES = 64 * 1024

SIGNAL_KINDS = {"offer", "answer", "ice"}
# Keep in sync with lib/humanEmotes.ts. Emotes are cosmetic, so unknown kinds
# are silently dropped rather than treated as protocol errors.
EMOTE_KINDS = {"wave", "thumbsUp", "bow", "shrug", "flex", "salute"}


class RoomError(Exception):
    """A recoverable protocol error that is reported to the client."""


@dataclass
class Player:
    color: str
    token: str
    name: str
    ws: WebSocket | None = None
    connected_at: float = field(default_factory=time.time)


@dataclass
class Room:
    code: str
    board: chess.Board = field(default_factory=chess.Board)
    players: dict[str, Player] = field(default_factory=dict)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    cleanup_task: asyncio.Task[None] | None = None
    created_at: float = field(default_factory=time.time)
    resigned_by: str | None = None

    @property
    def host(self) -> Player | None:
        return self.players.get("w")

    @property
    def guest(self) -> Player | None:
        return self.players.get("b")

    @property
    def connected_count(self) -> int:
        return sum(1 for player in self.players.values() if player.ws is not None)

    def peer_of(self, color: str) -> Player | None:
        return self.players.get("b" if color == "w" else "w")

    def player_for_token(self, token: str) -> Player | None:
        for player in self.players.values():
            if secrets.compare_digest(player.token, token):
                return player
        return None

    def public_peer(self, color: str) -> dict[str, Any] | None:
        peer = self.peer_of(color)
        if peer is None:
            return None
        return {
            "name": peer.name,
            "color": peer.color,
            "connected": peer.ws is not None,
        }


class RoomManager:
    def __init__(self) -> None:
        self.rooms: dict[str, Room] = {}

    def create(self, name: str) -> tuple[Room, Player]:
        if len(self.rooms) >= MAX_ROOMS:
            raise RoomError("The server is full — try again in a minute.")
        for _ in range(20):
            code = generate_room_code()
            if code not in self.rooms:
                break
        else:  # pragma: no cover - 32^6 codes, practically unreachable
            raise RoomError("Could not allocate a room code.")
        player = Player(color="w", token=new_token(), name=clean_name(name))
        room = Room(code=code, players={"w": player})
        self.rooms[code] = room
        return room, player

    def get(self, code: str) -> Room | None:
        return self.rooms.get(normalize_room_code(code))

    def add_guest(self, room: Room, name: str) -> Player:
        guest = room.guest
        if guest is not None:
            if guest.ws is not None:
                raise RoomError("That room is already full.")
            raise RoomError(
                "That room is waiting for its other player to reconnect. "
                "Ask them to reopen their tab, or create a new room."
            )
        player = Player(color="b", token=new_token(), name=clean_name(name))
        room.players["b"] = player
        return player

    def remove(self, room: Room) -> None:
        self.rooms.pop(room.code, None)
        if room.cleanup_task is not None:
            room.cleanup_task.cancel()
            room.cleanup_task = None


manager = RoomManager()


def generate_room_code() -> str:
    return "".join(
        secrets.choice(ROOM_CODE_ALPHABET) for _ in range(ROOM_CODE_LENGTH)
    )


def new_token() -> str:
    return secrets.token_urlsafe(18)


def normalize_room_code(code: str) -> str:
    # ASCII only: ``str.isalnum`` also accepts accented letters, which would
    # make a code impossible to match from the browser's A-Z0-9 input.
    allowed = set("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")
    return "".join(ch for ch in code.upper() if ch in allowed)


def clean_name(name: Any) -> str:
    if not isinstance(name, str):
        return "Player"
    cleaned = " ".join(name.split())[:MAX_NAME_LENGTH].strip()
    return cleaned or "Player"


def apply_move(board: chess.Board, color: str, uci: str) -> tuple[str, str]:
    """Apply a UCI move for ``color`` and return ``(san, fen)``.

    Raises ``RoomError`` with a human-readable reason when the move is not
    legal from the authoritative position.
    """
    if board.is_game_over():
        raise RoomError("The game is already over.")
    if board.turn != (color == "w"):
        raise RoomError("It is not your turn.")
    if not isinstance(uci, str) or len(uci) < 4 or len(uci) > 5:
        raise RoomError("Malformed move.")
    try:
        move = chess.Move.from_uci(uci)
    except ValueError as exc:
        raise RoomError("Malformed move.") from exc
    if move not in board.legal_moves:
        raise RoomError("That move is not legal in the current position.")
    san = board.san(move)
    board.push(move)
    return san, board.fen()


async def send_json(ws: WebSocket | None, payload: dict[str, Any]) -> bool:
    """Send a payload, returning False if the socket has gone away."""
    if ws is None:
        return False
    try:
        await ws.send_json(payload)
        return True
    except (RuntimeError, WebSocketDisconnect):
        return False


async def broadcast(room: Room, payload: dict[str, Any]) -> None:
    for player in list(room.players.values()):
        if player.ws is not None:
            if not await send_json(player.ws, payload):
                player.ws = None


async def send_to_peer(room: Room, color: str, payload: dict[str, Any]) -> None:
    peer = room.peer_of(color)
    if peer is not None and peer.ws is not None:
        if not await send_json(peer.ws, payload):
            peer.ws = None


def _schedule_cleanup(room: Room) -> None:
    """Give a disconnected player two minutes to come back, then close."""
    if room.cleanup_task is not None:
        room.cleanup_task.cancel()

    async def expire() -> None:
        try:
            await asyncio.sleep(RECONNECT_GRACE_SECONDS)
        except asyncio.CancelledError:
            return
        async with room.lock:
            still_away = any(
                player.ws is None for player in room.players.values()
            )
            if not still_away:
                room.cleanup_task = None
                return
            manager.remove(room)
        await broadcast(
            room,
            {
                "type": "room-closed",
                "message": "The room closed because a player left.",
            },
        )

    room.cleanup_task = asyncio.create_task(expire())


async def _detach(room: Room, player: Player, ws: WebSocket) -> None:
    async with room.lock:
        # A reconnect may already have replaced this socket; never detach the
        # newer connection because an old handler is shutting down.
        if player.ws is not ws:
            return
        player.ws = None
    await send_to_peer(
        room,
        player.color,
        {"type": "peer-left", "color": player.color},
    )
    _schedule_cleanup(room)


async def _handle_message(
    room: Room, player: Player, message: dict[str, Any]
) -> None:
    kind = message.get("type")

    if kind == "move":
        async with room.lock:
            try:
                if room.resigned_by is not None:
                    raise RoomError("The game is over.")
                san, fen = apply_move(room.board, player.color, message.get("uci"))
            except RoomError as exc:
                await send_json(
                    player.ws,
                    {
                        "type": "sync",
                        "fen": room.board.fen(),
                        "message": str(exc),
                    },
                )
                return
        await broadcast(
            room,
            {
                "type": "move",
                "uci": message.get("uci"),
                "san": san,
                "fen": fen,
                "by": player.color,
            },
        )
        return

    if kind == "reset":
        async with room.lock:
            room.board.reset()
            room.resigned_by = None
            fen = room.board.fen()
        await broadcast(room, {"type": "reset", "fen": fen})
        return

    if kind == "resign":
        async with room.lock:
            if room.resigned_by is not None or room.board.is_game_over():
                return
            room.resigned_by = player.color
        await broadcast(room, {"type": "resign", "by": player.color})
        return

    if kind == "signal":
        payload = message.get("payload")
        if not isinstance(payload, dict):
            return
        try:
            encoded = json.dumps(payload)
        except (TypeError, ValueError):
            return
        if len(encoded) > MAX_SIGNAL_BYTES:
            return
        if payload.get("kind") not in SIGNAL_KINDS:
            return
        await send_to_peer(
            room,
            player.color,
            {"type": "signal", "from": player.color, "payload": payload},
        )
        return

    if kind == "emotion":
        emotion = message.get("emotion")
        scores = message.get("scores")
        if not isinstance(emotion, str):
            return
        await send_to_peer(
            room,
            player.color,
            {
                "type": "emotion",
                "from": player.color,
                "emotion": emotion[:24],
                "scores": scores if isinstance(scores, dict) else None,
            },
        )
        return

    if kind == "relay":
        payload = message.get("payload")
        if not isinstance(payload, dict):
            return
        try:
            encoded = json.dumps(payload)
        except (TypeError, ValueError):
            return
        if len(encoded) > MAX_SIGNAL_BYTES:
            return
        await send_to_peer(
            room,
            player.color,
            {"type": "relay", "from": player.color, "payload": payload},
        )
        return

    if kind == "emote":
        emote = message.get("kind")
        if isinstance(emote, str) and emote in EMOTE_KINDS:
            await send_to_peer(
                room,
                player.color,
                {"type": "emote", "from": player.color, "kind": emote},
            )
        return

    if kind == "ping":
        await send_json(player.ws, {"type": "pong"})
        return


@router.websocket("/ws/multiplayer")
async def multiplayer_socket(ws: WebSocket) -> None:
    await ws.accept()
    room: Room | None = None
    player: Player | None = None
    try:
        try:
            hello = await asyncio.wait_for(ws.receive_json(), timeout=20)
        except (asyncio.TimeoutError, json.JSONDecodeError):
            await send_json(ws, {"type": "error", "message": "Join timed out."})
            await ws.close(code=4400)
            return

        if not isinstance(hello, dict):
            await send_json(ws, {"type": "error", "message": "Malformed hello."})
            await ws.close(code=4400)
            return

        action = hello.get("type")
        name = hello.get("name")

        try:
            if action == "create":
                room, player = manager.create(name)
                reply = {"type": "created", "room": room.code}
            elif action == "join":
                code = normalize_room_code(str(hello.get("room", "")))
                room = manager.get(code)
                if room is None:
                    raise RoomError("Room not found. Check the code and try again.")
                token = hello.get("token")
                existing = room.player_for_token(token) if token else None
                if existing is not None:
                    # Reconnect: a valid token always reclaims its own seat and
                    # replaces any stale socket the handler may still hold.
                    player = existing
                else:
                    player = manager.add_guest(room, name)
                reply = {"type": "joined", "room": room.code}
            else:
                raise RoomError("Unsupported hello.")
        except RoomError as exc:
            await send_json(ws, {"type": "error", "message": str(exc)})
            await ws.close(code=4400)
            return

        assert room is not None and player is not None

        async with room.lock:
            if player.ws is not None and player.ws is not ws:
                # Reconnect: the previous socket is abandoned without a detach
                # notification so the peer keeps its seat warm.
                try:
                    await player.ws.close(code=4401)
                except RuntimeError:
                    pass
            player.ws = ws
            if room.cleanup_task is not None:
                room.cleanup_task.cancel()
                room.cleanup_task = None
            peer = room.peer_of(player.color)
            if peer is not None and peer.ws is not None:
                # The other side is already here: this is a reconnect.
                reply["peer"] = room.public_peer(player.color)
                reply["fen"] = room.board.fen()
                reply["color"] = player.color
                reply["token"] = player.token
            else:
                reply["peer"] = None
                reply["fen"] = room.board.fen()
                reply["color"] = player.color
                reply["token"] = player.token

        await send_json(ws, reply)

        if room.public_peer(player.color) is not None:
            await send_to_peer(
                room,
                player.color,
                {
                    "type": "peer-joined",
                    "name": player.name,
                    "color": player.color,
                    "connected": True,
                },
            )

        while True:
            message = await ws.receive_json()
            if isinstance(message, dict):
                await _handle_message(room, player, message)
    except WebSocketDisconnect:
        pass
    except (json.JSONDecodeError, KeyError, TypeError):
        await send_json(ws, {"type": "error", "message": "Malformed message."})
    finally:
        if room is not None and player is not None:
            await _detach(room, player, ws)
        else:
            try:
                await ws.close()
            except RuntimeError:
                pass
