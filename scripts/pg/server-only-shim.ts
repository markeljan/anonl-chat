/** Bun preload for plain `bun` processes that import server modules: `server-only` is a no-op. */
import { plugin } from "bun";

plugin({
  name: "server-only-shim",
  setup(build) {
    build.module("server-only", () => ({ contents: "export {};", loader: "js" }));
  },
});
