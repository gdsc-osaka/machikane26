"use client";

import type { TeamId } from "@machikane26/ts-contracts";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { ParticipantGameClient } from "./client";
import { MockParticipantClient } from "./mock/mock-client";
import { initialParticipantState, type ParticipantGameState } from "./state";
import { WebSocketParticipantClient } from "./websocket-client";

/**
 * 接続先の Game Server（WebSocket の URL）。
 * 未設定なら開発用のモックで動く。本物の Server ができたら .env.local などに書く:
 *   NEXT_PUBLIC_GAME_SERVER_WS_URL=wss://example.com/ws
 */
const SERVER_URL = process.env.NEXT_PUBLIC_GAME_SERVER_WS_URL;

function createClient(teamId: TeamId): ParticipantGameClient {
  return SERVER_URL ? new WebSocketParticipantClient(SERVER_URL) : new MockParticipantClient(teamId);
}

const ClientContext = createContext<ParticipantGameClient | null>(null);

/**
 * チーム配下の画面で Game Server との接続を1本だけ保つ。
 * [team] の layout に置くので、画面を移動しても接続は切れない。
 */
export function ParticipantGameProvider({
  teamId,
  children,
}: {
  teamId: TeamId;
  children: ReactNode;
}) {
  const [client] = useState(() => createClient(teamId));

  useEffect(() => {
    client.start();
    return () => client.stop();
  }, [client]);

  return <ClientContext.Provider value={client}>{children}</ClientContext.Provider>;
}

export function useParticipantClient(): ParticipantGameClient {
  const client = useContext(ClientContext);
  if (!client) {
    throw new Error("ParticipantGameProvider の外で useParticipantClient が呼ばれました");
  }
  return client;
}

/** Server と同期した参加者の状態。STATE_SYNC を受け取るまでは snapshot が null */
export function useParticipantState(): ParticipantGameState {
  const client = useParticipantClient();
  const subscribe = useCallback((listener: () => void) => client.subscribe(listener), [client]);
  const getState = useCallback(() => client.getState(), [client]);
  return useSyncExternalStore(subscribe, getState, () => initialParticipantState);
}
