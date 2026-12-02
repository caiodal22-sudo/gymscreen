import { useRef } from "react";
import type { SlideProps } from "./types";
import { useVideoPlayback } from "./useVideoPlayback";

export function VideoSlide(props: SlideProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const { videoProps } = useVideoPlayback(ref, props);
  return (
    <div className="absolute inset-0 bg-black">
      <video ref={ref} className="size-full object-contain" {...videoProps} />
    </div>
  );
}
