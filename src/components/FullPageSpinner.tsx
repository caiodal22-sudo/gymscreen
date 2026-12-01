import { LogoMark } from "./Logo";

export function FullPageSpinner() {
  return (
    <div className="grid min-h-dvh place-items-center" role="status" aria-label="Carregando">
      <LogoMark className="size-9 animate-pulse text-muted-foreground" />
    </div>
  );
}
