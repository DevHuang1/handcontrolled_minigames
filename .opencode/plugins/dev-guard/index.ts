import { Plugin } from "@opencode/plugin"

/**
 * dev-guard
 *
 * Hard block for the Next.js dev server in this project.
 *
 * Why: Turbopack dev compilation of the three.js / MediaPipe / face-api graph
 * has repeatedly saturated every CPU core and exhausted memory on this Mac,
 * to the point where the desktop stops accepting input. This guard is
 * intentionally non-approvable. Opt in only by including `SENTIO_ALLOW_DEV=1`
 * in the command and accepting that the repo watchdog still kills it above
 * 45% CPU.
 *
 * Layers:
 *   - next.config.ts refuses to load for `next dev` (covers direct commands)
 *   - scripts/dev-watchdog.mjs refuses unless SENTIO_ALLOW_DEV=1
 *   - this plugin blocks agent-issued dev commands before execution
 */

const DEV_COMMAND_PATTERNS: readonly RegExp[] = [
  // next dev, npx next dev, pnpm exec next dev, ...
  /(?:^|[\s;&|])(?:(?:npx|bunx)\s+(?:--yes\s+)?|(?:pnpm|yarn)\s+exec\s+)?next\s+dev(?:\s|$)/i,
  // Bare `next` is an alias for `next dev`; flags before the end are allowed.
  /(?:^|[\s;&|])(?:(?:npx|bunx)\s+(?:--yes\s+)?)?next(?:\s+--?[^\s;&|]+)*\s*(?:$|[;&|])/i,
  // npm run dev / pnpm dev / yarn dev / bun run dev
  /(?:^|[\s;&|])(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?dev(?::[\w.-]+)?(?:\s|$)/i,
  // Direct invocation of the Next binary in the project.
  /(?:^|[\s;&|])(?:\.\/)?node_modules\/\.bin\/next\s+dev(?:\s|$)/i,
]

const ALLOW_OVERRIDE = /SENTIO_ALLOW_DEV\s*=\s*1(?:\s|$)/

function findDevCommand(value: string): string | undefined {
  if (ALLOW_OVERRIDE.test(value)) return undefined
  // Commit messages and docs often mention the dev command; git/gh are not
  // dev-server invocations themselves.
  if (/^\s*(?:git|gh)(?:\s|$)/i.test(value)) return undefined
  return DEV_COMMAND_PATTERNS.find((pattern) => pattern.test(value))?.source
}

function scanCommands(value: unknown, key = "", depth = 0): string | undefined {
  if (depth > 6) return undefined

  if (typeof value === "string") {
    if (!/(?:command|cmd|script|shell)/i.test(key)) return undefined
    return findDevCommand(value)
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = scanCommands(item, key, depth + 1)
      if (hit) return hit
    }
    return undefined
  }

  if (value && typeof value === "object") {
    for (const [childKey, childValue] of Object.entries(value)) {
      const hit = scanCommands(childValue, childKey, depth + 1)
      if (hit) return hit
    }
  }

  return undefined
}

const DENIAL =
  "[dev-guard] The Next.js dev server is disabled in this project. " +
  "Turbopack dev compilation has repeatedly pegged every CPU core and frozen " +
  "the desktop. Use `npm run build` and `npm run start` instead. " +
  "Deliberate override: `SENTIO_ALLOW_DEV=1 npm run dev` (the repo watchdog " +
  "still kills it above 45% CPU / 1 GB RSS)."

export default Plugin.define({
  id: "dev-guard",
  async setup(ctx) {
    await ctx.tool.hook("execute.before", async (event) => {
      const tool = String(event.tool).toLowerCase()
      const input = (event.input ?? {}) as Record<string, unknown>

      if (tool === "shell" || tool === "bash") {
        const command = String(input.command ?? input.cmd ?? input.script ?? "")
        if (findDevCommand(command)) throw new Error(DENIAL)
        return
      }

      const hit = scanCommands(input)
      if (hit) throw new Error(DENIAL)
    })

    await ctx.permission.hook("evaluate", async (event) => {
      if (event.effect === "deny") return
      if (event.action !== "shell") return

      for (const resource of event.resources) {
        if (findDevCommand(String(resource))) {
          event.effect = "deny"
          event.message = DENIAL
          return
        }
      }
    })
  },
})
