import type { Brand, PlayableItem } from "../types";

export interface SlideProps {
  item: PlayableItem;
  brand: Brand;
  /** URL final da mídia (local do cache ou da internet). */
  mediaUrl: string | null;
  backgroundUrl: string | null;
  /** O slide está pronto para aparecer (imagem carregada, vídeo tocando…). */
  onReady: () => void;
  /** Mídia terminou (usado quando "tocar até o fim"). */
  onEnded: () => void;
  onError: (reason: string) => void;
  /** Informações descobertas ao carregar (ex.: duração do vídeo do YouTube). */
  onMeta?: (meta: { durationSeconds: number }) => void;
  /** Duração em ms que este slide vai ficar na tela (para vídeos em loop). */
  plannedMs: number;
  /** Prévia no painel: sem som. */
  preview?: boolean;
}
