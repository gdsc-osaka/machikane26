// Production QR registration must use the real HTTP API, while an unconfigured
// local development build may still use the mock. Run each case in a fresh
// process because the connection-mode module caches its environment.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const webRoot = fileURLToPath(new URL("..", import.meta.url));
const probe = `
  import { pathToFileURL } from "node:url";
  import path from "node:path";
  const url = await import(pathToFileURL(path.join(process.cwd(), "src/features/participant/server-url.ts")));
  const join = await import(pathToFileURL(path.join(process.cwd(), "src/features/participant/join.ts")));
  let request = null;
  globalThis.fetch = async (path, init) => {
    request = { path, method: init.method, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ teamId: "B" }), { status: 200 });
  };
  const result = await join.redeemJoinCodeOnce("real-code-example", !url.isServerMode);
  console.log(JSON.stringify({ socket: url.GAME_SERVER_WS_URL,
    resolved: url.GAME_SERVER_WS_URL && url.participantSocketUrl(url.GAME_SERVER_WS_URL, "https://example.test/join"),
    result, request }));
`;

function run(nodeEnv: "production" | "development", explicitUrl?: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: nodeEnv };
  delete env.NEXT_PUBLIC_GAME_SERVER_WS_URL;
  if (explicitUrl !== undefined) env.NEXT_PUBLIC_GAME_SERVER_WS_URL = explicitUrl;
  return JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", probe], {
    cwd: webRoot, env, encoding: "utf8",
  }));
}

test("production QR registration posts to the real server by default", () => {
  const actual = run("production");
  assert.equal(actual.socket, "/ws");
  assert.equal(actual.resolved, "wss://example.test/ws?role=PARTICIPANT_WEB");
  assert.deepEqual(actual.request, {
    path: "/api/auth/participant/join", method: "POST", body: { joinCode: "real-code-example" },
  });
  assert.deepEqual(actual.result, { ok: true, teamId: "B" });
});

test("development without a configured server keeps the mock", () => {
  const actual = run("development");
  assert.equal(actual.socket, null);
  assert.equal(actual.request, null);
  assert.deepEqual(actual.result, { ok: false, reason: "invalid" });
});

test("an explicit deployment URL overrides the production default", () => {
  assert.equal(run("production", "wss://server.example.test/ws").socket, "wss://server.example.test/ws");
});

test("an explicit empty URL keeps the production mock", () => {
  const actual = run("production", "");
  assert.equal(actual.socket, null);
  assert.equal(actual.request, null);
  assert.deepEqual(actual.result, { ok: false, reason: "invalid" });
});
