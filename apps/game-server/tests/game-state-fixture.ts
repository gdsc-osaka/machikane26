import { GameState as ProductionGameState } from "../src/durable-objects/game-state";
import { isId } from "../src/domain/ids";
import { getAttachment, receivesSessionEvent } from "../src/websocket/connection";
import { PROTOCOL_VERSION, sendJson } from "../src/protocol/transport";

// Bound only by tests/wrangler.jsonc; production has no HTTP game-state mutation.
export class GameState extends ProductionGameState {
	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		if (request.method !== "POST") return super.fetch(request);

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
			stateVersion: state.stateVersion, payload: { phase: state.phase },
		};
		for (const socket of this.ctx.getWebSockets()) {
			const attachment = getAttachment(socket);
			if (attachment !== null && receivesSessionEvent(attachment, sessionId,
				["PARTICIPANT_WEB", "STAFF_WEB", "AR", "HARDWARE"])) sendJson(socket, event);
		}
		return Response.json({ type: event.type, sessionId, stateVersion: state.stateVersion });
	}
}
