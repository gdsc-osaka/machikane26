import { TEAM_IDS, type TeamId } from "./ids";

// Pure rules for switching the registered AR devices to a new session (docs/qr-session-ar-spec.md 4 / 6).
// Transport (WebSocket envelopes, HTTP) and storage (D1, DO Storage) stay outside this module.

/** JOINED: a Participant joined with the latest QR, so the AR no longer shows it. */
export type DeviceSwitchStatus = "PENDING" | "CONNECTED" | "READY" | "JOINED" | "FAILED";

export type SwitchErrorCode =
	| "GAME_CONNECTION_FAILED" | "GAME_AUTHENTICATION_FAILED" | "ASSIGNMENT_MISMATCH" | "STATE_SYNC_TIMEOUT"
	| "QR_RENDER_FAILED" | "QR_UNAVAILABLE" | "QR_EXPIRED";

const QR_ERROR_CODES: readonly SwitchErrorCode[] = ["QR_RENDER_FAILED", "QR_UNAVAILABLE", "QR_EXPIRED"];

/** The game connection the Server saw itself: HELLO accepted for this assignment and STATE_SYNC sent. */
export interface GameConnectionRecord {
	readonly connectionId: string;
	readonly assignmentVersion: number;
	readonly connectedAt: string;
}

export interface QrIssueRecord {
	readonly issueRequestId: string;
	readonly expiresAt: string;
	readonly issuedAt: string;
}

export interface DeviceSwitchRecord {
	readonly clientId: string;
	readonly teamId: TeamId;
	readonly previousVersion: number;
	readonly assignmentVersion: number;
	/** The D1 assignment (the connection permission) holds this switch. */
	readonly assigned: boolean;
	readonly gameConnection: GameConnectionRecord | null;
	/** The AR's own CONNECTED report for this assignment. */
	readonly connectedReport: { readonly requestId: string; readonly at: string } | null;
	/** The newest successful #34 issue for this assignment. */
	readonly latestIssue: QrIssueRecord | null;
	readonly ready: { readonly issueRequestId: string; readonly at: string } | null;
	/** A Participant joined with the latest QR, which is now used up. Absent in records saved before this field. */
	readonly participantJoinedAt?: string | null;
	readonly failure: {
		readonly errorCode: SwitchErrorCode;
		readonly retryable: boolean;
		readonly issueRequestId: string | null;
		readonly at: string;
	} | null;
}

export interface DeviceSwitch {
	readonly switchId: string;
	readonly requestId: string;
	readonly requestHash: string;
	readonly targetSessionId: string;
	/** Persisted so a retry can still close previous game sockets after D1 assignment succeeds. */
	readonly previousSessionIds?: readonly string[];
	readonly createdAt: string;
	readonly devices: readonly DeviceSwitchRecord[];
	/** First time all devices were READY at once. History only; the current count is derived. */
	readonly completedAt: string | null;
	/** Replaced by a newer switch before it completed. */
	readonly replacedAt: string | null;
}

export interface RegisteredDevice {
	readonly clientId: string;
	readonly teamSlot: TeamId | null;
	readonly assignmentVersion: number;
}

export type SwitchPlanFailure = "DEVICES_NOT_READY";

/** Switch only registered slots (0-4 devices). Duplicate devices in one slot remain invalid. */
export function planDeviceAssignments(devices: readonly RegisteredDevice[]):
	| { readonly ok: true; readonly devices: readonly DeviceSwitchRecord[] }
	| { readonly ok: false; readonly reason: SwitchPlanFailure; readonly missingTeams: readonly TeamId[] } {
	const bySlot = new Map<TeamId, RegisteredDevice[]>();
	for (const device of devices) {
		if (device.teamSlot !== null) bySlot.set(device.teamSlot, [...(bySlot.get(device.teamSlot) ?? []), device]);
	}
	// Keep the existing error detail field for compatibility; absent slots are now allowed.
	const missingTeams = TEAM_IDS.filter((teamId) => (bySlot.get(teamId)?.length ?? 0) > 1);
	if (missingTeams.length > 0) return { ok: false, reason: "DEVICES_NOT_READY", missingTeams };
	return {
		ok: true,
		devices: TEAM_IDS.filter((teamId) => bySlot.has(teamId)).map((teamId) => {
			const device = bySlot.get(teamId)![0];
			return {
				clientId: device.clientId, teamId, previousVersion: device.assignmentVersion,
				assignmentVersion: device.assignmentVersion + 1, assigned: false,
				gameConnection: null, connectedReport: null, latestIssue: null, ready: null, failure: null,
			};
		}),
	};
}

