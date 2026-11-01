import { randomToken, sha256Hex } from "../auth/tokens";
import { isId, isTeamId, type TeamId } from "../domain/ids";

// D1 access for AR devices (database-design 4.9 + migration 0003). D1 is the record of which
// session/team a device may connect to; the DeviceManager DO only tracks the switch progress.
// Only credential hashes are stored.

export interface ArDevice {
	readonly clientId: string;
	readonly teamSlot: TeamId | null;
	readonly assignment: { readonly sessionId: string; readonly teamId: TeamId } | null;
	readonly assignmentVersion: number;
	readonly switchId: string | null;
	readonly revoked: boolean;
}

interface DeviceRow {
	client_id: string;
	team_slot: string | null;
	assigned_session_id: string | null;
	assigned_team_id: string | null;
	assignment_version: number;
	assignment_switch_id: string | null;
	revoked_at: string | null;
	credential_hash: string;
}

const COLUMNS = `client_id, team_slot, assigned_session_id, assigned_team_id, assignment_version,
	assignment_switch_id, revoked_at, credential_hash`;

/** Public, locally generated IDs are identifiers, not authentication secrets. */
export function isAnonymousArId(clientId: string): boolean {
	return /^anon_[a-f0-9-]{32,36}$/i.test(clientId);
}

export function arCredentialHash(clientId: string, credential: string): Promise<string> {
	return sha256Hex(isAnonymousArId(clientId) && credential === "" ? `public-ar:${clientId}` : credential);
}

function toDevice(row: DeviceRow): ArDevice | null {
	if (!isId(row.client_id)) return null;
	const teamSlot = isTeamId(row.team_slot) ? row.team_slot : null;
	const assignment = isId(row.assigned_session_id) && isTeamId(row.assigned_team_id)
		? { sessionId: row.assigned_session_id, teamId: row.assigned_team_id } : null;
	return {
		clientId: row.client_id, teamSlot, assignment, assignmentVersion: Number(row.assignment_version),
		switchId: row.assignment_switch_id, revoked: row.revoked_at !== null,
	};
}

export async function findArDevice(db: D1Database, clientId: string): Promise<ArDevice | null> {
	const row = await db.prepare(`SELECT ${COLUMNS} FROM managed_devices WHERE client_id = ? AND role = 'AR'`)
		.bind(clientId).first<DeviceRow>();
	return row === null ? null : toDevice(row);
}

/** Recheck a management socket after credential rotation or revocation. */
export async function isArCredentialCurrent(db: D1Database, clientId: string, credentialHash: string): Promise<boolean> {
	const row = await db.prepare("SELECT credential_hash, revoked_at FROM managed_devices WHERE client_id = ? AND role = 'AR'")
		.bind(clientId).first<Pick<DeviceRow, "credential_hash" | "revoked_at">>();
	return row !== null && row.revoked_at === null && row.credential_hash === credentialHash;
}

/** Recheck a registered game socket after credential rotation, revocation or reassignment. */
export async function isArConnectionCurrent(
	db: D1Database, clientId: string, credentialHash: string, sessionId: string, teamId: TeamId,
	assignmentVersion: number, switchId: string,
): Promise<boolean> {
	const row = await db.prepare(`SELECT ${COLUMNS} FROM managed_devices WHERE client_id = ? AND role = 'AR'`)
		.bind(clientId).first<DeviceRow>();
	return row !== null && row.revoked_at === null && row.credential_hash === credentialHash
		&& row.assigned_session_id === sessionId && row.assigned_team_id === teamId
		&& row.assignment_version === assignmentVersion && row.assignment_switch_id === switchId;
}

/** Registered AR devices that are not revoked, ordered by team slot. */
export async function listActiveArDevices(db: D1Database): Promise<ArDevice[]> {
	const { results } = await db.prepare(
		`SELECT ${COLUMNS} FROM managed_devices WHERE role = 'AR' AND revoked_at IS NULL ORDER BY team_slot, client_id`,
	).all<DeviceRow>();
	return results.flatMap((row) => toDevice(row) ?? []);
}

