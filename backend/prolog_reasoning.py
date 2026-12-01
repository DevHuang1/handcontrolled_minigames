"""Board-to-Prolog fact generation and move helpers for the Logician panel.
"""

from __future__ import annotations

PIECE_TYPE_NAMES = {
    1: "pawn",
    2: "knight",
    3: "bishop",
    4: "rook",
    5: "queen",
    6: "king",
}

PIECE_VALUES = {
    1: 100,
    2: 320,
    3: 330,
    4: 500,
    5: 900,
    6: 0,
}

PROLOG_DYNAMIC_PREDICATES = (
    ("piece", 3),
    ("turn", 1),
    ("move_number", 1),
    ("castled", 1),
    ("in_check", 1),
    ("attacked_by", 2),
    ("defended_by", 2),
    ("king_zone", 2),
    ("mobility", 2),
    ("pinned", 2),
    ("passed_pawn", 2),
    ("isolated_pawn", 2),
    ("doubled_pawn", 2),
    ("legal_move", 2),
    ("move_piece", 3),
    ("move_capture", 3),
    ("move_check", 2),
    ("move_castle", 2),
    ("move_promotion", 3),
    ("move_safe", 2),
    ("move_hangs", 2),
    ("move_develops", 2),
    ("move_center", 2),
    ("move_escapes_attack", 2),
    ("move_escapes_check", 2),
    ("move_defends", 2),
    ("move_fork", 2),
    ("move_winning_capture", 3),
)

CENTER_SQUARES = {"d4", "d5", "e4", "e5"}
HOME_MINOR_SQUARES = {"b1", "c1", "f1", "g1", "b8", "c8", "f8", "g8"}
FACTOR_ORDER = ("material", "center", "development", "king_safety", "mobility", "pawns")
THREAT_SEVERITY_ORDER = {"danger": 0, "warning": 1, "opportunity": 2, "info": 3}


def suggested_move(chess_module, board, from_square: str, to_square: str):
    if from_square in ("", "none") or to_square in ("", "none"):
        return None
    move = _legal_move_for(chess_module, board, from_square, to_square)
    if move is None:
        return None
    try:
        san = board.san(move)
    except ValueError:
        san = move.uci()
    return {"uci": move.uci(), "san": san}


def _color_name(chess_module, color: bool) -> str:
    return "white" if color == chess_module.WHITE else "black"


def _is_passed_pawn(chess_module, board, color: bool, square: int) -> bool:
    """True when no enemy pawn is ahead on this or an adjacent file."""
    file_index = chess_module.square_file(square)
    rank_index = chess_module.square_rank(square)
    direction = 1 if color == chess_module.WHITE else -1
    enemy = not color
    rank = rank_index + direction
    while 0 <= rank <= 7:
        for file_offset in (-1, 0, 1):
            target_file = file_index + file_offset
            if not 0 <= target_file <= 7:
                continue
            occupant = board.piece_at(chess_module.square(target_file, rank))
            if (
                occupant is not None
                and occupant.color == enemy
                and occupant.piece_type == chess_module.PAWN
            ):
                return False
        rank += direction
    return True


def _pawn_file_counts(chess_module, board, color: bool) -> dict[int, int]:
    counts: dict[int, int] = {}
    for square in board.pieces(chess_module.PAWN, color):
        file_index = chess_module.square_file(square)
        counts[file_index] = counts.get(file_index, 0) + 1
    return counts


def _is_isolated_pawn(
    chess_module, counts: dict[int, int], square: int
) -> bool:
    file_index = chess_module.square_file(square)
    return counts.get(file_index - 1, 0) == 0 and counts.get(file_index + 1, 0) == 0


def _hanging_squares(chess_module, board, color: bool) -> set[int]:
    """Own non-king pieces that are attacked and have no defender."""
    result: set[int] = set()
    opponent = not color
    for square, piece in board.piece_map().items():
        if piece.color != color or piece.piece_type == chess_module.KING:
            continue
        if board.attackers(opponent, square) and not board.attackers(color, square):
            result.add(square)
    return result


