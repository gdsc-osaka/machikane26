import {
  NOVA_CHANNEL_NAME,
  NOVA_LOCAL_PROTOCOL_VERSION,
  type NovaAutoHoldReason,
  type NovaCommandEnvelope,
  type NovaCommandResult,
  type NovaPlayerRuntimeSummary,
  type NovaSnapshot,
} from "./model.ts";

export const NOVA_PLAYER_LOCK_NAME = "machikane-nova-player";
export const NOVA_CONTROLLER_LOCK_NAME = "machikane-nova-controller";
export const HEARTBEAT_INTERVAL_MS = 1000;
export const PEER_DISCONNECT_TIMEOUT_MS = 5000;

export type NovaWindowRole = "PLAYER" | "CONTROLLER";

export type NovaOutgoingChannelMessage =
  | { type: "HELLO"; role: NovaWindowRole }
  | { type: "ATTACH"; role: "CONTROLLER" }
  | {
      type: "SERVER_SNAPSHOT";
      role: "CONTROLLER";
      snapshot: NovaSnapshot;
      isInitialOrReconnectedSync: boolean;
    }
  | {
      type: "SERVER_HOLD_UPDATE";
      role: "CONTROLLER";
      reason: NovaAutoHoldReason;
      active: boolean;
    }
  | {
      type: "INTENT";
      role: "CONTROLLER";
      envelope: NovaCommandEnvelope;
    }
  | {
      type: "COMMAND_RESULT";
      role: "PLAYER";
      result: NovaCommandResult;
    }
  | {
      type: "PLAYER_STATE";
      role: "PLAYER";
      state: NovaPlayerRuntimeSummary;
    }
  | {
      type: "AUDIO_FALLBACK_START";
      role: "PLAYER";
      audioUrl: string;
      seekSec: number;
      durationSec: number;
    }
  | {
      type: "AUDIO_FALLBACK_STOP";
      role: "PLAYER";
    }
  | {
      type: "HEARTBEAT";
      role: NovaWindowRole;
    };

export type NovaChannelMessage =
  | {
      localProtocolVersion: typeof NOVA_LOCAL_PROTOCOL_VERSION;
      type: "HELLO";
      senderId: string;
      role: NovaWindowRole;
      sentAt: number;
    }
  | {
      localProtocolVersion: typeof NOVA_LOCAL_PROTOCOL_VERSION;
      type: "ATTACH";
      senderId: string;
      role: "CONTROLLER";
      sentAt: number;
    }
  | {
      localProtocolVersion: typeof NOVA_LOCAL_PROTOCOL_VERSION;
      type: "SERVER_SNAPSHOT";
      senderId: string;
      role: "CONTROLLER";
      snapshot: NovaSnapshot;
      isInitialOrReconnectedSync: boolean;
      sentAt: number;
    }
  | {
      localProtocolVersion: typeof NOVA_LOCAL_PROTOCOL_VERSION;
      type: "SERVER_HOLD_UPDATE";
      senderId: string;
      role: "CONTROLLER";
      reason: NovaAutoHoldReason;
      active: boolean;
      sentAt: number;
    }
  | {
      localProtocolVersion: typeof NOVA_LOCAL_PROTOCOL_VERSION;
      type: "INTENT";
      senderId: string;
      role: "CONTROLLER";
      envelope: NovaCommandEnvelope;
      sentAt: number;
    }
  | {
      localProtocolVersion: typeof NOVA_LOCAL_PROTOCOL_VERSION;
      type: "COMMAND_RESULT";
      senderId: string;
      role: "PLAYER";
      result: NovaCommandResult;
      sentAt: number;
    }
  | {
      localProtocolVersion: typeof NOVA_LOCAL_PROTOCOL_VERSION;
      type: "PLAYER_STATE";
      senderId: string;
      role: "PLAYER";
      state: NovaPlayerRuntimeSummary;
      sentAt: number;
    }
  | {
      localProtocolVersion: typeof NOVA_LOCAL_PROTOCOL_VERSION;
      type: "AUDIO_FALLBACK_START";
      senderId: string;
      role: "PLAYER";
      audioUrl: string;
      seekSec: number;
      durationSec: number;
      sentAt: number;
    }
  | {
      localProtocolVersion: typeof NOVA_LOCAL_PROTOCOL_VERSION;
      type: "AUDIO_FALLBACK_STOP";
      senderId: string;
      role: "PLAYER";
      sentAt: number;
    }
  | {
      localProtocolVersion: typeof NOVA_LOCAL_PROTOCOL_VERSION;
      type: "HEARTBEAT";
      senderId: string;
      role: NovaWindowRole;
      sentAt: number;
    };

/**
 * BroadcastChannel で受信したメッセージを検証する（Argon #6, T11）。
 * localProtocolVersion・type・必須構造が合わないメッセージは破棄する。
 */
