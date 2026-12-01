import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef } from "react";
import { readableTextOn } from "@/lib/color";
import { fitSize } from "./fit";
import { hasCornerQr } from "./SlideExtras";
import type { SlideProps } from "./types";

/** Slides de texto ficam prontos imediatamente (ou quando o fundo carrega). */
function useReadyNow(onReady: () => void, waitFor: string | null) {
  const cb = useRef(onReady);
  cb.current = onReady;
  useEffect(() => {
    if (!waitFor) {
      const id = requestAnimationFrame(() => cb.current());
      return () => cancelAnimationFrame(id);
    }
    const img = new Image();
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        cb.current();
      }
    };
    img.onload = finish;
    img.onerror = finish; // sem fundo, mas o texto aparece
    img.src = waitFor;
    const t = window.setTimeout(finish, 5000);
    return () => window.clearTimeout(t);
  }, [waitFor]);
}

/** Comunicado: fundo grafite, faixa na cor da academia, título enorme. */
export function AnnouncementSlide({ item, brand, backgroundUrl, onReady }: SlideProps) {
  useReadyNow(onReady, backgroundUrl);
  const { headline = item.title, body, footer } = item.data;
  const size = fitSize(headline, [[18, 168], [32, 136], [56, 112], [90, 92]], 80);

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#111214] text-white">
      {backgroundUrl && (
        <>
          <img src={backgroundUrl} alt="" className="absolute inset-0 size-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-r from-black/90 via-black/70 to-black/20" />
        </>
      )}
      <div className="absolute inset-y-0 left-0 w-[28px]" style={{ background: brand.color }} />
      <div className={`relative flex h-full flex-col justify-center gap-[40px] py-[110px] pl-[150px] ${hasCornerQr(item) ? "pr-[480px]" : "pr-[180px]"}`}>
        <h2 className="max-w-[1400px] font-black leading-[0.92] condensed" style={{ fontSize: size }}>
          {headline}
        </h2>
        {body && (
          <p className="max-w-[1250px] whitespace-pre-line text-[46px] leading-[1.25] text-white/85">{body}</p>
        )}
        {footer && (
          <p className="text-[34px] font-semibold" style={{ color: brand.color }}>
            {footer}
          </p>
        )}
      </div>
    </div>
  );
}

/** Promoção: tela inteira na cor da academia, preço gigante. */
export function PromotionSlide({ item, brand, backgroundUrl, onReady }: SlideProps) {
  useReadyNow(onReady, backgroundUrl);
  const { headline = item.title, body, highlight, footer } = item.data;
  const ink = readableTextOn(brand.color);
  const headSize = fitSize(headline, [[16, 150], [30, 120], [50, 100]], 84);
  const highSize = fitSize(highlight, [[8, 260], [12, 210], [18, 170]], 140);

  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: brand.color, color: ink }}>
      {backgroundUrl && (
        <div className="absolute inset-y-0 right-0 w-[46%]">
          <img src={backgroundUrl} alt="" className="size-full object-cover" />
          <div className="absolute inset-y-0 left-0 w-[240px]" style={{ background: `linear-gradient(90deg, ${brand.color}, transparent)` }} />
        </div>
      )}
      <div
        className={`relative flex h-full flex-col justify-between py-[100px] pl-[130px] ${backgroundUrl ? "pr-[46%]" : hasCornerQr(item) ? "pr-[480px]" : "pr-[130px]"}`}
      >
        {brand.logoUrl ? (
          <img
            src={brand.logoUrl}
            alt={brand.name}
            className="h-[96px] w-auto max-w-[520px] self-start object-contain object-left"
            style={{ filter: ink === "#0f1012" ? "brightness(0)" : undefined }}
          />
        ) : (
          <p className="text-[38px] font-bold opacity-75">{brand.name}</p>
        )}
        <div>
          <h2 className="font-black leading-[0.9] condensed" style={{ fontSize: headSize }}>
            {headline}
          </h2>
          {highlight && (
            <p className="mt-[24px] font-black leading-[0.9] tabular condensed" style={{ fontSize: highSize }}>
              {highlight}
            </p>
          )}
          {body && <p className="mt-[36px] max-w-[1100px] whitespace-pre-line text-[44px] font-medium leading-[1.25] opacity-85">{body}</p>}
        </div>
        <p className="text-[36px] font-semibold opacity-80">{footer || " "}</p>
      </div>
    </div>
  );
}

export function QuoteSlide({ item, brand, onReady }: SlideProps) {
  useReadyNow(onReady, null);
  const text = item.data.text ?? item.title;
  const size = fitSize(text, [[40, 150], [80, 124], [140, 100], [200, 84]], 72);
  return (
    <div className="absolute inset-0 flex items-center bg-[#0f1012] px-[180px] text-white">
      <span
        aria-hidden
        className="absolute left-[110px] top-[40px] font-black leading-none condensed"
        style={{ fontSize: 420, color: brand.color, opacity: 0.9 }}
      >
        “
      </span>
      <figure className="relative max-w-[1500px]">
        <blockquote className="font-extrabold leading-[1.02] condensed" style={{ fontSize: size }}>
          {text}
        </blockquote>
        {item.data.author && (
          <figcaption className="mt-[48px] text-[42px] font-semibold text-white/70">— {item.data.author}</figcaption>
        )}
      </figure>
    </div>
  );
}

export function QrSlide({ item, brand, onReady }: SlideProps) {
  useReadyNow(onReady, null);
  const url = String(item.data.url ?? "");
  const headline = item.data.headline || item.title;
  const display = url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  return (
    <div className="absolute inset-0 grid grid-cols-[1fr_auto] items-center gap-[120px] bg-[#111214] px-[150px] text-white">
      <div>
        <div className="mb-[44px] h-[14px] w-[160px]" style={{ background: brand.color }} />
        <h2 className="font-black leading-[0.94] condensed" style={{ fontSize: fitSize(headline, [[20, 140], [40, 112], [70, 92]], 80) }}>
          {headline}
        </h2>
        {item.data.caption && <p className="mt-[36px] max-w-[900px] text-[46px] leading-[1.25] text-white/80">{item.data.caption}</p>}
        <p className="mt-[48px] max-w-[900px] truncate text-[34px] font-medium text-white/55">{display}</p>
      </div>
      <div className="rounded-[36px] bg-white p-[48px]">
        <QRCodeSVG value={url || " "} size={560} level="M" marginSize={0} fgColor="#0f1012" />
        <p className="mt-[28px] text-center text-[34px] font-bold text-[#0f1012]">Aponte a câmera</p>
      </div>
    </div>
  );
}
