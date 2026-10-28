#!/usr/bin/env node
import { randomUUID } from "node:crypto";

const [command, teamId, ...extra] = process.argv.slice(2);
const baseUrl = process.env.AR_INTEGRATION_BASE_URL ?? "http://127.0.0.1:8790";
const sessionId = process.env.AR_INTEGRATION_SESSION_ID;
const token = process.env.AR_INTEGRATION_OPERATOR_TOKEN;

function usage() {
	console.error("Usage: npm run ops:ar-integration -- <prepare|start|clear TEAM|final|stop-wave>");
	process.exit(2);
}

if (!new Set(["prepare", "start", "clear", "final", "stop-wave"]).has(command)
	|| extra.length > 0 || (command === "clear" ? !["A", "B", "C", "D"].includes(teamId) : teamId !== undefined)) usage();
if (!sessionId || !/^[A-Za-z0-9_-]{1,64}$/.test(sessionId)) {
	console.error("Set AR_INTEGRATION_SESSION_ID to the configured integration session.");
	process.exit(2);
}
if (!token) {
	console.error("Set AR_INTEGRATION_OPERATOR_TOKEN in the local environment.");
	process.exit(2);
}
let base;
try { base = new URL(baseUrl); } catch { console.error("AR_INTEGRATION_BASE_URL must be an absolute URL."); process.exit(2); }
const localHost = ["localhost", "127.0.0.1", "::1"].includes(base.hostname);
if ((base.protocol !== "https:" && !(base.protocol === "http:" && localHost)) || base.pathname !== "/" || base.search || base.hash) {
	console.error("Use an HTTPS origin, or HTTP on localhost for local tests.");
	process.exit(2);
}

const route = command === "prepare" ? "prepare"
	: command === "start" ? "interference/start"
	: command === "final" ? "final-transmission/start"
	: command === "stop-wave" ? "stop-wave/start"
	: `teams/${teamId}/interference/clear`;
const endpoint = new URL(`/api/ops/ar-integration/sessions/${encodeURIComponent(sessionId)}/${route}`, base);

try {
	const response = await fetch(endpoint, {
		method: "POST",
		headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
		body: JSON.stringify({ requestId: randomUUID() }),
	});
	const body = await response.json().catch(() => ({ error: "Invalid JSON response" }));
	console.log(JSON.stringify(body, null, 2));
	if (!response.ok) process.exitCode = 1;
} catch (error) {
	console.error(`Request failed: ${error instanceof Error ? error.message : "unknown error"}`);
	process.exitCode = 1;
}