/** Both the AR's report and the Server's own view of the new game connection, for this version. */
export function connectionVerified(device: DeviceSwitchRecord): boolean {
	return device.assigned && device.connectedReport !== null
		&& device.gameConnection !== null && device.gameConnection.assignmentVersion === device.assignmentVersion;
}

function issueValid(device: DeviceSwitchRecord, now: number): device is DeviceSwitchRecord & { latestIssue: QrIssueRecord } {
	return device.latestIssue !== null && Date.parse(device.latestIssue.expiresAt) > now;
}

function participantJoined(device: DeviceSwitchRecord): boolean {
	return (device.participantJoinedAt ?? null) !== null;
}

export function deriveDeviceStatus(device: DeviceSwitchRecord, now: number): DeviceSwitchStatus {
	// After the join the AR stops showing the used QR, so a QR failure no longer means anything is wrong.
	if (device.failure !== null && !(participantJoined(device) && QR_ERROR_CODES.includes(device.failure.errorCode))) return "FAILED";
	if (!connectionVerified(device)) return "PENDING";
	if (participantJoined(device)) return "JOINED";
	if (device.ready !== null && issueValid(device, now) && device.ready.issueRequestId === device.latestIssue.issueRequestId) return "READY";
	return "CONNECTED";
}

/** A QR may be issued once the connection is verified; a QR failure does not block issuing a new one. */
export function qrIssueAllowed(device: DeviceSwitchRecord): boolean {
	return connectionVerified(device) && (device.failure === null || QR_ERROR_CODES.includes(device.failure.errorCode));
}

/** Keep an existing, unexpired QR unless a QR failure has been recorded or a Participant has used it. */
export function qrIssueNeeded(device: DeviceSwitchRecord, now: number): boolean {
	return qrIssueAllowed(device) && (!issueValid(device, now) || device.failure !== null || participantJoined(device));
}

/** A joined team's device has finished its preparation as well. */
export function readyCount(deviceSwitch: DeviceSwitch, now: number): number {
	return deviceSwitch.devices.filter((device) => ["READY", "JOINED"].includes(deriveDeviceStatus(device, now))).length;
}

export type StatusReport =
	| { readonly status: "CONNECTED"; readonly switchId: string; readonly assignmentVersion: number; readonly issueRequestId: null }
	| { readonly status: "READY"; readonly switchId: string; readonly assignmentVersion: number; readonly issueRequestId: string }
	| {
		readonly status: "FAILED"; readonly switchId: string; readonly assignmentVersion: number;
		readonly issueRequestId: string | null; readonly errorCode: SwitchErrorCode; readonly retryable: boolean;
	};

export type ReportDecision =
	| { readonly ok: true; readonly device: DeviceSwitchRecord }
	/** retryable: the same report may be accepted later (e.g. the Server has not seen the connection yet). */
	| { readonly ok: false; readonly retryable: boolean; readonly message: string };

/**
 * Applies an AR status report to its device record (message-catalog 2.5 / 2.6). The caller has
 * already matched the authenticated clientId to the device. Reports for another switch or an old
 * version, and QR reports for an issue that is not the newest one, are rejected so a late message
 * cannot roll back the current state.
 */
