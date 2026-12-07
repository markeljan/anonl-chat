#!/usr/bin/env bun
/**
 * Mechanical documentation integrity checker for README.md and docs/**\/*.md.
 *
 * Verifies:
 *   (a) Every relative Markdown link and image path resolves in the repo, and
 *       every #anchor resolves to a heading in its target Markdown file.
 *   (b) Every `bun run <script>` named exists in package.json.
 *   (c) Every backtick-quoted repo path that looks like a file
 *       (src/..., docs/..., scripts/...) exists, aside from a small explicit
 *       allowlist for intentional exceptions.
 *   (d) Every app `/api/...` route named maps to a Next.js App Router route file
 *       under src/app/api/.
 *
 * Needs no network and finishes well under a second.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";

export type CheckCategory = "link" | "anchor" | "script" | "path" | "api";

export interface DocIssue {
  file: string;
  line: number;
  category: CheckCategory;
  target: string;
  message: string;
}

export interface MarkdownLinkRef {
  line: number;
  isImage: boolean;
  rawTarget: string;
}

export interface TextRef {
  line: number;
  value: string;
}

export type RouteSegment =
  | { kind: "static"; value: string }
  | { kind: "dynamic" }
  | { kind: "catchall" }
  | { kind: "optional_catchall" };

export interface CompiledApiRoute {
  routeFile: string;
  segments: RouteSegment[];
}

/**
 * Small explicit allowlist for intentional non-existent backtick file paths
 * (e.g. paths documented as intentionally un-checked-in or illustrative examples).
 */
export const BACKTICK_PATH_ALLOWLIST: Readonly<Record<string, string>> = {};

/**
 * Small explicit allowlist for intentional non-route `/api/...` mentions
 * (e.g. upstream API paths or retired routes documented as returning 404).
 */
export const API_ROUTE_ALLOWLIST: Readonly<Record<string, string>> = {
  "/api/v3": "CoinGecko Pro upstream API version prefix, not an app route",
};

const EXTERNAL_SCHEME_RE = /^(?:https?:|mailto:|tel:|data:|javascript:|#)/i;
const APP_HOSTS = new Set(["anonl.fun", "localhost", "127.0.0.1", "[::1]"]);
const FILE_EXT_RE = /\.[a-zA-Z0-9]{1,8}$/;
const LINE_SUFFIX_RE = /:\d+(?:-\d+)?$/;
const HEADING_RE = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;

/**
 * Compute a GitHub-compatible heading slug from raw heading text.
 * Matches github-slugger behavior used by GitHub Markdown rendering:
 * strips inline Markdown syntax, lowercases, removes non-word punctuation
 * (preserving spaces, hyphens, underscores, and Unicode letters/numbers),
 * and converts each space to a hyphen (so `A / B` becomes `a--b`).
 */
export function slugifyHeading(rawText: string): string {
  let text = rawText.trim();
  // Strip markdown images ![alt](url) -> alt and links [label](url) -> label
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  // Process inline code spans separately so literal `<mint>` inside backticks
  // is preserved as code text rather than stripped as an HTML tag.
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] === "`") {
      let ticks = 0;
      while (i + ticks < text.length && text[i + ticks] === "`") ticks += 1;
      const closeIdx = findClosingTicks(text, i + ticks, ticks);
      if (closeIdx !== -1) {
        out += text.slice(i + ticks, closeIdx);
        i = closeIdx + ticks;
        continue;
      }
      out += "`".repeat(ticks);
      i += ticks;
      continue;
    }
    if (text[i] === "<") {
      const closeTag = text.indexOf(">", i + 1);
      if (closeTag !== -1) {
        const inside = text.slice(i + 1, closeTag);
        // Strip real HTML tags like `<br>`, `</span>`, `<code>`, not prose like `< 75`
        if (/^\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^>]*)?\/?$/.test(inside)) {
          i = closeTag + 1;
          continue;
        }
      }
    }
    out += text[i];
    i += 1;
  }
  // Strip emphasis/strikethrough markers
  out = out.replace(/[*~]/g, "");
  out = out.trim().toLowerCase();
  // Keep Unicode letters, numbers, spaces, hyphens, and underscores; drop other punctuation
  out = out.replace(/[^\p{L}\p{N}\s_-]/gu, "");
  // GitHub replaces each space individually with a hyphen
  return out.replace(/ /g, "-");
}

