#!/usr/bin/env node
/**
 * Fail-closed wrapper for the Next dev server.
 *
 * This project's Turbopack dev graph is large enough to saturate every core on
 * the target Mac and make the desktop unresponsive. `npm run dev` therefore
 * refuses to start unless SENTIO_ALLOW_DEV=1 is set deliberately.
 *
 * When explicitly enabled, it:
 *   - refuses to start while the machine is already busy or low on memory,
 *   - runs Next at low scheduler priority,
 *   - samples the whole process tree every 250 ms,
 *   - kills it above 45% CPU, 1 GB RSS, low free memory, or high load.
 */
import { execFileSync, spawn } from "node:child_process";
import os from "node:os";
import process from "node:process";

const ALLOW_DEV = process.env.SENTIO_ALLOW_DEV === "1";
const CPU_LIMIT = Number(process.env.DEV_CPU_LIMIT ?? 45);
const RSS_LIMIT_MB = Number(process.env.DEV_RSS_LIMIT_MB ?? 1024);
const MIN_AVAILABLE_MB = Number(process.env.DEV_MIN_AVAILABLE_MB ?? 1500);
const SAMPLE_INTERVAL_MS = 250;
const PREFLIGHT_CPU_LIMIT = 35;
const PREFLIGHT_MIN_AVAILABLE_MB = 3500;

if (!ALLOW_DEV) {
  console.error(
    [
      "[dev-guard] Refusing to start the Next.js dev server.",
      "",
      "Turbopack dev compilation has repeatedly pinned every CPU core and",
      "exhausted memory on this machine. Use the production server instead:",
      "",
      "  npm run build",
      "  npm run start",
      "",
      "To opt in deliberately (watchdog still applies):",
      "  SENTIO_ALLOW_DEV=1 npm run dev",
    ].join("\n"),
  );
  process.exit(1);
}

const nextCommand = process.platform === "win32" ? "next.cmd" : "next";
const cores = Math.max(1, os.cpus().length);
const loadLimit = cores * 1.2;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function availableMemoryMB() {
  if (process.platform !== "darwin") {
    return os.freemem() / (1024 * 1024);
  }
  try {
    const output = execFileSync("vm_stat", { encoding: "utf8" });
    const pageSize = Number(
      output.match(/page size of (\d+) bytes/)?.[1] ?? 4096,
    );
    const pages = (label) =>
      Number(output.match(new RegExp(`${label}:\\s+(\\d+)`))?.[1] ?? 0);
    const available =
      pages("Pages free") +
      pages("Pages inactive") +
      pages("Pages speculative");
    return (available * pageSize) / (1024 * 1024);
  } catch {
    return os.freemem() / (1024 * 1024);
  }
}

function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    for (const value of Object.values(cpu.times)) total += value;
    idle += cpu.times.idle;
  }
  return { idle, total };
}

let previousCpu = cpuTimes();

function systemCpuPercent() {
  const next = cpuTimes();
  const total = next.total - previousCpu.total;
  const idle = next.idle - previousCpu.idle;
  previousCpu = next;
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, (1 - idle / total) * 100));
}

async function measureSystemCpu(ms = 500) {
  const before = cpuTimes();
  await sleep(ms);
  const after = cpuTimes();
  const total = after.total - before.total;
  const idle = after.idle - before.idle;
  return total > 0 ? Math.max(0, Math.min(100, (1 - idle / total) * 100)) : 0;
}

/** Concurrent CPU percentage of a pid tree between two samples. */
function parseCpuSeconds(text) {
  let rest = String(text ?? "").trim();
  let days = 0;
  const dash = rest.indexOf("-");
  if (dash >= 0) {
    days = Number(rest.slice(0, dash)) || 0;
    rest = rest.slice(dash + 1);
  }
  const parts = rest.split(":").map((part) => Number(part) || 0);
  if (parts.length === 3) return days * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return days * 86400 + parts[0] * 60 + parts[1];
  return days * 86400 + (Number(rest) || 0);
}

function readProcessTable() {
  const output = execFileSync(
    "ps",
    ["-axo", "pid=,ppid=,pgid=,time=,rss="],
    { encoding: "utf8" },
  );
  const rows = new Map();
  for (const line of output.split("\n")) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 5) continue;
    const pid = Number(fields[0]);
    const ppid = Number(fields[1]);
    const pgid = Number(fields[2]);
    const cpuTime = parseCpuSeconds(fields[3]);
    const rssKb = Number(fields[4]) || 0;
    if (!Number.isFinite(pid)) continue;
    rows.set(pid, { pid, ppid, pgid, cpuTime, rssKb });
  }
  return rows;
}

function includedPids(rows, rootPid) {
  const included = new Set([rootPid]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const row of rows.values()) {
      if (included.has(row.pid)) continue;
      if (row.pgid === rootPid || included.has(row.ppid)) {
        included.add(row.pid);
        changed = true;
      }
    }
  }
  return included;
}

function groupUsage(rows, previousRows, rootPid, elapsedMs) {
  const included = includedPids(rows, rootPid);
  let rssKb = 0;
  let cpuSeconds = 0;
  for (const pid of included) {
    const row = rows.get(pid);
    if (!row) continue;
    rssKb += row.rssKb;
    const before = previousRows.get(pid)?.cpuTime ?? row.cpuTime;
    cpuSeconds += Math.max(0, row.cpuTime - before);
  }
  const cpuPercent =
    elapsedMs > 0 ? (cpuSeconds * 1000 * 100) / elapsedMs : 0;
  return { cpuPercent, rssKb, processCount: included.size };
}

