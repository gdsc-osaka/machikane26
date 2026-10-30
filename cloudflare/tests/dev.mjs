import { execFileSync, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

const persistDirectory = resolve(".wrangler/unified-tests");
const sessionId = `local-ops-${randomUUID()}`;
await mkdir(persistDirectory, { recursive: true });
await writeFile(resolve(persistDirectory, "ar-integration-session-id"), sessionId, "utf8");
console.log(`Local operator API session: ${sessionId}`);

const wrangler = resolve("node_modules/wrangler/bin/wrangler.js");
// D1 SQL migrations are never applied automatically; the local test database needs them first.
execFileSync(process.execPath, [wrangler, "d1", "migrations", "apply", "game-server-db", "--local", "--config", "wrangler.jsonc",
	"--persist-to", ".wrangler/unified-tests"], { stdio: ["ignore", "ignore", "inherit"] });
// Wrangler rewrites a same-host Origin to the upstream (the production custom domain by default),
// which the development Origin check rejects. Keep the upstream local so a browser here can log in.
const child = spawn(process.execPath, [wrangler, "dev", "--local", "--config", "wrangler.jsonc", "--port", "8790",
	"--local-upstream", "localhost:8790", "--upstream-protocol", "http",
	"--persist-to", ".wrangler/unified-tests",
	"--var", "APP_ENV:development",
	// The unified Worker serves the Web on this port too; allow its Origin for browser Staff login.
	// The first value is also the origin of local QR join URLs.
	"--var", "DEV_ALLOWED_ORIGINS:http://localhost:8790",
	"--var", "AR_DEVICE_TOKEN:local-unified-ar",
	"--var", "HARDWARE_DEVICE_TOKEN:local-unified-hardware",
	"--var", "AR_INTEGRATION_OPERATOR_TOKEN:local-unified-ops-token",
	// Staff password "local-unified-staff-password" (apps/game-server/scripts/hash-staff-password.mjs). Local tests only.
	"--var", "STAFF_PASSWORD_HASH:pbkdf2-sha256$100000$XpZqM_SLFRgDFpOmNwLP5w$7RBHFdwqNZbrgnr0yj8r8SVbnRJtagTc16yRh3-zw5o",
	"--var", `AR_INTEGRATION_SESSION_ID:${sessionId}`,
], { stdio: "inherit" });

for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => child.kill(signal));
child.once("error", (error) => { console.error(`Could not start Wrangler: ${error.message}`); process.exitCode = 1; });
child.once("exit", (code, signal) => {
	if (signal) process.kill(process.pid, signal);
	else process.exitCode = code ?? 1;
});
