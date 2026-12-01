import { useEffect, useRef } from "react";
import type { SlideProps } from "./types";

export function VideoSlide({ item, mediaUrl, onReady, onEnded, onError, onMeta, plannedMs, preview }: SlideProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const readyRef = useRef(false);
  const cb = useRef({ onReady, onEnded, onError, onMeta });
  cb.current = { onReady, onEnded, onError, onMeta };
  const startAt = Math.max(0, item.startSeconds ?? 0);
  const wantsSound = !preview && item.data.muted === false;
  // Vídeo menor que o tempo programado repete; com "até o fim" ou retomando
  // de um ponto (continuar de onde parou) não repete.
  const loop = !item.playFull && startAt === 0 && (item.media?.durationSeconds ?? 0) * 1000 < plannedMs;

  useEffect(() => {
    const video = ref.current;
    if (!video || !mediaUrl) {
      cb.current.onError("missing_media");
      return;
    }
    video.muted = !wantsSound;
    if (startAt > 0) {
      const seek = () => {
        if (Number.isFinite(video.duration) && startAt < video.duration) video.currentTime = startAt;
      };
      if (video.readyState >= 1) seek();
      else video.addEventListener("loadedmetadata", seek, { once: true });
    }
    const start = async () => {
      try {
        await video.play();
      } catch {
        // Autoplay com som bloqueado: segue mudo (configure o navegador da TV para liberar).
        video.muted = true;
        try {
          await video.play();
        } catch {
          cb.current.onError("autoplay_blocked");
        }
      }
    };
    void start();
    return () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [mediaUrl, wantsSound, startAt]);

  return (
    <div className="absolute inset-0 bg-black">
      <video
        ref={ref}
        src={mediaUrl ?? undefined}
        className="size-full object-contain"
        playsInline
        preload="auto"
        loop={loop}
        onPlaying={() => {
          if (!readyRef.current) {
            readyRef.current = true;
            cb.current.onReady();
          }
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) cb.current.onMeta?.({ durationSeconds: d });
        }}
        onEnded={() => cb.current.onEnded()}
        onError={() => cb.current.onError("video_load_failed")}
      />
    </div>
  );
}
