import { useEffect, useRef } from "react";
import type { SlideProps } from "./types";

export function VideoSlide({ item, mediaUrl, onReady, onEnded, onError, plannedMs, preview }: SlideProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const readyRef = useRef(false);
  const cb = useRef({ onReady, onEnded, onError });
  cb.current = { onReady, onEnded, onError };
  const wantsSound = !preview && item.data.muted === false;
  // Vídeo menor que o tempo programado repete; com "até o fim" não repete.
  const loop = !item.playFull && (item.media?.durationSeconds ?? 0) * 1000 < plannedMs;

  useEffect(() => {
    const video = ref.current;
    if (!video || !mediaUrl) {
      cb.current.onError("missing_media");
      return;
    }
    video.muted = !wantsSound;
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
  }, [mediaUrl, wantsSound]);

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
        onEnded={() => cb.current.onEnded()}
        onError={() => cb.current.onError("video_load_failed")}
      />
    </div>
  );
}
