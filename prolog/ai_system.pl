% =============================================================================
% SENTIO — Emotion-Adaptive Chess AI
% Beginner-friendly Prolog knowledge base
% =============================================================================
% Load with:  swipl -s prolog/ai_system.pl
% Then query: ?- help.
%
% Part 1 (static): emotion → engine-strength profiles.
% Part 2 (dynamic): chess-position reasoning. The Python backend asserts
% position facts per request and queries:
%
%   phase(Phase)
%   verdict(Text)
%   position_score(Score)
%   factor(Key, Value, Label, Detail)
%   plan(Text)
%   advice(Priority, Category, Text, Evidence, From, To)
%   threat(Severity, Category, Text, Square)
%   candidate(From, To, Score, Category, Reason)
%
% `advice/3` is kept as a compatibility wrapper for older callers.
% =============================================================================

:- use_module(library(lists)).

% ---------------------------------------------------------------------------
% 1. FACTS: What emotion → what strength?
% ---------------------------------------------------------------------------

profile(stressed,    1,  1, 1320).
profile(frustrated,  2,  3, 1320).
profile(calm,        4,  6, 1600).
profile(neutral,     6, 10, 2000).
profile(focused,     8, 15, 2600).
profile(confident,  10, 20, 3190).

% ---------------------------------------------------------------------------
% 2. FACTS: What face → what emotion?
% ---------------------------------------------------------------------------

expression(happy,     confident).
expression(neutral_x, neutral).
expression(sad,       frustrated).
expression(angry,     frustrated).
expression(fearful,   stressed).
expression(surprised, focused).
expression(disgusted, stressed).

engine_for(Expr, Depth, Skill, Elo) :-
    expression(Expr, Emotion),
    profile(Emotion, Depth, Skill, Elo).

strongest(Emotion, Elo) :-
    profile(Emotion, _Depth, _Skill, Elo),
    \+ (profile(_, _D2, _S2, Elo2), Elo2 > Elo).

weakest(Emotion, Elo) :-
    profile(Emotion, _Depth, _Skill, Elo),
    \+ (profile(_, _D2, _S2, Elo2), Elo2 < Elo).

% =============================================================================
% PART 2 — CHESS POSITION REASONING (Logician panel)
% =============================================================================
% The backend asserts these DYNAMIC FACTS before each query:
%
%   piece(Square, Color, Type)          e.g. piece(e4, white, pawn)
%   turn(Color)                         side to move
%   move_number(N)                      fullmove number
%   castled(Color)                      present only if that color has castled
%   in_check(Color)                     present only if that color is in check
%   attacked_by(Square, Color)          Square is attacked by Color
%   defended_by(Square, Color)          an own piece on Square is defended
%   king_zone(Color, Square)            3×3 box around that color's king
%   mobility(Color, N)                  legal-move count for that color
%   pinned(Square, Color)               piece is pinned to its king
%   passed_pawn(Color, Square)          passed pawn
%   isolated_pawn(Color, Square)        no friendly pawns on adjacent files
%   doubled_pawn(Color, Square)         another friendly pawn on the same file
%
% Legal-move facts (scored by the rules below):
%   legal_move(From, To)
%   move_piece(From, To, Type)
%   move_capture(From, To, CapturedType)
%   move_check(From, To)
%   move_castle(From, To)
%   move_promotion(From, To, PromotedType)
%   move_safe(From, To)
%   move_hangs(From, To)
%   move_develops(From, To)
%   move_center(From, To)
%   move_escapes_attack(From, To)
%   move_escapes_check(From, To)
%   move_defends(From, To)
%   move_fork(From, To)
%   move_winning_capture(From, To, CapturedType)
% =============================================================================

:- dynamic(piece/3).
:- dynamic(turn/1).
:- dynamic(move_number/1).
:- dynamic(castled/1).
:- dynamic(in_check/1).
:- dynamic(attacked_by/2).
:- dynamic(defended_by/2).
:- dynamic(king_zone/2).
:- dynamic(mobility/2).
:- dynamic(pinned/2).
:- dynamic(passed_pawn/2).
:- dynamic(isolated_pawn/2).
:- dynamic(doubled_pawn/2).

