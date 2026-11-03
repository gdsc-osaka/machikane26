import { DurableObject } from "cloudflare:workers";
import type { ArIdentity } from "../auth/identity";
import { sha256Hex } from "../auth/tokens";
import { TRANSPORT_POLICY } from "../config/transport";
import {
	applyStatusReport, connectionVerified, deriveDeviceStatus, planDeviceAssignments, qrIssueAllowed, qrIssueNeeded, readyCount,
	recordGameConnection, recordGameDisconnection, recordParticipantJoined, recordQrDeliveryFailure, recordQrIssue,
	type DeviceSwitch, type DeviceSwitchRecord, type StatusReport,
} from "../domain/device-switch";
import { isId, type TeamId } from "../domain/ids";
import type { RuntimeEnv } from "../env";
import { createEnvelope } from "../protocol/envelope";
import { authorizeDeviceControlMessage } from "../protocol/permissions";
import { parseMessage, requestIdOf, safeClose, sendJson, type ErrorCode, type WebSocketMessage } from "../protocol/transport";
import { applyAssignments, arCredentialHash, authenticateArDevice, claimAnonymousArDevice, findArDevice, isAnonymousArId, isArCredentialCurrent, listActiveArDevices, registerArDevice, revokeArDevice, type ArDevice } from "../storage/devices";
import { findPreparedSession } from "../storage/sessions";
import { REPLACED_CONNECTION_CLOSE_CODE } from "../websocket/connection";
import { DEVICE_CONTROL_PATH } from "./device-manager-stub";
import type { GameState } from "./game-state";
import { consumeNextSession, prepareNextSession, readNextSession } from "../application/next-session";
import type { StaffSessionManagement } from "../../../../packages/staff-contracts/src/session-management";

// The venue's AR device manager (docs/qr-session-ar-spec.md 3.1). One instance outlives every
// session: it keeps the AR management sockets (/ws/device-control), the session switch and its
// progress. It never holds game progress; D1 stays the record of which session a device may join.

const CURRENT_SWITCH_KEY = "current_switch_id";

function gameState(env: RuntimeEnv, sessionId: string): DurableObjectStub<GameState> {
	return env.GAME_STATE.getByName(sessionId) as unknown as DurableObjectStub<GameState>;
}

interface ManagementAttachment {
	readonly clientId: string | null;
	readonly credentialHash?: string;
	readonly anonymous?: boolean;
	readonly assignmentVersion?: number;
	readonly helloDeadline?: number;
}

interface SavedReport {
	readonly requestHash: string;
	readonly clientId: string;
	readonly switchId: string;
	readonly assignmentVersion: number;
}

interface PendingClaim {
	readonly clientId: string; readonly teamId: TeamId; readonly sessionId: string | null;
	readonly switchId: string | null; readonly version: number;
	readonly victim: ArDevice | null; readonly prior: ArDevice | null;
	readonly requestId: string; readonly requestHash: string;
}

const PENDING_CLAIM_KEY = "pending_anonymous_claim";

function claimAffectsTeam(pending: PendingClaim | undefined, teamId: TeamId): boolean {
	return pending !== undefined && (pending.teamId === teamId || pending.prior?.teamSlot === teamId || pending.victim?.teamSlot === teamId);
}

export type StartSwitchResult =
	| { readonly ok: true; readonly replayed: boolean; readonly deviceSwitch: DeviceSwitchView }
	| {
		readonly ok: false;
		readonly code: "CONFLICT" | "SESSION_NOT_PREPARED" | "SWITCH_IN_PROGRESS" | "DEVICES_NOT_READY";
		readonly details?: Record<string, unknown>;
	};

export interface DeviceView {
	readonly clientId: string;
	readonly teamId: TeamId;
	readonly assignmentVersion: number;
	readonly status: ReturnType<typeof deriveDeviceStatus>;
	readonly assigned: boolean;
	readonly managementOnline: boolean;
	readonly gameConnected: boolean;
	readonly connectionVerified: boolean;
	readonly qrIssueAllowed: boolean;
	readonly latestIssue: { readonly issueRequestId: string; readonly expiresAt: string; readonly expired: boolean } | null;
	readonly readyIssueRequestId: string | null;
	readonly failure: DeviceSwitchRecord["failure"];
}

export interface DeviceSwitchView {
	readonly switchId: string;
	readonly requestId: string;
	readonly targetSessionId: string;
	readonly createdAt: string;
	readonly current: boolean;
	readonly replacedAt: string | null;
	readonly completedAt: string | null;
	readonly readyCount: number;
	readonly deviceCount: number;
	readonly devices: readonly DeviceView[];
}

/** Identifies the device's game connection; the GameState DO reports it after HELLO + STATE_SYNC. */
export interface GameConnectionNotice {
	readonly clientId: string;
	readonly sessionId: string;
	readonly teamId: TeamId;
	readonly assignmentVersion: number;
	readonly switchId: string;
	readonly connectionId: string;
}

function switchKey(switchId: string): string {
	return `switch:${switchId}`;
}

function now(): string {
	return new Date().toISOString();
}

