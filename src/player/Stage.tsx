import { useLayoutEffect, useRef, useState } from "react";
import type * as React from "react";
import { cn } from "@/lib/utils";

export const STAGE_W = 1920;
export const STAGE_H = 1080;

/**
 * Tela virtual de 1920×1080 escalada para caber no espaço disponível.
 * Os slides são desenhados uma vez, em pixels Full HD, e aparecem iguais
 * na TV 4K, na TV HD e na prévia do painel.
 */
export function Stage({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      // Tamanho de layout (não muda com animações de transform dos diálogos)
      setScale(Math.min(el.clientWidth / STAGE_W, el.clientHeight / STAGE_H));
    };
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  return (
    <div ref={ref} className={cn("relative overflow-hidden bg-black", className)}>
      <div
        className="absolute left-1/2 top-1/2 overflow-hidden"
        style={{
          width: STAGE_W,
          height: STAGE_H,
          transform: `translate(-50%, -50%) scale(${scale})`,
          visibility: scale ? "visible" : "hidden",
        }}
      >
        {children}
      </div>
    </div>
  );
}
