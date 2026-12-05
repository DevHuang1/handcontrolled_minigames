"use client";

import { useEffect } from "react";

export type IronRiftPageProps = {
  onExit?: () => void;
};

/**
 * Hosts the standalone Iron Rift client inside Sentio's game surface.
 * The game remains an independently built Vite app so its Three.js runtime,
 * WebSocket protocol, and mobile QR flow are not coupled to Next.js.
 */
export default function IronRiftPage({ onExit }: IronRiftPageProps) {
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "iron-rift-exit") onExit?.();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onExit]);

  return (
    <section className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#070a12]">
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-14 bg-gradient-to-b from-black/40 to-transparent" />
      <iframe
        title="Iron Rift Arena"
        src="/iron-rift/index.html"
        className="min-h-0 flex-1 border-0"
        allow="camera; microphone; fullscreen; gamepad; accelerometer; gyroscope; autoplay"
      />
      <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-white/10 bg-black/45 px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-white/45 backdrop-blur-md">
        Sentio · Iron Rift Arena
      </div>
    </section>
  );
}
