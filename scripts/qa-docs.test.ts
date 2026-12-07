import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  discoverApiRoutes,
  extractApiRoutes,
  extractBacktickRepoPaths,
  extractBunRunScripts,
  extractHeadings,
  extractMarkdownLinks,
  matchesApiRoute,
  runDocsQa,
  slugifyHeading,
} from "./qa-docs";

const tempDirs: string[] = [];

function makeTempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "anonl-qa-docs-"));
  tempDirs.push(dir);
  return dir;
}

function writeRepoFile(root: string, relPath: string, content: string): void {
  const full = join(root, relPath);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, content, "utf8");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("slugifyHeading and extractHeadings", () => {
  test("matches GitHub slugification for punctuation, spaced slashes, and backtick angle brackets", () => {
    expect(slugifyHeading("Long-tail pool scanner (`/scan`)")).toBe("long-tail-pool-scanner-scan");
    expect(slugifyHeading("Token dossier (`/token <mint>`)")).toBe("token-dossier-token-mint");
    expect(slugifyHeading("Open item: STEADY / SOL not reproduced")).toBe(
      "open-item-steady--sol-not-reproduced",
    );
    expect(slugifyHeading("4. What role does Coingecko API play in your project? *(text, required)*")).toBe(
      "4-what-role-does-coingecko-api-play-in-your-project-text-required",
    );
    expect(slugifyHeading("See [Guide](guide.md) <span>now</span>")).toBe("see-guide-now");
  });

  test("extracts headings outside fenced blocks and disambiguates duplicates", () => {
    const md = [
      "# Title",
      "## Limits",
      "```md",
      "## Not a real heading",
      "```",
      "## Limits",
      "~~~sh",
      "# comment inside tilde fence",
      "~~~",
      "### Limits",
    ].join("\n");

    const headings = extractHeadings(md);
    expect(headings.has("title")).toBe(true);
    expect(headings.has("limits")).toBe(true);
    expect(headings.has("limits-1")).toBe(true);
    expect(headings.has("limits-2")).toBe(true);
    expect(headings.has("not-a-real-heading")).toBe(false);
    expect(headings.has("comment-inside-tilde-fence")).toBe(false);
  });
});

describe("extractMarkdownLinks", () => {
  test("parses links, images, linked images, titles, and reference defs while ignoring code", () => {
    const md = [
      "See [guide](docs/GUIDE.md#top) and ![shot](img/a.png?raw=1).",
      "[![thumb](img/thumb.png)](docs/GALLERY.md \"Open gallery\")",
      "Dynamic [route](src/app/api/bin/[id]/verify/route.ts) and [encoded](src/app/api/bin/%5Bid%5D/verify/route.ts).",
      "Ignore `[fake](missing.md)` and ``![nope](missing.png)`` in inline code.",
      "```md",
      "[fenced](also-missing.md)",
      "```",
      "[ref-link]: docs/REF.md#sec",
    ].join("\n");

    const links = extractMarkdownLinks(md);
    expect(links).toEqual([
      { line: 1, isImage: false, rawTarget: "docs/GUIDE.md#top" },
      { line: 1, isImage: true, rawTarget: "img/a.png?raw=1" },
      { line: 2, isImage: false, rawTarget: "docs/GALLERY.md" },
      { line: 2, isImage: true, rawTarget: "img/thumb.png" },
      { line: 3, isImage: false, rawTarget: "src/app/api/bin/[id]/verify/route.ts" },
      { line: 3, isImage: false, rawTarget: "src/app/api/bin/%5Bid%5D/verify/route.ts" },
      { line: 8, isImage: false, rawTarget: "docs/REF.md#sec" },
    ]);
  });
});