function newSwitchId(): string {
	return `sw_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
}

export class DeviceManager extends DurableObject<RuntimeEnv> {
	/** Serializes venue preparation, switching and management snapshots across external I/O. */
	private switchLock: Promise<unknown> = Promise.resolve();

	/** Serialize the old Staff credential API with anonymous claim and recovery. */
	async registerLegacyArDevice(clientId: string, teamSlot: TeamId) {
		const run = this.switchLock.then(async () => {
			await this.recoverPendingClaim();
			const affected = [await findArDevice(this.env.game_server_db, clientId),
				...(await listActiveArDevices(this.env.game_server_db)).filter(device => device.teamSlot === teamSlot)];
			const result = await registerArDevice(this.env.game_server_db, clientId, teamSlot);
			await this.reconcileCurrentSwitch();
			await this.closeLegacySockets([clientId, ...result.revokedClientIds], affected);
			return result;
		});
		this.switchLock = run.catch(() => undefined);
		return run;
	}

	async revokeLegacyArDevice(clientId: string): Promise<boolean> {
		const run = this.switchLock.then(async () => {
			await this.recoverPendingClaim();
			const device = await findArDevice(this.env.game_server_db, clientId);
			if (device === null) return false;
			await revokeArDevice(this.env.game_server_db, clientId);
			await this.reconcileCurrentSwitch();
			await this.closeLegacySockets([clientId], [device]);
			return true;
		});
		this.switchLock = run.catch(() => undefined);
		return run;
	}

	private async closeLegacySockets(clientIds: readonly string[], devices: readonly (ArDevice | null)[]): Promise<void> {
		const bySession = new Map<string, Set<string>>();
		for (const device of devices) {
			if (!device?.assignment) continue;
			const ids = bySession.get(device.assignment.sessionId) ?? new Set<string>();
			ids.add(device.clientId); bySession.set(device.assignment.sessionId, ids);
		}
		const outcomes = await Promise.allSettled([
			this.closeManagementSockets(clientIds),
			...Array.from(bySession, ([session, ids]) => gameState(this.env, session).closeDeviceSockets([...ids])),
		]);
		if (outcomes.some(outcome => outcome.status === "rejected")) throw new Error("Could not close revoked AR sockets");
	}

	async prepareNextSession(requestId: string) {
		const run = this.switchLock.then(async () => { await this.recoverPendingClaim(); return prepareNextSession(this.ctx.storage, this.env, requestId); });
		this.switchLock = run.catch(() => undefined);
		return run;
	}

	async retrySwitch(switchId: string): Promise<StartSwitchResult> {
		const run = this.switchLock.then(async (): Promise<StartSwitchResult> => {
			await this.recoverPendingClaim();
			const currentId = await this.ctx.storage.get<string>(CURRENT_SWITCH_KEY);
			const saved = await this.ctx.storage.get<DeviceSwitch>(switchKey(switchId));
			if (saved === undefined || currentId !== switchId || saved.replacedAt !== null) return { ok: false, code: "CONFLICT" };
			return { ok: true, replayed: true, deviceSwitch: await this.applyAndInstruct(saved, saved.previousSessionIds ?? []) };
		});
		this.switchLock = run.catch(() => undefined);
		return run;
	}

	async getSessionManagement(): Promise<StaffSessionManagement> {
		const run = this.switchLock.then(async () => { await this.recoverPendingClaim(); return this.readSessionManagement(); });
		this.switchLock = run.catch(() => undefined);
		return run;
	}

	private async readSessionManagement(): Promise<StaffSessionManagement> {
		const devices = await listActiveArDevices(this.env.game_server_db);
		// Legacy devices without a team slot are not switch targets; their old assignments must
		// not override the selected session or create a conflict with the current switch.
		const sessions = [...new Set(devices.flatMap((device) => device.teamSlot === null || device.assignment === null
			? [] : [device.assignment.sessionId]))];
		const deviceSwitch = await this.readSwitch("current");
		// Replacing the four credentials clears their D1 assignments, but must not lose the game being operated.
		const selected = sessions.length === 1 ? sessions[0]
			: sessions.length === 0 && deviceSwitch?.devices.every((device) => device.assigned) ? deviceSwitch.targetSessionId : null;
		const state = selected === null ? null : await gameState(this.env, selected).getState();
		return {
			currentSession: state === null ? null : { sessionId: state.sessionId, status: state.status, phase: state.phase },
			nextSession: await readNextSession(this.ctx.storage),
			deviceSwitch,
			assignmentConflict: sessions.length > 1,
		};
	}

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		if (request.method !== "GET" || url.pathname !== DEVICE_CONTROL_PATH || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
			return new Response("Not found", { status: 404 });
		}
		const pair = new WebSocketPair();
		this.ctx.acceptWebSocket(pair[1]);
		pair[1].serializeAttachment({ clientId: null, helloDeadline: Date.now() + TRANSPORT_POLICY.helloTimeoutMs } satisfies ManagementAttachment);
		await this.scheduleHelloAlarm();
		return new Response(null, { status: 101, webSocket: pair[0] });
	}

	async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): Promise<void> {
		if (socket.readyState !== 1) return;
		const attachment = this.attachmentOf(socket);
		if (attachment === null) { safeClose(socket, 1008, "Invalid connection"); return; }
		if (attachment.clientId === null && Date.now() >= (attachment.helloDeadline ?? 0)) {
			this.sendError(socket, undefined, "UNAUTHENTICATED", "CLIENT_HELLO timed out.", false);
			safeClose(socket, 1008, "HELLO timeout");
			return;
		}
		if (attachment.clientId !== null && !await this.credentialCurrent(socket, attachment)) return;
		const parsed = parseMessage(raw);
		if (!parsed.ok) {
			this.sendError(socket, parsed.requestId, parsed.code, "Invalid protocol message.", false);
			if (parsed.closeCode !== undefined) safeClose(socket, parsed.closeCode, "Message too large");
			return;
		}
		const message = parsed.message;
		const identity: ArIdentity | null = attachment.clientId === null ? null
			: { role: "AR", clientId: attachment.clientId, assignment: null, expiresAt: null };
		const denied = authorizeDeviceControlMessage(message, identity);
		if (denied !== null) {
			this.sendError(socket, requestIdOf(message), denied, "Message is not allowed on the device-control connection.", false);
			if (denied === "UNAUTHENTICATED") safeClose(socket, 1008, "Unauthenticated connection");
			return;
		}
		try {
			if (message.type === "CLIENT_HELLO") return await this.handleHello(socket, message);
			if (message.type === "AR_SESSION_SWITCH_STATUS") {
				const run = this.switchLock.then(async () => { await this.recoverPendingClaim(); return this.handleStatusReport(socket, attachment.clientId!, message); });
				this.switchLock = run.catch(() => undefined);
				return await run;
			}
			if (message.type === "AR_TEAM_CLAIM_REQUESTED") return await this.handleTeamClaim(socket, attachment, message);
		} catch {
			this.sendError(socket, requestIdOf(message), "INTERNAL_ERROR", "Request processing failed.", true);
			safeClose(socket, 1011, "Request processing failed");
		}
	}

	webSocketClose(socket: WebSocket, code: number): void { safeClose(socket, code, ""); }
	webSocketError(socket: WebSocket): void { safeClose(socket, 1011, "WebSocket error"); }

	async alarm(): Promise<void> {
		for (const socket of this.ctx.getWebSockets()) {
			const attachment = this.attachmentOf(socket);
			if (socket.readyState !== 1 || attachment === null || attachment.clientId !== null) continue;
			if (Date.now() < (attachment.helloDeadline ?? 0)) continue;
			this.sendError(socket, undefined, "UNAUTHENTICATED", "CLIENT_HELLO timed out.", false);
			safeClose(socket, 1008, "HELLO timeout");
		}
		await this.scheduleHelloAlarm();
	}

	// ---------- RPC from the Worker (Staff HTTP) ----------

	/**
	 * Starts a session switch for the currently registered AR devices (0-4).
	 * Saved in this order: switch record, previous-session finish, D1 assignments, then device instructions.
	 * so no device is told before it is allowed to connect. The same requestId resumes the same switch.
	 */
	async startSwitch(input: {
		readonly requestId: string;
		readonly requestHash: string;
		readonly targetSessionId: string;
		readonly replaceIncomplete: boolean;
		readonly expectedCurrentSwitchId?: string | null;
	}): Promise<StartSwitchResult> {
		const run = this.switchLock.then(async () => { await this.recoverPendingClaim(); return this.startSwitchLocked(input); });
		this.switchLock = run.catch(() => undefined);
		return run;
	}

	async getSwitch(switchId: string | "current"): Promise<DeviceSwitchView | null> {
		// GameState may call this while holding its lifecycle lock; never await switchLock here.
		// A claim in flight is not ready, even if its previous switch snapshot looked ready.
		if (await this.ctx.storage.get<PendingClaim>(PENDING_CLAIM_KEY) !== undefined) return null;
		const result = await this.readSwitch(switchId);
		return await this.ctx.storage.get<PendingClaim>(PENDING_CLAIM_KEY) === undefined ? result : null;
	}

	private async readSwitch(switchId: string | "current"): Promise<DeviceSwitchView | null> {
		const id = switchId === "current" ? await this.ctx.storage.get<string>(CURRENT_SWITCH_KEY) : switchId;
		if (id === undefined || !isId(id)) return null;
		const deviceSwitch = await this.ctx.storage.get<DeviceSwitch>(switchKey(id));
		return deviceSwitch === undefined ? null : this.view(deviceSwitch, await this.ctx.storage.get<string>(CURRENT_SWITCH_KEY));
	}

	/** A device was revoked or re-registered: its management socket must authenticate again. */
	async closeManagementSockets(clientIds: readonly string[]): Promise<void> {
		for (const socket of this.ctx.getWebSockets()) {
			const clientId = this.attachmentOf(socket)?.clientId;
			if (clientId !== null && clientId !== undefined && clientIds.includes(clientId)) safeClose(socket, 1008, "Device credential changed");
		}
	}

	// ---------- RPC from the GameState DO ----------

	async gameConnectionOpened(notice: GameConnectionNotice): Promise<void> {
		await this.updateCurrentDevice(notice, (device) => recordGameConnection(device, {
			connectionId: notice.connectionId, assignmentVersion: notice.assignmentVersion, connectedAt: now(),
		}), true);
	}

	async gameConnectionClosed(notice: GameConnectionNotice): Promise<void> {
		await this.updateCurrentDevice(notice, (device) => recordGameDisconnection(device, notice.connectionId), true);
	}

	/** #34 asks before issuing: only a verified CONNECTED device of the current switch gets a QR. */
	async authorizeQrIssue(notice: GameConnectionNotice): Promise<{ readonly ok: boolean; readonly message: string }> {
		if (claimAffectsTeam(await this.ctx.storage.get<PendingClaim>(PENDING_CLAIM_KEY), notice.teamId))
			return { ok: false, message: "An AR assignment is changing." };
		const found = await this.findCurrentDevice(notice);
		if (claimAffectsTeam(await this.ctx.storage.get<PendingClaim>(PENDING_CLAIM_KEY), notice.teamId))
			return { ok: false, message: "An AR assignment is changing." };
		if (found === null) return { ok: false, message: "The AR is not part of the current device switch." };
		if (found.device.gameConnection?.connectionId !== notice.connectionId) return { ok: false, message: "The AR game connection is not the verified one." };
		if (!qrIssueAllowed(found.device)) return { ok: false, message: "The AR has not reported CONNECTED for this assignment." };
		if (!qrIssueNeeded(found.device, Date.now())) {
			return { ok: false, message: "A valid QR has already been issued. Reissue is allowed only after a QR failure or expiry." };
		}
		return { ok: true, message: "" };
	}

	/** #34 issued a code: remember the newest issue before the QR reaches the AR, so READY can be matched. */
	async recordQrIssue(notice: GameConnectionNotice, issue: { readonly issueRequestId: string; readonly expiresAt: string }): Promise<boolean> {
		return this.updateCurrentDevice(notice, (device) => recordQrIssue(device, { ...issue, issuedAt: now() }));
	}

	/**
	 * A Participant joined the team with its QR (GameState saw the new Access's first connection).
	 * The team's device of the current switch for that session shows JOINED until a new QR is issued.
	 */
	async participantJoined(sessionId: string, teamId: TeamId): Promise<boolean> {
		return this.ctx.storage.transaction(async tx => {
			const currentId = await tx.get<string>(CURRENT_SWITCH_KEY);
			if (currentId === undefined) return false;
			const current = await tx.get<DeviceSwitch>(switchKey(currentId));
			if (current === undefined || current.replacedAt !== null || current.targetSessionId !== sessionId) return false;
			const device = current.devices.find(entry => entry.teamId === teamId);
			if (device === undefined) return false;
			await tx.put(switchKey(current.switchId), this.withCompletion(this.replaceDevice(current, recordParticipantJoined(device, Date.now()))));
			return true;
		});
	}

	/** The GameState could not send this issue to the AR. Only the matching issue can change. */
	async recordQrDeliveryFailure(notice: GameConnectionNotice, issueRequestId: string): Promise<boolean> {
		// If the claim aborts, the old device must still be able to reissue a QR whose
		// delivery failed while the claim was pending. A successful claim discards this generation.
		return this.updateCurrentDevice(notice, (device) => recordQrDeliveryFailure(device, issueRequestId, Date.now()), true);
	}

	// ---------- management socket ----------

	private async handleHello(socket: WebSocket, message: Extract<WebSocketMessage, { type: "CLIENT_HELLO" }>): Promise<void> {
		const { clientId, deviceToken } = message.payload;
		const anonymous = isAnonymousArId(clientId) && deviceToken === "";
		if (anonymous) {
			const run = this.switchLock.then(() => this.recoverPendingClaim());
			this.switchLock = run.catch(() => undefined);
			await run;
		}
		const authenticated = await authenticateArDevice(this.env.game_server_db, clientId, deviceToken);
		if (!authenticated.ok && !(anonymous && (authenticated.reason === "NOT_REGISTERED" || authenticated.reason === "REVOKED"))) {
			this.sendError(socket, message.requestId, "UNAUTHENTICATED", "The device is not registered or its credential is not accepted.", false);
			safeClose(socket, 1008, "Unauthenticated device");
			return;
		}
		const device = authenticated.ok ? authenticated.device : null;
		const credentialHash = await arCredentialHash(clientId, deviceToken);
		// Publish the new identity and close older sockets without an intervening await.
		// Concurrent HELLOs for one ID therefore cannot both leave live management sockets.
		socket.serializeAttachment({ clientId, credentialHash, anonymous,
			assignmentVersion: device?.assignmentVersion ?? 0 } satisfies ManagementAttachment);
		for (const other of this.ctx.getWebSockets()) {
			if (other !== socket && this.attachmentOf(other)?.clientId === clientId) safeClose(other, REPLACED_CONNECTION_CLOSE_CODE, "Replaced by a newer connection");
		}
		sendJson(socket, createEnvelope("CLIENT_HELLO_RESULT", {
			sessionId: null, teamId: null, requestId: message.requestId,
			payload: {
				accepted: true, role: "AR", clientId,
				assignedSessionId: device?.assignment?.sessionId ?? null, assignedTeamId: device?.assignment?.teamId ?? (anonymous ? device?.teamSlot ?? null : null),
			},
		}));
		// On every (re)connection the device gets its latest assignment from D1 (protocol-design 4.1).
		if (device !== null && device.assignment !== null && device.switchId !== null && isId(device.switchId) && device.assignmentVersion >= 1) {
			sendJson(socket, createEnvelope("AR_SESSION_ASSIGNMENT_SET", {
				sessionId: null, teamId: null,
				payload: {
					switchId: device.switchId, assignmentVersion: device.assignmentVersion,
					sessionId: device.assignment.sessionId, teamId: device.assignment.teamId,
				},
			}));
		}
	}

	private async handleTeamClaim(
		socket: WebSocket, attachment: ManagementAttachment,
		message: Extract<WebSocketMessage, { type: "AR_TEAM_CLAIM_REQUESTED" }>,
	): Promise<void> {
		if (!attachment.anonymous || attachment.clientId === null) {
			this.sendError(socket, message.requestId, "FORBIDDEN", "Team selection is available only for token-free AR devices.", false);
			return;
		}
		const clientId = attachment.clientId;
		const run = this.switchLock.then(async () => {
			// A claim can wait behind a takeover. Its socket/assignment may have been replaced
			// during that wait, so the earlier authorization is no longer sufficient.
			const live = this.attachmentOf(socket);
			if (socket.readyState !== 1 || live?.clientId !== clientId || !live.anonymous ||
				live.assignmentVersion !== attachment.assignmentVersion) return;
			const result = await this.claimTeamLocked(clientId, message);
			const currentAttachment = this.attachmentOf(socket);
			if (result.payload.status === "CLAIMED" && currentAttachment !== null && result.payload.assignmentVersion !== null)
				socket.serializeAttachment({ ...currentAttachment, assignmentVersion: result.payload.assignmentVersion } satisfies ManagementAttachment);
			sendJson(socket, createEnvelope("AR_TEAM_CLAIM_RESULT", {
				sessionId: null, teamId: null, requestId: message.requestId, payload: result.payload,
			}));
			if (result.deviceSwitch !== null && result.device !== null)
				await this.sendAssignment(result.deviceSwitch, result.device);
		});
		this.switchLock = run.catch(() => undefined);
		await run;
	}

	private async claimTeamLocked(clientId: string, message: Extract<WebSocketMessage, { type: "AR_TEAM_CLAIM_REQUESTED" }>) {
		await this.recoverPendingClaim();
		const { teamId, takeover, expectedOccupantId, expectedAssignmentVersion } = message.payload;
		const requestHash = await sha256Hex(JSON.stringify([clientId, teamId, takeover, expectedOccupantId, expectedAssignmentVersion]));
		const requestKey = `ar_team_claim:${message.requestId}`;
		const saved = await this.ctx.storage.get<{ clientId: string; teamId: TeamId; version: number; requestHash: string }>(requestKey);
		const registered = await listActiveArDevices(this.env.game_server_db);
		const occupant = registered.find(device => device.teamSlot === teamId) ?? null;
		const currentId = await this.ctx.storage.get<string>(CURRENT_SWITCH_KEY);
		const current = currentId === undefined ? undefined : await this.ctx.storage.get<DeviceSwitch>(switchKey(currentId));
		const state = current === undefined || current.replacedAt !== null ? null : await gameState(this.env, current.targetSessionId).getState();
		const activeSwitch = state !== null && state.status !== "FINISHED" ? current! : null;
		const sessionId = activeSwitch?.targetSessionId ?? null;
		const none = { victimId: null, oldSessions: [] as { sessionId: string; assignments: { clientId: string; assignmentVersion: number; switchId: string }[] }[], deviceSwitch: null, device: null };
		if (saved !== undefined && (saved.requestHash !== requestHash || saved.clientId !== clientId || saved.teamId !== teamId ||
			occupant?.clientId !== clientId || occupant.assignmentVersion !== saved.version)) return {
			...none, payload: { status: "STALE" as const, teamId, sessionId, occupantId: occupant?.clientId ?? null, assignmentVersion: occupant?.assignmentVersion ?? null },
		};
		if (occupant !== null && occupant.clientId !== clientId && !takeover) return {
			...none, payload: { status: "TEAM_IN_USE" as const, teamId, sessionId, occupantId: occupant.clientId, assignmentVersion: occupant.assignmentVersion },
		};
		if (takeover && occupant?.clientId !== clientId && (occupant === null || occupant.clientId !== expectedOccupantId || occupant.assignmentVersion !== expectedAssignmentVersion)) return {
			...none, payload: { status: "STALE" as const, teamId, sessionId, occupantId: occupant?.clientId ?? null, assignmentVersion: occupant?.assignmentVersion ?? null },
		};
		const prior = await findArDevice(this.env.game_server_db, clientId);
		const same = prior !== null && !prior.revoked && prior.teamSlot === teamId &&
			prior.assignment?.sessionId === sessionId && prior.assignment?.teamId === teamId && prior.switchId === (activeSwitch?.switchId ?? null);
		// With no active session both optional sides are null, rather than undefined.
		const sameUnassigned = prior !== null && !prior.revoked && prior.teamSlot === teamId && sessionId === null && prior.assignment === null;
		const already = same || sameUnassigned;
		const version = already ? prior!.assignmentVersion : (prior?.assignmentVersion ?? 0) + 1;
		const priorRecord = activeSwitch?.devices.find(device => device.clientId === clientId && device.teamId === teamId && device.assignmentVersion === version);
		const victim = occupant !== null && occupant.clientId !== clientId ? occupant : null;
		const oldSlots = [victim, !already ? prior : null].flatMap(old => old?.assignment ? [old.assignment] : []);
		const pending: PendingClaim = { clientId, teamId, sessionId, switchId: activeSwitch?.switchId ?? null,
			version, victim, prior: !already ? prior : null, requestId: message.requestId, requestHash };
		if (!already) await this.ctx.storage.put(PENDING_CLAIM_KEY, pending);
		if (!already && !await claimAnonymousArDevice(this.env.game_server_db, {
			clientId, teamId, sessionId, switchId: activeSwitch?.switchId ?? null,
			assignmentVersion: version, victimId: occupant?.clientId === clientId ? null : occupant?.clientId ?? null,
			victimVersion: occupant?.clientId === clientId ? null : occupant?.assignmentVersion ?? null,
			oldSlots,
		})) {
			await this.ctx.storage.delete(PENDING_CLAIM_KEY);
			const latest = (await listActiveArDevices(this.env.game_server_db)).find(entry => entry.teamSlot === teamId) ?? null;
			return { ...none, payload: { status: "STALE" as const, teamId, sessionId,
				occupantId: latest?.clientId ?? null, assignmentVersion: latest?.assignmentVersion ?? null } };
		}
		if (!already) await this.recoverPendingClaim();
		let updated = activeSwitch;
		let device = priorRecord ?? null;
		if (!already && updated !== null) {
			updated = (await this.ctx.storage.get<DeviceSwitch>(switchKey(updated.switchId))) ?? updated;
			device = updated.devices.find(entry => entry.clientId === clientId && entry.assignmentVersion === version) ?? null;
		}
		if (updated !== null && device === null) {
			device = { clientId, teamId, previousVersion: Math.max(0, version - 1), assignmentVersion: version,
				assigned: true, gameConnection: null, connectedReport: null, latestIssue: null, ready: null, failure: null };
			updated = { ...updated, completedAt: null,
				devices: [...updated.devices.filter(entry => entry.clientId !== clientId && entry.teamId !== teamId), device] };
			await this.ctx.storage.put(switchKey(updated.switchId), updated);
		}
		if (already && saved === undefined) await this.ctx.storage.put(requestKey, { clientId, teamId, version, requestHash });
		return { payload: { status: "CLAIMED" as const, teamId, sessionId, occupantId: clientId, assignmentVersion: version },
			victimId: null, oldSessions: none.oldSessions,
			deviceSwitch: updated, device };
	}

	/** Complete a claim interrupted between D1's transaction and DO state/old-socket cleanup. */
	private async recoverPendingClaim(): Promise<void> {
		const pending = await this.ctx.storage.get<PendingClaim>(PENDING_CLAIM_KEY);
		if (pending === undefined) return;
		const row = await findArDevice(this.env.game_server_db, pending.clientId);
		const applied = row !== null && !row.revoked && row.teamSlot === pending.teamId &&
			row.assignmentVersion === pending.version && row.switchId === pending.switchId &&
			(row.assignment?.sessionId ?? null) === pending.sessionId &&
			(row.assignment?.teamId ?? null) === (pending.sessionId === null ? null : pending.teamId);
		if (!applied) {
			// A legacy Staff operation can supersede the D1 transaction while this journal is pending.
			// Reconcile the switch against D1 instead of silently restoring obsolete QR/connection state.
			await this.reconcileSupersededClaim(pending);
			await this.ctx.storage.delete(PENDING_CLAIM_KEY);
			return;
		}
		if (pending.switchId !== null) await this.ctx.storage.transaction(async tx => {
			const currentId = await tx.get<string>(CURRENT_SWITCH_KEY);
			const current = await tx.get<DeviceSwitch>(switchKey(pending.switchId!));
			if (currentId !== pending.switchId || current === undefined || current.replacedAt !== null ||
				current.targetSessionId !== pending.sessionId) throw new Error("Cannot recover anonymous claim for a replaced switch");
			const existing = current.devices.find(entry => entry.clientId === pending.clientId &&
				entry.teamId === pending.teamId && entry.assignmentVersion === pending.version);
			if (existing === undefined) {
				const device: DeviceSwitchRecord = { clientId: pending.clientId, teamId: pending.teamId,
					previousVersion: Math.max(0, pending.version - 1), assignmentVersion: pending.version,
					assigned: true, gameConnection: null, connectedReport: null, latestIssue: null, ready: null, failure: null };
				await tx.put(switchKey(current.switchId), { ...current, completedAt: null,
					devices: [...current.devices.filter(entry => entry.clientId !== pending.clientId && entry.teamId !== pending.teamId), device] });
			}
		});
		if (pending.victim !== null) {
			for (const socket of this.ctx.getWebSockets()) {
				const attachment = this.attachmentOf(socket);
				if (socket.readyState === 1 && attachment?.clientId === pending.victim.clientId &&
					(attachment.assignmentVersion === undefined || attachment.assignmentVersion === pending.victim.assignmentVersion))
					safeClose(socket, REPLACED_CONNECTION_CLOSE_CODE, "Team claimed by another device");
			}
		}
		const oldSessions = new Map<string, { clientId: string; assignmentVersion: number; switchId: string }[]>();
		for (const old of [pending.victim, pending.prior]) {
			if (!old?.assignment || old.switchId === null) continue;
			const items = oldSessions.get(old.assignment.sessionId) ?? [];
			items.push({ clientId: old.clientId, assignmentVersion: old.assignmentVersion, switchId: old.switchId });
			oldSessions.set(old.assignment.sessionId, items);
		}
		for (const [sessionId, assignments] of oldSessions) await gameState(this.env, sessionId).closeDeviceAssignments(assignments);
		await this.ctx.storage.transaction(async tx => {
			await tx.put(`ar_team_claim:${pending.requestId}`, { clientId: pending.clientId, teamId: pending.teamId,
				version: pending.version, requestHash: pending.requestHash });
			await tx.delete(PENDING_CLAIM_KEY);
		});
	}

	private async reconcileSupersededClaim(pending: PendingClaim): Promise<void> {
		const active = await listActiveArDevices(this.env.game_server_db);
		const activeById = new Map(active.map(device => [device.clientId, device]));
		const matches = (old: ArDevice) => {
			const next = activeById.get(old.clientId);
			return next !== undefined && next.teamSlot === old.teamSlot && next.assignmentVersion === old.assignmentVersion &&
				next.switchId === old.switchId && next.assignment?.sessionId === old.assignment?.sessionId &&
				next.assignment?.teamId === old.assignment?.teamId;
		};
		const obsolete: ArDevice[] = [pending.victim, pending.prior].filter((old): old is ArDevice => old !== null && !matches(old));
		await this.reconcileCurrentSwitch(active);
		for (const old of obsolete) {
			for (const socket of this.ctx.getWebSockets()) {
				const attachment = this.attachmentOf(socket);
				if (socket.readyState === 1 && attachment?.clientId === old.clientId &&
					(attachment.assignmentVersion === undefined || attachment.assignmentVersion === old.assignmentVersion))
					safeClose(socket, REPLACED_CONNECTION_CLOSE_CODE, "Device assignment changed");
			}
			if (old.assignment !== null && old.switchId !== null)
				await gameState(this.env, old.assignment.sessionId).closeDeviceAssignments([
					{ clientId: old.clientId, assignmentVersion: old.assignmentVersion, switchId: old.switchId },
				]);
		}
	}

	private async reconcileCurrentSwitch(active?: ArDevice[]): Promise<void> {
		active ??= await listActiveArDevices(this.env.game_server_db);
		const activeById = new Map(active.map(device => [device.clientId, device]));
		await this.ctx.storage.transaction(async tx => {
		const currentId = await tx.get<string>(CURRENT_SWITCH_KEY);
		const current = currentId === undefined ? undefined : await tx.get<DeviceSwitch>(switchKey(currentId));
		if (current !== undefined && current.replacedAt === null) {
			const kept = current.devices.filter(entry => {
				const next = activeById.get(entry.clientId);
				if (next === undefined || next.teamSlot !== entry.teamId) return false;
				if (!entry.assigned) return true;
				return next.switchId === current.switchId && next.assignmentVersion === entry.assignmentVersion &&
					next.assignment?.sessionId === current.targetSessionId && next.assignment.teamId === entry.teamId;
			});
			for (const device of active) {
				if (device.switchId !== current.switchId || device.assignment?.sessionId !== current.targetSessionId ||
					device.assignment.teamId !== device.teamSlot || kept.some(entry => entry.clientId === device.clientId)) continue;
				kept.push({ clientId: device.clientId, teamId: device.assignment.teamId,
					previousVersion: Math.max(0, device.assignmentVersion - 1), assignmentVersion: device.assignmentVersion,
					assigned: true, gameConnection: null, connectedReport: null, latestIssue: null, ready: null, failure: null });
			}
			if (kept.length !== current.devices.length || kept.some((entry, index) => entry !== current.devices[index]))
				await tx.put(switchKey(current.switchId), this.withCompletion({ ...current, devices: kept, completedAt: null }));
		}
		});
	}

	private async handleStatusReport(
		socket: WebSocket,
		clientId: string,
		message: Extract<WebSocketMessage, { type: "AR_SESSION_SWITCH_STATUS" }>,
	): Promise<void> {
		const report = message.payload as StatusReport;
		const requestHash = await sha256Hex(JSON.stringify([clientId, report.status, report.switchId, report.assignmentVersion,
			report.issueRequestId, "errorCode" in report ? report.errorCode : null, "retryable" in report ? report.retryable : null]));
		const reportKey = `report:${message.requestId}`;
		const currentId = await this.ctx.storage.get<string>(CURRENT_SWITCH_KEY);
		const deviceSwitch = currentId === undefined ? undefined : await this.ctx.storage.get<DeviceSwitch>(switchKey(currentId));
		const device = deviceSwitch?.devices.find((entry) => entry.clientId === clientId);
		const reject = (message_: string, retryable: boolean, code: ErrorCode = "INVALID_STATE") =>
			this.sendError(socket, message.requestId, code, message_, retryable);

		const saved = await this.ctx.storage.get<SavedReport>(reportKey);
		if (saved !== undefined) {
			if (saved.requestHash !== requestHash) { reject("The requestId was already used for a different report.", false, "CONFLICT"); return; }
			// A resend gets the saved RESULT only while it still matches the current assignment;
			// it never re-applies the report or restores an old state.
			if (deviceSwitch === undefined || device === undefined || deviceSwitch.replacedAt !== null
				|| saved.switchId !== deviceSwitch.switchId || saved.assignmentVersion !== device.assignmentVersion) {
				reject("The report is not for the current assignment.", false);
				return;
			}
			this.sendStatusResult(socket, message.requestId, saved);
			return;
		}
		if (deviceSwitch === undefined || device === undefined) { reject("The device is not part of the current switch.", false); return; }

		const decision = applyStatusReport(deviceSwitch, device, report, message.requestId, Date.now());
		if (!decision.ok) { reject(decision.message, decision.retryable); return; }
		const record: SavedReport = { requestHash, clientId, switchId: deviceSwitch.switchId, assignmentVersion: device.assignmentVersion };
		await this.ctx.storage.put({
			[switchKey(deviceSwitch.switchId)]: this.withCompletion(this.replaceDevice(deviceSwitch, decision.device)),
			[reportKey]: record,
		});
		this.sendStatusResult(socket, message.requestId, record);
	}

	private sendStatusResult(socket: WebSocket, requestId: string, saved: SavedReport): void {
		sendJson(socket, createEnvelope("AR_SESSION_SWITCH_STATUS_RESULT", {
			sessionId: null, teamId: null, requestId,
			payload: { ok: true, switchId: saved.switchId, assignmentVersion: saved.assignmentVersion },
		}));
	}

	// ---------- switch ----------

	private async startSwitchLocked(input: Parameters<DeviceManager["startSwitch"]>[0]): Promise<StartSwitchResult> {
		const db = this.env.game_server_db;
		const requestKey = `switch_request:${input.requestId}`;
		const previous = await this.ctx.storage.get<{ switchId: string; requestHash: string }>(requestKey);
		if (previous !== undefined) {
			if (previous.requestHash !== input.requestHash) return { ok: false, code: "CONFLICT" };
			const existing = await this.ctx.storage.get<DeviceSwitch>(switchKey(previous.switchId));
			if (existing === undefined) throw new Error("A saved switch request has no switch");
			const currentId = await this.ctx.storage.get<string>(CURRENT_SWITCH_KEY);
			if (currentId !== existing.switchId || existing.replacedAt !== null) {
				return { ok: true, replayed: true, deviceSwitch: this.view(existing, currentId) };
			}
			// Resume: finish the D1 writes and instructions an interrupted attempt may have skipped.
			return { ok: true, replayed: true, deviceSwitch: await this.applyAndInstruct(existing, existing.previousSessionIds ?? []) };
		}

		if ((await findPreparedSession(db, input.targetSessionId)) === null) return { ok: false, code: "SESSION_NOT_PREPARED" };
		const currentId = await this.ctx.storage.get<string>(CURRENT_SWITCH_KEY);
		const current = currentId === undefined ? undefined : await this.ctx.storage.get<DeviceSwitch>(switchKey(currentId));
		if (input.expectedCurrentSwitchId !== undefined && input.expectedCurrentSwitchId !== (currentId ?? null)) return { ok: false, code: "CONFLICT" };
		if (current !== undefined && current.completedAt === null && current.replacedAt === null && !input.replaceIncomplete) {
			return { ok: false, code: "SWITCH_IN_PROGRESS", details: { switchId: current.switchId } };
		}

		const registered = await listActiveArDevices(db);
		const plan = planDeviceAssignments(registered);
		if (!plan.ok) return { ok: false, code: "DEVICES_NOT_READY", details: { missingTeams: plan.missingTeams } };

		// Save the switch below before ending any previous sessions, so retries can resume this
		// cross-DO operation even if a previous session finishes but assignment updates fail.
		const previousSessionIds = [...new Set([
			...registered.flatMap((device) => device.assignment === null ? [] : [device.assignment.sessionId]),
			...(current === undefined ? [] : [current.targetSessionId]),
			...(current?.devices.some((device) => !device.assigned) ? current.previousSessionIds ?? [] : []),
		].filter((sessionId) => sessionId !== input.targetSessionId))];

		const at = now();
		const deviceSwitch: DeviceSwitch = {
			switchId: newSwitchId(), requestId: input.requestId, requestHash: input.requestHash,
			targetSessionId: input.targetSessionId, previousSessionIds, createdAt: at, devices: plan.devices, completedAt: null, replacedAt: null,
		};
		await this.ctx.storage.transaction(async (transaction) => {
			await transaction.put({
				[switchKey(deviceSwitch.switchId)]: deviceSwitch,
				[requestKey]: { switchId: deviceSwitch.switchId, requestHash: input.requestHash },
				[CURRENT_SWITCH_KEY]: deviceSwitch.switchId,
				...(current !== undefined && current.completedAt === null && current.replacedAt === null
					? { [switchKey(current.switchId)]: { ...current, replacedAt: at } } : {}),
			});
			await consumeNextSession(transaction, input.targetSessionId);
		});
		return { ok: true, replayed: false, deviceSwitch: await this.applyAndInstruct(deviceSwitch, previousSessionIds) };
	}

	/** Finish prior sessions → update D1 assignments → close old game sockets → instruct each device. */
	private async applyAndInstruct(deviceSwitch: DeviceSwitch, previousSessionIds: readonly string[]): Promise<DeviceSwitchView> {
		for (const sessionId of previousSessionIds) {
			await gameState(this.env, sessionId).finishForSessionSwitch(sessionId);
		}

		const pending = deviceSwitch.devices.filter((device) => !device.assigned);
		let updated = deviceSwitch;
		if (pending.length > 0) {
			const applied = await applyAssignments(this.env.game_server_db, deviceSwitch.switchId, deviceSwitch.targetSessionId, pending);
			const latest = (await this.ctx.storage.get<DeviceSwitch>(switchKey(deviceSwitch.switchId))) ?? deviceSwitch;
			updated = { ...latest, devices: latest.devices.map((device) => applied.includes(device.clientId) ? { ...device, assigned: true } : device) };
			await this.ctx.storage.put(switchKey(updated.switchId), updated);
		}
		// The D1 change already stops old sockets from reconnecting; close the live ones now too.
		const clientIds = updated.devices.map((device) => device.clientId);
		for (const sessionId of previousSessionIds) {
			await gameState(this.env, sessionId).closeDeviceSockets(clientIds);
		}
		for (const device of updated.devices) {
			if (device.assigned) await this.sendAssignment(updated, device);
		}
		// With no AR devices, no READY report will arrive. Complete only after old-session cleanup
		// succeeded, so a failed switch cannot enable game start ahead of finishing the old session.
		if (updated.devices.length === 0 && updated.completedAt === null) {
			updated = this.withCompletion(updated);
			await this.ctx.storage.put(switchKey(updated.switchId), updated);
		}
		return this.view(updated, updated.switchId);
	}

	private async sendAssignment(deviceSwitch: DeviceSwitch, device: DeviceSwitchRecord): Promise<void> {
		const assigned = await findArDevice(this.env.game_server_db, device.clientId);
		if (assigned === null || assigned.revoked || assigned.switchId !== deviceSwitch.switchId ||
			assigned.assignmentVersion !== device.assignmentVersion || assigned.assignment?.sessionId !== deviceSwitch.targetSessionId ||
			assigned.assignment.teamId !== device.teamId) return;
		const message = createEnvelope("AR_SESSION_ASSIGNMENT_SET", {
			sessionId: null, teamId: null,
			payload: {
				switchId: deviceSwitch.switchId, assignmentVersion: device.assignmentVersion,
				sessionId: deviceSwitch.targetSessionId, teamId: device.teamId,
			},
		});
		for (const socket of this.ctx.getWebSockets()) {
			const attachment = this.attachmentOf(socket);
			if (socket.readyState === 1 && attachment?.clientId === device.clientId
				&& await this.credentialCurrent(socket, attachment)) {
				socket.serializeAttachment({ ...attachment, assignmentVersion: device.assignmentVersion } satisfies ManagementAttachment);
				sendJson(socket, message);
			}
		}
	}

	private async credentialCurrent(socket: WebSocket, attachment: ManagementAttachment): Promise<boolean> {
		try {
			if (attachment.anonymous && attachment.clientId !== null && isAnonymousArId(attachment.clientId)) return true;
			if (attachment.clientId !== null && attachment.credentialHash !== undefined
				&& await isArCredentialCurrent(this.env.game_server_db, attachment.clientId, attachment.credentialHash)) return true;
		} catch {
			// A D1 failure must not leave a previously authenticated socket usable.
		}
		safeClose(socket, 1008, "Device credential changed");
		return false;
	}

	private async findCurrentDevice(notice: GameConnectionNotice): Promise<{ deviceSwitch: DeviceSwitch; device: DeviceSwitchRecord } | null> {
		const currentId = await this.ctx.storage.get<string>(CURRENT_SWITCH_KEY);
		if (currentId !== notice.switchId) return null;
		const deviceSwitch = await this.ctx.storage.get<DeviceSwitch>(switchKey(currentId));
		if (deviceSwitch === undefined || deviceSwitch.replacedAt !== null || deviceSwitch.targetSessionId !== notice.sessionId) return null;
		const device = deviceSwitch.devices.find((entry) => entry.clientId === notice.clientId);
		if (device === undefined || device.teamId !== notice.teamId || device.assignmentVersion !== notice.assignmentVersion) return null;
		return { deviceSwitch, device };
	}

	/** Notices for an old switch, session or version are ignored; they cannot change the current state. */
	private async updateCurrentDevice(notice: GameConnectionNotice, update: (device: DeviceSwitchRecord) => DeviceSwitchRecord,
		allowConnectionNoticeDuringClaim = false): Promise<boolean> {
		// GameState calls this under its own lifecycle lock: use an atomic local transaction,
		// not switchLock, to avoid cyclic RPC waits during session switching or QR issuance.
		return this.ctx.storage.transaction(async tx => {
			// Open/close notices update only an already-matching generation: preserve them if a
			// claim later aborts. QR issuance must wait until the affected assignment is stable.
			if (!allowConnectionNoticeDuringClaim && claimAffectsTeam(await tx.get<PendingClaim>(PENDING_CLAIM_KEY), notice.teamId)) return false;
			const currentId = await tx.get<string>(CURRENT_SWITCH_KEY);
			if (currentId !== notice.switchId) return false;
			const current = await tx.get<DeviceSwitch>(switchKey(notice.switchId));
			if (current === undefined || current.replacedAt !== null || current.targetSessionId !== notice.sessionId) return false;
			const device = current.devices.find(entry => entry.clientId === notice.clientId);
			if (device === undefined || device.teamId !== notice.teamId || device.assignmentVersion !== notice.assignmentVersion) return false;
			await tx.put(switchKey(current.switchId), this.withCompletion(this.replaceDevice(current, update(device))));
			return true;
		});
	}

	private replaceDevice(deviceSwitch: DeviceSwitch, device: DeviceSwitchRecord): DeviceSwitch {
		return { ...deviceSwitch, devices: deviceSwitch.devices.map((entry) => entry.clientId === device.clientId ? device : entry) };
	}

	private withCompletion(deviceSwitch: DeviceSwitch): DeviceSwitch {
		if (deviceSwitch.completedAt !== null || readyCount(deviceSwitch, Date.now()) !== deviceSwitch.devices.length) return deviceSwitch;
		return { ...deviceSwitch, completedAt: now() };
	}

	private view(deviceSwitch: DeviceSwitch, currentId: string | undefined): DeviceSwitchView {
		const at = Date.now();
		const online = new Set(this.ctx.getWebSockets().flatMap((socket) => {
			const clientId = socket.readyState === 1 ? this.attachmentOf(socket)?.clientId : null;
			return clientId ? [clientId] : [];
		}));
		return {
			switchId: deviceSwitch.switchId, requestId: deviceSwitch.requestId, targetSessionId: deviceSwitch.targetSessionId, createdAt: deviceSwitch.createdAt,
			current: deviceSwitch.switchId === currentId, replacedAt: deviceSwitch.replacedAt, completedAt: deviceSwitch.completedAt,
			readyCount: readyCount(deviceSwitch, at), deviceCount: deviceSwitch.devices.length,
			devices: deviceSwitch.devices.map((device) => ({
				clientId: device.clientId, teamId: device.teamId, assignmentVersion: device.assignmentVersion,
				status: deriveDeviceStatus(device, at), assigned: device.assigned, managementOnline: online.has(device.clientId),
				gameConnected: device.gameConnection !== null, connectionVerified: connectionVerified(device),
				qrIssueAllowed: qrIssueAllowed(device),
				// The join URL and code are never part of the Staff view.
				latestIssue: device.latestIssue === null ? null : {
					issueRequestId: device.latestIssue.issueRequestId, expiresAt: device.latestIssue.expiresAt,
					expired: Date.parse(device.latestIssue.expiresAt) <= at,
				},
				readyIssueRequestId: device.ready?.issueRequestId ?? null,
				failure: device.failure,
			})),
		};
	}

	private attachmentOf(socket: WebSocket): ManagementAttachment | null {
		try {
			const value = socket.deserializeAttachment() as ManagementAttachment | null;
			if (value === null || typeof value !== "object") return null;
			if (value.clientId !== null && !isId(value.clientId)) return null;
			if (value.clientId !== null && !/^[a-f0-9]{64}$/.test(value.credentialHash ?? "")) return null;
			return value;
		} catch {
			return null;
		}
	}

	private sendError(socket: WebSocket, requestId: string | undefined, code: ErrorCode, message: string, retryable: boolean): void {
		sendJson(socket, createEnvelope("ERROR", { sessionId: null, teamId: null, requestId, payload: { code, message, retryable } }));
	}

	private async scheduleHelloAlarm(): Promise<void> {
		const deadlines = this.ctx.getWebSockets().flatMap((socket) => {
			const attachment = this.attachmentOf(socket);
			return socket.readyState === 1 && attachment?.clientId === null ? [attachment.helloDeadline ?? Date.now()] : [];
		});
		if (deadlines.length === 0) return;
		const next = Math.min(...deadlines);
		const existing = await this.ctx.storage.getAlarm();
		if (existing === null || next < existing) await this.ctx.storage.setAlarm(next);
	}
}
