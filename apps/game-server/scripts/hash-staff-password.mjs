// Prints the STAFF_PASSWORD_HASH value for a Staff password (src/auth/staff-password.ts).
//
//   npm run staff:hash-password -- --stdin < password-file
//   npx wrangler secret put STAFF_PASSWORD_HASH --config ../../wrangler.jsonc   # paste the printed value
//
// The password itself is never stored; share it with Staff offline.
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

if (process.argv.length !== 3 || process.argv[2] !== "--stdin") {
	console.error("Usage: npm run staff:hash-password -- --stdin < password-file");
	process.exit(1);
}
const password = readFileSync(0, "utf8").replace(/\r?\n$/, "");
if (!password) {
	console.error("Password must not be empty");
	process.exit(1);
}
const iterations = 100_000;
const salt = randomBytes(16);
const hash = pbkdf2Sync(password, salt, iterations, 32, "sha256");
console.log(`pbkdf2-sha256$${iterations}$${salt.toString("base64url")}$${hash.toString("base64url")}`);
