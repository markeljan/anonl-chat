import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const src = resolve(process.cwd(), "node_modules/@wterm/core/wasm/wterm.wasm");
const dest = resolve(process.cwd(), "public/wterm.wasm");

if (existsSync(src)) {
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  console.log("[postinstall] Copied wterm.wasm -> public/wterm.wasm");
} else {
  console.warn("[postinstall] @wterm/core/wasm/wterm.wasm not found yet; skipping copy");
}