:- dynamic(legal_move/2).
:- dynamic(move_piece/3).
:- dynamic(move_capture/3).
:- dynamic(move_check/2).
:- dynamic(move_castle/2).
:- dynamic(move_promotion/3).
:- dynamic(move_safe/2).
:- dynamic(move_hangs/2).
:- dynamic(move_develops/2).
:- dynamic(move_center/2).
:- dynamic(move_escapes_attack/2).
:- dynamic(move_escapes_check/2).
:- dynamic(move_defends/2).
:- dynamic(move_fork/2).
:- dynamic(move_winning_capture/3).

% --- Static board helpers ---------------------------------------------------

other(white, black).
other(black, white).

center_square(d4).
center_square(d5).
center_square(e4).
center_square(e5).

home_minor_square(b1). home_minor_square(g1).
home_minor_square(c1). home_minor_square(f1).
home_minor_square(b8). home_minor_square(g8).
home_minor_square(c8). home_minor_square(f8).

back_rank_square(a1). back_rank_square(b1). back_rank_square(c1).
back_rank_square(d1). back_rank_square(e1). back_rank_square(f1).
back_rank_square(g1). back_rank_square(h1).
back_rank_square(a8). back_rank_square(b8). back_rank_square(c8).
back_rank_square(d8). back_rank_square(e8). back_rank_square(f8).
back_rank_square(g8). back_rank_square(h8).

piece_value(pawn,   100).
piece_value(knight, 320).
piece_value(bishop, 330).
piece_value(rook,   500).
piece_value(queen,  900).
piece_value(king,   0).

file_number(a, 1). file_number(b, 2). file_number(c, 3). file_number(d, 4).
file_number(e, 5). file_number(f, 6). file_number(g, 7). file_number(h, 8).

rank_number('1', 1). rank_number('2', 2). rank_number('3', 3). rank_number('4', 4).
rank_number('5', 5). rank_number('6', 6). rank_number('7', 7). rank_number('8', 8).

center_coord(4, 4).
center_coord(5, 4).
center_coord(4, 5).
center_coord(5, 5).

square_distance_to_center(Square, Distance) :-
    atom_chars(Square, [FileChar, RankChar]),
    file_number(FileChar, File),
    rank_number(RankChar, Rank),
    findall(
        Delta,
        (center_coord(FileCenter, RankCenter),
         Delta is abs(File - FileCenter) + abs(Rank - RankCenter)),
        Deltas
    ),
    min_list(Deltas, Distance).

% --- Material ---------------------------------------------------------------

own_material(Color, Total) :-
    findall(Value, (piece(_, Color, Type), piece_value(Type, Value)), Values),
    sum_list(Values, Total).

material_balance(Balance) :-
    turn(Me),
    other(Me, Them),
    own_material(Me, Mine),
    own_material(Them, Theirs),
    Balance is Mine - Theirs.

non_pawn_material_total(Total) :-
    findall(
        Value,
        (piece(_, _, Type),
         member(Type, [knight, bishop, rook, queen]),
         piece_value(Type, Value)),
        Values
    ),
    sum_list(Values, Total).

% --- Center control ---------------------------------------------------------

center_occupancy(Color, Count) :-
    findall(Square, (center_square(Square), piece(Square, Color, _)), Squares),
    length(Squares, Count).

center_pressure(Color, Count) :-
    findall(Square, (center_square(Square), attacked_by(Square, Color)), Squares),
    length(Squares, Count).

center_score(Color, Score) :-
    center_occupancy(Color, Occupied),
    center_pressure(Color, Pressed),
    Score is Occupied * 20 + Pressed * 8.

center_balance(Balance) :-
    turn(Me),
    other(Me, Them),
    center_score(Me, Mine),
    center_score(Them, Theirs),
    Balance is Mine - Theirs.

% --- Development ------------------------------------------------------------

developed_count(Color, Count) :-
    findall(
        Square,
        (piece(Square, Color, Type),
         member(Type, [knight, bishop]),
         \+ home_minor_square(Square)),
        Squares
    ),
    length(Squares, Count).

development_score(Color, Score) :-
    developed_count(Color, Count),
    Score is Count * 12.

development_balance(Balance) :-
    turn(Me),
    other(Me, Them),
    development_score(Me, Mine),
    development_score(Them, Theirs),
    Balance is Mine - Theirs.

% --- King safety ------------------------------------------------------------

king_zone_attackers(Color, Count) :-
    piece(_, Color, king),
    other(Color, Them),
    findall(
        Square,
        (king_zone(Color, Square), attacked_by(Square, Them)),
        Squares
    ),
    length(Squares, Count).

