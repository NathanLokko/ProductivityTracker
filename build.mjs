import * as esbuild from "esbuild";
import { copyFileSync, mkdirSync, existsSync } from "fs";
import { join } from "path";

const dist = "dist";

// Bundle each entry point
const entries = [
  { in: "src/background.ts", out: "background" },
  { in: "src/content.ts", out: "content" },
  { in: "src/popup.ts", out: "popup" },
  { in: "src/dashboard.ts", out: "dashboard" },
  { in: "src/analytics.ts", out: "analytics" },
];

await esbuild.build({
  entryPoints: entries.map((e) => ({ in: e.in, out: e.out })),
  bundle: true,
  outdir: dist,
  format: "iife",
  target: "chrome120",
  minify: false,
});

// Copy static files
const statics = [
  "manifest.json",
  "src/popup.html",
  "src/popup.css",
  "src/dashboard.html",
  "src/dashboard.css",
  "src/analytics.html",
  "src/analytics.css",
];

if (!existsSync(dist)) mkdirSync(dist);

for (const f of statics) {
  const name = f.includes("/") ? f.split("/").pop() : f;
  copyFileSync(f, join(dist, name));
}

console.log("Build complete → dist/");
