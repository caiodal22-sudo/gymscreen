import { useCallback, useEffect, useRef, useState } from "react";
import type { ContentType } from "@/domain/types";
import { env } from "@/lib/env";
import { IdentifyOverlay, Overlay } from "./Overlay";
import { PairingScreen } from "./PairingScreen";
import { getDeviceSecret, getPairedScreenId, setPairedScreenId } from "./runtime/device";
import * as mediaCache from "./runtime/mediaCache";
import { localRotationStore } from "./runtime/rotationStore";
import { primeShellCache } from "./runtime/shellCache";
import { usePlayerRuntime } from "./runtime/usePlayerRuntime";
import { Sequencer } from "./Sequencer";
import { IdleSlide } from "./slides/IdleSlide";
import { Stage } from "./Stage";
import "./player.css";

/**
 * Player de TV: rota /player, tela cheia, sem menus.
 * Funciona em Android TV, TV Box e mini PCs (Chrome/Chromium em modo quiosque).
 */
export default function PlayerApp() {
  const [secret, setSecret] = useState(() => getDeviceSecret());
  const [screenId, setScreenId] = useState<string | null>(() => getPairedScreenId());

  usePlayerChrome();

  const onPaired = useCallback((id: string) => {
    setPairedScreenId(id);
    setScreenId(id);
  }, []);

  if (!env.isConfigured) {
    return (
      <Stage className="fixed inset-0">
        <div className="absolute inset-0 grid place-items-center bg-[#111214] p-[120px] text-center text-[48px] text-white">
          Player sem configuração do servidor (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).
        </div>
      </Stage>
    );
  }

  return (
    <Stage className="fixed inset-0">
      {screenId ? (
        <PairedPlayer
          key={secret}
          secret={secret}
          onUnpaired={() => {
            setScreenId(null);
            setSecret(getDeviceSecret());
          }}
        />
      ) : (
        <PairingScreen secret={secret} onPaired={onPaired} />
      )}
    </Stage>
  );
}

function PairedPlayer({ secret, onUnpaired }: { secret: string; onUnpaired: () => void }) {
  const runtime = usePlayerRuntime(secret);
  const [currentType, setCurrentType] = useState<ContentType | null>(null);
  const [rotation] = useState(() => localRotationStore());
  const { onItemStart: runtimeItemStart } = runtime;
  const onItemStart = useCallback(
    (item: Parameters<typeof runtimeItemStart>[0]) => {
      setCurrentType(item.type);
      runtimeItemStart(item);
    },
    [runtimeItemStart],
  );

  useEffect(() => {
    if (runtime.unpaired) onUnpaired();
  }, [runtime.unpaired, onUnpaired]);

  const { manifest, brand } = runtime;
  if (!manifest || !brand) {
    return (
      <div className="absolute inset-0 grid place-items-center bg-[#111214] text-[44px] text-white/70">
        {runtime.online ? "Carregando programação…" : "Sem internet. Aguardando conexão para baixar a programação…"}
      </div>
    );
  }

  const idleMessage = !manifest.screen.is_active
    ? "TV pausada no painel"
    : runtime.blocks.length === 0
      ? undefined
      : "Tentando carregar o conteúdo…";

  return (
    <>
      <Sequencer
        blocks={manifest.screen.is_active ? runtime.blocks : []}
        rotation={rotation}
        brand={brand}
        online={runtime.online}
        playlistKey={runtime.activePlaylistId}
        resolveMedia={mediaCache.resolve}
        onItemStart={onItemStart}
        onItemEnd={runtime.onItemEnd}
        idle={<IdleSlide brand={brand} message={idleMessage} />}
      />
      <Overlay brand={brand} offline={!runtime.online} hideLogo={currentType === "promotion"} />
      {runtime.identify && <IdentifyOverlay name={manifest.screen.name} location={manifest.screen.location} />}
    </>
  );
}

/** Tela sempre ligada, cursor escondido, tela cheia ao primeiro toque, service worker. */
function usePlayerChrome() {
  const lock = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    document.documentElement.classList.add("player-mode");
    document.title = "GymScreen Player";

    const requestWakeLock = async () => {
      try {
        lock.current = (await navigator.wakeLock?.request("screen")) ?? null;
      } catch {
        /* sem suporte: o modo quiosque/configuração da TV cuida disso */
      }
    };
    void requestWakeLock();
    const onVisible = () => document.visibilityState === "visible" && void requestWakeLock();
    document.addEventListener("visibilitychange", onVisible);

    const goFullscreen = () => {
      if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => undefined);
    };
    window.addEventListener("pointerdown", goFullscreen);
    window.addEventListener("keydown", goFullscreen);

    let primeTimer: number | undefined;
    if ("serviceWorker" in navigator && import.meta.env.PROD) {
      void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
      // Depois que tudo carregou, guarda a casca do app para abrir sem internet.
      primeTimer = window.setTimeout(() => void primeShellCache().catch(() => undefined), 8000);
    }

    // Muitos erros em pouco tempo indicam estado ruim: recarrega a página.
    const errors: number[] = [];
    const onError = () => {
      const now = Date.now();
      errors.push(now);
      while (errors.length && now - errors[0] > 5 * 60_000) errors.shift();
      if (errors.length > 20) window.location.reload();
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onError);

    return () => {
      document.documentElement.classList.remove("player-mode");
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pointerdown", goFullscreen);
      window.removeEventListener("keydown", goFullscreen);
      window.clearTimeout(primeTimer);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onError);
      void lock.current?.release().catch(() => undefined);
    };
  }, []);
}
