import { useEffect, useRef } from "react";
import type { SlideProps } from "./types";

function isWide(w: number | null, h: number | null) {
  if (!w || !h) return true;
  return Math.abs(w / h - 16 / 9) < 0.06;
}

export function ImageSlide({ item, mediaUrl, onReady, onError }: SlideProps) {
  const cb = useRef({ onReady, onError });
  cb.current = { onReady, onError };
  useEffect(() => {
    if (!mediaUrl) cb.current.onError("missing_media");
  }, [mediaUrl]);
  if (!mediaUrl) return null;

  const wide = isWide(item.media?.width ?? null, item.media?.height ?? null);
  return (
    <div className="absolute inset-0 overflow-hidden bg-black">
      {!wide && (
        <img src={mediaUrl} alt="" aria-hidden className="absolute inset-0 size-full scale-110 object-cover opacity-40 blur-2xl" />
      )}
      <img
        src={mediaUrl}
        alt={item.title}
        className={`absolute inset-0 size-full ${wide ? "object-cover" : "object-contain"}`}
        onLoad={() => cb.current.onReady()}
        onError={() => cb.current.onError("image_load_failed")}
        decoding="async"
      />
    </div>
  );
}
