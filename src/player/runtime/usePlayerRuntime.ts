import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolvePlaylist, zonedMoment } from "@/domain/schedule";
import { env } from "@/lib/env";
import type { Brand, Manifest, PlayableBlock, PlayableItem } from "../types";
import { fetchManifest, heartbeat, subscribeRealtime, UnpairedError } from "./api";
import { resetDevice } from "./device";
import { serverNow, syncClock } from "./clock";
import { brandFromManifest, loadCachedManifest, manifestMediaUrls, playlistBlocks, saveManifest } from "./manifest";
import * as mediaCache from "./mediaCache";
import { flushPlays, recordPlay } from "./playLog";

const HEARTBEAT_MS = 30_000;
const SCHEDULE_TICK_MS = 15_000;
const FLUSH_MS = 60_000;
const startedAt = Date.now();

export interface RuntimeState {
  manifest: Manifest | null;
  brand: Brand | null;
  blocks: PlayableBlock[];
  activePlaylistId: string | null;
  online: boolean;
  identify: boolean;
  unpaired: boolean;
  onItemStart: (item: PlayableItem) => void;
  onItemEnd: (item: PlayableItem, playedMs: number, completed: boolean) => void;
}

/**
 * Orquestra a TV: manifesto (com cache), heartbeat, Realtime, programação
 * por horário, cache de mídia, registro de exibições e comandos remotos.
 */
