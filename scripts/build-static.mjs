#!/usr/bin/env node
/**
 * Builds the static (GitHub Pages) bundle.
 *
 * The full-stack app keeps Next.js route handlers in `src/app/api`. Route
 * handlers cannot exist in a static export, so this script temporarily moves
 * that folder out of the app tree, runs `next build` with the static flag, and
 * restores everything afterwards (even when the build fails).
 */
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = join(root, "src", "app", "api");
const stashDir = join(root, ".static-disabled");
const stashed = join(stashDir, "api");

let moved = false;
function restore() {
  if (!moved) return;
  try {
    if (existsSync(apiDir)) rmSync(apiDir, { recursive: true, force: true });
    renameSync(stashed, apiDir);
  } catch (e) {
    console.error("[build:static] failed to restore src/app/api:", e);
  }
  moved = false;
}

rmSync(join(root, "out"), { recursive: true, force: true });
if (existsSync(apiDir)) {
  mkdirSync(stashDir, { recursive: true });
  rmSync(stashed, { recursive: true, force: true });
  renameSync(apiDir, stashed);
  moved = true;
}

const env = {
  ...process.env,
  NEXT_PUBLIC_STATIC: "1",
  NODE_ENV: "production",
};

const result = spawnSync("npx", ["--no-install", "next", "build"], {
  cwd: root,
  stdio: "inherit",
  env,
  shell: process.platform === "win32",
});

restore();

if (result.status !== 0) {
  console.error("[build:static] next build failed");
  process.exit(result.status ?? 1);
}
console.log("[build:static] static site exported to ./out");
