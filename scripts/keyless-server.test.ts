import { describe, expect, test } from "bun:test";
import { keylessEnv, SECRET_ENV_NAMES } from "./keyless-server";

describe("keyless production env", () => {
  test("blanks CRON_SECRET and the other runtime secrets so a parent shell cannot arm scout tick", () => {
    expect(SECRET_ENV_NAMES).toContain("CRON_SECRET");
    expect(SECRET_ENV_NAMES).toContain("BIN_MODERATOR_KEY");
    expect(SECRET_ENV_NAMES).toContain("COINGECKO_API_KEY");
    expect(SECRET_ENV_NAMES).toContain("DATABASE_URL");
    const env = keylessEnv(3057);
    expect(env.CRON_SECRET).toBe("");
    expect(env.BIN_MODERATOR_KEY).toBe("");
    expect(env.COINGECKO_API_KEY).toBe("");
    expect(env.DATABASE_URL).toBe("");
    expect(env.PORT).toBe("3057");
  });
});
