import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type * as React from "react";
import { isContentLive } from "@/domain/playlist";
import { nextResumeOffset, pickChoiceIndex } from "@/domain/rotation";
import { serverNow } from "./runtime/clock";
import { memoryRotationStore, type RotationStore } from "./runtime/rotationStore";
import { Slide } from "./slides/Slide";
import type { Brand, PlayableBlock, PlayableItem } from "./types";

/**
 * Motor de reprodução.
 *
 * - Percorre os blocos do roteiro em loop, com transição suave (crossfade de
 *   700 ms). Em cada bloco toca um conteúdo por volta (rodízio), lembrando a
 *   vez de cada bloco no aparelho.
 * - Blocos com "continuar de onde parou" retomam vídeos no ponto em que a
 *   volta anterior parou.
 * - O próximo slide é montado por baixo, invisível; só aparece quando avisa
 *   que está pronto (imagem carregada, vídeo tocando). Assim nunca há tela
 *   preta entre itens.
 * - Item que não carrega em 12 s (YouTube: 20 s) ou dá erro é pulado.
 *   Se todos falharem, mostra a tela de espera e tenta de novo em 15 s.
 * - Vídeos e YouTube com "tocar até o fim" avançam no evento de fim, com
 *   um tempo máximo de segurança.
 * - YouTube é pulado quando a TV está sem internet.
 */

export interface SequencerHandle {
  skip: () => void;
}

interface SequencerProps {
  blocks: PlayableBlock[];
  brand: Brand;
  online: boolean;
  /** Muda quando a playlist ativa muda: troca imediatamente. */
  playlistKey?: string | null;
  preview?: boolean;
  resolveMedia?: (url: string) => Promise<string>;
  /** Vez de cada bloco e posição dos vídeos. Padrão: só em memória. */
  rotation?: RotationStore;
  onItemStart?: (item: PlayableItem) => void;
  onItemEnd?: (item: PlayableItem, playedMs: number, completed: boolean) => void;
  idle: React.ReactNode;
}

type Phase = "loading" | "shown" | "leaving";

interface Slot {
  id: number;
  item: PlayableItem;
  mediaUrl: string | null;
  backgroundUrl: string | null;
  phase: Phase;
  plannedMs: number;
}

const FADE_MS = 700;
const READY_TIMEOUT_MS = 12_000;
const YT_READY_TIMEOUT_MS = 20_000;
const ALL_FAILED_RETRY_MS = 15_000;

function plannedMsFor(item: PlayableItem): number {
  return Math.max(3, item.durationSeconds) * 1000;
}

function safetyMsFor(item: PlayableItem): number {
  const media = item.media?.durationSeconds;
  const base = media ? media * 1000 : Math.max(item.durationSeconds * 1000, 60 * 60 * 1000);
  return base + 15_000;
}

const identity = async (url: string) => url;

const isVideoLike = (item: PlayableItem) => item.type === "video" || item.type === "youtube";

function baseStart(item: PlayableItem): number {
  return item.type === "youtube" ? Number(item.data.start_seconds ?? 0) || 0 : 0;
}

