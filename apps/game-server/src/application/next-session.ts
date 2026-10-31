import type { NextSessionPreparation } from "../../../../packages/staff-contracts/src/session-management";
import type { RuntimeEnv } from "../env";
import { prepareGameSession } from "./session-preparation";

const NEXT_KEY = "next_preparation_request_id";
const recordKey = (id: string) => `next_preparation:${id}`;
const aliasKey = (id: string) => `next_preparation_alias:${id}`;

export async function readNextSession(storage: Pick<DurableObjectStorage, "get">): Promise<NextSessionPreparation | null> {
	const id = await storage.get<string>(NEXT_KEY);
	return id === undefined ? null : (await storage.get<NextSessionPreparation>(recordKey(id))) ?? null;
}

/** Called under DeviceManager's operation lock, shared by preparation and switching. */
export async function prepareNextSession(storage: DurableObjectStorage, env: RuntimeEnv, requestId: string) {
	const savedId = await storage.get<string>(aliasKey(requestId));
	let next = savedId === undefined ? await readNextSession(storage) : await storage.get<NextSessionPreparation>(recordKey(savedId));
	if (!next) {
		next = { requestId, sessionId: null, status: "CREATING", createdAt: new Date().toISOString(), preparedAt: null } satisfies NextSessionPreparation;
		await storage.put({ [NEXT_KEY]: requestId, [recordKey(requestId)]: next, [aliasKey(requestId)]: requestId });
	} else if (savedId === undefined) {
		await storage.put(aliasKey(requestId), next.requestId);
	}
	if (next.status === "PREPARED") return { ok: true as const, preparation: next };
	const result = await prepareGameSession(env, next.requestId);
	if (!result.ok) return result;
	const prepared: NextSessionPreparation = { ...next, sessionId: result.sessionId, status: "PREPARED", preparedAt: new Date().toISOString() };
	await storage.put(recordKey(next.requestId), prepared);
	return { ok: true as const, preparation: prepared };
}

/** Use inside the same transaction that persists the switch; historical requests remain replayable. */
export async function consumeNextSession(storage: DurableObjectTransaction, targetSessionId: string): Promise<void> {
	if ((await readNextSession(storage))?.sessionId === targetSessionId) await storage.delete(NEXT_KEY);
}

export type PrepareNextSessionResult = Awaited<ReturnType<typeof prepareNextSession>>;
