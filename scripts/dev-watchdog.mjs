#!/usr/bin/env node
/**
 * Runs `next dev` inside a watched process group.
 *
 * Next/Turbopack can spike to 100% CPU during on-demand compilation. This
 * wrapper samples the whole dev process group and kills it if CPU crosses the
 * 65% ceiling or RSS crosses 1.5 GB, so a compile spike can never be left
 * running unnoticed.
 */
import { execFileSync, spawn } from "node:child_process";
import os from "node:os";
import process from "node:process";

const CPU_LIMIT_PERCENT = Number(process.env.DEV_CPU_LIMIT ?? 65);
const RSS_LIMIT_KB = Number(process.env.DEV_RSS_LIMIT_MB ?? 1536) * 1024;
const SAMPLE_INTERVAL_MS = 1000;
const nextCommand = process.platform === "win32" ? "next.cmd" : "next";

const child = spawn(
  nextCommand,
  ["dev", "-p", "3000", "-H", "0.0.0.0", ...process.argv.slice(2)],
  {
    stdio: "inherit",
    detached: process.platform !== "win32",
    env: process.env,
  },
);

if (!child.pid) {
  console.error("[dev-watchdog] Could not start Next dev.");
  process.exit(1);
}

let stopping = false;
let monitor = 0;
let sampleCount = 0;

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
  if (reason) console.error(`\n[dev-watchdog] ${reason}`);
  clearInterval(monitor);
  killGroup("SIGTERM");
  setTimeout(() => {
    killGroup("SIGKILL");
    process.exit(code);
  }, 1200).unref();
}

function sampleGroup() {
  const args =
    process.platform === "win32"
      ? ["-e", "-o", "pgid=,%cpu=,rss="]
      : ["-axo", "pgid=,%cpu=,rss="];
  const output = execFileSync("ps", args, { encoding: "utf8" });
  let cpu = 0;
  let rss = 0;
  for (const line of output.split("\n")) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 3) continue;
    const pgid = Number(fields[0]);
    if (pgid !== child.pid) continue;
    cpu += Number(fields[1]) || 0;
    rss += Number(fields[2]) || 0;
  }
  return { cpu, rss };
}

function check() {
  if (stopping) return;
  sampleCount += 1;
  try {
    const { cpu, rss } = sampleGroup();
    const systemCpu = systemCpuPercent();
    if (sampleCount % 5 === 0) {
      console.log(
        `[dev-watchdog] system CPU ${systemCpu.toFixed(0)}% · dev CPU ${cpu.toFixed(0)}% · RSS ${(rss / 1024).toFixed(0)} MB`,
      );
    }
    if (systemCpu > CPU_LIMIT_PERCENT) {
      stop(
        1,
        `System CPU ${systemCpu.toFixed(0)}% exceeded the ${CPU_LIMIT_PERCENT}% limit. Dev server stopped.`,
      );
    } else if (cpu > CPU_LIMIT_PERCENT) {
      stop(
        1,
        `Dev CPU ${cpu.toFixed(0)}% exceeded the ${CPU_LIMIT_PERCENT}% limit. Dev server stopped.`,
      );
    } else if (rss > RSS_LIMIT_KB) {
      stop(
        1,
        `RSS ${(rss / 1024).toFixed(0)} MB exceeded the ${(RSS_LIMIT_KB / 1024).toFixed(0)} MB limit. Dev server stopped.`,
      );
    }
  } catch (error) {
    console.error("[dev-watchdog] Could not sample processes:", error);
  }
}

monitor = setInterval(check, SAMPLE_INTERVAL_MS);

child.on("exit", (code, signal) => {
  clearInterval(monitor);
  if (!stopping) {
    if (signal) console.error(`[dev-watchdog] Next dev exited via ${signal}.`);
    process.exit(code ?? 1);
  }
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => stop(0));
}
