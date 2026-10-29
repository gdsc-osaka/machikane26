// The shared Staff credential is checked against a PBKDF2 hash kept in the Cloudflare Secret
// STAFF_PASSWORD_HASH, never in D1 (database-design 4.10). Create the value with
// `npm run staff:hash-password` (scripts/hash-staff-password.mjs uses the same format).
//
//   pbkdf2-sha256$<iterations>$<salt base64url>$<hash base64url>

const PREFIX = "pbkdf2-sha256";
/** Workers' WebCrypto accepts at most 100,000 PBKDF2 iterations. */
const MAX_ITERATIONS = 100_000;
const MAX_PASSWORD_LENGTH = 256;

function fromBase64Url(value: string): Uint8Array | null {
	if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
	const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4));
	return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function derive(password: string, salt: Uint8Array, iterations: number, bytes: number): Promise<Uint8Array> {
	const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
	const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, bytes * 8);
	return new Uint8Array(bits);
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
	let difference = left.length ^ right.length;
	for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
		difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
	}
	return difference === 0;
}

/** false for a wrong password and for a malformed or missing hash (fail closed). */
export async function verifyStaffPassword(password: string, encodedHash: string | undefined): Promise<boolean> {
	if (encodedHash === undefined || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) return false;
	const [prefix, iterationText, saltText, hashText, ...rest] = encodedHash.split("$");
	const iterations = Number(iterationText);
	if (prefix !== PREFIX || rest.length > 0 || !Number.isInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) return false;
	const salt = fromBase64Url(saltText ?? "");
	const expected = fromBase64Url(hashText ?? "");
	if (salt === null || expected === null || salt.length < 16 || expected.length < 32) return false;
	return constantTimeEqual(await derive(password, salt, iterations, expected.length), expected);
}
