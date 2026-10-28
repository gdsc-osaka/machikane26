// Raw join codes and access tokens are never stored; D1 keeps only their SHA-256 hash.

export function randomToken(bytes = 32): string {
	const data = crypto.getRandomValues(new Uint8Array(bytes));
	let binary = "";
	for (const byte of data) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(value: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
