import { expect, test } from "bun:test";

test("keyless production reports unavailable protocol discovery and preserves channel authentication", () => {
  // The SDK checks NODE_ENV when resolving an audience. Keep this subprocess
  // separate from the test runner's environment and any checkout .env files.
  const result = Bun.spawnSync([process.execPath, "--no-env-file", "--conditions=react-server", "-e", `
    import { GET } from "./src/app/api/board/[[...path]]/route";
    const root = "http://127.0.0.1:4388/api/board";
    const discovery = await GET(new Request(root), { params: Promise.resolve({}) });
    const channels = await GET(new Request(root + "/channels"), { params: Promise.resolve({ path: ["channels"] }) });
    console.log(JSON.stringify({ status: discovery.status, document: await discovery.json(), channels: channels.status }));
  `], { env: { NODE_ENV: "production" } });
  expect(result.exitCode).toBe(0);
  const response = JSON.parse(result.stdout.toString());
  expect(response).toMatchObject({
    status: 200, document: { configured: false, audience: null, url: null, reason: "no_board_url" }, channels: 401,
  });
});