export const Sequencer = forwardRef<SequencerHandle, SequencerProps>(function Sequencer(
  { blocks, brand, online, playlistKey, preview, resolveMedia = identity, rotation, onItemStart, onItemEnd, idle },
  ref,
) {
  const [slots, setSlots] = useState<Slot[]>([]);
  const [isIdle, setIsIdle] = useState(false);

  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const fallbackStore = useRef<RotationStore | null>(null);
  const storeRef = useRef<RotationStore>(rotation ?? (fallbackStore.current ??= memoryRotationStore()));
  storeRef.current = rotation ?? (fallbackStore.current ??= memoryRotationStore());
  const onlineRef = useRef(online);
  onlineRef.current = online;
  const callbacks = useRef({ onItemStart, onItemEnd, resolveMedia });
  callbacks.current = { onItemStart, onItemEnd, resolveMedia };

  const current = useRef<{
    slotId: number;
    item: PlayableItem;
    block: PlayableBlock;
    shownAt: number | null;
    mediaDuration: number | null;
  } | null>(null);
  const lastKey = useRef<string | null>(null);
  const slotSeq = useRef(0);
  const advanceSeq = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const readyTimer = useRef<number | undefined>(undefined);
  const failures = useRef(0);
  const mounted = useRef(true);

  const clearTimers = () => {
    window.clearTimeout(timer.current);
    window.clearTimeout(readyTimer.current);
  };

  const isPlayable = useCallback((item: PlayableItem) => {
    if (item.type === "youtube" && !onlineRef.current) return false;
    return isContentLive({
      type: item.type,
      duration_seconds: item.durationSeconds,
      play_full: item.playFull,
      starts_at: item.startsAt,
      ends_at: item.endsAt,
    }, serverNow());
  }, []);

  const playableCount = useCallback(
    () => blocksRef.current.reduce((sum, b) => sum + b.choices.filter(isPlayable).length, 0),
    [isPlayable],
  );

  /** Próximo bloco com algo para tocar e o conteúdo da vez nele. */
  const pickNext = useCallback((): { block: PlayableBlock; item: PlayableItem } | null => {
    const list = blocksRef.current;
    if (list.length === 0) return null;
    const store = storeRef.current;
    const from = lastKey.current ? list.findIndex((b) => b.key === lastKey.current) : -1;
    for (let step = 1; step <= list.length; step++) {
      const block = list[(from + step + list.length) % list.length];
      const index = pickChoiceIndex(block.choices, block.rotation, store.lastPlayed(block.key), (i) => isPlayable(block.choices[i]));
      if (index === null) continue;
      const choice = block.choices[index];
      store.markPlayed(block.key, choice.contentId);
      const resumes = block.resume && isVideoLike(choice) && !choice.playFull;
      const startSeconds = baseStart(choice) + (resumes ? store.offset(choice.contentId) : 0);
      return { block, item: { ...choice, startSeconds } };
    }
    return null;
  }, [isPlayable]);

  const endCurrent = (completed: boolean, reachedEnd = false) => {
    const c = current.current;
    if (c?.shownAt) {
      const playedMs = Date.now() - c.shownAt;
      callbacks.current.onItemEnd?.(c.item, playedMs, completed);
      if (c.block.resume && isVideoLike(c.item) && !c.item.playFull) {
        const store = storeRef.current;
        const duration = c.mediaDuration ?? c.item.media?.durationSeconds ?? null;
        store.setOffset(
          c.item.contentId,
          nextResumeOffset(store.offset(c.item.contentId), playedMs / 1000, reachedEnd, duration, baseStart(c.item)),
        );
      }
    }
    if (c) c.shownAt = null;
  };

  const advance = useCallback(
    async (reason: "start" | "timer" | "ended" | "error" | "skip" | "switch" | "retry") => {
      clearTimers();
      endCurrent(reason === "timer" || reason === "ended", reason === "ended");
      const seq = ++advanceSeq.current;

      const picked = pickNext();
      if (!picked) {
        current.current = null;
        lastKey.current = null;
        setIsIdle(true);
        setSlots((prev) => prev.map((s) => ({ ...s, phase: "leaving" })));
        window.setTimeout(() => mounted.current && setSlots((prev) => prev.filter((s) => s.phase !== "leaving")), FADE_MS + 100);
        return;
      }

      const next = picked.item;
      lastKey.current = picked.block.key;
      const resolveUrl = async (url: string | null | undefined) => {
        if (!url) return null;
        try {
          return await callbacks.current.resolveMedia(url);
        } catch {
          return url;
        }
      };
      const [mediaUrl, backgroundUrl] = await Promise.all([resolveUrl(next.media?.url), resolveUrl(next.backgroundUrl)]);
      if (!mounted.current || seq !== advanceSeq.current) return;

      const id = ++slotSeq.current;
      current.current = { slotId: id, item: next, block: picked.block, shownAt: null, mediaDuration: null };
      setSlots((prev) => [
        // descarta slots que nunca chegaram a aparecer
        ...prev.filter((s) => s.phase !== "loading"),
        { id, item: next, mediaUrl, backgroundUrl, phase: "loading", plannedMs: plannedMsFor(next) },
      ]);
      readyTimer.current = window.setTimeout(
        () => handleError(id, "ready_timeout"),
        next.type === "youtube" ? YT_READY_TIMEOUT_MS : READY_TIMEOUT_MS,
      );
    },
    // handleError é estável (definido abaixo com useCallback e refs)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pickNext],
  );

  const handleReady = useCallback(
    (id: number) => {
      const c = current.current;
      if (!c || c.slotId !== id || c.shownAt) return;
      window.clearTimeout(readyTimer.current);
      failures.current = 0;
      c.shownAt = Date.now();
      setIsIdle(false);
      setSlots((prev) => prev.map((s) => (s.id === id ? { ...s, phase: "shown" } : { ...s, phase: "leaving" })));
      window.setTimeout(() => {
        if (mounted.current) setSlots((prev) => prev.filter((s) => s.phase !== "leaving"));
      }, FADE_MS + 100);
      callbacks.current.onItemStart?.(c.item);

      const playsToEnd = c.item.playFull && (c.item.type === "video" || c.item.type === "youtube");
      timer.current = window.setTimeout(() => void advance("timer"), playsToEnd ? safetyMsFor(c.item) : plannedMsFor(c.item));
    },
    [advance],
  );

  const handleEnded = useCallback(
    (id: number) => {
      const c = current.current;
      if (c?.slotId === id && (c.item.playFull || c.block.resume)) void advance("ended");
    },
    [advance],
  );

  const handleMeta = useCallback((id: number, meta: { durationSeconds: number }) => {
    const c = current.current;
    if (c?.slotId === id && Number.isFinite(meta.durationSeconds) && meta.durationSeconds > 0) c.mediaDuration = meta.durationSeconds;
  }, []);

  const handleError = useCallback(
    (id: number, reason: string) => {
      const c = current.current;
      if (!c || c.slotId !== id) return;
      if (import.meta.env.DEV) console.warn(`[gymscreen] item "${c.item.title}" falhou: ${reason}`);
      clearTimers();
      failures.current += 1;
      const playable = playableCount();
      if (c.shownAt) {
        // Falhou depois de aparecer (ex.: vídeo corrompido no meio).
        void advance("error");
        return;
      }
      setSlots((prev) => prev.filter((s) => s.id !== id));
      current.current = null;
      if (failures.current >= Math.max(playable, 1)) {
        setIsIdle(true);
        setSlots((prev) => prev.map((s) => ({ ...s, phase: "leaving" })));
        timer.current = window.setTimeout(() => {
          failures.current = 0;
          void advance("retry");
        }, ALL_FAILED_RETRY_MS);
      } else {
        timer.current = window.setTimeout(() => void advance("error"), 400);
      }
    },
    [advance, playableCount],
  );

  useImperativeHandle(ref, () => ({ skip: () => void advance("skip") }), [advance]);

  // Início e desmontagem
  useEffect(() => {
    mounted.current = true;
    void advance("start");
    return () => {
      mounted.current = false;
      clearTimers();
      endCurrent(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Playlist ativa mudou (programação por horário ou atualização remota): troca já.
  const firstKey = useRef(true);
  useEffect(() => {
    if (firstKey.current) {
      firstKey.current = false;
      return;
    }
    lastKey.current = null;
    void advance("switch");
  }, [playlistKey, advance]);

  // Lista mudou e estávamos parados (vazia ou tudo falhando): tenta de novo.
  // Se o conteúdo atual saiu do bloco (ou o bloco saiu), troca imediatamente.
  useEffect(() => {
    const c = current.current;
    if (!c && blocks.length > 0 && failures.current === 0) {
      void advance("retry");
    } else if (c && !blocks.some((b) => b.key === c.block.key && b.choices.some((i) => i.contentId === c.item.contentId))) {
      void advance("switch");
    }
  }, [blocks, advance]);

  const shownAny = slots.some((s) => s.phase !== "loading");

  return (
    <div className="absolute inset-0 overflow-hidden bg-black">
      {isIdle && !shownAny && <div className="absolute inset-0">{idle}</div>}
      {slots.map((slot) => (
        <div
          key={slot.id}
          className="absolute inset-0"
          style={{
            opacity: slot.phase === "loading" ? 0 : 1,
            transition: `opacity ${FADE_MS}ms ease`,
            zIndex: slot.phase === "leaving" ? 1 : 2,
          }}
          aria-hidden={slot.phase !== "shown"}
        >
          <Slide
            item={slot.item}
            brand={brand}
            mediaUrl={slot.mediaUrl}
            backgroundUrl={slot.backgroundUrl}
            plannedMs={slot.plannedMs}
            preview={preview}
            onReady={() => handleReady(slot.id)}
            onEnded={() => handleEnded(slot.id)}
            onMeta={(meta) => handleMeta(slot.id, meta)}
            onError={(reason) => handleError(slot.id, reason)}
          />
        </div>
      ))}
    </div>
  );
});