/**
 * Track fenced code blocks line-by-line and yield each line with its 1-based
 * number and whether it lies inside a fenced code block.
 */
export function iterateMarkdownLines(
  markdown: string,
): Array<{ line: number; text: string; inFence: boolean }> {
  const lines = markdown.split(/\r?\n/);
  const result: Array<{ line: number; text: string; inFence: boolean }> = [];
  let fenceChar: "`" | "~" | null = null;
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trimStart();
    if (fenceChar === null) {
      const openMatch = /^(`{3,}|~{3,})/.exec(trimmed);
      if (openMatch) {
        const marker = openMatch[1] ?? "";
        const rest = trimmed.slice(marker.length);
        // Backtick info strings cannot contain backticks in CommonMark
        if (!(marker[0] === "`" && rest.includes("`"))) {
          fenceChar = marker[0] as "`" | "~";
          fenceLen = marker.length;
          result.push({ line: i + 1, text: raw, inFence: true });
          continue;
        }
      }
      result.push({ line: i + 1, text: raw, inFence: false });
    } else {
      const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`);
      result.push({ line: i + 1, text: raw, inFence: true });
      if (closeRe.test(trimmed)) {
        fenceChar = null;
        fenceLen = 0;
      }
    }
  }
  return result;
}

/**
 * Extract the set of GitHub heading anchor slugs for a Markdown document,
 * including `-1`, `-2` suffixes for duplicate headings.
 */
export function extractHeadings(markdown: string): Set<string> {
  const slugs = new Set<string>();
  const counts = new Map<string, number>();

  for (const { text, inFence } of iterateMarkdownLines(markdown)) {
    if (inFence) continue;
    const match = HEADING_RE.exec(text);
    if (!match) continue;
    const base = slugifyHeading(match[2] ?? "");
    if (!base) continue;
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    slugs.add(seen === 0 ? base : `${base}-${seen}`);
  }
  return slugs;
}

/**
 * Replace inline code spans (`` `...` `` or ``` ``...`` ```) on a single line
 * with spaces of equal length so regexes/scanners for prose links skip code.
 */
export function stripInlineCode(line: string): string {
  let out = "";
  let i = 0;
  while (i < line.length) {
    if (line[i] === "`") {
      let ticks = 0;
      while (i + ticks < line.length && line[i + ticks] === "`") ticks += 1;
      const closeIdx = findClosingTicks(line, i + ticks, ticks);
      if (closeIdx !== -1) {
        const spanEnd = closeIdx + ticks;
        out += " ".repeat(spanEnd - i);
        i = spanEnd;
        continue;
      }
      out += "`".repeat(ticks);
      i += ticks;
      continue;
    }
    out += line[i];
    i += 1;
  }
  return out;
}

function findClosingTicks(line: string, start: number, tickCount: number): number {
  let i = start;
  while (i < line.length) {
    if (line[i] === "`") {
      let run = 0;
      while (i + run < line.length && line[i + run] === "`") run += 1;
      if (run === tickCount) return i;
      i += run;
    } else {
      i += 1;
    }
  }
  return -1;
}

/**
 * Extract all inline code span contents from non-fenced lines.
 */
export function extractInlineCodeSpans(markdown: string): TextRef[] {
  const spans: TextRef[] = [];
  for (const { line, text, inFence } of iterateMarkdownLines(markdown)) {
    if (inFence) continue;
    let i = 0;
    while (i < text.length) {
      if (text[i] === "`") {
        let ticks = 0;
        while (i + ticks < text.length && text[i + ticks] === "`") ticks += 1;
        const closeIdx = findClosingTicks(text, i + ticks, ticks);
        if (closeIdx !== -1) {
          let content = text.slice(i + ticks, closeIdx);
          if (
            content.length >= 2 &&
            content.startsWith(" ") &&
            content.endsWith(" ") &&
            content.trim().length > 0
          ) {
            content = content.slice(1, -1);
          }
          spans.push({ line, value: content });
          i = closeIdx + ticks;
          continue;
        }
        i += ticks;
        continue;
      }
      i += 1;
    }
  }
  return spans;
}