describe("extractBunRunScripts", () => {
  test("extracts script names across prose and fences including --no-env-file, skipping placeholders", () => {
    const md = [
      "Run `bun run qa:docs` or `bun --no-env-file run check:deploy -- --read-only`.",
      "Placeholder `bun run <script>` should be ignored.",
      "```bash",
      "bun run build && bun run smoke",
      "bun run agent:scout -- --once",
      "```",
    ].join("\n");

    expect(extractBunRunScripts(md)).toEqual([
      { line: 1, value: "qa:docs" },
      { line: 1, value: "check:deploy" },
      { line: 4, value: "build" },
      { line: 4, value: "smoke" },
      { line: 5, value: "agent:scout" },
    ]);
  });
});

describe("extractBacktickRepoPaths", () => {
  test("extracts concrete repo file paths and strips line suffixes while skipping globs and directories", () => {
    const md = [
      "Check `src/lib/coingecko/pool-scan.ts:272-304` and `node scripts/qa/chat.mjs`.",
      "Catch-all `src/app/api/cg-live/[...path]/route.ts` and `docs/submission/JUDGING.md#track-lens`.",
      "Skip globs `src/lib/coingecko/**`, `docs/qa/scout-card-*.png`, templates `src/lib/<name>.ts`,",
      "ellipses `src/lib/.../foo.ts`, bare dirs `docs/qa/scout-scorecard/` and `src/app/api/mcp`.",
      "```sh",
      "cat src/not-inline-backtick.ts",
      "```",
    ].join("\n");

    expect(extractBacktickRepoPaths(md)).toEqual([
      { line: 1, value: "src/lib/coingecko/pool-scan.ts" },
      { line: 1, value: "scripts/qa/chat.mjs" },
      { line: 2, value: "src/app/api/cg-live/[...path]/route.ts" },
      { line: 2, value: "docs/submission/JUDGING.md" },
    ]);
  });
});

describe("extractApiRoutes and matchesApiRoute", () => {
  test("extracts app routes and skips external origins and source file paths", () => {
    const md = [
      "GET `/api/mcp` and `https://anonl.fun/api/rwa/circle-internet-group?foo=1`.",
      "Local `http://127.0.0.1:3000/api/actions/swap` and `$B/api/bin/{id}/anchor`.",
      "Wildcards `/api/cg-live/*`, `/api/cg-live/...`, `/api/coingecko/[...path]`.",
      "Ignore external https://superteam.fun/api/listings/details/long-tail and https://pro-api.coingecko.com/api/v3/ping.",
      "Ignore upstream proxy `COINGECKO_PRO_BASE_URL=$R/api/v3`.",
      "Ignore file path `src/app/api/scout/tick/route.ts` and bare `/api`.",
    ].join("\n");

    expect(extractApiRoutes(md)).toEqual([
      { line: 1, value: "/api/mcp" },
      { line: 1, value: "/api/rwa/circle-internet-group" },
      { line: 2, value: "/api/actions/swap" },
      { line: 2, value: "/api/bin/{id}/anchor" },
      { line: 3, value: "/api/cg-live/*" },
      { line: 3, value: "/api/cg-live/..." },
      { line: 3, value: "/api/coingecko/[...path]" },
    ]);
  });

  test("matches static, dynamic, catch-all, and optional catch-all Next.js App Router routes", () => {
    const root = makeTempRepo();
    writeRepoFile(root, "src/app/api/mcp/route.ts", "export {};\n");
    writeRepoFile(root, "src/app/api/bin/[id]/verify/route.ts", "export {};\n");
    writeRepoFile(root, "src/app/api/cg-live/[...path]/route.ts", "export {};\n");
    writeRepoFile(root, "src/app/api/board/[[...path]]/route.ts", "export {};\n");

    const routes = discoverApiRoutes(root);
    expect(matchesApiRoute("/api/mcp", routes)).toBe(true);
    expect(matchesApiRoute("/api/bin/abc-123/verify", routes)).toBe(true);
    expect(matchesApiRoute("/api/bin/{id}/verify", routes)).toBe(true);
    expect(matchesApiRoute("/api/bin/[id]/verify", routes)).toBe(true);
    expect(matchesApiRoute("/api/cg-live/rwa/crcl/trades", routes)).toBe(true);
    expect(matchesApiRoute("/api/cg-live/", routes)).toBe(true);
    expect(matchesApiRoute("/api/cg-live/*", routes)).toBe(true);
    expect(matchesApiRoute("/api/cg-live/...", routes)).toBe(true);
    expect(matchesApiRoute("/api/cg-live/[...path]", routes)).toBe(true);
    // Required catch-all `[...path]` does not handle bare `/api/cg-live`
    expect(matchesApiRoute("/api/cg-live", routes)).toBe(false);
    // Optional catch-all `[[...path]]` handles both bare `/api/board` and nested segments
    expect(matchesApiRoute("/api/board", routes)).toBe(true);
    expect(matchesApiRoute("/api/board/feed", routes)).toBe(true);
    // Non-existent routes must fail
    expect(matchesApiRoute("/api/nope", routes)).toBe(false);
    expect(matchesApiRoute("/api/bin/only-one-segment", routes)).toBe(false);
  });
});

