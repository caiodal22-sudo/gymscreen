import type * as React from "react";
import { Link } from "react-router-dom";
import { Logo } from "@/components/Logo";
import { PlaylistTimeline } from "@/components/PlaylistTimeline";

const SAMPLE = [
  { id: "1", duration_seconds: 300, content: { type: "youtube" as const, duration_seconds: 300, play_full: false, starts_at: null, ends_at: null, title: "Treino de cardio" } },
  { id: "2", duration_seconds: 30, content: { type: "image" as const, duration_seconds: 30, play_full: false, starts_at: null, ends_at: null, title: "Post do Instagram" } },
  { id: "3", duration_seconds: 20, content: { type: "promotion" as const, duration_seconds: 20, play_full: false, starts_at: null, ends_at: null, title: "Plano anual" } },
  { id: "4", duration_seconds: 15, content: { type: "quote" as const, duration_seconds: 15, play_full: false, starts_at: null, ends_at: null, title: "Frase" } },
  { id: "5", duration_seconds: 20, content: { type: "announcement" as const, duration_seconds: 20, play_full: false, starts_at: null, ends_at: null, title: "Horários" } },
  { id: "6", duration_seconds: 60, content: { type: "video" as const, duration_seconds: 60, play_full: false, starts_at: null, ends_at: null, title: "Institucional" } },
  { id: "7", duration_seconds: 30, content: { type: "qrcode" as const, duration_seconds: 30, play_full: false, starts_at: null, ends_at: null, title: "Patrocinador" } },
];

export function AuthLayout({ title, description, children, footer }: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <main className="flex flex-col px-6 py-8 sm:px-10">
        <Link to="/login" className="w-fit rounded-md">
          <Logo />
        </Link>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="text-[28px] font-bold leading-tight">{title}</h1>
          {description && <p className="mt-2 text-[14px] text-muted-foreground">{description}</p>}
          <div className="mt-7">{children}</div>
          {footer && <div className="mt-6 text-[13.5px] text-muted-foreground">{footer}</div>}
        </div>
      </main>

      <aside className="relative hidden overflow-hidden border-l border-border bg-surface lg:flex lg:flex-col lg:justify-center lg:px-14" aria-hidden>
        <p className="max-w-[20ch] text-[44px] font-extrabold leading-[0.95] condensed">
          As TVs da sua academia, sob controle.
        </p>
        <p className="mt-4 max-w-[46ch] text-[15px] text-muted-foreground">
          Vídeos, promoções, avisos e patrocinadores em uma programação que você muda pelo celular e as TVs seguem na hora.
        </p>

        <div className="mt-10 max-w-xl">
          <div className="aspect-video overflow-hidden rounded-lg border-[6px] border-[#0d0e10] bg-[#0d0e10] shadow-2xl">
            <div className="flex h-full flex-col justify-between bg-accent p-[6%] text-accent-foreground">
              <span className="text-[14px] font-semibold opacity-80">Só em dezembro</span>
              <div>
                <p className="text-[46px] font-black leading-[0.9] condensed">Plano anual</p>
                <p className="mt-2 text-[28px] font-extrabold condensed tabular">R$ 99/mês</p>
              </div>
              <span className="text-[12px] font-medium opacity-75">Fale com a recepção</span>
            </div>
          </div>
          <div className="mx-auto mt-2 h-3 w-24 rounded-b-md bg-[#0d0e10]" />
          <div className="mt-8">
            <PlaylistTimeline items={SAMPLE} height="h-3" activeId="3" />
            <div className="mt-2 flex justify-between text-[12px] text-subtle-foreground tabular">
              <span>Programação principal</span>
              <span>7 min 55 s em loop</span>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
