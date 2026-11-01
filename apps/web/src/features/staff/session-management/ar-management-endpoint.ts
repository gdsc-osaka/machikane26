/** Turn the public game WebSocket endpoint into the iPad management endpoint. */
export function arManagementEndpoint(gameEndpoint: string): string | null {
  try {
    const url = new URL(gameEndpoint);
    if ((url.protocol !== "ws:" && url.protocol !== "wss:") || url.username || url.password) return null;
    url.pathname = "/ws/device-control";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}
