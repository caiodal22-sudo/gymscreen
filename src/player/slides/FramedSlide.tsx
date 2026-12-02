import { QRCodeSVG } from "qrcode.react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { readableTextOn } from "@/lib/color";
import { serverNow } from "../runtime/clock";
import { fitSize } from "./fit";
import { cardAspect, postedLabel, tvCaption } from "./frame-text";
import type { SlideProps } from "./types";
import { useVideoPlayback } from "./useVideoPlayback";

const CARD_HEIGHT = 936;

/** Diminui a fonte até o texto caber numa linha (nomes de perfil não quebram). */
function useFitOneLine(text: string, max: number, min: number) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [size, setSize] = useState(max);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let s = max;
    el.style.fontSize = `${s}px`;
    while (s > min && el.scrollWidth > el.clientWidth) {
      s -= 4;
      el.style.fontSize = `${s}px`;
    }
    setSize(s);
  }, [text, max, min]);
  return { ref, size };
}

/** Foto ou vídeo do post dentro do cartão, com a proporção real do arquivo. */
function FramedMedia(props: SlideProps & { onAspect: (aspect: number) => void }) {
  const { item, mediaUrl, onAspect } = props;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [loaded, setLoaded] = useState(false);
  const cb = useRef({ onReady: props.onReady, onError: props.onError });
  cb.current = { onReady: props.onReady, onError: props.onError };
  const { videoProps } = useVideoPlayback(videoRef, item.type === "video" ? props : { ...props, mediaUrl: null, onError: () => undefined });

  // Imagem: só avisa "pronto" depois que o cartão já tem a proporção certa.
  useEffect(() => {
    if (loaded) cb.current.onReady();
  }, [loaded]);
  useEffect(() => {
    if (!mediaUrl) cb.current.onError("missing_media");
  }, [mediaUrl]);

  if (item.type === "video") {
    return (
      <video
        ref={videoRef}
        className="size-full object-cover"
        {...videoProps}
        onLoadedMetadata={(e) => {
          onAspect(cardAspect(e.currentTarget.videoWidth, e.currentTarget.videoHeight));
          videoProps.onLoadedMetadata(e);
        }}
      />
    );
  }
  return (
    <img
      src={mediaUrl ?? undefined}
      alt={item.title}
      className="size-full object-cover"
      decoding="async"
      onLoad={(e) => {
        onAspect(cardAspect(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight));
        setLoaded(true);
      }}
      onError={() => cb.current.onError("image_load_failed")}
    />
  );
}

function PostQr({ url, label, ink, paper }: { url: string; label: string; ink: string; paper: string }) {
  return (
    <div className="flex items-center gap-[32px]">
      <div className="rounded-[20px] p-[18px]" style={{ background: paper }}>
        <QRCodeSVG value={url} size={184} level="M" marginSize={0} fgColor={ink} bgColor={paper} className="block size-[184px]" />
      </div>
      <p className="max-w-[300px] text-[34px] font-semibold leading-tight">{label}</p>
    </div>
  );
}

/**
 * Moldura para fotos e vídeos de redes sociais (geralmente verticais).
 * - instagram: post/reel/story da academia, com @conta, legenda, quando foi
 *   publicado e QR Code para o post.
 * - athlete: destaque de atleta, com o @ em evidência num painel na cor da
 *   academia.
 */
