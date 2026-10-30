import { isRecord } from "../auth/identity";
import type { GameState } from "../durable-objects/game-state";
import { isFinalPuzzleStep, type FinalPuzzleStep, type GameAction } from "../domain/game-actions";
import { isId, isTeamId, type TeamId } from "../domain/ids";
import type { RuntimeEnv } from "../env";
import { validateRequestId } from "../protocol/generated/validator.cjs";

export const AR_INTEGRATION_OPS_PREFIX = "/api/ops/ar-integration";
const MAX_BODY_BYTES = 1024;
const NO_STORE = { "Cache-Control": "no-store" };
type GameStateRpc = Pick<GameState, "prepareIntegrationSession" | "applyGameAction">;

export function isArIntegrationOpsPath(pathname: string): boolean {
	return pathname === AR_INTEGRATION_OPS_PREFIX || pathname.startsWith(`${AR_INTEGRATION_OPS_PREFIX}/`);
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
	return Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

function constantTimeEqual(left: string, right: string): boolean {
	const length = Math.max(left.length, right.length);
	let difference = left.length ^ right.length;
	for (let index = 0; index < length; index += 1) {
		difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
	}
	return difference === 0;
}

async function readOperationRequest(request: Request, stepOverride: boolean): Promise<{ requestId: string; targetStep?: FinalPuzzleStep } | null> {
	const contentType = request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
	if (contentType !== "application/json") return null;
	const declaredLength = Number(request.headers.get("Content-Length"));
	if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) return null;
	const raw = await request.text();
	if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return null;
	let body: unknown;
	try { body = JSON.parse(raw); } catch { return null; }
	if (!isRecord(body) || typeof body.requestId !== "string" || !validateRequestId(body.requestId)) return null;
	if (stepOverride) {
		if (Object.keys(body).length !== 2 || !isFinalPuzzleStep(body.targetStep)) return null;
		return { requestId: body.requestId, targetStep: body.targetStep };
	}
	return Object.keys(body).length === 1 ? { requestId: body.requestId } : null;
}

function rpc(env: RuntimeEnv, sessionId: string): GameStateRpc {
	// Wrangler's generated binding type exposes fetch(); Workers RPC also exposes
	// public methods on the bound GameState class at runtime.
	return env.GAME_STATE.getByName(sessionId) as unknown as GameStateRpc;
}

export async function handleArIntegrationOpsRequest(request: Request, env: RuntimeEnv): Promise<Response> {
	const url = new URL(request.url);
	if (!isArIntegrationOpsPath(url.pathname)) return json({ error: "Not found" }, 404);
	const match = /^\/api\/ops\/ar-integration\/sessions\/([^/]+)\/(prepare|interference\/start|final-transmission\/start|stop-wave\/start|teams\/([^/]+)\/(interference\/clear|interference\/force-clear|final-puzzle\/step))$/.exec(url.pathname);
	if (match === null) return json({ error: "Not found" }, 404);
	if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, { Allow: "POST" });

	if (!env.AR_INTEGRATION_OPERATOR_TOKEN || !isId(env.AR_INTEGRATION_SESSION_ID)) {
		return json({ error: "Operator access is not configured" }, 503);
	}
	const authorization = request.headers.get("Authorization") ?? "";
	const suppliedToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
	if (!constantTimeEqual(suppliedToken, env.AR_INTEGRATION_OPERATOR_TOKEN)) {
		return json({ error: "Unauthorized" }, 401);
	}

	const sessionId = match[1];
	if (!isId(sessionId)) return json({ error: "Invalid sessionId" }, 400);
	if (sessionId !== env.AR_INTEGRATION_SESSION_ID) return json({ error: "Not found" }, 404);
	const operation = match[2];
	const teamValue = match[3];
	if (teamValue !== undefined && !isTeamId(teamValue)) return json({ error: "Invalid teamId" }, 400);
	const teamId = teamValue as TeamId | undefined;
	const stepOverride = match[4] === "final-puzzle/step";
	let body: Awaited<ReturnType<typeof readOperationRequest>>;
	try { body = await readOperationRequest(request, stepOverride); } catch { body = null; }
	if (body === null) return json({ error: stepOverride
		? "Expected JSON body containing only a valid UUID requestId and targetStep (1, 2 or 3)"
		: "Expected JSON body containing only a valid UUID requestId" }, 400);
	const { requestId } = body;

	try {
		const gameState = rpc(env, sessionId);
		if (operation === "prepare") {
			const execution = await gameState.prepareIntegrationSession(sessionId, requestId);
			if (!execution.response.ok) return json({ error: execution.response.code, requestId, sessionId }, 409);
			return json({
				ok: true, requestId, sessionId, teamId: null,
				stateVersion: execution.response.stateVersion,
				changed: execution.changed, replayed: execution.replayed,
				state: { session: execution.session, teams: execution.teams },
			});
		}

		const base = {
			requestId, sessionId,
			actor: { kind: "operator" as const, principalId: "ar-integration-operator", sessionId, teamId: null },
		};
		const action: GameAction = operation === "interference/start"
			? { ...base, kind: "startInterference" }
			: operation === "final-transmission/start"
				? { ...base, kind: "startFinalTransmission" }
				: operation === "stop-wave/start"
					? { ...base, kind: "startStopWaveEffect" }
			: stepOverride
				? { ...base, kind: "setFinalPuzzleStep", teamId: teamId!, targetStep: body.targetStep! }
				: { ...base, kind: match[4] === "interference/force-clear" ? "forceClearInterference" : "confirmInterferenceCleared", teamId: teamId! };
		const execution = await gameState.applyGameAction(action);
		if (!execution.response.ok) return json({ error: execution.response.code, requestId, sessionId, teamId: teamId ?? null }, 409);
		const team = teamId === undefined ? null : execution.teams.find((entry) => entry.teamId === teamId) ?? null;
		return json({
			ok: true, requestId, sessionId, teamId: teamId ?? null,
			stateVersion: execution.response.stateVersion,
			changed: execution.changed, replayed: execution.replayed,
			...(stepOverride ? { targetStep: body.targetStep } : {}),
			...(execution.response.stopWave === undefined ? {} : { stopWave: execution.response.stopWave }),
			state: { session: execution.session, ...(team === null ? {} : { team }) },
		});
	} catch {
		return json({ error: "Game state operation failed" }, 500);
	}
}
