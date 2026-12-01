"""Unit tests for the multiplayer room rules.

Run from the backend directory::

    python -m unittest test_multiplayer

The WebSocket transport itself is exercised separately (it needs a live
server), but everything that decides seat assignment and legal moves lives in
pure functions and is covered here.
"""

from __future__ import annotations

import unittest

import chess

from multiplayer import (
    EMOTE_KINDS,
    ROOM_CODE_ALPHABET,
    ROOM_CODE_LENGTH,
    RoomError,
    RoomManager,
    apply_move,
    clean_name,
    generate_room_code,
    normalize_room_code,
)


class RoomCodeTests(unittest.TestCase):
    def test_codes_use_the_unambiguous_alphabet(self) -> None:
        for _ in range(50):
            code = generate_room_code()
            self.assertEqual(len(code), ROOM_CODE_LENGTH)
            self.assertTrue(set(code) <= set(ROOM_CODE_ALPHABET))
        for char in "IO01":
            self.assertNotIn(char, ROOM_CODE_ALPHABET)

    def test_normalizes_typed_codes(self) -> None:
        self.assertEqual(normalize_room_code(" ab-cd 23 "), "ABCD23")
        self.assertEqual(normalize_room_code("éé"), "")

    def test_clean_name(self) -> None:
        self.assertEqual(clean_name("  Ada   Lovelace "), "Ada Lovelace")
        self.assertEqual(clean_name(""), "Player")
        self.assertEqual(clean_name(None), "Player")
        self.assertEqual(len(clean_name("x" * 100)), 24)


class EmoteTests(unittest.TestCase):
    def test_emote_catalogue_matches_the_client(self) -> None:
        # Mirrors lib/humanEmotes.ts; update both if a new emote is added.
        self.assertEqual(
            EMOTE_KINDS,
            {"wave", "thumbsUp", "bow", "shrug", "flex", "salute"},
        )


class MoveRuleTests(unittest.TestCase):
    def test_white_can_open(self) -> None:
        board = chess.Board()
        san, fen = apply_move(board, "w", "e2e4")
        self.assertEqual(san, "e4")
        self.assertIn(" b ", f" {fen} ")
        self.assertEqual(board.turn, chess.BLACK)

    def test_black_cannot_move_out_of_turn(self) -> None:
        board = chess.Board()
        with self.assertRaises(RoomError):
            apply_move(board, "b", "e7e5")

    def test_illegal_and_malformed_moves_are_rejected(self) -> None:
        board = chess.Board()
        with self.assertRaises(RoomError):
            apply_move(board, "w", "e2e5")
        with self.assertRaises(RoomError):
            apply_move(board, "w", "zzzz")
        with self.assertRaises(RoomError):
            apply_move(board, "w", "e2")

    def test_alternating_moves_keep_the_board_in_sync(self) -> None:
        board = chess.Board()
        apply_move(board, "w", "e2e4")
        san, _ = apply_move(board, "b", "e7e5")
        self.assertEqual(san, "e5")
        san, _ = apply_move(board, "w", "g1f3")
        self.assertEqual(san, "Nf3")

    def test_no_moves_after_game_over(self) -> None:
        # Fool's mate: White is checkmated after 1.f3 e5 2.g4 Qh4#.
        board = chess.Board()
        apply_move(board, "w", "f2f3")
        apply_move(board, "b", "e7e5")
        apply_move(board, "w", "g2g4")
        apply_move(board, "b", "d8h4")
        self.assertTrue(board.is_game_over())
        with self.assertRaises(RoomError):
            apply_move(board, "w", "a2a3")


class RoomManagerTests(unittest.TestCase):
    def test_create_and_join_assign_sides(self) -> None:
        manager = RoomManager()
        room, host = manager.create("Ada")
        self.assertEqual(host.color, "w")
        self.assertIs(manager.get(room.code.lower()), room)
        guest = manager.add_guest(room, "Grace")
        self.assertEqual(guest.color, "b")
        self.assertEqual(room.connected_count, 0)
        self.assertEqual(room.public_peer("w")["name"], "Grace")
        with self.assertRaises(RoomError):
            manager.add_guest(room, "Third")

    def test_tokens_reclaim_the_same_seat(self) -> None:
        manager = RoomManager()
        room, host = manager.create("Ada")
        self.assertIs(room.player_for_token(host.token), host)
        self.assertIsNone(room.player_for_token("not-a-token"))

    def test_removing_a_room_removes_it_from_lookup(self) -> None:
        manager = RoomManager()
        room, _ = manager.create("Ada")
        manager.remove(room)
        self.assertIsNone(manager.get(room.code))


if __name__ == "__main__":
    unittest.main()
