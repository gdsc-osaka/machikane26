// Local development only: prepares a session in the local D1 and issues QR join codes.
//
//   npm run dev:join-codes                       # session "local-session", teams A-D
//   npm run dev:join-codes -- --session s2 --teams A,B --web-origin http://192.168.0.10:3000
//
// It always runs against Wrangler's local D1 (--local). There is no option for the remote
// database: production join codes are issued from Staff Web.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DATABASE = "game-server-db";
const JOIN_CODE_LIFETIME_MS = 25 * 60 * 1000;
// Mock answers shared with the Web mock (apps/web/src/features/participant/mock/puzzle.ts).
// The production RA/DEC are not decided yet (open-decisions 2.5); never register these in production.
const DEV_ANSWERS = { observationYaw: 210, wavelength: 590, sensitivity: "High", ra: 12, dec: 35 };
const AFTER_STORY_AVAILABLE_UNTIL = "2027-01-01T00:00:00+09:00";

function option(name, fallback) {
	const index = process.argv.indexOf(`--${name}`);
	return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const sessionId = option("session", "local-session");
const teams = option("teams", "A,B,C,D").split(",").map((team) => team.trim().toUpperCase());
const webOrigin = option("web-origin", "http://localhost:3000").replace(/\/$/, "");
const config = option("config", "wrangler.jsonc");
const persistTo = option("persist-to", undefined);

if (!/^[A-Za-z0-9_-]{1,64}$/.test(sessionId)) throw new Error("--session must match ^[A-Za-z0-9_-]{1,64}$");
if (teams.length === 0 || teams.some((team) => !["A", "B", "C", "D"].includes(team))) throw new Error("--teams must be A-D");

const cwd = fileURLToPath(new URL("..", import.meta.url));
const local = ["--local", "--config", config, ...(persistTo ? ["--persist-to", persistTo] : [])];
const wranglerBin = join(dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin", "wrangler.js");
function wrangler(args) {
	execFileSync(process.execPath, [wranglerBin, ...args], { cwd, stdio: ["ignore", "ignore", "inherit"] });
}

const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;
const now = new Date();
const issuedAt = now.toISOString();
const expiresAt = new Date(now.getTime() + JOIN_CODE_LIFETIME_MS).toISOString();
const codes = teams.map((teamId) => ({ teamId, code: randomBytes(18).toString("base64url") }));

const sql = [
	`INSERT OR IGNORE INTO game_sessions (session_id, scheduled_starts_at, scheduled_ends_at, after_story_available_until, created_at, updated_at)
	VALUES (${quote(sessionId)}, NULL, NULL, ${quote(AFTER_STORY_AVAILABLE_UNTIL)}, ${quote(issuedAt)}, ${quote(issuedAt)});`,
	...["A", "B", "C", "D"].flatMap((teamId) => [
		`INSERT OR IGNORE INTO session_teams (session_id, team_id, created_at) VALUES (${quote(sessionId)}, ${quote(teamId)}, ${quote(issuedAt)});`,
		`INSERT OR IGNORE INTO team_puzzle_configs (session_id, team_id, correct_observation_yaw, correct_wavelength, correct_sensitivity, correct_ra, correct_dec)
		VALUES (${quote(sessionId)}, ${quote(teamId)}, ${DEV_ANSWERS.observationYaw}, ${DEV_ANSWERS.wavelength}, ${quote(DEV_ANSWERS.sensitivity)}, ${DEV_ANSWERS.ra}, ${DEV_ANSWERS.dec});`,
		// Sessions registered before migration 0002 have no small-puzzle answer yet.
		`UPDATE team_puzzle_configs SET correct_observation_yaw = ${DEV_ANSWERS.observationYaw}
		WHERE session_id = ${quote(sessionId)} AND team_id = ${quote(teamId)} AND correct_observation_yaw IS NULL;`,
		// Participant Web sends pointId "<team>-1" until the Observation choices are decided (open-decisions 2.1).
		`INSERT OR IGNORE INTO observation_point_configs (point_id, material_color, correct_filter, pattern)
		VALUES (${quote(`${teamId}-1`)}, 'DEV', 'DEV', 'DEV');`,
	]),
	...codes.flatMap(({ teamId, code }) => [
		// Re-issuing revokes the team's unused codes first (database-design 4.7).
		`UPDATE participant_join_codes SET revoked_at = ${quote(issuedAt)}
		WHERE session_id = ${quote(sessionId)} AND team_id = ${quote(teamId)} AND redeemed_at IS NULL AND revoked_at IS NULL;`,
		`INSERT INTO participant_join_codes (join_code_hash, session_id, team_id, issued_at, expires_at, redeemed_at, revoked_at)
		VALUES (${quote(createHash("sha256").update(code).digest("hex"))}, ${quote(sessionId)}, ${quote(teamId)}, ${quote(issuedAt)}, ${quote(expiresAt)}, NULL, NULL);`,
	]),
].join("\n");

const directory = mkdtempSync(join(tmpdir(), "machikane26-join-"));
try {
	const file = join(directory, "issue.sql");
	writeFileSync(file, sql);
	wrangler(["d1", "migrations", "apply", DATABASE, ...local]);
	wrangler(["d1", "execute", DATABASE, ...local, "--file", file]);
} finally {
	rmSync(directory, { recursive: true, force: true });
}

console.log(`\nsession: ${sessionId}（参加コードの有効期限: ${new Date(expiresAt).toLocaleTimeString()}）`);
for (const { teamId, code } of codes) console.log(`  チーム${teamId}: ${webOrigin}/join?code=${code}`);
