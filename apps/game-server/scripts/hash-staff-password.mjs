// Prints the STAFF_PASSWORD_HASH value for a Staff password (src/auth/staff-password.ts).
//
//   npm run staff:hash-password -- "<password>"
//   npx wrangler secret put STAFF_PASSWORD_HASH --config ../../wrangler.jsonc   # paste the printed value
//
// The password itself is never stored; share it with Staff offline.
import { pbkdf2Sync, randomBytes } from "node:crypto";

const password = process.argv[2];
if (!password) {
	console.error('Usage: npm run staff:hash-password -- "<password>"');
	process.exit(1);
}
const iterations = 100_000;
const salt = randomBytes(16);
const hash = pbkdf2Sync(password, salt, iterations, 32, "sha256");
console.log(`pbkdf2-sha256$${iterations}$${salt.toString("base64url")}$${hash.toString("base64url")}`);