export function validateNovaChannelMessage(
  raw: unknown
): { ok: true; message: NovaChannelMessage } | { ok: false; reason: string } {
  if (!raw || typeof raw !== "object") {
    return { ok: false, reason: "メッセージがオブジェクトではありません。" };
  }
  const msg = raw as Record<string, unknown>;
  if (msg.localProtocolVersion !== NOVA_LOCAL_PROTOCOL_VERSION) {
    return {
      ok: false,
      reason: `localProtocolVersion 不一致 (${String(msg.localProtocolVersion)})`,
    };
  }
  if (typeof msg.senderId !== "string" || msg.senderId.trim() === "") {
    return { ok: false, reason: "senderId が不正です。" };
  }
  if (msg.role !== "PLAYER" && msg.role !== "CONTROLLER") {
    return { ok: false, reason: "role が不正です。" };
  }
  if (typeof msg.sentAt !== "number" || !Number.isFinite(msg.sentAt)) {
    return { ok: false, reason: "sentAt が不正です。" };
  }

  switch (msg.type) {
    case "HELLO":
    case "HEARTBEAT":
      return { ok: true, message: msg as unknown as NovaChannelMessage };

    case "ATTACH":
      if (msg.role !== "CONTROLLER") {
        return { ok: false, reason: "ATTACH は CONTROLLER からのみ送信可能です。" };
      }
      return { ok: true, message: msg as unknown as NovaChannelMessage };

    case "SERVER_SNAPSHOT": {
      if (msg.role !== "CONTROLLER" || !msg.snapshot || typeof msg.snapshot !== "object") {
        return { ok: false, reason: "SERVER_SNAPSHOT の構造が不正です。" };
      }
      const snap = msg.snapshot as Record<string, unknown>;
      if (
        typeof snap.sessionId !== "string" ||
        typeof snap.connectionEpoch !== "string" ||
        typeof snap.stateVersion !== "number" ||
        !Array.isArray(snap.teams)
      ) {
        return { ok: false, reason: "snapshot の必須フィールドが欠落しています。" };
      }
      return { ok: true, message: msg as unknown as NovaChannelMessage };
    }

    case "SERVER_HOLD_UPDATE": {
      if (
        msg.role !== "CONTROLLER" ||
        typeof msg.reason !== "string" ||
        typeof msg.active !== "boolean"
      ) {
        return { ok: false, reason: "SERVER_HOLD_UPDATE の構造が不正です。" };
      }
      return { ok: true, message: msg as unknown as NovaChannelMessage };
    }

    case "INTENT": {
      if (msg.role !== "CONTROLLER" || !msg.envelope || typeof msg.envelope !== "object") {
        return { ok: false, reason: "INTENT の構造が不正です。" };
      }
      const env = msg.envelope as Record<string, unknown>;
      if (
        typeof env.commandId !== "string" ||
        typeof env.expectedRevision !== "number" ||
        !env.intent ||
        typeof (env.intent as Record<string, unknown>).kind !== "string"
      ) {
        return { ok: false, reason: "INTENT envelope が不正です。" };
      }
      return { ok: true, message: msg as unknown as NovaChannelMessage };
    }

    case "COMMAND_RESULT": {
      if (msg.role !== "PLAYER" || !msg.result || typeof msg.result !== "object") {
        return { ok: false, reason: "COMMAND_RESULT の構造が不正です。" };
      }
      return { ok: true, message: msg as unknown as NovaChannelMessage };
    }

    case "PLAYER_STATE": {
      if (msg.role !== "PLAYER" || !msg.state || typeof msg.state !== "object") {
        return { ok: false, reason: "PLAYER_STATE の構造が不正です。" };
      }
      return { ok: true, message: msg as unknown as NovaChannelMessage };
    }

    case "AUDIO_FALLBACK_START": {
      if (
        msg.role !== "PLAYER" ||
        typeof msg.audioUrl !== "string" ||
        typeof msg.seekSec !== "number"
      ) {
        return { ok: false, reason: "AUDIO_FALLBACK_START の構造が不正です。" };
      }
      return { ok: true, message: msg as unknown as NovaChannelMessage };
    }

    case "AUDIO_FALLBACK_STOP": {
      if (msg.role !== "PLAYER") {
        return { ok: false, reason: "AUDIO_FALLBACK_STOP の構造が不正です。" };
      }
      return { ok: true, message: msg as unknown as NovaChannelMessage };
    }

    default:
      return { ok: false, reason: `未知のメッセージ種別: ${String(msg.type)}` };
  }
}

export type RoleLockResult = {
  acquired: boolean;
  release: () => void;
};

const inProcessRoleHolders = new Map<NovaWindowRole, () => void>();

/**
 * Web Locks API (navigator.locks) を用いて単一の PLAYER / CONTROLLER 権限を取得する（T10, Argon #5）。
 * 同一タブ内の React StrictMode の unmount -> remount 再実行時は、前の hold を同期的に解放してから再取得する。
 * 別タブで既にロック保持中の場合は { ifAvailable: true } により lock=null が返り acquired=false となる。
 */
