import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import type { Manifest } from "../types";

/**
 * Cliente da TV: sem sessão de usuário. Fala só com as funções player_* e
 * com canais públicos de broadcast do Realtime.
 */
export const playerClient = createClient(env.supabaseUrl || "http://localhost:54321", env.supabaseAnonKey || "missing", {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "gymscreen-player" },
  realtime: { params: { eventsPerSecond: 2 } },
});

export class UnpairedError extends Error {
  constructor() {
    super("unpaired");
  }
}

type Rpc<T> = { ok: true } & T;
type RpcFail = { ok: false; error: string };

async function call<T>(fn: string, args: Record<string, unknown>): Promise<Rpc<T>> {
  const { data, error } = await playerClient.rpc(fn, args);
  if (error) throw new Error(error.message || "rpc_failed");
  const res = data as Rpc<T> | RpcFail;
  if (!res || res.ok === false) {
    if ((res as RpcFail)?.error === "unpaired") throw new UnpairedError();
    throw new Error((res as RpcFail)?.error ?? "rpc_failed");
  }
  return res;
}

export type PairingResponse =
  | { status: "paired" }
  | { status: "pending"; code: string; expires_at: string };

export function requestPairing(secret: string, info: Record<string, unknown>) {
  return call<PairingResponse>("player_request_pairing", { p_device_secret: secret, p_device_info: info });
}

export type PairingStatus =
  | { status: "paired"; screen_id: string; gym_id: string }
  | { status: "pending"; code: string; expires_at: string }
  | { status: "expired" };

export function pairingStatus(secret: string) {
  return call<PairingStatus>("player_pairing_status", { p_device_secret: secret });
}

export interface HeartbeatResponse {
  screen_id: string;
  version: number;
  command: "reload" | "identify" | null;
  server_time: string;
}

export function heartbeat(secret: string, status: Record<string, unknown>) {
  return call<HeartbeatResponse>("player_heartbeat", { p_device_secret: secret, p_status: status });
}

export async function fetchManifest(secret: string): Promise<Manifest> {
  return (await call<Omit<Manifest, "ok">>("player_get_manifest", { p_device_secret: secret })) as Manifest;
}

export interface PlayEvent {
  id: string;
  content_id: string;
  playlist_id: string | null;
  started_at: string;
  duration_ms: number;
  completed: boolean;
}

export function logPlays(secret: string, events: PlayEvent[]) {
  return call<{ inserted: number }>("player_log_plays", { p_device_secret: secret, p_events: events });
}

/** Assina os avisos de mudança da academia e os comandos da TV. */
export function subscribeRealtime(
  gymId: string,
  screenId: string,
  handlers: { onContentChanged: () => void; onCommand: (command: string) => void },
): () => void {
  const channels: RealtimeChannel[] = [];
  const gymChannel = playerClient
    .channel(`gym:${gymId}`, { config: { private: false } })
    .on("broadcast", { event: "content_changed" }, () => handlers.onContentChanged())
    .subscribe();
  channels.push(gymChannel);

  const screenChannel = playerClient
    .channel(`screen:${screenId}`, { config: { private: false } })
    .on("broadcast", { event: "command" }, (msg) => {
      const command = (msg.payload as { command?: string } | undefined)?.command;
      if (command) handlers.onCommand(command);
    })
    .subscribe();
  channels.push(screenChannel);

  return () => {
    for (const ch of channels) void playerClient.removeChannel(ch);
  };
}