def _legal_move_for(
    chess_module, board, from_square: str, to_square: str
):
    """Find the legal move matching Prolog's From/To pair (queen promotion first)."""
    matches = [
        move
        for move in board.legal_moves
        if chess_module.square_name(move.from_square) == from_square
        and chess_module.square_name(move.to_square) == to_square
    ]
    if not matches:
        return None
    for move in matches:
        if move.promotion == chess_module.QUEEN:
            return move
    return matches[0]


def build_prolog_facts(chess_module, board) -> tuple[list[str], int]:
    """Convert a python-chess board into a grounded Prolog fact set."""
    facts: list[str] = []
    side = _color_name(chess_module, board.turn)
    opponent_side = _color_name(chess_module, not board.turn)
    opponent = not board.turn
    us = board.turn

    for square, piece in board.piece_map().items():
        facts.append(
            f"piece({chess_module.square_name(square)}, "
            f"{_color_name(chess_module, piece.color)}, "
            f"{PIECE_TYPE_NAMES[piece.piece_type]})"
        )

    facts.append(f"turn({side})")
    facts.append(f"move_number({board.fullmove_number})")

    for color in (chess_module.WHITE, chess_module.BLACK):
        king_square = board.king(color)
        if king_square is None:
            continue
        if chess_module.square_name(king_square) in ("c1", "g1", "c8", "g8"):
            facts.append(f"castled({_color_name(chess_module, color)})")
        king_file = chess_module.square_file(king_square)
        king_rank = chess_module.square_rank(king_square)
        for file_offset in (-1, 0, 1):
            for rank_offset in (-1, 0, 1):
                file_index = king_file + file_offset
                rank_index = king_rank + rank_offset
                if 0 <= file_index <= 7 and 0 <= rank_index <= 7:
                    zone_square = chess_module.square(file_index, rank_index)
                    facts.append(
                        f"king_zone({_color_name(chess_module, color)}, "
                        f"{chess_module.square_name(zone_square)})"
                    )

    if board.is_check():
        facts.append(f"in_check({side})")

    # Mobility: current side directly, opponent via a measured null move.
    current_moves = list(board.legal_moves)
    facts.append(f"mobility({side}, {len(current_moves)})")
    try:
        opponent_board = board.copy(stack=False)
        opponent_board.push(chess_module.Move.null())
        facts.append(
            f"mobility({opponent_side}, {len(list(opponent_board.legal_moves))})"
        )
    except ValueError:
        facts.append(f"mobility({opponent_side}, 0)")

    for square in chess_module.SQUARES:
        name = chess_module.square_name(square)
        if board.attackers(chess_module.WHITE, square):
            facts.append(f"attacked_by({name}, white)")
        if board.attackers(chess_module.BLACK, square):
            facts.append(f"attacked_by({name}, black)")
        occupant = board.piece_at(square)
        if occupant is not None and board.attackers(occupant.color, square):
            facts.append(
                f"defended_by({name}, {_color_name(chess_module, occupant.color)})"
            )

    # Pins and pawn structure.
    for color in (chess_module.WHITE, chess_module.BLACK):
        color_name = _color_name(chess_module, color)
        file_counts = _pawn_file_counts(chess_module, board, color)
        for square, piece in board.piece_map().items():
            if piece.color != color:
                continue
            name = chess_module.square_name(square)
            if piece.piece_type != chess_module.KING and board.is_pinned(color, square):
                facts.append(f"pinned({name}, {color_name})")
            if piece.piece_type == chess_module.PAWN:
                if _is_passed_pawn(chess_module, board, color, square):
                    facts.append(f"passed_pawn({color_name}, {name})")
                if _is_isolated_pawn(chess_module, file_counts, square):
                    facts.append(f"isolated_pawn({color_name}, {name})")
                if file_counts.get(chess_module.square_file(square), 0) > 1:
                    facts.append(f"doubled_pawn({color_name}, {name})")

    hanging_before = _hanging_squares(chess_module, board, us)
    in_check = board.is_check()

    for move in current_moves:
        from_square = chess_module.square_name(move.from_square)
        to_square = chess_module.square_name(move.to_square)
        moving_piece = board.piece_at(move.from_square)
        if moving_piece is None:
            continue
        moving_value = PIECE_VALUES.get(moving_piece.piece_type, 0)
        captured_piece = board.piece_at(move.to_square)
        captured_value = (
            PIECE_VALUES.get(captured_piece.piece_type, 0)
            if captured_piece is not None
            else 0
        )
        if board.is_en_passant(move) and captured_piece is None:
            captured_piece = board.piece_at(
                move.to_square + (-8 if us == chess_module.WHITE else 8)
            )
            captured_value = PIECE_VALUES.get(chess_module.PAWN, 0)

        facts.append(f"legal_move({from_square}, {to_square})")
        facts.append(
            f"move_piece({from_square}, {to_square}, "
            f"{PIECE_TYPE_NAMES[moving_piece.piece_type]})"
        )
        if captured_piece is not None:
            facts.append(
                f"move_capture({from_square}, {to_square}, "
                f"{PIECE_TYPE_NAMES[captured_piece.piece_type]})"
            )
        if board.is_castling(move):
            facts.append(f"move_castle({from_square}, {to_square})")
        if move.promotion:
            facts.append(
                f"move_promotion({from_square}, {to_square}, "
                f"{PIECE_TYPE_NAMES[move.promotion]})"
            )
        if board.gives_check(move):
            facts.append(f"move_check({from_square}, {to_square})")
        if to_square in CENTER_SQUARES:
            facts.append(f"move_center({from_square}, {to_square})")
        if (
            moving_piece.piece_type in (chess_module.KNIGHT, chess_module.BISHOP)
            and from_square in HOME_MINOR_SQUARES
        ):
            facts.append(f"move_develops({from_square}, {to_square})")
        if in_check:
            facts.append(f"move_escapes_check({from_square}, {to_square})")

        from_was_attacked = bool(board.attackers(opponent, move.from_square))
        from_was_defended = bool(board.attackers(us, move.from_square))

        board.push(move)

        enemy_attackers = bool(board.attackers(opponent, move.to_square))
        own_defenders = bool(board.attackers(us, move.to_square))
        piece_safe = not enemy_attackers or own_defenders

        if (
            moving_piece.piece_type
            in (
                chess_module.KNIGHT,
                chess_module.BISHOP,
                chess_module.ROOK,
                chess_module.QUEEN,
            )
        ):
            if piece_safe:
                facts.append(f"move_safe({from_square}, {to_square})")
            else:
                facts.append(f"move_hangs({from_square}, {to_square})")

        if from_was_attacked and not from_was_defended:
            if piece_safe or moving_piece.piece_type == chess_module.KING:
                facts.append(
                    f"move_escapes_attack({from_square}, {to_square})"
                )

        for hanging_square in hanging_before:
            if hanging_square == move.to_square:
                continue
            occupant = board.piece_at(hanging_square)
            if (
                occupant is not None
                and occupant.color == us
                and board.attackers(us, hanging_square)
            ):
                facts.append(f"move_defends({from_square}, {to_square})")
                break

        if move.promotion:
            # Promotion already carries a large bonus; avoid double-tagging.
            pass
        else:
            fork_targets = 0
            for attacked_square in board.attacks(move.to_square):
                target = board.piece_at(attacked_square)
                if target is not None and target.color == opponent:
                    if (
                        target.piece_type == chess_module.KING
                        or PIECE_VALUES.get(target.piece_type, 0) >= 300
                    ):
                        fork_targets += 1
            if fork_targets >= 2:
                facts.append(f"move_fork({from_square}, {to_square})")

        if captured_piece is not None:
            defenders_after = board.attackers(opponent, move.to_square)
            winning_exchange = captured_value - moving_value > 100
            if not defenders_after or winning_exchange:
                facts.append(
                    f"move_winning_capture({from_square}, {to_square}, "
                    f"{PIECE_TYPE_NAMES[captured_piece.piece_type]})"
                )

        board.pop()

    return facts, len(current_moves)


