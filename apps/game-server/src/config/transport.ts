// Provisional operational values, not Cloudflare platform limits.
export const TRANSPORT_POLICY = {
	helloTimeoutMs: 10_000,
	maxMessageBytes: 64 * 1024,
	reconnectInitialMs: 1_000,
	reconnectMaxMs: 30_000,
} as const;

export function reconnectDelay(attempt: number, random = Math.random): number {
	const exponent = Number.isFinite(attempt) ? Math.max(0, Math.min(30, Math.floor(attempt))) : 0;
	const ceiling = Math.min(TRANSPORT_POLICY.reconnectMaxMs, TRANSPORT_POLICY.reconnectInitialMs * 2 ** exponent);
	return Math.max(TRANSPORT_POLICY.reconnectInitialMs, Math.floor(ceiling * (0.5 + 0.5 * random())));
}