/**
 * Extract inline Markdown links (`[label](target)`) and images (`![alt](target)`)
 * as well as reference-style link definitions (`[id]: target`) outside code fences
 * and inline code spans.
 */
export function extractMarkdownLinks(markdown: string): MarkdownLinkRef[] {
  const refs: MarkdownLinkRef[] = [];

  for (const { line, text, inFence } of iterateMarkdownLines(markdown)) {
    if (inFence) continue;
    const cleaned = stripInlineCode(text);

    // Reference-style link definition: [ref]: target "optional title"
    const refDef = /^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)>?/.exec(cleaned);
    if (refDef) {
      refs.push({ line, isImage: false, rawTarget: refDef[1] ?? "" });
      continue;
    }

    let i = 0;
    while (i < cleaned.length) {
      const ch = cleaned[i];
      if (ch === "\\") {
        i += 2;
        continue;
      }
      const isImage = ch === "!" && cleaned[i + 1] === "[";
      if (isImage || ch === "[") {
        const openBracket = isImage ? i + 1 : i;
        const closeBracket = findMatchingBracket(cleaned, openBracket);
        if (closeBracket !== -1 && cleaned[closeBracket + 1] === "(") {
          const closeParen = findMatchingParen(cleaned, closeBracket + 1);
          if (closeParen !== -1) {
            const rawInner = cleaned.slice(closeBracket + 2, closeParen).trim();
            const target = extractLinkDestination(rawInner);
            if (target) {
              refs.push({ line, isImage, rawTarget: target });
            }
            // Also scan inside the label in case of linked image [![alt](img)](href)
            if (!isImage) {
              const innerLabel = cleaned.slice(openBracket + 1, closeBracket);
              if (innerLabel.includes("![")) {
                const nested = extractMarkdownLinks(innerLabel);
                for (const item of nested) {
                  refs.push({ line, isImage: item.isImage, rawTarget: item.rawTarget });
                }
              }
            }
            i = closeParen + 1;
            continue;
          }
        }
      }
      i += 1;
    }
  }
  return refs;
}