export function usePlayerRuntime(secret: string): RuntimeState {
  const [manifest, setManifest] = useState<Manifest | null>(() => loadCachedManifest());
  const [online, setOnline] = useState(true);
  const [identify, setIdentify] = useState(false);
  const [unpaired, setUnpaired] = useState(false);
  const [tick, setTick] = useState(0);

  const manifestRef = useRef(manifest);
  manifestRef.current = manifest;
  const currentItem = useRef<PlayableItem | null>(null);
  const fetching = useRef(false);

  const handleUnpaired = useCallback(() => {
    resetDevice();
    setUnpaired(true);
  }, []);

  const refreshManifest = useCallback(async () => {
    if (fetching.current) return;
    fetching.current = true;
    try {
      const next = await fetchManifest(secret);
      saveManifest(next);
      setManifest(next);
      setOnline(true);
    } catch (error) {
      if (error instanceof UnpairedError) handleUnpaired();
      else setOnline(false);
    } finally {
      fetching.current = false;
    }
  }, [secret, handleUnpaired]);

  // Primeira carga
  useEffect(() => {
    void refreshManifest();
    void mediaCache.requestPersistentStorage();
  }, [refreshManifest]);

  // Heartbeat: status + versão + comandos. Também envia as exibições.
  useEffect(() => {
    let stopped = false;
    let timeout: number | undefined;

    const beat = async () => {
      const item = currentItem.current;
      const m = manifestRef.current;
      try {
        const sentAt = Date.now();
        const res = await heartbeat(secret, {
          app_version: env.appVersion,
          content_id: item?.contentId,
          content_title: item?.title,
          content_type: item?.type,
          playlist_id: item?.playlistId ?? undefined,
          playlist_name: m?.playlists.find((p) => p.id === item?.playlistId)?.name,
          resolution: `${window.screen.width}x${window.screen.height}@${window.devicePixelRatio}`,
          user_agent: navigator.userAgent,
          offline: false,
          cached_items: await mediaCache.cachedCount().catch(() => 0),
          uptime_seconds: Math.round((Date.now() - startedAt) / 1000),
          manifest_version: m?.version,
        });
        syncClock(res.server_time, sentAt, Date.now());
        setOnline(true);
        if (!m || res.version !== m.version) void refreshManifest();
        if (res.command === "reload") window.location.reload();
        if (res.command === "identify") setIdentify(true);
        void flushPlays(secret);
      } catch (error) {
        if (error instanceof UnpairedError) return handleUnpaired();
        setOnline(false);
      }
      if (!stopped) timeout = window.setTimeout(beat, HEARTBEAT_MS);
    };

    timeout = window.setTimeout(beat, 2_000);
    const flush = window.setInterval(() => void flushPlays(secret), FLUSH_MS);
    const goOnline = () => {
      window.clearTimeout(timeout);
      void beat();
    };
    window.addEventListener("online", goOnline);
    return () => {
      stopped = true;
      window.clearTimeout(timeout);
      window.clearInterval(flush);
      window.removeEventListener("online", goOnline);
    };
  }, [secret, refreshManifest, handleUnpaired]);

  // Realtime: aviso instantâneo de mudança e comandos.
  const gymId = manifest?.gym.id;
  const screenId = manifest?.screen.id;
  useEffect(() => {
    if (!gymId || !screenId) return;
    let debounce: number | undefined;
    const unsubscribe = subscribeRealtime(gymId, screenId, {
      onContentChanged: () => {
        window.clearTimeout(debounce);
        debounce = window.setTimeout(() => void refreshManifest(), 1500);
      },
      onCommand: (command) => {
        if (command === "reload") window.location.reload();
        if (command === "identify") setIdentify(true);
      },
    });
    return () => {
      window.clearTimeout(debounce);
      unsubscribe();
    };
  }, [gymId, screenId, refreshManifest]);

  // Identificação some sozinha
  useEffect(() => {
    if (!identify) return;
    const t = window.setTimeout(() => setIdentify(false), 15_000);
    return () => window.clearTimeout(t);
  }, [identify]);

  // Relógio da programação + recarga diária de madrugada (libera memória)
  useEffect(() => {
    const id = window.setInterval(() => {
      setTick((t) => t + 1);
      const m = manifestRef.current;
      const hours = (Date.now() - startedAt) / 3_600_000;
      if (m && hours > 20 && navigator.onLine) {
        const { minutes } = zonedMoment(serverNow(), m.gym.timezone);
        if (minutes >= 4 * 60 && minutes < 4 * 60 + 30) window.location.reload();
      }
    }, SCHEDULE_TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  // Baixa toda a mídia programada e limpa o que saiu
  useEffect(() => {
    if (!manifest) return;
    const urls = manifestMediaUrls(manifest);
    void mediaCache.prune(urls).then(() => mediaCache.prefetch(urls));
  }, [manifest]);

  // Qual playlist vale agora
  const activePlaylistId = useMemo(() => {
    if (!manifest || !manifest.screen.is_active) return null;
    const at = zonedMoment(serverNow(), manifest.gym.timezone);
    return resolvePlaylist(manifest.schedules, manifest.screen.id, manifest.screen.default_playlist_id, at).playlistId;
    // tick força reavaliação periódica
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, tick]);

  // Blocos da playlist ativa (recalcula a validade dos conteúdos a cada tick)
  const blocks = useMemo(() => {
    if (!manifest || !activePlaylistId) return [];
    return playlistBlocks(manifest.playlists.find((p) => p.id === activePlaylistId), serverNow());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, activePlaylistId, tick]);

  // Mantém a mesma referência enquanto nada relevante mudar: o tick da
  // programação recalcula a lista a cada 15 s, mas o sequenciador só precisa
  // saber quando itens entram, saem ou o manifesto muda de versão.
  const signature = blocks.map((b) => `${b.key}[${b.choices.map((i) => `${i.contentId}:${i.durationSeconds}`).join(",")}]`).join("|");
  const version = manifest?.version;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stableBlocks = useMemo(() => blocks, [signature, version]);

  const brand = useMemo(() => (manifest ? brandFromManifest(manifest) : null), [manifest]);

  const onItemStart = useCallback((item: PlayableItem) => {
    currentItem.current = item;
  }, []);

  const onItemEnd = useCallback((item: PlayableItem, playedMs: number, completed: boolean) => {
    recordPlay({
      content_id: item.contentId,
      playlist_id: item.playlistId,
      started_at: new Date(Date.now() - playedMs).toISOString(),
      duration_ms: Math.round(playedMs),
      completed,
    });
  }, []);

  return {
    manifest,
    brand,
    blocks: stableBlocks,
    activePlaylistId,
    online,
    identify,
    unpaired,
    onItemStart,
    onItemEnd,
  };
}