king_zone_defenders(Color, Count) :-
    piece(_, Color, king),
    findall(
        Square,
        (king_zone(Color, Square), attacked_by(Square, Color)),
        Squares
    ),
    length(Squares, Count).

king_shield_pawns(Color, Count) :-
    findall(
        Square,
        (king_zone(Color, Square), piece(Square, Color, pawn)),
        Squares
    ),
    length(Squares, Count).

king_safety_score(Color, Score) :-
    ( castled(Color) -> CastledBonus = 2 ; CastledBonus = 0 ),
    king_zone_attackers(Color, Attackers),
    king_zone_defenders(Color, Defenders),
    king_shield_pawns(Color, Pawns),
    Score is CastledBonus + Defenders + Pawns - Attackers * 3.

king_safety_balance(Balance) :-
    turn(Me),
    other(Me, Them),
    king_safety_score(Me, Mine),
    king_safety_score(Them, Theirs),
    Balance is Mine - Theirs.

% --- Mobility ---------------------------------------------------------------

mobility_balance(Balance) :-
    turn(Me),
    other(Me, Them),
    mobility(Me, Mine),
    mobility(Them, Theirs),
    Balance is Mine - Theirs.

% --- Pawn structure ---------------------------------------------------------

count_passed(Color, Count) :-
    findall(Square, passed_pawn(Color, Square), Squares),
    length(Squares, Count).

count_isolated(Color, Count) :-
    findall(Square, isolated_pawn(Color, Square), Squares),
    length(Squares, Count).

count_doubled(Color, Count) :-
    findall(Square, doubled_pawn(Color, Square), Squares),
    length(Squares, Count).

pawn_structure_score(Color, Score) :-
    count_passed(Color, Passed),
    count_isolated(Color, Isolated),
    count_doubled(Color, Doubled),
    Score is Passed * 25 - Isolated * 10 - Doubled * 8.

pawn_structure_balance(Balance) :-
    turn(Me),
    other(Me, Them),
    pawn_structure_score(Me, Mine),
    pawn_structure_score(Them, Theirs),
    Balance is Mine - Theirs.

% --- Position-level synthesis ----------------------------------------------

phase(Phase) :-
    non_pawn_material_total(Material),
    move_number(Number),
    (   Material < 2200
    ->  Phase = endgame
    ;   Number =< 12
    ->  Phase = opening
    ;   Phase = middlegame
    ).

position_score(Score) :-
    material_balance(Material),
    center_balance(Center),
    development_balance(Development),
    king_safety_balance(King),
    mobility_balance(Mobility),
    pawn_structure_balance(Pawns),
    Score is Material
           + Center * 10
           + Development * 15
           + King * 20
           + Mobility * 5
           + Pawns * 10.

verdict(Text) :-
    position_score(Score),
    (   Score >= 250
    ->  Text = 'You have a winning symbolic advantage - convert material safely.'
    ;   Score >= 80
    ->  Text = 'You are clearly better - improve your worst piece and keep the pressure.'
    ;   Score >= 25
    ->  Text = 'Slightly better - small positional gains matter here.'
    ;   Score =< -250
    ->  Text = 'You are losing symbolically - create complications and avoid passive defence.'
    ;   Score =< -80
    ->  Text = 'You are under pressure - prioritise king safety and hanging pieces.'
    ;   Score =< -25
    ->  Text = 'Slightly worse - defend accurately and look for counterplay.'
    ;   Text = 'Roughly balanced - the next plan decides.'
    ).

plan(Text) :-
    material_balance(Material),
    phase(Phase),
    (   Material >= 150
    ->  Text = 'You are ahead: trade pieces, simplify, and convert into a winning endgame.'
    ;   Material =< -150
    ->  Text = 'You are behind: keep tension, avoid passive trades, and create counterplay.'
    ;   Phase == opening
    ->  Text = 'Finish development, castle, and fight for the central squares.'
    ;   Phase == endgame
    ->  Text = 'Activate your king, create passed pawns, and escort them forward.'
    ;   Text = 'Improve your least active piece and open a second front.'
    ).

% --- Explainable factors ----------------------------------------------------

factor(material, Value, 'Material', Detail) :-
    material_balance(Value),
    (   Value > 0
    ->  format(atom(Detail), 'Up ~w centipawns of material.', [Value])
    ;   Value < 0
    ->  format(atom(Detail), 'Down ~w centipawns of material.', [Value])
    ;   Detail = 'Material is equal.'
    ).