export function FramedSlide(props: SlideProps) {
  const { item, brand, mediaUrl } = props;
  const [aspect, setAspect] = useState(() => cardAspect(item.media?.width, item.media?.height));
  const cardWidth = Math.round(CARD_HEIGHT * aspect);
  const athlete = item.data.frame === "athlete";
  const caption = tvCaption(item.data.caption, athlete ? 150 : 230);
  const posted = postedLabel(item.data.posted_at, serverNow());
  const permalink = typeof item.data.permalink === "string" ? item.data.permalink : null;
  const account = typeof item.data.account === "string" ? item.data.account : (item.credit ?? null);
  const mentions = Array.isArray(item.data.mentions) ? (item.data.mentions as unknown[]).filter((m): m is string => typeof m === "string") : [];
  const story = item.data.story === true;
  const reel = item.type === "video" && !story;

  const background =
    item.type === "image" && mediaUrl ? (
      <img src={mediaUrl} alt="" aria-hidden className="absolute inset-0 size-full scale-125 object-cover opacity-35 blur-3xl" />
    ) : (
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ background: `radial-gradient(1200px 900px at 20% 50%, ${brand.color}26, transparent 70%)` }}
      />
    );

  const card = (
    <div
      className="relative shrink-0 overflow-hidden rounded-[28px] bg-black shadow-[0_30px_90px_rgba(0,0,0,0.6)]"
      style={{
        height: CARD_HEIGHT,
        width: cardWidth,
        outline: athlete ? `12px solid ${brand.color}` : undefined,
      }}
    >
      <FramedMedia {...props} onAspect={setAspect} />
    </div>
  );

  const handle = mentions[0] ?? item.credit ?? "";
  const fit = useFitOneLine(handle, 136, 56);

  if (athlete) {
    const others = mentions.slice(1, 3);
    const paper = brand.color;
    const ink = readableTextOn(paper);
    return (
      <div className="absolute inset-0 overflow-hidden bg-[#0f1012] text-white">
        {background}
        <div className="absolute inset-y-0 right-0 w-[47%]" style={{ background: paper, color: ink }}>
          <div className="flex h-full flex-col justify-between py-[96px] pl-[150px] pr-[110px]">
            <div>
              <p className="text-[40px] font-bold leading-none">Atleta</p>
              <p className="mt-[10px] text-[34px] leading-tight opacity-70">{brand.name}</p>
            </div>
            <div>
              <p ref={fit.ref} className="overflow-hidden whitespace-nowrap font-black leading-[0.95] condensed" style={{ fontSize: fit.size }}>
                {handle}
              </p>
              {others.length > 0 && <p className="mt-[18px] text-[34px] font-semibold opacity-75">com {others.join(" e ")}</p>}
              {caption && <p className="mt-[34px] line-clamp-3 text-[36px] leading-snug opacity-85">{caption}</p>}
            </div>
            {permalink ? (
              <PostQr url={permalink} label="Siga e apoie no Instagram" ink={paper} paper={ink} />
            ) : (
              <span />
            )}
          </div>
        </div>
        <div className="absolute inset-y-0 left-0 flex items-center" style={{ paddingLeft: Math.max(96, 1920 * 0.53 - cardWidth + 40) }}>
          {card}
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 flex items-center gap-[96px] overflow-hidden bg-[#0f1012] pl-[120px] pr-[120px] text-white">
      {background}
      <div className="absolute inset-0 bg-black/45" aria-hidden />
      <div className="relative">{card}</div>
      <div className="relative flex h-[936px] min-w-0 flex-1 flex-col justify-between py-[12px]">
        <div>
          <p className="truncate text-[50px] font-bold leading-tight">{account}</p>
          <div className="mt-[16px] flex items-center gap-[20px] text-[32px] text-white/70">
            {(story || reel) && (
              <span className="rounded-full border-2 border-white/40 px-[20px] py-[4px] text-[28px] font-semibold text-white">
                {story ? "Story" : "Reels"}
              </span>
            )}
            {posted && <span>{posted}</span>}
          </div>
        </div>
        {caption ? (
          <p
            className="line-clamp-6 leading-snug"
            style={{ fontSize: fitSize(caption, [[80, 56], [140, 48], [200, 42]], 38) }}
          >
            {caption}
          </p>
        ) : (
          <span />
        )}
        {permalink ? <PostQr url={permalink} label="Ver no Instagram" ink="#0f1012" paper="#ffffff" /> : <span />}
      </div>
    </div>
  );
}