export type DeviceAuthentication =
	| { readonly ok: true; readonly device: ArDevice }
	| { readonly ok: false; readonly reason: "NOT_REGISTERED" | "UNAUTHENTICATED" | "REVOKED" };

/** Checks a registered AR device's own credential (never the shared test token). */
export async function authenticateArDevice(db: D1Database, clientId: string, credential: string): Promise<DeviceAuthentication> {
	const row = await db.prepare(`SELECT ${COLUMNS} FROM managed_devices WHERE client_id = ? AND role = 'AR'`)
		.bind(clientId).first<DeviceRow>();
	if (row === null) return { ok: false, reason: "NOT_REGISTERED" };
	const device = toDevice(row);
	if (device === null || row.credential_hash !== await arCredentialHash(clientId, credential)) return { ok: false, reason: "UNAUTHENTICATED" };
	if (device.revoked) return { ok: false, reason: "REVOKED" };
	return { ok: true, device };
}

/** Commit the slot replacement and its new assignment in one D1 transaction. */
export async function claimAnonymousArDevice(db: D1Database, input: {
	clientId: string; teamId: TeamId; sessionId: string | null; switchId: string | null;
	assignmentVersion: number; victimId: string | null; victimVersion: number | null;
	oldSlots: readonly { sessionId: string; teamId: TeamId }[];
}): Promise<boolean> {
	if (!isAnonymousArId(input.clientId)) return false;
	const at = new Date().toISOString();
	const hash = await arCredentialHash(input.clientId, "");
	// Guard the eviction too, so an ID already registered with a real credential is never overwritten.
	const guard = `(NOT EXISTS (SELECT 1 FROM managed_devices WHERE client_id = ?) OR EXISTS
		(SELECT 1 FROM managed_devices WHERE client_id = ? AND role = 'AR' AND credential_hash = ?))`;
	const mutations = [
		db.prepare(`UPDATE managed_devices SET revoked_at = ? WHERE role = 'AR' AND client_id = ?
			AND team_slot = ? AND assignment_version = ? AND revoked_at IS NULL AND ${guard}`)
			.bind(at, input.victimId, input.teamId, input.victimVersion, input.clientId, input.clientId, hash),
		db.prepare(`INSERT INTO managed_devices (client_id, role, credential_hash, assigned_session_id, assigned_team_id, issued_at, revoked_at, team_slot, assignment_version, assignment_switch_id)
			SELECT ?, 'AR', ?, ?, ?, ?, NULL, ?, ?, ? WHERE
			((? IS NOT NULL AND changes() = 1) OR (? IS NULL AND NOT EXISTS
				(SELECT 1 FROM managed_devices WHERE role = 'AR' AND team_slot = ? AND revoked_at IS NULL AND client_id != ?)))
			ON CONFLICT(client_id) DO UPDATE SET
			team_slot = excluded.team_slot, assigned_session_id = excluded.assigned_session_id,
			assigned_team_id = excluded.assigned_team_id, assignment_version = excluded.assignment_version,
			assignment_switch_id = excluded.assignment_switch_id, revoked_at = NULL
			WHERE managed_devices.role = 'AR' AND managed_devices.credential_hash = excluded.credential_hash`)
			.bind(input.clientId, hash, input.sessionId, input.sessionId === null ? null : input.teamId,
				at, input.teamId, input.assignmentVersion, input.switchId, input.victimId, input.victimId, input.teamId, input.clientId),
	];
	for (const old of input.oldSlots) mutations.push(db.prepare(`UPDATE participant_join_codes SET revoked_at = ?
		WHERE session_id = ? AND team_id = ? AND redeemed_at IS NULL AND revoked_at IS NULL AND EXISTS
		(SELECT 1 FROM managed_devices WHERE client_id = ? AND credential_hash = ? AND team_slot = ?
		 AND assignment_version = ? AND revoked_at IS NULL)`)
		.bind(at, old.sessionId, old.teamId, input.clientId, hash, input.teamId, input.assignmentVersion));
	const result = await db.batch(mutations);
	return result[1].meta.changes === 1;
}

