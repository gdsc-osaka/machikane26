import type { StaffIdentity } from "../auth/identity";
import { createInitialTeamState, type GameSessionState, type TeamState } from "../domain/game-state";
import type { TeamId } from "../domain/ids";
import { createEnvelope } from "../protocol/envelope";
import type { ClientMessage, ErrorCode, WebSocketMessage } from "../protocol/transport";
import type { AuditEntry } from "../storage/audit-log";
import {
	commitParticipantRequest, staffFingerprint,
	findProcessedRequest, readParticipantState,
	type ParticipantCommit, type ParticipantDecision,
} from "../storage/participant-requests";
import { deleteTeamObservations } from "../storage/puzzle";
import type { GameActionEventDelivery } from "./game-action-messages";
import type { ParticipantOutcome } from "./participant-requests";

// Staff の teamリセット（#29）。
//
// 参加者の回答（participant-requests.ts）とは別のモジュールにしている。保存と冪等性は
// storage の同じ関数を使うが、違うところが3つあり、1つにまとめると分岐が増える。
//
//   対象team   参加者は接続が持っている。Staffは payload で指定する
//   封筒       参加者は対象teamを入れる。Staffは null にする（#29）
//   RESULT     type も payload の形も別
//
// 代理入力（小謎・中謎・座標）も同じ形で足せるようにしてあり、そちらは別PRで入れる。

export type StaffTeamResetRequest = Extract<ClientMessage, { type: "TEAM_RESET_REQUESTED" }>;

export interface StaffTeamResetContext {
	readonly storage: DurableObjectStorage;
	readonly db: D1Database;
	readonly identity: StaffIdentity;
	readonly sessionId: string;
	readonly now: () => string;
}

/** 返す形は参加者の回答と同じ。Durable Object の受け口を共有できる */
export type StaffTeamResetOutcome = ParticipantOutcome;

interface Request {
	readonly message: StaffTeamResetRequest;
	readonly fingerprint: string;
	readonly context: StaffTeamResetContext;
	readonly teamId: TeamId;
}

function rejectedAudit(request: Request, code: ErrorCode): AuditEntry[] {
	return [{
		kind: "REQUEST", type: request.message.type, teamId: request.teamId,
		requestId: request.message.requestId, outcome: "REJECTED", errorCode: code,
	}];
}

function failure(request: Request, code: ErrorCode, message: string, details?: { field: string }): StaffTeamResetOutcome {
	return {
		kind: "error", code, message, retryable: false,
		...(details === undefined ? {} : { details }),
		audit: rejectedAudit(request, code),
	};
}

const notAcceptedNow = (request: Request) => failure(request, "INVALID_STATE", "This operation is not accepted now.");
const conflict = (request: Request) => failure(request, "CONFLICT", "The requestId was already used for a different request.");

/**
 * Staff宛てのRESULT。封筒の teamId は null で、対象teamは payload に入れる（#29）。
 *
 * type は要求に `_RESULT` を付けたもので、4つとも同じ規則。
 */
function resultMessage(request: Request, payload: unknown, stateVersion: number): WebSocketMessage {
	return createEnvelope(`${request.message.type}_RESULT` as "OBSERVATION_OVERRIDE_REQUESTED_RESULT", {
		requestId: request.message.requestId, sessionId: request.context.sessionId, teamId: null,
		stateVersion, payload: payload as never,
	});
}

function settle(
	request: Request,
	commit: ParticipantCommit,
	onCommitted: (session: GameSessionState, team: TeamState) => Omit<Extract<StaffTeamResetOutcome, { kind: "result" }>, "kind" | "message">,
): StaffTeamResetOutcome {
	if (commit.kind === "rejected") return notAcceptedNow(request);
	if (commit.kind === "conflict") return conflict(request);
	if (commit.kind === "replay") {
		return {
			kind: "result",
			message: resultMessage(request, commit.record.result.payload, commit.record.stateVersion),
			deliveries: [], audit: [],
		};
	}
	return {
		kind: "result",
		message: resultMessage(request, commit.record.result.payload, commit.record.stateVersion),
		...onCommitted(commit.session, commit.team),
	};
}