function findMatchingBracket(s: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < s.length; i += 1) {
    if (s[i] === "\\") {
      i += 1;
      continue;
    }
    if (s[i] === "[") depth += 1;
    else if (s[i] === "]") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findMatchingParen(s: string, openIdx: number): number {
  let depth = 0;
  let inQuote: '"' | "'" | null = null;
  for (let i = openIdx; i < s.length; i += 1) {
    const c = s[i];
    if (c === "\\") {
      i += 1;
      continue;
    }
    if (inQuote) {
      if (c === inQuote) inQuote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      inQuote = c;
      continue;
    }
    if (c === "(") depth += 1;
    else if (c === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function extractLinkDestination(rawInner: string): string {
  if (!rawInner) return "";
  if (rawInner.startsWith("<")) {
    const end = rawInner.indexOf(">");
    if (end !== -1) return rawInner.slice(1, end).trim();
  }
  // Destination ends at first whitespace (which starts an optional title)
  const wsIdx = rawInner.search(/\s/);
  return wsIdx === -1 ? rawInner : rawInner.slice(0, wsIdx);
}

/**
 * Extract every `bun run <script>` (including `bun --no-env-file run <script>`)
 * across both prose and fenced code blocks.
 */
export function extractBunRunScripts(markdown: string): TextRef[] {
  const results: TextRef[] = [];
  const re = /\bbun(?:\s+--[a-zA-Z0-9-]+)*\s+run\s+([a-zA-Z0-9][a-zA-Z0-9:_-]*)(?=\s|$|[`"'),.;\]])/g;
  const lines = markdown.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i] ?? "";
    let match: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((match = re.exec(text)) !== null) {
      results.push({ line: i + 1, value: match[1] ?? "" });
    }
  }
  return results;
}

/**
 * Extract backtick-quoted repo paths starting with `src/`, `docs/`, or `scripts/`
 * that look like concrete files (not globs, templates, or bare directories).
 */
export function extractBacktickRepoPaths(markdown: string): TextRef[] {
  const results: TextRef[] = [];
  const tokenRe = /(?:^|[\s("'=])(?:\.\/)?((?:src|docs|scripts)\/[^\s`"'(),;]+)/g;

  for (const span of extractInlineCodeSpans(markdown)) {
    let match: RegExpExecArray | null;
    tokenRe.lastIndex = 0;
    while ((match = tokenRe.exec(span.value)) !== null) {
      let candidate = match[1] ?? "";
      // Strip fragment/query and trailing sentence punctuation / line-range suffixes (:123 or :123-456)
      candidate = candidate.replace(/[?#].*$/, "");
      candidate = candidate.replace(/[.,;:]+$/, "");
      candidate = candidate.replace(LINE_SUFFIX_RE, "");

      if (!candidate || candidate.endsWith("/")) continue;
      // Skip globs, angle-bracket placeholders, brace templates, and ellipses
      // (while preserving Next.js catch-all `[...path]` / `[[...path]]` segments).
      if (/[*?<>\{\}…$]/.test(candidate)) continue;
      const withoutCatchall = candidate.replace(/\[{1,2}\.\.\.[^\]]+\]{1,2}/g, "");
      if (withoutCatchall.includes("...")) continue;
      // Must look like a file (have an extension on the basename)
      if (!FILE_EXT_RE.test(candidate)) continue;

      results.push({ line: span.line, value: candidate });
    }
  }
  return results;
}

/**
 * Extract AnOnL.fun `/api/...` route references from Markdown text and code blocks,
 * excluding third-party external URLs (such as superteam.fun or coingecko.com).
 */
export function extractApiRoutes(markdown: string): TextRef[] {
  const results: TextRef[] = [];
  const lines = markdown.split(/\r?\n/);
  // Matches optional host/var prefix followed by /api/...
  const re =
    /(https?:\/\/[^\s"'`<>()]+?|\$[A-Za-z_][A-Za-z0-9_]*|[A-Za-z0-9_.-]+\.[A-Za-z]{2,})?(\/api(?:\/[^\s"'`<>()?,;|]*)?)/g;

  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i] ?? "";
    let match: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((match = re.exec(text)) !== null) {
      const prefix = match[1] ?? "";
      const rawPath = match[2] ?? "";
      const matchStart = match.index;

      // Ignore `/api/...` when it is part of a file path like `src/app/api/...`
      const beforeChar = matchStart > 0 ? text[matchStart - 1] : "";
      if (!prefix && /[A-Za-z0-9_./-]/.test(beforeChar)) {
        continue;
      }

      // If preceded by a URL/domain prefix, only check AnOnL.fun / loopback hosts
      if (prefix) {
        if (prefix.startsWith("http://") || prefix.startsWith("https://")) {
          try {
            const url = new URL(prefix);
            const host = url.hostname.toLowerCase();
            if (!APP_HOSTS.has(host)) continue;
          } catch {
            continue;
          }
        } else if (prefix.startsWith("$")) {
          // Shell vars like $B or $P point at our app; check the variable's context
          // (e.g. COINGECKO_PRO_BASE_URL=$R/api/v3 is caught via API_ROUTE_ALLOWLIST or var context)
          const beforePrefix = text.slice(Math.max(0, matchStart - 32), matchStart);
          if (/COINGECKO_PRO_BASE_URL=$/.test(beforePrefix)) continue;
        } else {
          // Bare domain like superteam.fun/api/... or pro-api.coingecko.com/api/...
          const host = prefix.toLowerCase();
          if (!APP_HOSTS.has(host)) continue;
        }
      }

      // Skip bare `/api` without a sub-route (e.g. "Paths are relative to `/api`.")
      if (rawPath === "/api" || rawPath === "/api/") continue;

      // Clean trailing punctuation, markdown escapes, and quote artifacts
      // while preserving wildcard suffixes like `/...` and balanced `[...path]` / `{id}` segments.
      let cleaned = rawPath;
      if (!cleaned.endsWith("/...")) {
        cleaned = cleaned.replace(/[.,:;!?)`'"\\]+$/, "");
      }
      // Trim unbalanced trailing bracket or brace
      while (cleaned.endsWith("]") && countChar(cleaned, "]") > countChar(cleaned, "[")) {
        cleaned = cleaned.slice(0, -1);
      }
      while (cleaned.endsWith("}") && countChar(cleaned, "}") > countChar(cleaned, "{")) {
        cleaned = cleaned.slice(0, -1);
      }
      // Decode URL-encoded brackets like %5Bid%5D
      try {
        cleaned = decodeURIComponent(cleaned);
      } catch {
        // Keep as-is if not valid percent encoding
      }

      // Skip bare generic placeholder like `/api/...`
      if (cleaned === "/api/..." || cleaned === "/api/*" || cleaned === "/api/…") continue;

      results.push({ line: i + 1, value: cleaned });
    }
  }
  return results;
}

function countChar(s: string, ch: string): number {
  let count = 0;
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === ch) count += 1;
  }
  return count;
}

/**
 * Discover and compile all Next.js App Router API routes under `src/app/api`.
 */
export function discoverApiRoutes(repoRoot: string): CompiledApiRoute[] {
  const apiDir = join(repoRoot, "src", "app", "api");
  if (!existsSync(apiDir)) return [];
  const routeFiles: string[] = [];

  function walk(dir: string): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && /^route\.(?:ts|tsx|js|mjs)$/.test(entry.name)) {
        routeFiles.push(full);
      }
    }
  }

  walk(apiDir);
  routeFiles.sort();

  return routeFiles.map((full) => {
    const relDir = relative(apiDir, dirname(full));
    const rawSegments = relDir ? relDir.split(sep).filter(Boolean) : [];
    const segments: RouteSegment[] = rawSegments.map((seg) => {
      if (seg.startsWith("[[...") && seg.endsWith("]]")) {
        return { kind: "optional_catchall" };
      }
      if (seg.startsWith("[...") && seg.endsWith("]")) {
        return { kind: "catchall" };
      }
      if (seg.startsWith("[") && seg.endsWith("]")) {
        return { kind: "dynamic" };
      }
      return { kind: "static", value: seg };
    });
    return {
      routeFile: relative(repoRoot, full).split(sep).join("/"),
      segments,
    };
  });
}

/**
 * Check whether an `/api/...` path matches any compiled Next.js API route.
 * Supports concrete examples, dynamic segments (`[id]`, `{id}`, `<id>`),
 * catch-all prefixes (`/api/cg-live/`, `/api/cg-live/*`, `/api/cg-live/...`),
 * and optional catch-all routes (`/api/board`, `/api/board/feed`).
 */
export function matchesApiRoute(apiPath: string, routes: readonly CompiledApiRoute[]): boolean {
  const trimmed = apiPath.replace(/^\/api\/?/, "");
  const isWildcardPrefix =
    apiPath.endsWith("/") ||
    apiPath.endsWith("/*") ||
    apiPath.endsWith("/...") ||
    apiPath.endsWith("/…");

  const rawParts = trimmed
    .replace(/(?:\/\*|\/\.\.\.|\/…|\/)$/, "")
    .split("/")
    .filter(Boolean);

  if (rawParts.length === 0) return false;

  // Reject path traversal sequences only when checking normal routes; however,
  // docs like SECURITY_AUDIT_2.md intentionally document `/api/cg-live/..` tests
  // against the catch-all handler, which Next.js still routes to `[...path]`.
  for (const route of routes) {
    if (matchSegments(rawParts, route.segments, isWildcardPrefix)) {
      return true;
    }
  }
  return false;
}

function matchSegments(
  parts: readonly string[],
  pattern: readonly RouteSegment[],
  isWildcardPrefix: boolean,
): boolean {
  let pi = 0;
  let si = 0;

  while (si < pattern.length) {
    const seg = pattern[si]!;
    if (seg.kind === "optional_catchall") {
      return true;
    }
    if (seg.kind === "catchall") {
      // Matches 1+ segments, OR 0 segments when the doc used a wildcard prefix
      // like `/api/cg-live/` or `/api/cg-live/*` or `/api/cg-live/...`
      return pi < parts.length || isWildcardPrefix;
    }
    if (pi >= parts.length) {
      // Wildcard prefix like `/api/actions/*` matches routes under `/api/actions/...`
      return isWildcardPrefix;
    }
    if (seg.kind === "static") {
      if (parts[pi] !== seg.value) return false;
      pi += 1;
      si += 1;
      continue;
    }
    // Dynamic segment `[id]` matches any single non-empty segment
    pi += 1;
    si += 1;
  }

  return pi === parts.length;
}

/**
 * Find README.md and all `*.md` files recursively under `docs/`.
 */
export function collectDocFiles(repoRoot: string): string[] {
  const files: string[] = [];
  const readme = join(repoRoot, "README.md");
  if (existsSync(readme)) files.push(readme);

  const docsDir = join(repoRoot, "docs");
  if (existsSync(docsDir)) {
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile() && entry.name.endsWith(".md")) {
          files.push(full);
        }
      }
    };
    walk(docsDir);
  }

  files.sort();
  return files;
}

export interface CheckContext {
  repoRoot: string;
  scripts: ReadonlySet<string>;
  apiRoutes: readonly CompiledApiRoute[];
  headingCache: Map<string, Set<string>>;
  backtickPathAllowlist?: Readonly<Record<string, string>>;
  apiRouteAllowlist?: Readonly<Record<string, string>>;
}

function getHeadingsForFile(absPath: string, cache: Map<string, Set<string>>): Set<string> {
  const cached = cache.get(absPath);
  if (cached) return cached;
  const content = readFileSync(absPath, "utf8");
  const headings = extractHeadings(content);
  cache.set(absPath, headings);
  return headings;
}

/**
 * Run all four checks on a single Markdown file.
 */
export function checkMarkdownFile(absFilePath: string, ctx: CheckContext): DocIssue[] {
  const issues: DocIssue[] = [];
  const relFile = relative(ctx.repoRoot, absFilePath).split(sep).join("/");
  const markdown = readFileSync(absFilePath, "utf8");
  const pathAllow = ctx.backtickPathAllowlist ?? BACKTICK_PATH_ALLOWLIST;
  const apiAllow = ctx.apiRouteAllowlist ?? API_ROUTE_ALLOWLIST;

  // (a) Relative links, images, and #anchors
  for (const link of extractMarkdownLinks(markdown)) {
    const raw = link.rawTarget;
    if (!raw || raw.startsWith("//")) continue;
    if (/^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(raw)) continue;

    const hashIdx = raw.indexOf("#");
    const pathAndQuery = hashIdx === -1 ? raw : raw.slice(0, hashIdx);
    const rawAnchor = hashIdx === -1 ? "" : raw.slice(hashIdx + 1);
    const queryIdx = pathAndQuery.indexOf("?");
    const rawPathPart = queryIdx === -1 ? pathAndQuery : pathAndQuery.slice(0, queryIdx);

    let decodedPath = rawPathPart;
    try {
      decodedPath = decodeURIComponent(rawPathPart);
    } catch {
      // Keep rawPathPart if malformed percent encoding
    }

    let decodedAnchor = rawAnchor;
    try {
      decodedAnchor = decodeURIComponent(rawAnchor);
    } catch {
      // Keep rawAnchor
    }

    let targetAbs: string;
    if (!decodedPath) {
      // Same-file anchor `#heading`
      targetAbs = absFilePath;
    } else {
      targetAbs = resolve(dirname(absFilePath), decodedPath);
      const relToRoot = relative(ctx.repoRoot, targetAbs);
      if (relToRoot.startsWith("..") || relToRoot.includes(`..${sep}`)) {
        issues.push({
          file: relFile,
          line: link.line,
          category: "link",
          target: raw,
          message: `Relative link escapes repository root: ${raw}`,
        });
        continue;
      }

      if (!existsSync(targetAbs)) {
        issues.push({
          file: relFile,
          line: link.line,
          category: "link",
          target: raw,
          message: `${link.isImage ? "Image" : "Link"} target does not exist: ${raw}`,
        });
        continue;
      }

      const st = statSync(targetAbs);
      if (link.isImage && !st.isFile()) {
        issues.push({
          file: relFile,
          line: link.line,
          category: "link",
          target: raw,
          message: `Image target is not a file: ${raw}`,
        });
        continue;
      }
      if (decodedAnchor && !st.isFile()) {
        issues.push({
          file: relFile,
          line: link.line,
          category: "anchor",
          target: raw,
          message: `Anchor target is not a file: ${raw}`,
        });
        continue;
      }
    }

    if (decodedAnchor) {
      if (extname(targetAbs).toLowerCase() === ".md") {
        const headings = getHeadingsForFile(targetAbs, ctx.headingCache);
        const normalizedAnchor = decodedAnchor.toLowerCase();
        if (!headings.has(normalizedAnchor)) {
          issues.push({
            file: relFile,
            line: link.line,
            category: "anchor",
            target: raw,
            message: `Heading anchor #${decodedAnchor} not found in ${relative(ctx.repoRoot, targetAbs).split(sep).join("/")}`,
          });
        }
      }
    }
  }

  // (b) `bun run <script>` references
  for (const ref of extractBunRunScripts(markdown)) {
    if (!ctx.scripts.has(ref.value)) {
      issues.push({
        file: relFile,
        line: ref.line,
        category: "script",
        target: `bun run ${ref.value}`,
        message: `package.json has no script named "${ref.value}"`,
      });
    }
  }

  // (c) Backtick-quoted repo file paths (src/..., docs/..., scripts/...)
  for (const ref of extractBacktickRepoPaths(markdown)) {
    if (Object.prototype.hasOwnProperty.call(pathAllow, ref.value)) continue;
    const absPath = resolve(ctx.repoRoot, ref.value);
    if (!existsSync(absPath) || !statSync(absPath).isFile()) {
      issues.push({
        file: relFile,
        line: ref.line,
        category: "path",
        target: ref.value,
        message: `Backtick repo file path does not exist: ${ref.value}`,
      });
    }
  }

  // (d) `/api/...` route references
  for (const ref of extractApiRoutes(markdown)) {
    if (Object.prototype.hasOwnProperty.call(apiAllow, ref.value)) continue;
    if (!matchesApiRoute(ref.value, ctx.apiRoutes)) {
      issues.push({
        file: relFile,
        line: ref.line,
        category: "api",
        target: ref.value,
        message: `No App Router route file under src/app/api/ matches ${ref.value}`,
      });
    }
  }

  return issues;
}

export interface DocsQaResult {
  filesChecked: number;
  issues: DocIssue[];
  durationMs: number;
}

/**
 * Run the full mechanical documentation check against `repoRoot`.
 */
export function runDocsQa(
  repoRoot: string,
  options?: {
    backtickPathAllowlist?: Readonly<Record<string, string>>;
    apiRouteAllowlist?: Readonly<Record<string, string>>;
  },
): DocsQaResult {
  const started = performance.now();
  const pkgPath = join(repoRoot, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
    scripts?: Record<string, string>;
  };
  const scripts = new Set(Object.keys(pkg.scripts ?? {}));
  const apiRoutes = discoverApiRoutes(repoRoot);
  const files = collectDocFiles(repoRoot);
  const ctx: CheckContext = {
    repoRoot,
    scripts,
    apiRoutes,
    headingCache: new Map(),
    backtickPathAllowlist: options?.backtickPathAllowlist,
    apiRouteAllowlist: options?.apiRouteAllowlist,
  };

  const issues: DocIssue[] = [];
  for (const file of files) {
    issues.push(...checkMarkdownFile(file, ctx));
  }

  return {
    filesChecked: files.length,
    issues,
    durationMs: Math.round(performance.now() - started),
  };
}

export function formatIssues(issues: readonly DocIssue[]): string {
  return issues
    .map((issue) => `${issue.file}:${issue.line} [${issue.category}] ${issue.message}`)
    .join("\n");
}

// Keep EXTERNAL_SCHEME_RE referenced for future callers/lint cleanliness
void EXTERNAL_SCHEME_RE;

if (import.meta.main) {
  const repoRoot = resolve(process.cwd());
  const result = runDocsQa(repoRoot);
  if (result.issues.length > 0) {
    console.error(
      `qa:docs FAILED — ${result.issues.length} broken reference(s) across ${result.filesChecked} Markdown files (${result.durationMs}ms):\n`,
    );
    console.error(formatIssues(result.issues));
    process.exit(1);
  }
  console.log(
    `qa:docs OK — ${result.filesChecked} Markdown files checked, 0 broken references (${result.durationMs}ms).`,
  );
}
