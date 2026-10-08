import { DurableObject } from "cloudflare:workers";

type GameStatus = "WAITING" | "ACTIVE" | "FINISHED";

type TeamId = "A" | "B" | "C" | "D";

type TeamResult = "CLEARED" | "NOT_CLEARED";

type GamePhase =
	| "OBSERVATION"
	| "ANALYSIS"
	| "INTERFERENCE"
	| "FINAL_TRANSMISSION"
	| "FINISHED";

interface GameSessionState {
	sessionId: string;
	status: GameStatus;
	phase: GamePhase;
	stateVersion: number;
	updatedAt: string;
}

interface TeamState {
	teamId: "A" | "B" | "C" | "D";
	wavelength: string | null;
	sync: string | null;
	interferenceCleared: boolean;
	finalPuzzleUnlocked: boolean;
	coordinatesRevealed: boolean;
	ready: boolean;
	result: "CLEARED" | "NOT_CLEARED" | null;
	updatedAt: string;
}

interface ProcessedRequest {
	requestId: string,
	requestType: string,
	requestHash: string,
	resultType: string,
	resultPayload: unknown,
	stateVersion: number,
	processedAt: string,
}

export class GameState extends DurableObject<Env> {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
	}

	async initialize(sessionId: string): Promise<GameSessionState> {
		const existing = await this.ctx.storage.get<GameSessionState>("game_session_state");

		if (existing !== undefined) return existing;

		const state: GameSessionState = {
			sessionId,
			status: "WAITING",
			phase: "OBSERVATION",
			stateVersion: 0,
			updatedAt: new Date().toISOString(),
		}

		await this.ctx.storage.put("game_session_state", state);

		return state;
	}

	async getState(): Promise<GameSessionState | null> {
		return (
			(await this.ctx.storage.get<GameSessionState>(
				"game_session_state",
			)) ?? null
		);
	}

	async initializeTeam(teamId: TeamId): Promise<TeamState> {
		const key = `team_state:${teamId}`;
		const existing = await this.ctx.storage.get<TeamState>(key);

		if (existing !== undefined) return existing;

		const teamState: TeamState = {
			teamId,
			wavelength: null,
			sync: null,
			interferenceCleared: false,
			finalPuzzleUnlocked: false,
			coordinatesRevealed: false,
			ready: false,
			result: null,
			updatedAt: new Date().toISOString(),
		}

		await this.ctx.storage.put(key, teamState);

		return teamState;
	}

	async getTeamState(teamId: TeamId): Promise<TeamState | null> {
		return (
			(await this.ctx.storage.get<TeamState>(
				`team_state:${teamId}`,
			)) ?? null
		);
	}

	async getProcessedRequest(requestId: string): Promise<ProcessedRequest | null> {
		return (
			(await this.ctx.storage.get<ProcessedRequest>(
				`processed_request:${requestId}`,
			)) ?? null
		);
	}

	async saveProcessedRequest(request: ProcessedRequest): Promise<void> {
		await this.ctx.storage.put(
			`processed_request:${request.requestId}`,
			request,
		);
	}
}

export default {
	async fetch(request, env, ctx): Promise<Response> {
		const stub = env.GAME_STATE.getByName("test-session");

		const gameState = await stub.initialize("test-session");

		const teamA = await stub.initializeTeam("A");

		const processedRequest: ProcessedRequest = {
			requestId: "test-request-001",
			requestType: "TEST",
			requestHash: "test-hash",
			resultType: "SUCCESS",
			resultPayload: {
				message: "処理成功",
			},
			stateVersion: 0,
			processedAt: new Date().toISOString(),
		};

		await stub.saveProcessedRequest(processedRequest);

		const saved = await stub.getProcessedRequest("test-request-001");

		return Response.json({
			gameState,
			teamA,
			saved
		});
	},
} satisfies ExportedHandler<Env>;