function commit(request: Request, decide: (session: GameSessionState, team: TeamState) => ParticipantDecision) {
	const { message, context } = request;
	return commitParticipantRequest(context.storage, {
		requestId: message.requestId, type: message.type, fingerprint: request.fingerprint,
		sessionId: context.sessionId, teamId: request.teamId,
	}, context.now(), decide);
}

/**
 * 1teamの進捗を消す。session の phase は変えない（message-catalog 7.1）。
 *
 * 消すのは TeamState のフラグと観測。参加者セッション（Cookie）は失効させない。
 * 処理済みrequestも残す。消すとリセット前の requestId で再送されたときに二重処理になる。
 *
 * D1 の観測を先に消す。失敗すれば何も変わっていない状態で断れて、どちらも冪等なので
 * Staffが押し直せる。逆順だと「フラグは消えたが観測が残る」が起きる。
 */
async function resetTeam(
	request: Request & { message: Extract<StaffTeamResetRequest, { type: "TEAM_RESET_REQUESTED" }> },
): Promise<StaffTeamResetOutcome> {
	const { message, context, teamId } = request;
	const lookup = await findProcessedRequest(context.storage, message.requestId, message.type, request.fingerprint);
	if (lookup.kind !== "new") return settle(request, lookup, () => ({ deliveries: [], audit: [] }));
	const { session } = await readParticipantState(context.storage, context.sessionId, teamId, context.now());
	if (session.status !== "ACTIVE" || session.phase === "FINISHED") return notAcceptedNow(request);
	await deleteTeamObservations(context.db, context.sessionId, teamId);

	return settle(request, await commit(request, (session) => {
		if (session.status !== "ACTIVE" || session.phase === "FINISHED") return { kind: "reject" };
		const timestamp = context.now();
		return {
			kind: "commit",
			result: { type: `${message.type}_RESULT`, payload: { ok: true as const, teamId } },
			stateVersion: session.stateVersion + 1,
			session: { ...session, stateVersion: session.stateVersion + 1, updatedAt: timestamp },
			team: createInitialTeamState(teamId, timestamp),
			// 参加者の画面が最後の回答を復元しないようにする
			progress: { observation: null, coordinatesSubmission: null },
		};
	}), (session) => ({
		// TEAM_RESET だけは封筒の teamId で対象を示す。宛先はいずれもそのteamに関係する接続
		deliveries: [{
			message: createEnvelope("TEAM_RESET", {
				sessionId: context.sessionId, teamId, stateVersion: session.stateVersion, payload: { reset: true },
			}),
			audiences: [
				{ scope: "team", teamId, roles: ["PARTICIPANT_WEB", "AR"] },
				{ scope: "session", roles: ["STAFF_WEB"] },
			],
		}],
		audit: [
			{
				kind: "REQUEST", type: message.type, teamId, requestId: message.requestId,
				stateVersion: session.stateVersion, outcome: "APPLIED",
			},
			{ kind: "EVENT", type: "TEAM_RESET", teamId, stateVersion: session.stateVersion },
		],
	}));
}

/** 再送には保存済みのRESULTを返し、requestIdの使い回しは CONFLICT にする */
export async function handleStaffTeamReset(
	context: StaffTeamResetContext,
	message: StaffTeamResetRequest,
): Promise<StaffTeamResetOutcome> {
	const teamId = message.payload.teamId;
	const fingerprint = await staffFingerprint({
		type: message.type, sessionId: context.sessionId, teamId,
		payload: message.payload, staffSessionId: context.identity.staffSessionId,
	});
	const request = { message, fingerprint, context, teamId };

	return resetTeam({ ...request, message });
}

export type { GameActionEventDelivery };
