import { QRCodeSVG } from "qrcode.react";
import type { PlayableItem } from "../types";

const MEDIA_TYPES = new Set(["image", "video", "youtube"]);
const QR_TYPES = new Set(["image", "video", "youtube", "announcement", "promotion"]);

export function hasCornerQr(item: PlayableItem): boolean {
  return QR_TYPES.has(item.type) && typeof item.data.qr_url === "string" && /^https?:\/\/\S+$/i.test(item.data.qr_url);
}

/**
 * Camada sobre o conteúdo: QR Code no canto superior direito (propaganda de
 * parceiro) e crédito "@perfil" no canto superior esquerdo (vídeos de outras
 * contas). Os cantos de baixo ficam para o logo e o relógio.
 */
export function SlideExtras({ item }: { item: PlayableItem }) {
  // Molduras de redes sociais já mostram o @ e o QR do post.
  if (item.data.frame === "instagram" || item.data.frame === "athlete") return null;
  const qr = hasCornerQr(item) ? String(item.data.qr_url) : null;
  const credit = MEDIA_TYPES.has(item.type) ? item.credit?.trim() : null;
  if (!qr && !credit) return null;
  const label = typeof item.data.qr_label === "string" && item.data.qr_label.trim() ? item.data.qr_label.trim() : "Aponte a câmera";

  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      {credit && (
        <p className="absolute left-[56px] top-[44px] max-w-[900px] truncate rounded-full bg-black/60 px-[28px] py-[10px] text-[34px] font-semibold text-white backdrop-blur-sm">
          {credit}
        </p>
      )}
      {qr && (
        <figure className="absolute right-[56px] top-[44px] w-[340px] rounded-[28px] bg-white p-[26px] text-[#0f1012] shadow-[0_12px_48px_rgba(0,0,0,0.45)]">
          <QRCodeSVG value={qr} size={288} level="M" marginSize={0} fgColor="#0f1012" className="block size-[288px]" />
          <figcaption className="mt-[16px] text-center text-[28px] font-bold leading-tight">{label}</figcaption>
        </figure>
      )}
    </div>
  );
}
