import type { Brand } from "../types";
import { Clock } from "../Overlay";

/** Sem nada programado: marca da academia e relógio, nunca tela preta. */
export function IdleSlide({ brand, message }: { brand: Brand; message?: string }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-[40px] bg-[#0f1012] text-white">
      {brand.logoUrl ? (
        <img src={brand.logoUrl} alt={brand.name} className="max-h-[300px] max-w-[900px] object-contain" />
      ) : (
        <p className="text-center text-[150px] font-black leading-[0.9] condensed">{brand.name}</p>
      )}
      <div className="h-[10px] w-[180px]" style={{ background: brand.color }} />
      <Clock timezone={brand.timezone} className="text-[120px] font-extrabold condensed tabular text-white/90" />
      {message && <p className="text-[34px] text-white/50">{message}</p>}
    </div>
  );
}
