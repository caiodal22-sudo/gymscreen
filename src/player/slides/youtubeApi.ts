/** Carrega a YouTube IFrame Player API oficial uma única vez. */
/* eslint-disable @typescript-eslint/no-explicit-any */

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let loading: Promise<any> | null = null;

export function loadYouTubeApi(timeoutMs = 15000): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      loading = null;
      reject(new Error("youtube_api_timeout"));
    }, timeoutMs);
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      window.clearTimeout(timer);
      resolve(window.YT);
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => {
      window.clearTimeout(timer);
      loading = null;
      script.remove();
      reject(new Error("youtube_api_failed"));
    };
    document.head.appendChild(script);
  });
  return loading;
}