factor(center, Value, 'Center', Detail) :-
    center_balance(Value),
    turn(Me),
    other(Me, Them),
    center_occupancy(Me, MyOccupied),
    center_occupancy(Them, TheirOccupied),
    center_pressure(Me, MyPressure),
    center_pressure(Them, TheirPressure),
    format(
        atom(Detail),
        'Occupied ~w-~w, controlled ~w-~w.',
        [MyOccupied, TheirOccupied, MyPressure, TheirPressure]
    ).

factor(development, Value, 'Development', Detail) :-
    development_balance(Value),
    turn(Me),
    developed_count(Me, Mine),
    other(Me, Them),
    developed_count(Them, Theirs),
    format(atom(Detail), 'Developed minor pieces ~w-~w.', [Mine, Theirs]).

factor(king_safety, Value, 'King safety', Detail) :-
    king_safety_balance(Value),
    turn(Me),
    king_zone_attackers(Me, Mine),
    other(Me, Them),
    king_zone_attackers(Them, Theirs),
    format(atom(Detail), 'Enemy pressure near king ~w-~w.', [Mine, Theirs]).

factor(mobility, Value, 'Mobility', Detail) :-
    mobility_balance(Value),
    turn(Me),
    mobility(Me, Mine),
    other(Me, Them),
    mobility(Them, Theirs),
    format(atom(Detail), 'Legal moves ~w-~w.', [Mine, Theirs]).

factor(pawns, Value, 'Pawn structure', Detail) :-
    pawn_structure_balance(Value),
    turn(Me),
    count_passed(Me, Passed),
    count_isolated(Me, Isolated),
    count_doubled(Me, Doubled),
    format(
        atom(Detail),
        'Passed ~w, isolated ~w, doubled ~w.',
        [Passed, Isolated, Doubled]
    ).

% --- Move scoring -----------------------------------------------------------

move_bonus(From, To, Bonus) :-
    move_winning_capture(From, To, Type),
    piece_value(Type, Value),
    Bonus is 20 + Value // 20.

move_bonus(From, To, Bonus) :-
    move_capture(From, To, Type),
    \+ move_winning_capture(From, To, _),
    piece_value(Type, Value),
    Bonus is Value // 25.

move_bonus(From, To, 55) :- move_fork(From, To).
move_bonus(From, To, 30) :- move_check(From, To).
move_bonus(From, To, 45) :- move_castle(From, To).
move_bonus(From, To, 55) :- move_promotion(From, To, _).
move_bonus(From, To, 35) :- move_defends(From, To).
move_bonus(From, To, 30) :- move_escapes_attack(From, To).
move_bonus(From, To, 18) :- move_develops(From, To).
move_bonus(From, To, Bonus) :-
    move_develops(From, To),
    square_distance_to_center(To, ToDistance),
    square_distance_to_center(From, FromDistance),
    Improvement is FromDistance - ToDistance,
    Improvement > 0,
    Bonus is Improvement * 4.
move_bonus(From, To, Bonus) :-
    phase(endgame),
    move_piece(From, To, king),
    square_distance_to_center(To, ToDistance),
    square_distance_to_center(From, FromDistance),
    Improvement is FromDistance - ToDistance,
    Improvement > 0,
    Bonus is Improvement * 8.
move_bonus(From, To, 12) :- move_center(From, To).
move_bonus(From, To, 8) :- move_safe(From, To).
move_bonus(From, To, -40) :- move_hangs(From, To).

move_score(From, To, Score) :-
    legal_move(From, To),
    findall(Bonus, move_bonus(From, To, Bonus), Bonuses),
    sum_list([5 | Bonuses], Score).

move_category(From, To, Category) :-
    (   move_fork(From, To)
    ->  Category = tactics
    ;   move_winning_capture(From, To, _)
    ->  Category = tactics
    ;   move_check(From, To)
    ->  Category = tactics
    ;   move_capture(From, To, _)
    ->  Category = tactics
    ;   move_promotion(From, To, _)
    ->  Category = endgame
    ;   move_castle(From, To)
    ->  Category = opening
    ;   move_escapes_attack(From, To)
    ->  Category = safety
    ;   move_defends(From, To)
    ->  Category = safety
    ;   move_develops(From, To)
    ->  Category = opening
    ;   move_center(From, To)
    ->  Category = strategy
    ;   Category = strategy
    ).

