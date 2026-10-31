/** Build the shared participant recovery URL from the current staff route. */
export function participantRecoveryUrl(origin: string, pathname: string): string {
  const staffRoute = pathname.match(/^(.*)\/staff(?:\/.*)?\/?$/);
  const appBasePath = staffRoute?.[1] ?? "";
  return new URL(`${appBasePath}/setup`, origin).toString();
}