export async function acquireNovaRoleLock(
  role: NovaWindowRole
): Promise<RoleLockResult> {
  const prevRelease = inProcessRoleHolders.get(role);
  if (prevRelease) {
    prevRelease();
    inProcessRoleHolders.delete(role);
  }

  const lockName =
    role === "PLAYER" ? NOVA_PLAYER_LOCK_NAME : NOVA_CONTROLLER_LOCK_NAME;

  if (
    typeof navigator === "undefined" ||
    !navigator.locks ||
    typeof navigator.locks.request !== "function"
  ) {
    return {
      acquired: true,
      release: () => {},
    };
  }

  const tryRequestOnce = (): Promise<RoleLockResult> =>
    new Promise<RoleLockResult>((resolve) => {
      let releaseHold: (() => void) | null = null;
      let settled = false;

      const fallbackTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({
            acquired: true,
            release: () => {},
          });
        }
      }, 1000);

      navigator.locks
        .request(
          lockName,
          { ifAvailable: true },
          (lock) => {
            clearTimeout(fallbackTimer);
            if (!lock) {
              settled = true;
              resolve({
                acquired: false,
                release: () => {},
              });
              return Promise.resolve();
            }

            return new Promise<void>((holdResolve) => {
              releaseHold = () => {
                inProcessRoleHolders.delete(role);
                holdResolve();
              };
              inProcessRoleHolders.set(role, releaseHold);
              settled = true;
              resolve({
                acquired: true,
                release: () => {
                  if (releaseHold) {
                    const fn = releaseHold;
                    releaseHold = null;
                    fn();
                  }
                },
              });
            });
          }
        )
        .catch(() => {
          clearTimeout(fallbackTimer);
          if (!settled) {
            settled = true;
            resolve({
              acquired: true,
              release: () => {},
            });
          }
        });
    });

  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, 40));
    }
    const res = await tryRequestOnce();
    if (res.acquired) {
      return res;
    }
  }

  return {
    acquired: false,
    release: () => {},
  };
}

export function createNovaBroadcastEndpoint(params: {
  role: NovaWindowRole;
  senderId: string;
  onMessage: (message: NovaChannelMessage) => void;
  onPeerPresenceChange?: (peerConnected: boolean, peerSenderId: string | null) => void;
  channelFactory?: (name: string) => {
    postMessage: (data: unknown) => void;
    close: () => void;
    onmessage: ((ev: { data: unknown }) => void) | null;
  };
}) {
  const createChannel =
    params.channelFactory ??
    ((name: string) => {
      if (typeof BroadcastChannel !== "undefined") {
        return new BroadcastChannel(name);
      }
      return {
        postMessage: () => {},
        close: () => {},
        onmessage: null,
      };
    });

  const channel = createChannel(NOVA_CHANNEL_NAME);
  let lastPeerSeenAt: number | null = null;
  let lastPeerId: string | null = null;
  let peerConnected = false;

  const expectedPeerRole: NovaWindowRole =
    params.role === "PLAYER" ? "CONTROLLER" : "PLAYER";

  channel.onmessage = (ev: { data: unknown }) => {
    const validated = validateNovaChannelMessage(ev.data);
    if (!validated.ok) return;
    const msg = validated.message;
    if (msg.senderId === params.senderId) return;

    if (msg.role === expectedPeerRole) {
      lastPeerSeenAt = Date.now();
      lastPeerId = msg.senderId;
      if (!peerConnected) {
        peerConnected = true;
        params.onPeerPresenceChange?.(true, lastPeerId);
      }
    }

    params.onMessage(msg);
  };

  function send(payload: NovaOutgoingChannelMessage) {
    const full = {
      ...payload,
      localProtocolVersion: NOVA_LOCAL_PROTOCOL_VERSION,
      senderId: params.senderId,
      sentAt: Date.now(),
    } as NovaChannelMessage;
    try {
      channel.postMessage(full);
    } catch {
      // Ignore postMessage error if channel already closed
    }
  }

  const heartbeatTimer = setInterval(() => {
    send({
      type: "HEARTBEAT",
      role: params.role,
    });
    if (
      peerConnected &&
      lastPeerSeenAt !== null &&
      Date.now() - lastPeerSeenAt > PEER_DISCONNECT_TIMEOUT_MS
    ) {
      peerConnected = false;
      params.onPeerPresenceChange?.(false, lastPeerId);
    }
  }, HEARTBEAT_INTERVAL_MS);

  const api = {
    send,
    isPeerConnected: () => peerConnected,
    close() {
      clearInterval(heartbeatTimer);
      channel.close();
    },
  };

  // Announce initial HELLO on the next microtask so caller has assigned the returned endpoint ref
  queueMicrotask(() => {
    send({
      type: "HELLO",
      role: params.role,
    });
  });

  return api;
}