move_reason(From, To, Reason) :-
    (   move_fork(From, To)
    ->  format(atom(Reason), 'Creates a fork from ~w.', [To])
    ;   move_winning_capture(From, To, Type)
    ->  format(atom(Reason), 'Wins material: takes the ~w on ~w.', [Type, To])
    ;   move_castle(From, To)
    ->  format(atom(Reason), 'Castles the king toward safety (~w).', [To])
    ;   move_promotion(From, To, Type)
    ->  format(atom(Reason), 'Promotes the pawn to a ~w.', [Type])
    ;   move_check(From, To)
    ->  format(atom(Reason), 'Gives check and forces a reply.', [])
    ;   move_defends(From, To)
    ->  format(atom(Reason), 'Defends a previously hanging piece.', [])
    ;   move_escapes_attack(From, To)
    ->  format(atom(Reason), 'Moves an attacked piece to safety.', [])
    ;   move_capture(From, To, Type)
    ->  format(atom(Reason), 'Captures the ~w on ~w.', [Type, To])
    ;   move_develops(From, To)
    ->  format(atom(Reason), 'Develops a minor piece into the game.', [])
    ;   move_piece(From, To, king),
        square_distance_to_center(To, ToDistance),
        square_distance_to_center(From, FromDistance),
        ToDistance < FromDistance
    ->  format(atom(Reason), 'Activates the king toward the center.', [])
    ;   move_center(From, To)
    ->  format(atom(Reason), 'Increases control of the center.', [])
    ;   move_piece(From, To, Type)
    ->  format(atom(Reason), 'Improves the ~w from ~w.', [Type, From])
    ).

candidate(From, To, Score, Category, Reason) :-
    legal_move(From, To),
    move_score(From, To, Score),
    Score >= 10,
    move_category(From, To, Category),
    move_reason(From, To, Reason).

% Pick the highest-scoring move that satisfies a predicate such as
% move_escapes_check/2 or move_castle/2.
best_move(Tag, From, To) :-
    findall(
        Score-F-T,
        (call(Tag, F, T), move_score(F, T, Score)),
        Pairs
    ),
    Pairs \= [],
    sort(0, @>=, Pairs, [_-From-To|_]).

best_safe_move_from(Square, From, To) :-
    findall(
        Score-T,
        (move_safe(Square, T), move_score(Square, T, Score)),
        Pairs
    ),
    Pairs \= [],
    sort(0, @>=, Pairs, [_-To|_]),
    From = Square.

best_capture_of(Square, From, To) :-
    findall(
        Score-F,
        (legal_move(F, Square), move_capture(F, Square, _), move_score(F, Square, Score)),
        Pairs
    ),
    Pairs \= [],
    sort(0, @>=, Pairs, [_-From|_]),
    To = Square.

best_development_from(Square, From, To) :-
    findall(
        Score-T,
        (move_develops(Square, T), move_score(Square, T, Score)),
        Pairs
    ),
    Pairs \= [],
    sort(0, @>=, Pairs, [_-To|_]),
    From = Square.

best_king_move(From, To) :-
    findall(
        Score-F-T,
        (move_piece(F, T, king), legal_move(F, T), move_score(F, T, Score)),
        Pairs
    ),
    Pairs \= [],
    sort(0, @>=, Pairs, [_-From-To|_]).

% --- Derived concepts -------------------------------------------------------

% One of MY pieces that is attacked and has no defender: it is hanging.
hanging_mine(Square, Type) :-
    turn(Me),
    other(Me, Them),
    piece(Square, Me, Type),
    Type \= king,
    attacked_by(Square, Them),
    \+ defended_by(Square, Me).

% An ENEMY piece I attack that has no defender: free material.
free_capture(Square, TheirType) :-
    turn(Me),
    other(Me, Them),
    piece(Square, Them, TheirType),
    TheirType \= king,
    attacked_by(Square, Me),
    \+ defended_by(Square, Them).

% A minor piece still sitting on its starting square.
undeveloped_minor(Square, Type) :-
    turn(Me),
    piece(Square, Me, Type),
    member(Type, [knight, bishop]),
    home_minor_square(Square).

