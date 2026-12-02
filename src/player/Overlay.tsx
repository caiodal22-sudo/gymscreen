import { useEffect, useState } from "react";
import { serverNow } from "./runtime/clock";
import type { Brand } from "./types";

export function Clock({ timezone, className }: { timezone: string; className?: string }) {
  // Hora do servidor: TV Box com relógio errado não mostra a hora errada.
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    const id = window.setInterval(() => setNow(serverNow()), 5000);
    return () => window.clearInterval(id);
  }, []);
  let text: string;
  try {
    text = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(now);
  } catch {
    text = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(now);
  }
  return <span className={className}>{text}</span>;
}

/** Relógio e logo nos cantos, sobre o conteúdo (configurável por academia). */
export function Overlay({ brand, offline, hideLogo }: { brand: Brand; offline: boolean; hideLogo?: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      {brand.showLogo && brand.logoUrl && !hideLogo && (
        <img
          src={brand.logoUrl}
          alt=""
          className="absolute bottom-[44px] left-[56px] max-h-[86px] max-w-[300px] object-contain drop-shadow-[0_2px_12px_rgba(0,0,0,0.6)]"
        />
      )}
      {brand.showClock && (
        <div className="absolute bottom-[40px] right-[56px] rounded-[18px] bg-black/55 px-[26px] py-[10px] text-white backdrop-blur-sm">
          <Clock timezone={brand.timezone} className="text-[52px] font-bold condensed tabular" />
        </div>
      )}
      {offline && (
        <div
          className="absolute right-[56px] top-[40px] size-[18px] rounded-full bg-[#f2b705] shadow-[0_0_0_6px_rgba(0,0,0,0.45)]"
          title="Sem internet: exibindo conteúdo salvo"
        />
      )}
    </div>
  );
}

export function IdentifyOverlay({ name, location }: { name: string; location: string | null }) {
  return (
    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#f2b705] text-[#0f1012]">
      <p className="text-[48px] font-bold">Esta é a TV</p>
      <p className="mt-[12px] text-center text-[200px] font-black leading-[0.9] condensed">{name}</p>
      {location && <p className="mt-[28px] text-[56px] font-semibold opacity-75">{location}</p>}
    </div>
  );
}
