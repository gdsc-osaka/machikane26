import { isRecord } from "../auth/identity";
import type { ConnectionConfig } from "../config/connection";

// Shared by the Staff login and admin HTTP handlers. Responses are never cached.

export function json(body: unknown, status = 200, headers?: HeadersInit): Response {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** A browser always sends Origin on a POST fetch; this also blocks cross-site form posts. */
export function hasAllowedOrigin(request: Request, config: ConnectionConfig): boolean {
	return config.allowedWebOrigins.includes(request.headers.get("Origin") ?? "");
}

/** Reads a small JSON object body; null for a wrong Content-Type, an oversized body or invalid JSON. */
export async function readJsonObject(request: Request, maxBytes: number): Promise<Record<string, unknown> | null> {
	const contentType = request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
	if (contentType !== "application/json") return null;
	const declared = Number(request.headers.get("Content-Length"));
	if (Number.isFinite(declared) && declared > maxBytes) return null;
	try {
		const raw = await request.text();
		if (new TextEncoder().encode(raw).byteLength > maxBytes) return null;
		const body: unknown = JSON.parse(raw);
		return isRecord(body) ? body : null;
	} catch {
		return null;
	}
}
