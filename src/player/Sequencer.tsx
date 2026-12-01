import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type * as React from "react";
import { isContentLive } from "@/domain/playlist";
import { Slide } from "./slides/Slide";
import type { Brand, PlayableItem } from "./types";

/**
 * Motor de reprodução.
 *
 * - Toca os itens em loop, com transição suave (crossfade de 700 ms).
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
  items: PlayableItem[];
  brand: Brand;
  online: boolean;
  /** Muda quando a playlist ativa muda: troca imediatamente. */
  playlistKey?: string | null;
  preview?: boolean;
  resolveMedia?: (url: string) => Promise<string>;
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

export const Sequencer = forwardRef<SequencerHandle, SequencerProps>(function Sequencer(
  { items, brand, online, playlistKey, preview, resolveMedia = identity, onItemStart, onItemEnd, idle },
  ref,
) {
  const [slots, setSlots] = useState<Slot[]>([]);
  const [isIdle, setIsIdle] = useState(false);

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const onlineRef = useRef(online);
  onlineRef.current = online;
  const callbacks = useRef({ onItemStart, onItemEnd, resolveMedia });
  callbacks.current = { onItemStart, onItemEnd, resolveMedia };

  const current = useRef<{ slotId: number; item: PlayableItem; shownAt: number | null } | null>(null);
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
    });
  }, []);

  const pickNext = useCallback((): PlayableItem | null => {
    const list = itemsRef.current;
    if (list.length === 0) return null;
    const from = lastKey.current ? list.findIndex((i) => i.key === lastKey.current) : -1;
    for (let step = 1; step <= list.length; step++) {
      const candidate = list[(from + step + list.length) % list.length];
      if (isPlayable(candidate)) return candidate;
    }
    return null;
  }, [isPlayable]);

  const endCurrent = (completed: boolean) => {
    const c = current.current;
    if (c?.shownAt) callbacks.current.onItemEnd?.(c.item, Date.now() - c.shownAt, completed);
    if (c) c.shownAt = null;
  };

  const advance = useCallback(
    async (reason: "start" | "timer" | "ended" | "error" | "skip" | "switch" | "retry") => {
      clearTimers();
      endCurrent(reason === "timer" || reason === "ended");
      const seq = ++advanceSeq.current;

      const next = pickNext();
      if (!next) {
        current.current = null;
        lastKey.current = null;
        setIsIdle(true);
        setSlots((prev) => prev.map((s) => ({ ...s, phase: "leaving" })));
        window.setTimeout(() => mounted.current && setSlots((prev) => prev.filter((s) => s.phase !== "leaving")), FADE_MS + 100);
        return;
      }

      lastKey.current = next.key;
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
      current.current = { slotId: id, item: next, shownAt: null };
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
      if (c?.slotId === id && c.item.playFull) void advance("ended");
    },
    [advance],
  );

  const handleError = useCallback(
    (id: number, reason: string) => {
      const c = current.current;
      if (!c || c.slotId !== id) return;
      if (import.meta.env.DEV) console.warn(`[gymscreen] item "${c.item.title}" falhou: ${reason}`);
      clearTimers();
      failures.current += 1;
      const playable = itemsRef.current.filter(isPlayable).length;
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
    [advance, isPlayable],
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
  // Se o item atual saiu da lista, troca imediatamente.
  useEffect(() => {
    const c = current.current;
    if (!c && items.length > 0 && failures.current === 0) {
      void advance("retry");
    } else if (c && !items.some((i) => i.key === c.item.key)) {
      void advance("switch");
    }
  }, [items, advance]);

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
            onError={(reason) => handleError(slot.id, reason)}
          />
        </div>
      ))}
    </div>
  );
});