/**
 * Registers an AR device for a fixed team slot, or re-issues its credential. Another active
 * device on the same slot is revoked in the same batch (a device exchange). The current
 * assignment and version are kept so the version never goes back. The raw credential is
 * returned once for the device and never stored.
 */
export async function registerArDevice(
	db: D1Database,
	clientId: string,
	teamSlot: TeamId,
	now = Date.now(),
): Promise<{ readonly credential: string; readonly revokedClientIds: readonly string[] }> {
	const at = new Date(now).toISOString();
	const credential = randomToken();
	const { results } = await db.prepare(
		"SELECT client_id FROM managed_devices WHERE role = 'AR' AND team_slot = ? AND revoked_at IS NULL AND client_id != ?",
	).bind(teamSlot, clientId).all<{ client_id: string }>();
	await db.batch([
		db.prepare("UPDATE managed_devices SET revoked_at = ? WHERE role = 'AR' AND team_slot = ? AND revoked_at IS NULL AND client_id != ?")
			.bind(at, teamSlot, clientId),
		db.prepare(
			`INSERT INTO managed_devices (client_id, role, credential_hash, assigned_session_id, assigned_team_id, issued_at, revoked_at, team_slot)
			VALUES (?, 'AR', ?, NULL, NULL, ?, NULL, ?)
			ON CONFLICT (client_id) DO UPDATE SET
				credential_hash = excluded.credential_hash, issued_at = excluded.issued_at, revoked_at = NULL,
				team_slot = excluded.team_slot,
				-- A new slot means the old assignment is for another team; drop it.
				assigned_session_id = CASE WHEN managed_devices.team_slot = excluded.team_slot THEN managed_devices.assigned_session_id END,
				assigned_team_id = CASE WHEN managed_devices.team_slot = excluded.team_slot THEN managed_devices.assigned_team_id END
			WHERE managed_devices.role = 'AR'`,
		).bind(clientId, await sha256Hex(credential), at, teamSlot),
	]);
	return { credential, revokedClientIds: results.map((row) => row.client_id) };
}

export async function revokeArDevice(db: D1Database, clientId: string, now = Date.now()): Promise<boolean> {
	const result = await db.prepare("UPDATE managed_devices SET revoked_at = ? WHERE client_id = ? AND role = 'AR' AND revoked_at IS NULL")
		.bind(new Date(now).toISOString(), clientId).run();
	return result.meta.changes === 1;
}

export interface PlannedAssignment {
	readonly clientId: string;
	readonly teamId: TeamId;
	readonly previousVersion: number;
	readonly assignmentVersion: number;
}

/**
 * Writes the switch's assignments in one batch. A row already carrying this switchId is left as is,
 * so resuming an interrupted switch does not bump the version again; a row whose version moved
 * since planning is not overwritten. Returns the clientIds whose row now holds this switch.
 */
export async function applyAssignments(
	db: D1Database,
	switchId: string,
	sessionId: string,
	assignments: readonly PlannedAssignment[],
): Promise<string[]> {
	await db.batch(assignments.map((assignment) => db.prepare(
		`UPDATE managed_devices SET assigned_session_id = ?, assigned_team_id = ?, assignment_version = ?, assignment_switch_id = ?
		WHERE client_id = ? AND role = 'AR' AND revoked_at IS NULL AND assignment_version = ?
			AND (assignment_switch_id IS NULL OR assignment_switch_id != ?)`,
	).bind(sessionId, assignment.teamId, assignment.assignmentVersion, switchId, assignment.clientId, assignment.previousVersion, switchId)));
	const { results } = await db.prepare(
		`SELECT client_id FROM managed_devices WHERE role = 'AR' AND assignment_switch_id = ? AND assigned_session_id = ?`,
	).bind(switchId, sessionId).all<{ client_id: string }>();
	return results.map((row) => row.client_id);
}