% I should castle: king unmoved, past the first few moves.
needs_castling :-
    turn(white),
    \+ castled(white),
    piece(e1, white, king),
    move_number(N),
    N >= 4,
    N < 12.
needs_castling :-
    turn(black),
    \+ castled(black),
    piece(e8, black, king),
    move_number(N),
    N >= 4,
    N < 12.

% My queen has left its home area very early.
early_queen_sortie :-
    turn(Me),
    move_number(N),
    N < 8,
    piece(Square, Me, queen),
    \+ member(Square, [d1, e1, d8, e8]).

% No friendly piece OR pawn occupies any central square.
no_center_presence :-
    turn(Me),
    \+ (center_square(S), piece(S, Me, _)).

% Endgame: king still parked on its back rank late in the game.
sleepy_endgame_king :-
    turn(Me),
    move_number(N),
    N >= 25,
    piece(Square, Me, king),
    back_rank_square(Square).

% A pinned piece is a liability even if it is defended.
pinned_mine(Square, Type) :-
    turn(Me),
    pinned(Square, Me),
    piece(Square, Me, Type),
    Type \= king.

% A move that pushes a pawn forward on its own file.
pawn_push(From, To) :-
    turn(Me),
    atom_chars(From, [FileChar, FromRankChar]),
    atom_chars(To, [FileChar, ToRankChar]),
    rank_number(FromRankChar, FromRank),
    rank_number(ToRankChar, ToRank),
    (   Me == white
    ->  ToRank > FromRank
    ;   ToRank < FromRank
    ).

% --- ADVICE RULES -----------------------------------------------------------
% advice(Priority, Category, Text, Evidence, From, To)
% Higher Priority is shown first. From/To are `none` when no move is attached.

advice(99, safety, Text, king_in_check, From, To) :-
    turn(Me),
    in_check(Me),
    Text = 'You are in check - resolve the threat before anything else.',
    (   best_move(move_escapes_check, F, T)
    ->  From = F, To = T
    ;   From = none, To = none
    ).

advice(95, tactics, Text, hanging_piece, From, To) :-
    hanging_mine(Square, Type),
    format(
        atom(Text),
        'Your ~w on ~w is attacked and undefended - defend it or move it.',
        [Type, Square]
    ),
    (   best_safe_move_from(Square, F, T)
    ->  From = F, To = T
    ;   From = none, To = none
    ).

advice(92, safety, Text, pinned_piece, From, To) :-
    pinned_mine(Square, Type),
    format(
        atom(Text),
        'Your ~w on ~w is pinned to the king - keep it on the pin line or break the pin.',
        [Type, Square]
    ),
    (   legal_move(Square, T)
    ->  From = Square, To = T
    ;   From = none, To = none
    ).

advice(93, tactics, Text, fork_available, From, To) :-
    best_move(move_fork, F, T),
    format(
        atom(Text),
        'A fork is available from ~w - calculate the forcing line before defending.',
        [T]
    ),
    From = F,
    To = T.

advice(90, tactics, Text, free_material, From, To) :-
    free_capture(Square, TheirType),
    format(
        atom(Text),
        'Free material: the enemy ~w on ~w is undefended.',
        [TheirType, Square]
    ),
    (   best_capture_of(Square, F, T)
    ->  From = F, To = T
    ;   From = none, To = none
    ).

advice(88, safety, Text, exposed_king, From, To) :-
    turn(Me),
    piece(KingSquare, Me, king),
    king_zone_attackers(Me, Attackers),
    Attackers >= 2,
    \+ in_check(Me),
    format(
        atom(Text),
        'Your king on ~w is exposed: ~w enemy attacks touch its zone - consider castling or a defender.',
        [KingSquare, Attackers]
    ),
    (   best_move(move_castle, F, T)
    ->  From = F, To = T
    ;   From = none, To = none
    ).

advice(85, opening, Text, king_safety, From, To) :-
    needs_castling,
    Text = 'Castle your king to safety before starting an attack.',
    (   best_move(move_castle, F, T)
    ->  From = F, To = T
    ;   From = none, To = none
    ).

advice(80, opening, Text, development, From, To) :-
    undeveloped_minor(Square, Type),
    move_number(N),
    N < 12,
    format(
        atom(Text),
        'Develop your ~w on ~w - minor pieces belong in the game early.',
        [Type, Square]
    ),
    (   best_development_from(Square, F, T)
    ->  From = F, To = T
    ;   From = none, To = none
    ).

