import { GameState as ProductionGameState } from "../src/durable-objects/game-state";
import { isId, isTeamId } from "../src/domain/ids";
import { getAttachment, receivesSessionEvent } from "../src/websocket/connection";
import { PROTOCOL_VERSION, sendJson } from "../src/protocol/transport";
import { SYNCED_EFFECT_START_DELAY_MS } from "../src/config/game-timing";

// Bound only by tests/wrangler.jsonc; production has no HTTP game-state mutation.
export class GameState extends ProductionGameState {
	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		if (request.method !== "POST") return super.fetch(request);
		if (url.pathname === "/internal/test/close-fail-once") {
			await this.ctx.storage.put("test_close_fail_once", true);
			return new Response(null, { status: 204 });
		}
		if (url.pathname === "/internal/test/finish-switch-fail-once") {
			await this.ctx.storage.put("test_finish_switch_fail_once", true);
			return new Response(null, { status: 204 });
		}
		if (url.pathname === "/internal/test/state") return this.setTestState(request, url);

		if (url.pathname === "/internal/test/interference/clear") {
			const sessionId = url.searchParams.get("sessionId");
			if (!isId(sessionId)) return new Response("Invalid sessionId", { status: 400 });
			const current = await this.getState();
			if (current === null || current.sessionId !== sessionId || current.status !== "ACTIVE" || current.phase !== "INTERFERENCE") {
				return Response.json({ error: "INVALID_STATE" }, { status: 409 });
			}
			await this.initializeTeam("A");
			const execution = await this.applyGameAction({
				kind: "confirmInterferenceCleared",
				requestId: crypto.randomUUID(), sessionId, teamId: "A",
				actor: { kind: "operator", principalId: "local-test-operator", sessionId, teamId: null },
			});
			if (!execution.response.ok) return Response.json({ error: execution.response.code }, { status: 409 });
			return Response.json({ stateVersion: execution.response.stateVersion });
		}

		if (url.pathname !== "/internal/test/interference/start") {
			return super.fetch(request);
		}
		const sessionId = url.searchParams.get("sessionId");
		if (!isId(sessionId)) return new Response("Invalid sessionId", { status: 400 });
		const current = await this.initialize(sessionId);
		if (current.phase === "FINISHED" || current.phase === "INTERFERENCE") {
			return Response.json({ error: "INVALID_STATE" }, { status: 409 });
		}
		const state = {
			...current, status: "ACTIVE" as const, phase: "INTERFERENCE" as const,
			stateVersion: current.stateVersion + 1, updatedAt: new Date().toISOString(),
		};
		await this.ctx.storage.put("game_session_state", state);
		const event = {
			protocolVersion: PROTOCOL_VERSION, type: "INTERFERENCE_STARTED",
			sessionId, teamId: null, timestamp: state.updatedAt,
			stateVersion: state.stateVersion,
			payload: { phase: state.phase, effectAt: new Date(Date.parse(state.updatedAt) + SYNCED_EFFECT_START_DELAY_MS).toISOString() },
		};
		for (const socket of this.ctx.getWebSockets()) {
			const attachment = getAttachment(socket);
			if (attachment !== null && receivesSessionEvent(attachment, sessionId,
				["PARTICIPANT_WEB", "STAFF_WEB", "AR", "HARDWARE"])) sendJson(socket, event);
		}
		return Response.json({ type: event.type, sessionId, stateVersion: state.stateVersion });
	}

	async closeDeviceSockets(clientIds: readonly string[]): Promise<void> {
		if (await this.ctx.storage.get<boolean>("test_close_fail_once")) {
			await this.ctx.storage.put("test_close_fail_once", false);
			throw new Error("Simulated close failure");
		}
		await super.closeDeviceSockets(clientIds);
	}

	async finishForSessionSwitch(sessionId: string) {
		const state = await super.finishForSessionSwitch(sessionId);
		if (await this.ctx.storage.get<boolean>("test_finish_switch_fail_once")) {
			await this.ctx.storage.put("test_finish_switch_fail_once", false);
			throw new Error("Simulated failure after finishing the previous session");
		}
		return state;
	}

	/**
	 * Stands in for the Staff / AR handlers that are not implemented yet: sets the session status,
	 * phase and team flags directly so Participant requests can be tested in each phase. No event is sent.
	 * Body: { status?, phase?, interferenceEndsAt?, teams?: { A?: { coordinatesRevealed?: true, ... } } }
	 */
	private async setTestState(request: Request, url: URL): Promise<Response> {
		const sessionId = url.searchParams.get("sessionId");
		if (!isId(sessionId)) return new Response("Invalid sessionId", { status: 400 });
		const body = await request.json() as {
			status?: "WAITING" | "ACTIVE" | "FINISHED";
			phase?: "OBSERVATION" | "ANALYSIS" | "INTERFERENCE" | "FINAL_TRANSMISSION" | "FINISHED";
			teams?: Record<string, Record<string, unknown>>;
			/** Stands in for the deadline fixed by a real interference start (applyGameAction). */
			interferenceEndsAt?: string;
		};
		const current = await this.initialize(sessionId);
		const updatedAt = new Date().toISOString();
		const state = {
			...current, status: body.status ?? current.status, phase: body.phase ?? current.phase,
			...(body.interferenceEndsAt === undefined ? {} : { interferenceEndsAt: body.interferenceEndsAt }),
			stateVersion: current.stateVersion + 1, updatedAt,
		};
		const writes: Record<string, unknown> = { game_session_state: state };
		for (const [teamId, changes] of Object.entries(body.teams ?? {})) {
			if (!isTeamId(teamId)) return new Response("Invalid teamId", { status: 400 });
			writes[`team_state:${teamId}`] = { ...(await this.initializeTeam(teamId)), ...changes, teamId, updatedAt };
		}
		await this.ctx.storage.put(writes);
		return Response.json({ sessionId, stateVersion: state.stateVersion });
	}
}