describe("runDocsQa end-to-end on fixture repository", () => {
  test("passes on a valid repo and catches every category of broken reference", () => {
    const root = makeTempRepo();
    writeRepoFile(
      root,
      "package.json",
      JSON.stringify({ scripts: { build: "next build", "qa:docs": "bun scripts/qa-docs.ts" } }),
    );
    writeRepoFile(root, "src/lib/real.ts", "export const ok = true;\n");
    writeRepoFile(root, "src/app/api/health/route.ts", "export {};\n");
    writeRepoFile(root, "public/shot.png", "png");
    writeRepoFile(
      root,
      "docs/GUIDE.md",
      ["# Guide", "", "## Deep Dive (`/scan`)", "", "See `src/lib/real.ts` and `/api/health`."].join(
        "\n",
      ),
    );
    writeRepoFile(
      root,
      "README.md",
      [
        "# Demo",
        "",
        "Read [the guide](docs/GUIDE.md#deep-dive-scan) and ![shot](public/shot.png?raw=1).",
        "Run `bun run build` and `bun run qa:docs`.",
      ].join("\n"),
    );

    const clean = runDocsQa(root);
    expect(clean.filesChecked).toBe(2);
    expect(clean.issues).toEqual([]);

    // Now break one of every category and verify each is caught
    writeRepoFile(
      root,
      "docs/BROKEN.md",
      [
        "# Broken doc",
        "",
        "Dead [link](missing.md) and ![bad image](missing.png).",
        "Bad anchor [here](GUIDE.md#no-such-heading) and [self](#also-missing).",
        "Escaping [root](../../../etc/hosts).",
        "Bad script `bun run does:not:exist`.",
        "Missing file `src/lib/ghost.ts` and allowed `src/lib/allowed.ts`.",
        "Missing API `/api/does-not-exist`.",
      ].join("\n"),
    );

    const failed = runDocsQa(root, {
      backtickPathAllowlist: { "src/lib/allowed.ts": "intentional test exception" },
    });

    const summary = failed.issues.map((i) => `${i.file}:${i.line}:${i.category}:${i.target}`);
    expect(summary).toEqual([
      "docs/BROKEN.md:3:link:missing.md",
      "docs/BROKEN.md:3:link:missing.png",
      "docs/BROKEN.md:4:anchor:GUIDE.md#no-such-heading",
      "docs/BROKEN.md:4:anchor:#also-missing",
      "docs/BROKEN.md:5:link:../../../etc/hosts",
      "docs/BROKEN.md:6:script:bun run does:not:exist",
      "docs/BROKEN.md:7:path:src/lib/ghost.ts",
      "docs/BROKEN.md:8:api:/api/does-not-exist",
    ]);
  });
});
