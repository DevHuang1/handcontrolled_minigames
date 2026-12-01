/**
 * Sentio — Emotion-Adaptive Chess AI
 * ======================================
 *
 * This is a full-stack chess application where a human plays against Stockfish
 * whose difficulty adapts in real time based on detected emotion from webcam.
 *
 * SYSTEM OVERVIEW:
 * - Emotion Detection: face-api.js (TinyFaceDetector + FaceExpressionNet) in browser
 * - Adaptive Engine: Python FastAPI → Stockfish with emotion-driven ELO/depth/skill
 * - LLM Coach: Next.js API route → LM Studio (local LLM) with fallback analysis
 * - UI: Next.js App Router + React 19 + react-chessboard + Tailwind CSS v4
 */

import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  preload: false,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  preload: false,
});

export const metadata: Metadata = {
  title: "Sentio — Emotion-Adaptive Chess",
  description: "Play chess against Stockfish that adapts to your emotions",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Browser extensions (dark-mode readers, Grammarly, translators) often inject
  // attributes on <html>/<body> before React hydrates. Those writes are outside
  // the app's control, so ignore attribute diffs on the two root elements only;
  // deeper mismatches still surface normally.
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-screen antialiased overflow-hidden`}
      suppressHydrationWarning
    >
      <body
        className={`${geistSans.className} font-myanmar h-full flex flex-col bg-[var(--background)] overflow-hidden`}
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