export function applyStatusReport(
	deviceSwitch: DeviceSwitch,
	device: DeviceSwitchRecord,
	report: StatusReport,
	requestId: string,
	now: number,
): ReportDecision {
	const at = new Date(now).toISOString();
	if (report.switchId !== deviceSwitch.switchId || report.assignmentVersion !== device.assignmentVersion || deviceSwitch.replacedAt !== null) {
		return { ok: false, retryable: false, message: "The report is not for the current assignment." };
	}
	if (report.status === "CONNECTED") {
		// The Server's own connection record may arrive later; it is matched when both exist.
		// Reconnecting proves the game connection, not that the latest QR is available.
		const failure = device.failure !== null && QR_ERROR_CODES.includes(device.failure.errorCode) ? device.failure : null;
		return { ok: true, device: { ...device, connectedReport: { requestId, at }, failure } };
	}
	if (report.status === "READY") {
		if (device.latestIssue === null || report.issueRequestId !== device.latestIssue.issueRequestId) {
			return { ok: false, retryable: false, message: "The QR is not the newest one issued for this assignment." };
		}
		if (!issueValid(device, now)) return { ok: false, retryable: false, message: "The QR has expired." };
		if (!connectionVerified(device)) return { ok: false, retryable: true, message: "The game connection is not verified yet." };
		return { ok: true, device: { ...device, ready: { issueRequestId: report.issueRequestId, at }, failure: null } };
	}
	if (report.issueRequestId !== null && report.issueRequestId !== device.latestIssue?.issueRequestId) {
		return { ok: false, retryable: false, message: "The failure is for an older QR." };
	}
	const failure = { errorCode: report.errorCode, retryable: report.retryable, issueRequestId: report.issueRequestId, at };
	return { ok: true, device: { ...device, ready: null, failure } };
}

/**
 * The Server saw the device's new game connection (HELLO + first STATE_SYNC) for this version.
 * The AR's CONNECTED may arrive before or after this; they are matched once both exist.
 */
export function recordGameConnection(device: DeviceSwitchRecord, connection: GameConnectionRecord): DeviceSwitchRecord {
	if (connection.assignmentVersion !== device.assignmentVersion) return device;
	if (device.gameConnection === null) return { ...device, gameConnection: connection };
	if (device.gameConnection.connectionId === connection.connectionId) return device;
	// Replacing another live socket (a reconnect before the old close arrived): the AR reports
	// CONNECTED / READY for the new one again.
	return { ...device, gameConnection: connection, connectedReport: null, ready: null };
}

/**
 * The connection closed: the device is no longer connected or ready now. The AR reports again
 * after reconnecting; the old READY is not restored on its own (qr-session-ar-spec 8).
 */
export function recordGameDisconnection(device: DeviceSwitchRecord, connectionId: string): DeviceSwitchRecord {
	if (device.gameConnection?.connectionId !== connectionId) return device;
	return { ...device, gameConnection: null, connectedReport: null, ready: null };
}

/** A new #34 issue replaces the previous QR; its READY, and a later join, must be reported again. */
export function recordQrIssue(device: DeviceSwitchRecord, issue: QrIssueRecord): DeviceSwitchRecord {
	return { ...device, latestIssue: issue, ready: null, failure: null, participantJoinedAt: null };
}

/** A Participant joined with the team's QR. The first join time is kept across repeated notices. */
export function recordParticipantJoined(device: DeviceSwitchRecord, now: number): DeviceSwitchRecord {
	if (participantJoined(device)) return device;
	return { ...device, participantJoinedAt: new Date(now).toISOString() };
}

/** A failed send must allow reissue, without invalidating a newer or already displayed QR. */
export function recordQrDeliveryFailure(device: DeviceSwitchRecord, issueRequestId: string, now: number): DeviceSwitchRecord {
	if (device.latestIssue?.issueRequestId !== issueRequestId || device.ready?.issueRequestId === issueRequestId) return device;
	return {
		...device,
		failure: { errorCode: "QR_UNAVAILABLE", retryable: true, issueRequestId, at: new Date(now).toISOString() },
	};
}
