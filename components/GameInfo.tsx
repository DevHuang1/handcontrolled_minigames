"use client";

import { useMemo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";

const PIECE_VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const PIECE_SYMBOLS: Record<string, Record<string, string>> = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" },
};

const QUALITY_VARIANT: Record<string, "success" | "info" | "warning" | "destructive"> = {
  Excellent: "success",
  Good: "info",
  Mistake: "warning",
  Blunder: "destructive",
};

export type GameInfoMove = {
  san: string;
  color: "w" | "b";
  captured?: string;
};

const START_FEN =
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export default function GameInfo({
  moves,
  moveQualities = {},
  openingName,
  fen,
  plain = false,
}: {
  moves: GameInfoMove[];
  moveQualities?: Record<number, string>;
  openingName?: string | null;
  /** Current position, shown so custom/training starts are inspectable. */
  fen?: string;
  /** Drop the outer card chrome when embedded in an already-framed panel. */
  plain?: boolean;
}) {
  const info = useMemo(() => {
    const whiteCaptures: string[] = [];
    const blackCaptures: string[] = [];

    for (const move of moves) {
      if (move.captured) {
        if (move.color === "w") {
          whiteCaptures.push(move.captured);
        } else {
          blackCaptures.push(move.captured);
        }
      }
    }

    const whiteMat = whiteCaptures.reduce(
      (s, p) => s + (PIECE_VALUES[p] ?? 0),
      0,
    );
    const blackMat = blackCaptures.reduce(
      (s, p) => s + (PIECE_VALUES[p] ?? 0),
      0,
    );
    const advantage = whiteMat - blackMat;

    const rows: {
      num: number;
      white: string;
      black: string;
      whiteQuality?: string;
      blackQuality?: string;
    }[] = [];
    for (let i = 0; i < moves.length; i += 2) {
      rows.push({
        num: Math.floor(i / 2) + 1,
        white: moves[i]?.san ?? "",
        black: moves[i + 1]?.san ?? "",
        whiteQuality: moveQualities[i],
        blackQuality: moveQualities[i + 1],
      });
    }

    return { rows, whiteCaptures, blackCaptures, advantage };
  }, [moves, moveQualities]);

  const { rows, whiteCaptures, blackCaptures, advantage } = info;
  const whiteTookStr = whiteCaptures.map((t) => PIECE_SYMBOLS.b[t]).join(" ");
  const blackTookStr = blackCaptures.map((t) => PIECE_SYMBOLS.w[t]).join(" ");
  const customStart =
    rows.length === 0 && Boolean(fen) && fen !== START_FEN;

  const getQualityBadge = (quality?: string) => {
    if (!quality) return null;
    return (
      <Badge
        variant={QUALITY_VARIANT[quality] ?? "muted"}
        className="ml-1 text-[9px] uppercase"
        title={`Move quality: ${quality}`}
      >
        {quality}
      </Badge>
    );
  };

  return (
    <Card
      className={
        plain
          ? "border-0 bg-transparent text-xs shadow-none backdrop-blur-none"
          : "border-zinc-800/80 bg-zinc-900/80 text-xs light:border-stone-300/80 light:bg-[#fffdf8]/85"
      }
    >
      <CardContent className={plain ? "p-0 text-xs" : "p-3 text-xs"}>
        {openingName ? (
          <div className="mb-2 flex items-center gap-2 border-b border-zinc-800 pb-2 light:border-stone-200/80">
            <Badge variant="accent" className="text-[9px] uppercase">
              OPENING
            </Badge>
            <span
              className="font-semibold text-zinc-200 light:text-stone-900"
              title={openingName}
            >
              {openingName}
            </span>
          </div>
        ) : null}
        <div className="mb-1 flex items-center justify-between">
          <span className="font-semibold text-zinc-300 light:text-stone-800">
            Moves
          </span>
          <span className="text-zinc-600 light:text-stone-600">
            {rows.length} {rows.length === 1 ? "move pair" : "move pairs"}
          </span>
        </div>
        <div className="max-h-44 overflow-y-auto rounded bg-zinc-950/60 p-2.5 font-mono text-zinc-300 leading-relaxed light:bg-stone-100/70 light:text-stone-700">
          {rows.length > 0 ? (
            <table className="w-full">
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.num}
                    className="border-b border-zinc-900 last:border-0 light:border-stone-200/80"
                  >
                    <td className="pr-2 align-top text-zinc-600 light:text-stone-600">
                      {r.num}.
                    </td>
                    <td className="pr-2 align-top">
                      {r.white}
                      {getQualityBadge(r.whiteQuality)}
                    </td>
                    <td className="align-top">
                      {r.black}
                      {getQualityBadge(r.blackQuality)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <span className="italic text-zinc-600 light:text-stone-600">
              {customStart
                ? "Position loaded from FEN — no moves played yet."
                : "No moves yet"}
            </span>
          )}
        </div>
        <Separator className="my-2" />
        <span className="font-semibold text-zinc-300 light:text-stone-800">
          Captures
        </span>
        <div className="mt-1 flex flex-col gap-0.5 text-zinc-400 light:text-stone-700">
          <div>
            <span className="text-zinc-600 light:text-stone-600">
              You took:{" "}
            </span>
            {whiteCaptures.length > 0 ? (
              <span className="text-lg text-zinc-200 light:text-stone-900">
                {whiteTookStr}
              </span>
            ) : (
              <span className="italic text-zinc-600 light:text-stone-600">
                none
              </span>
            )}
          </div>
          <div>
            <span className="text-zinc-600 light:text-stone-600">
              Bot took:{" "}
            </span>
            {blackCaptures.length > 0 ? (
              <span className="text-lg text-zinc-200 light:text-stone-900">
                {blackTookStr}
              </span>
            ) : (
              <span className="italic text-zinc-600 light:text-stone-600">
                none
              </span>
            )}
          </div>
          {advantage !== 0 && (
            <div
              className={advantage > 0 ? "text-emerald-400 light:text-emerald-700" : "text-rose-400 light:text-rose-700"}
            >
              Material {advantage > 0 ? "+" : ""}
              {advantage}
            </div>
          )}
        </div>
        {fen ? (
          <>
            <Separator className="my-2" />
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-300 light:text-stone-800">
                Current FEN
              </span>
              <span className="text-[9px] uppercase tracking-wider text-zinc-600 light:text-stone-500">
                {customStart ? "custom start" : "live"}
              </span>
            </div>
            <code className="mt-1 block break-all rounded bg-zinc-950/60 p-1.5 font-mono text-[9px] leading-relaxed text-zinc-400 light:bg-stone-100/70 light:text-stone-700">
              {fen}
            </code>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
