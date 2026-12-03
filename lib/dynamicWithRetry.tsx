"use client";

import dynamic, { type DynamicOptionsLoadingProps } from "next/dynamic";
import type { ComponentType, ReactNode } from "react";

const RELOAD_GUARD_KEY = "sentio:chunk-reload-at";
const RELOAD_COOLDOWN_MS = 15_000;

export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "ChunkLoadError") return true;
  return /ChunkLoadError|Failed to load chunk|Loading chunk .* failed|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
    error.message,
  );
}

function ChunkLoadFallback({
  message,
  detail,
}: {
  message: string;
  detail: string;
}) {
  return (
    <div className="grid min-h-[260px] flex-1 place-items-center p-6 text-center">
      <div className="max-w-sm rounded-2xl border border-white/15 bg-black/50 p-6 text-white backdrop-blur-md">
        <div className="text-sm font-semibold">{message}</div>
        <p className="mt-1.5 text-xs leading-relaxed text-white/60">
          {detail}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 rounded-full border border-cyan-300/40 bg-cyan-400/15 px-5 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-400/25"
        >
          Reload Page
        </button>
      </div>
    </div>
  );
}

function handleChunkFailure<P extends object>(error: unknown): {
  default: ComponentType<P>;
} {
  if (typeof window !== "undefined" && isChunkLoadError(error)) {
    try {
      const last = Number(
        window.sessionStorage.getItem(RELOAD_GUARD_KEY) ?? "0",
      );
      const now = Date.now();
      if (!Number.isFinite(last) || now - last > RELOAD_COOLDOWN_MS) {
        window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(now));
        window.location.reload();
        const Refreshing: ComponentType<P> = () => (
          <ChunkLoadFallback
            message="Refreshing app assets…"
            detail="A newer build or interrupted connection required reloading the page."
          />
        );
        return { default: Refreshing };
      }
    } catch {
      // sessionStorage may be blocked in private browsing; show manual reload UI.
    }
  }

  console.warn("Dynamic module failed to load:", error);
  const Fallback: ComponentType<P> = () => (
    <ChunkLoadFallback
      message="Could not load this view"
      detail="Please check your connection and reload the page to retry."
    />
  );
  return { default: Fallback };
}

/**
 * Wrap `next/dynamic` so transient `ChunkLoadError` failures or stale
 * post-deployment chunk URLs trigger one guarded page reload (or a clean manual
 * retry card) instead of an uncaught runtime crash.
 */
export function dynamicWithRetry<P extends object>(
  loader: () => Promise<{ default: ComponentType<P> }>,
  loading?: (props: DynamicOptionsLoadingProps) => ReactNode,
): ComponentType<P> {
  return dynamic<P>(
    async () => {
      try {
        return await loader();
      } catch (firstError) {
        if (!isChunkLoadError(firstError)) {
          await new Promise((resolve) => setTimeout(resolve, 450));
          try {
            return await loader();
          } catch (secondError) {
            return handleChunkFailure<P>(secondError);
          }
        }
        return handleChunkFailure<P>(firstError);
      }
    },
    {
      ssr: false,
      loading,
    },
  );
}
