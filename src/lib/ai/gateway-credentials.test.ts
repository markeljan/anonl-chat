import { describe, expect, it } from "bun:test";
import { hasGatewayCredentials, VERCEL_OIDC_HEADER } from "./gateway-credentials";

describe("hasGatewayCredentials", () => {
  it("is false with no env credentials and no request header", () => {
    expect(hasGatewayCredentials(undefined, {})).toBe(false);
    expect(hasGatewayCredentials(new Headers(), {})).toBe(false);
  });

  it("accepts an API key or a build-time OIDC token from env", () => {
    expect(hasGatewayCredentials(undefined, { AI_GATEWAY_API_KEY: "k" })).toBe(true);
    expect(hasGatewayCredentials(undefined, { VERCEL_OIDC_TOKEN: "t" })).toBe(true);
  });

  it("accepts the runtime OIDC header Vercel sends to functions", () => {
    const headers = new Headers({ [VERCEL_OIDC_HEADER]: "runtime-token" });
    expect(hasGatewayCredentials(headers, {})).toBe(true);
  });

  it("treats blank values as missing", () => {
    const headers = new Headers({ [VERCEL_OIDC_HEADER]: "   " });
    expect(
      hasGatewayCredentials(headers, { AI_GATEWAY_API_KEY: " ", VERCEL_OIDC_TOKEN: "" }),
    ).toBe(false);
  });
});
