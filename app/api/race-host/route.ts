import { NextResponse } from "next/server";
import os from "node:os";

function lanAddress(): string | null {
  const interfaces = os.networkInterfaces();
  for (const addresses of Object.values(interfaces)) {
    for (const address of addresses ?? []) {
      if (address.family === "IPv4" && !address.internal) {
        return address.address;
      }
    }
  }
  return null;
}

/**
 * Resolve a URL that a phone on the same network can open for the QR wheel
 * controllers. If the desktop is on localhost, substitute its LAN IPv4.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  const hostHeader = forwardedHost ?? request.headers.get("host") ?? url.host;
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const protocol = forwardedProto || url.protocol.replace(":", "");

  let hostname = hostHeader;
  let port = "";
  if (hostHeader.startsWith("[")) {
    const closing = hostHeader.indexOf("]");
    hostname = hostHeader.slice(0, closing + 1);
    port = hostHeader.slice(closing + 1).replace(":", "");
  } else if (hostHeader.includes(":")) {
    const split = hostHeader.lastIndexOf(":");
    hostname = hostHeader.slice(0, split);
    port = hostHeader.slice(split + 1);
  }

  const localHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
  if (localHosts.has(hostname)) {
    const lan = lanAddress();
    if (lan) {
      hostname = lan;
      port = port || url.port || "3000";
    }
  }

  const suffix = port ? `:${port}` : "";
  return NextResponse.json({
    origin: `${protocol}://${hostname}${suffix}`,
    lan: Boolean(lanAddress()),
  });
}
