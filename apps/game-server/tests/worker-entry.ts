// This entry point is used ONLY by tests/wrangler.jsonc, never by production src/index.ts.
export { GameState } from "./game-state-fixture";
export { HardwareHub } from "../src/durable-objects/hardware-hub";
export { ReservationDesk } from "../src/durable-objects/reservation-desk";
export { DeviceManager } from "./device-manager-fixture";
import { createWorker } from "../src/worker";
import { d1WebSessionVerifier } from "../src/auth/d1-web-session";
import { sha256Hex } from "../src/auth/tokens";
import { isId, isTeamId } from "../src/domain/ids";
import type { WebSessionVerifier } from "../src/auth/identity";
import type { RuntimeEnv } from "../src/env";
import { deviceManager } from "../src/durable-objects/device-manager-stub";
import type { HardwareHub } from "../src/durable-objects/hardware-hub";
import { HARDWARE_HUB_INSTANCE_NAME } from "../src/config/connection";

const verifyFixtureSession: WebSessionVerifier = async ({ role, token }) => {
	const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
	if (role === "STAFF_WEB" && token === "fixture-staff") {
		return { ok: true, identity: { role, staffSessionId: "fixture-staff-session", expiresAt } };
	}
	const [prefix, sessionId, teamId] = token.split(":");
	if (role === "PARTICIPANT_WEB" && prefix === "fixture-participant" && isId(sessionId) && isTeamId(teamId)) {
		return { ok: true, identity: { role, participantAccessId: `fixture-${teamId}`, sessionId, teamId, expiresAt } };
	}
	return { ok: false, reason: "UNAUTHENTICATED" };
};

// Fixture Cookies first; otherwise a real Cookie from the QR join (local D1), so the
// Participant Web can be driven against this server while the fixture sets the phase.
const verifyFixtureOrD1 = (env: RuntimeEnv): WebSessionVerifier => async (credential) => {
	const fixture = await verifyFixtureSession(credential);
	if (fixture.ok && fixture.identity.role === "STAFF_WEB") {
		await env.game_server_db.prepare(
			`INSERT OR IGNORE INTO staff_sessions (staff_session_id, session_token_hash, issued_at, expires_at, revoked_at)
			VALUES (?, ?, ?, ?, NULL)`,
		).bind(fixture.identity.staffSessionId, await sha256Hex(credential.token), new Date().toISOString(), fixture.identity.expiresAt).run();
	}
	return fixture.ok ? fixture : d1WebSessionVerifier(env)(credential);
};

export default {
	async fetch(request: Request, env: RuntimeEnv & { TEST_SIGNAL_TOKEN: string }): Promise<Response> {
		const url = new URL(request.url);
		if (request.method === "POST" && url.pathname === "/_test/hardware/source") {
			if (request.headers.get("X-Test-Signal-Token") !== env.TEST_SIGNAL_TOKEN || !env.TEST_SIGNAL_TOKEN) return new Response("Forbidden", { status: 403 });
			const body = await request.json() as { operationId: string; expectedSessionId: string | null; targetSessionId: string | null };
			const hub = env.HARDWARE_HUB.getByName(HARDWARE_HUB_INSTANCE_NAME) as unknown as Pick<HardwareHub, "setActiveSourceSession">;
			return Response.json(await hub.setActiveSourceSession(body));
		}
		if (request.method === "POST" && url.pathname === "/_test/device-manager/close-fail-once") {
			if (!env.TEST_SIGNAL_TOKEN || request.headers.get("X-Test-Signal-Token") !== env.TEST_SIGNAL_TOKEN) {
				return new Response("Invalid test token", { status: 401 });
			}
			return deviceManager(env).fetch(new Request(new URL("/internal/test/close-fail-once", url), { method: "POST" }));
		}
		const startMatch = /^\/_test\/sessions\/([^/]+)\/interference\/start$/.exec(url.pathname);
		const clearMatch = /^\/_test\/sessions\/([^/]+)\/teams\/A\/interference\/clear$/.exec(url.pathname);
		const stateMatch = /^\/_test\/sessions\/([^/]+)\/state$/.exec(url.pathname);
		const closeFailMatch = /^\/_test\/sessions\/([^/]+)\/close-fail-once$/.exec(url.pathname);
		const finishSwitchFailMatch = /^\/_test\/sessions\/([^/]+)\/finish-switch-fail-once$/.exec(url.pathname);
		const match = startMatch ?? clearMatch ?? stateMatch ?? closeFailMatch ?? finishSwitchFailMatch;
		if (request.method !== "POST" || match === null) return createWorker(verifyFixtureOrD1(env)).fetch(request, env);
		if (!env.TEST_SIGNAL_TOKEN || request.headers.get("X-Test-Signal-Token") !== env.TEST_SIGNAL_TOKEN) {
			return new Response("Invalid test token", { status: 401 });
		}
		const sessionId = match[1];
		if (!isId(sessionId)) return new Response("Invalid sessionId", { status: 400 });
		const internalPath = startMatch !== null ? "/internal/test/interference/start"
			: clearMatch !== null ? "/internal/test/interference/clear"
			: closeFailMatch !== null ? "/internal/test/close-fail-once"
			: finishSwitchFailMatch !== null ? "/internal/test/finish-switch-fail-once" : "/internal/test/state";
		const internal = new URL(`${internalPath}?sessionId=${encodeURIComponent(sessionId)}`, url);
		return env.GAME_STATE.getByName(sessionId).fetch(new Request(internal, { method: "POST", body: await request.text() }));
	},
};
