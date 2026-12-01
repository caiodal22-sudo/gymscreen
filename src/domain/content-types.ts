import type { ContentType } from "./types";

export interface ContentTypeMeta {
  type: ContentType;
  label: string;
  description: string;
  /** Cor que identifica o tipo no painel (sempre junto de ícone/nome). */
  plate: string;
  defaultDuration: number;
  usesMedia: "image" | "video" | "optional-image" | null;
}

export const CONTENT_TYPES: Record<ContentType, ContentTypeMeta> = {
  youtube: {
    type: "youtube",
    label: "YouTube",
    description: "Vídeo do YouTube pelo player oficial. Precisa de internet.",
    plate: "var(--color-type-youtube)",
    defaultDuration: 300,
    usesMedia: null,
  },
  video: {
    type: "video",
    label: "Vídeo",
    description: "Vídeo enviado para a biblioteca. Funciona offline depois do primeiro download.",
    plate: "var(--color-type-video)",
    defaultDuration: 60,
    usesMedia: "video",
  },
  image: {
    type: "image",
    label: "Imagem",
    description: "Arte, banner ou foto em tela cheia.",
    plate: "var(--color-type-image)",
    defaultDuration: 15,
    usesMedia: "image",
  },
  announcement: {
    type: "announcement",
    label: "Comunicado",
    description: "Aviso para os alunos: horários, feriados, manutenção.",
    plate: "var(--color-type-announcement)",
    defaultDuration: 15,
    usesMedia: "optional-image",
  },
  promotion: {
    type: "promotion",
    label: "Promoção",
    description: "Plano, campanha ou oferta com destaque de preço.",
    plate: "var(--color-type-promotion)",
    defaultDuration: 20,
    usesMedia: "optional-image",
  },
  quote: {
    type: "quote",
    label: "Frase motivacional",
    description: "Frase curta com autor, em letras grandes.",
    plate: "var(--color-type-quote)",
    defaultDuration: 12,
    usesMedia: null,
  },
  qrcode: {
    type: "qrcode",
    label: "QR Code",
    description: "Link para matrícula, app, Instagram ou formulário.",
    plate: "var(--color-type-qrcode)",
    defaultDuration: 20,
    usesMedia: null,
  },
};

export const CONTENT_TYPE_ORDER: ContentType[] = [
  "image",
  "video",
  "youtube",
  "announcement",
  "promotion",
  "quote",
  "qrcode",
];
