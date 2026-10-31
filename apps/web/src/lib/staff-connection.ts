/** Resolve the same Staff WebSocket endpoint for Cue and NOVA. */
export function staffWebSocketEndpoint(locationHref: string): string {
  const configured = process.env.NEXT_PUBLIC_GAME_SERVER_WS_URL
    ?? process.env.NEXT_PUBLIC_GAME_SERVER_URL
    ?? "/ws";
  const url = new URL(configured, locationHref);
  if (url.protocol === "http:") url.protocol = "ws:";
  if (url.protocol === "https:") url.protocol = "wss:";
  return url.toString();
}

export function staffSocketUrl(url: string, sessionId: string): string {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("role", "STAFF_WEB");
    parsed.searchParams.set("sessionId", sessionId);
    return parsed.toString();
  } catch {
    return url;
  }
}
