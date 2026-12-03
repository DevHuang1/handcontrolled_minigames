import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import { assertDevServerAllowed } from "./lib/devServerPolicy";

// Fail closed before Next starts Turbopack or any worker. This also covers
// direct `next dev`, which bypasses the package.json watchdog.
assertDevServerAllowed({
  argv: process.argv,
  nodeEnv: process.env.NODE_ENV,
  allowDev: process.env.SENTIO_ALLOW_DEV,
});

const nextConfig = (phase: string): NextConfig => {
  const devServer = phase === PHASE_DEVELOPMENT_SERVER;
  return {
    output: "standalone",
    allowedDevOrigins: ["127.0.0.1", "localhost"],
    experimental: devServer
      ? {
          // Turbopack's dev filesystem cache grew past 500 MB here; writing and
          // compacting it alone burned 30 seconds of CPU. Keep dev cache off
          // even when the explicit SENTIO_ALLOW_DEV override is used.
          turbopackFileSystemCacheForDev: false,
        }
      : {},
    turbopack: {
      root: process.cwd(),
    },
    async headers() {
      return [
        {
          source: "/mediapipe/wasm/:path*",
          headers: [
            {
              key: "Cache-Control",
              value:
                "public, max-age=86400, stale-while-revalidate=604800",
            },
          ],
        },
        {
          source: "/models/:path*",
          headers: [
            {
              key: "Cache-Control",
              value:
                "public, max-age=86400, stale-while-revalidate=604800",
            },
          ],
        },
      ];
    },
  };
};

export default nextConfig;