advice(75, opening, Text, queen_timing, From, To) :-
    early_queen_sortie,
    Text = 'Your queen is out very early - bring it back before it gets harassed.',
    From = none,
    To = none.

advice(70, strategy, Text, center_control, From, To) :-
    no_center_presence,
    Text = 'Fight for the center - you have nothing touching d4, d5, e4 or e5.',
    (   best_move(move_center, F, T)
    ->  From = F, To = T
    ;   From = none, To = none
    ).

advice(60, endgame, Text, king_activation, From, To) :-
    sleepy_endgame_king,
    Text = 'Activate your king - in the endgame it is a fighting piece.',
    (   best_king_move(F, T)
    ->  From = F, To = T
    ;   From = none, To = none
    ).

advice(55, endgame, Text, passed_pawn, From, To) :-
    turn(Me),
    passed_pawn(Me, Square),
    format(
        atom(Text),
        'Your passed pawn on ~w is a long-term asset - escort it forward.',
        [Square]
    ),
    (   legal_move(Square, T), pawn_push(Square, T)
    ->  From = Square, To = T
    ;   From = none, To = none
    ).

advice(52, strategy, Text, material, From, To) :-
    material_balance(Balance),
    Balance >= 150,
    format(
        atom(Text),
        'You are up ~w centipawns - trade pieces and convert into a simpler endgame.',
        [Balance]
    ),
    From = none,
    To = none.

advice(52, strategy, Text, material, From, To) :-
    material_balance(Balance),
    Balance =< -150,
    Deficit is abs(Balance),
    format(
        atom(Text),
        'You are down ~w centipawns - keep tension and create counterplay.',
        [Deficit]
    ),
    From = none,
    To = none.

% Compatibility wrapper for existing callers/tests.
advice(Priority, Category, Text) :-
    advice(Priority, Category, Text, _, _, _).

% --- THREATS & OPPORTUNITIES ------------------------------------------------

threat(danger, safety, Text, KingSquare) :-
    turn(Me),
    piece(KingSquare, Me, king),
    in_check(Me),
    format(atom(Text), 'Your king on ~w is in check.', [KingSquare]).

threat(warning, tactics, Text, Square) :-
    hanging_mine(Square, Type),
    format(atom(Text), 'Hanging ~w on ~w.', [Type, Square]).

threat(warning, tactics, Text, Square) :-
    pinned_mine(Square, Type),
    format(atom(Text), '~w on ~w is pinned.', [Type, Square]).

threat(warning, safety, Text, KingSquare) :-
    turn(Me),
    piece(KingSquare, Me, king),
    king_zone_attackers(Me, Attackers),
    Attackers >= 2,
    \+ in_check(Me),
    format(atom(Text), '~w enemy attacks around your king.', [Attackers]).

threat(opportunity, tactics, Text, Square) :-
    free_capture(Square, TheirType),
    format(atom(Text), 'Free ~w on ~w can be taken.', [TheirType, Square]).

% ---------------------------------------------------------------------------
% INTERACTIVE HELP
% ---------------------------------------------------------------------------

help :-
    writeln('SENTIO - Emotion-Adaptive Chess AI'),
    writeln(''),
    writeln('Emotions & strength:'),
    forall(profile(E, D, S, El),
           format('  ~w -> depth=~d, skill=~d, ELO=~d\n', [E, D, S, El])),
    writeln(''),
    writeln('Face -> emotion:'),
    forall(expression(Face, Emo),
           format('  ~w -> ~w\n', [Face, Emo])),
    writeln(''),
    writeln('Position reasoning (after asserting facts):'),
    writeln('  ?- phase(Phase).'),
    writeln('  ?- verdict(Text).'),
    writeln('  ?- factor(Key, Value, Label, Detail).'),
    writeln('  ?- advice(Priority, Category, Text, Evidence, From, To).'),
    writeln('  ?- threat(Severity, Category, Text, Square).'),
    writeln('  ?- candidate(From, To, Score, Category, Reason).'),
    writeln(''),
    writeln('Try these queries:'),
    writeln('  ?- profile(calm, Depth, Skill, Elo).'),
    writeln('  ?- engine_for(sad, Depth, Skill, Elo).'),
    writeln('  ?- strongest(Emotion, Elo).'),
    writeln('  ?- weakest(Emotion, Elo).'),
    writeln('').

% =============================================================================
