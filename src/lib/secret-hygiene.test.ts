import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** Server-only env names from AGENTS.md section 4. Must never appear in `'use client'` files. */
const SERVER_ONLY_ENV_NAMES = [
  "COINGECKO_API_KEY",
  "CDP_API_KEY_ID",
  "CDP_API_KEY_SECRET",
  "PRIVY_APP_SECRET",
  "KEEPER_SOLANA_PRIVATE_KEY",
  "DATABASE_URL",
] as const;

function isTestFile(path: string): boolean {
  return /\.test\.(ts|tsx)$/.test(path);
}

function isClientModule(source: string): boolean {
  const withoutBom = source.replace(/^\uFEFF/, "");
  const withoutLeadingComments = withoutBom.replace(
    /^(?:\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*))*/,
    "",
  );
  return /^["']use client["']\s*;?/.test(withoutLeadingComments);
}

function startsWithServerOnlyImport(source: string): boolean {
  return /^\s*import\s+["']server-only["']\s*;/.test(source.replace(/^\uFEFF/, ""));
}

async function listedSourceFiles(): Promise<string[]> {
  const files: string[] = [];
  const glob = new Glob("src/**/*.{ts,tsx}");
  for await (const file of glob.scan({ cwd: process.cwd(), onlyFiles: true })) {
    files.push(file);
  }
  return files.sort();
}

describe("secret hygiene (AGENTS.md §4)", () => {
  test("tracks the server-only env names listed in AGENTS.md section 4", async () => {
    const agentsMd = await readFile(join(process.cwd(), "AGENTS.md"), "utf8");
    const section = agentsMd.split("## 4.")[1]?.split("## 5.")[0] ?? "";
    expect(section.length).toBeGreaterThan(0);
    for (const name of SERVER_ONLY_ENV_NAMES) {
      expect(section).toContain(name);
    }
  });

  test("no file with 'use client' references server-only env names", async () => {
    const violations: string[] = [];
    for (const file of await listedSourceFiles()) {
      const source = await readFile(file, "utf8");
      if (!isClientModule(source)) continue;
      for (const name of SERVER_ONLY_ENV_NAMES) {
        if (source.includes(name)) {
          violations.push(`${file} references ${name}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  test("every file reading process.env.COINGECKO_API_KEY starts with import \"server-only\"", async () => {
    const envName = "COINGECKO_API_KEY";
    const needle = `process.env.${envName}`;
    const violations: string[] = [];
    for (const file of await listedSourceFiles()) {
      if (isTestFile(file)) continue;
      const source = await readFile(file, "utf8");
      if (!source.includes(needle)) continue;
      if (!startsWithServerOnlyImport(source)) {
        violations.push(file);
      }
    }
    expect(violations).toEqual([]);
  });

  /**
   * Runtime secrets that are not in AGENTS.md §4 (that list is the CoinGecko / CDP / Privy /
   * keeper / database set). Files that read these must still start with `import "server-only"`.
   */
  const RUNTIME_SECRET_ENV_NAMES = [
    "CRON_SECRET",
    "BIN_MODERATOR_KEY",
    "FEE_ADMIN_KEY",
    "RAW_BIN_VAULT_KEY",
  ] as const;

  test("every file reading process.env of runtime secrets starts with import \"server-only\"", async () => {
    const violations: string[] = [];
    for (const file of await listedSourceFiles()) {
      if (isTestFile(file)) continue;
      const source = await readFile(file, "utf8");
      for (const envName of RUNTIME_SECRET_ENV_NAMES) {
        if (!source.includes(`process.env.${envName}`)) continue;
        if (!startsWithServerOnlyImport(source)) {
          violations.push(`${file} reads ${envName} without import "server-only"`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  const ADDITIONAL_SERVER_SECRETS = [
    ...SERVER_ONLY_ENV_NAMES,
    "COINGECKO_PRO_API_KEY",
    "AI_GATEWAY_API_KEY",
    "VERCEL_OIDC_TOKEN",
    "JUPITER_API_KEY",
    "X402_API_KEY",
  ] as const;

  test("every file reading process.env of any server secret starts with import \"server-only\"", async () => {
    const violations: string[] = [];
    for (const file of await listedSourceFiles()) {
      if (isTestFile(file)) continue;
      const source = await readFile(file, "utf8");
      for (const envName of ADDITIONAL_SERVER_SECRETS) {
        if (!source.includes(`process.env.${envName}`)) continue;
        if (!startsWithServerOnlyImport(source)) {
          violations.push(`${file} reads ${envName} without import "server-only"`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
