import { describe, expect, it } from "vitest";
import {
  assertDevServerAllowed,
  isDevServerInvocation,
} from "./devServerPolicy";

describe("dev server safety policy", () => {
  it("recognizes dev invocations without treating workers as dev", () => {
    expect(isDevServerInvocation(["node", "next", "dev"])).toBe(true);
    expect(isDevServerInvocation(["node", "/app/node_modules/next/dist/bin/next"])).toBe(true);
    expect(isDevServerInvocation(["node", "next"])).toBe(true);
    expect(isDevServerInvocation(["node", "next", "build"])).toBe(false);
    expect(isDevServerInvocation(["node", "next", "start"])).toBe(false);
    expect(isDevServerInvocation(["node", "worker"])).toBe(false);
  });

  it("blocks dev compilation but allows production commands", () => {
    expect(() =>
      assertDevServerAllowed({
        argv: ["node", "next", "dev"],
        nodeEnv: "development",
      }),
    ).toThrow(/dev server is disabled/i);

    expect(() =>
      assertDevServerAllowed({
        argv: ["node", "next", "build"],
        nodeEnv: "production",
      }),
    ).not.toThrow();

    expect(() =>
      assertDevServerAllowed({
        argv: ["node", "next", "start"],
        nodeEnv: "production",
      }),
    ).not.toThrow();

    expect(() =>
      assertDevServerAllowed({
        argv: ["node", "next", "build", "--debug-prerender"],
        nodeEnv: "development",
      }),
    ).not.toThrow();

    // Next build workers can load the config with NODE_ENV=development.
    expect(() =>
      assertDevServerAllowed({
        argv: ["node", "worker"],
        nodeEnv: "development",
      }),
    ).not.toThrow();
  });

  it("blocks a production-NODE_ENV next dev and requires an explicit override", () => {
    expect(() =>
      assertDevServerAllowed({
        argv: ["node", "next", "dev"],
        nodeEnv: "production",
      }),
    ).toThrow(/dev server is disabled/i);

    expect(() =>
      assertDevServerAllowed({
        argv: ["node", "next", "dev"],
        nodeEnv: "production",
        allowDev: "1",
      }),
    ).not.toThrow();
  });
});
