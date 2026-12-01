import { useEffect, useRef } from "react";
import { loadYouTubeApi } from "./youtubeApi";
import type { SlideProps } from "./types";

/**
 * Reprodução pelo player oficial do YouTube (IFrame API), como exigem os
 * termos do YouTube. Erros 2/5/100/101/150 (vídeo removido, privado ou com
 * incorporação bloqueada) fazem a TV pular para o próximo item.
 */
export function YouTubeSlide({ item, onReady, onEnded, onError, onMeta, preview }: SlideProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const cb = useRef({ onReady, onEnded, onError, onMeta });
  cb.current = { onReady, onEnded, onError, onMeta };

  useEffect(() => {
    let player: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
    let cancelled = false;
    let started = false;
    let nudge: number | undefined;
    const videoId = String(item.data.video_id ?? "");
    // Início desta exibição: o do link, mais o avanço de "continuar de onde parou".
    const startSeconds = Math.floor(item.startSeconds ?? (Number(item.data.start_seconds ?? 0) || 0));
    const muted = preview || item.data.muted !== false;

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled || !hostRef.current) return;
        const target = document.createElement("div");
        hostRef.current.appendChild(target);
        player = new YT.Player(target, {
          host: "https://www.youtube-nocookie.com",
          width: "100%",
          height: "100%",
          videoId,
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            iv_load_policy: 3,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            mute: muted ? 1 : 0,
            start: startSeconds || undefined,
            loop: item.playFull ? 0 : 1,
            playlist: item.playFull ? undefined : videoId,
          },
          events: {
            onReady: (e: any) => {
              if (muted) e.target.mute();
              e.target.playVideo();
              // Autoplay com som bloqueado: tenta de novo sem som.
              nudge = window.setTimeout(() => {
                if (!started && player) {
                  player.mute();
                  player.playVideo();
                }
              }, 4000);
            },
            onStateChange: (e: any) => {
              if (e.data === YT.PlayerState.PLAYING && !started) {
                started = true;
                const duration = Number(e.target.getDuration?.() ?? 0);
                if (duration > 0) cb.current.onMeta?.({ durationSeconds: duration });
                cb.current.onReady();
              }
              if (e.data === YT.PlayerState.ENDED) cb.current.onEnded();
            },
            onError: (e: any) => cb.current.onError(`youtube_error_${e.data}`),
          },
        });
      })
      .catch(() => cb.current.onError("youtube_api_unavailable"));

    return () => {
      cancelled = true;
      window.clearTimeout(nudge);
      try {
        player?.destroy();
      } catch {
        /* ignore */
      }
    };
  }, [item, preview]);

  return <div ref={hostRef} className="absolute inset-0 bg-black [&_iframe]:size-full [&_iframe]:border-0" />;
}