async function preflight() {
  const cpu = await measureSystemCpu(500);
  const available = availableMemoryMB();
  const load = os.loadavg()[0];
  const reasons = [];
  if (cpu > PREFLIGHT_CPU_LIMIT) reasons.push(`CPU ${cpu.toFixed(0)}% > ${PREFLIGHT_CPU_LIMIT}%`);
  if (available < PREFLIGHT_MIN_AVAILABLE_MB) {
    reasons.push(`available RAM ${available.toFixed(0)} MB < ${PREFLIGHT_MIN_AVAILABLE_MB} MB`);
  }
  if (load > cores * 0.8) reasons.push(`load ${load.toFixed(1)} > ${(cores * 0.8).toFixed(1)}`);
  if (reasons.length > 0) {
    console.error(
      `[dev-guard] Refusing to start: ${reasons.join(" · ")}. ` +
        "Close heavy apps or use the production server.",
    );
    process.exit(2);
  }
  console.log(
    `[dev-guard] Preflight passed: CPU ${cpu.toFixed(0)}% · RAM ${available.toFixed(0)} MB free · load ${load.toFixed(1)}`,
  );
}

await preflight();

const env = {
  ...process.env,
  SENTIO_ALLOW_DEV: "1",
  NODE_OPTIONS: [process.env.NODE_OPTIONS, "--max-old-space-size=768"]
    .filter(Boolean)
    .join(" "),
};
const nextArgs = [
  "dev",
  "-p",
  "3000",
  "-H",
  "0.0.0.0",
  ...process.argv.slice(2),
];

let child;
try {
  if (process.platform === "win32") {
    child = spawn(nextCommand, nextArgs, {
      stdio: "inherit",
      env,
    });
  } else {
    // Low priority keeps the desktop responsive even if a compile spike slips
    // through the sampling window.
    child = spawn("nice", ["-n", "20", nextCommand, ...nextArgs], {
      stdio: "inherit",
      detached: true,
      env,
    });
  }
} catch (error) {
  console.error("[dev-guard] Could not start Next dev:", error);
  process.exit(1);
}

if (!child.pid) {
  console.error("[dev-guard] Could not start Next dev.");
  process.exit(1);
}

child.on("error", (error) => {
  console.error("[dev-guard] Next dev failed to start:", error);
  process.exit(1);
});

let stopping = false;
let monitor = 0;
let sampleCount = 0;
let previousRows = new Map();
let previousAt = Date.now();
let lastMemoryCheckAt = 0;
let lastAvailableMb = Number.POSITIVE_INFINITY;

function killGroup(signal) {
  if (!child.pid) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } else {
      process.kill(-child.pid, signal);
    }
  } catch {
    // Process may already have exited.
  }
}

function stop(code, reason) {
  if (stopping) return;
  stopping = true;
  if (reason) console.error(`\n[dev-guard] ${reason}`);
  clearInterval(monitor);
  killGroup("SIGTERM");
  setTimeout(() => {
    killGroup("SIGKILL");
    process.exit(code);
  }, 400);
}

function check() {
  if (stopping) return;
  sampleCount += 1;
  const now = Date.now();
  const elapsed = Math.max(1, now - previousAt);
  previousAt = now;

  let rows;
  try {
    rows = readProcessTable();
  } catch (error) {
    stop(1, `Could not sample the dev process tree: ${error}. Stopped to stay safe.`);
    return;
  }

  const usage = groupUsage(rows, previousRows, child.pid, elapsed);
  previousRows = rows;

  if (sampleCount % 4 === 0) {
    const cpu = systemCpuPercent();
    if (now - lastMemoryCheckAt > 1000) {
      lastMemoryCheckAt = now;
      lastAvailableMb = availableMemoryMB();
    }
    console.log(
      `[dev-guard] system CPU ${cpu.toFixed(0)}% · dev CPU ${usage.cpuPercent.toFixed(0)}% · RSS ${(usage.rssKb / 1024).toFixed(0)} MB · ${usage.processCount} proc · free ${lastAvailableMb.toFixed(0)} MB`,
    );
    if (cpu > CPU_LIMIT) {
      stop(1, `System CPU ${cpu.toFixed(0)}% exceeded ${CPU_LIMIT}%. Dev server stopped.`);
      return;
    }
  }

  if (usage.cpuPercent > CPU_LIMIT) {
    stop(1, `Dev CPU ${usage.cpuPercent.toFixed(0)}% exceeded ${CPU_LIMIT}%. Dev server stopped.`);
  } else if (usage.rssKb / 1024 > RSS_LIMIT_MB) {
    stop(1, `RSS ${(usage.rssKb / 1024).toFixed(0)} MB exceeded ${RSS_LIMIT_MB} MB. Dev server stopped.`);
  } else if (os.loadavg()[0] > loadLimit) {
    stop(1, `Load ${os.loadavg()[0].toFixed(1)} exceeded ${loadLimit.toFixed(1)}. Dev server stopped.`);
  } else if (now - lastMemoryCheckAt > 1000) {
    lastMemoryCheckAt = now;
    lastAvailableMb = availableMemoryMB();
    if (lastAvailableMb < MIN_AVAILABLE_MB) {
      stop(1, `Available RAM ${lastAvailableMb.toFixed(0)} MB fell below ${MIN_AVAILABLE_MB} MB. Dev server stopped.`);
    }
  }
}

try {
  previousRows = readProcessTable();
} catch (error) {
  console.error("[dev-guard] Could not read the initial process tree:", error);
  killGroup("SIGKILL");
  process.exit(1);
}
monitor = setInterval(check, SAMPLE_INTERVAL_MS);

child.on("exit", (code, signal) => {
  clearInterval(monitor);
  if (!stopping) {
    if (signal) console.error(`[dev-guard] Next dev exited via ${signal}.`);
    process.exit(code ?? 1);
  }
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => stop(0));
}
