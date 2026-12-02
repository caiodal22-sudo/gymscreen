import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ImageIcon, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ContentTypeIcon } from "@/components/ContentTypeIcon";
import { ErrorState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { normalizeHandle } from "@/domain/blocks";
import { preservedData } from "@/domain/content-data";
import { CONTENT_TYPE_ORDER, CONTENT_TYPES } from "@/domain/content-types";
import type { BlockSource, Content, ContentType, MediaAsset } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { formatClock, fromLocalInput, parseClock, toLocalInput } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { parseYoutube, youtubeThumbnail, youtubeWatchUrl } from "@/lib/youtube";
import { useCurrentGym } from "../gym/GymProvider";
import { MediaThumb } from "../media/MediaLibraryPage";
import { keys } from "../queries";
import { ContentPreview } from "./ContentPreview";
import { MediaPicker } from "./MediaPicker";
import { brandFromGym, contentToPlayable } from "./playable";

interface FormState {
  type: ContentType;
  title: string;
  duration: string;
  playFull: boolean;
  isActive: boolean;
  startsAt: string;
  endsAt: string;
  media: MediaAsset | null;
  youtubeUrl: string;
  youtubeStart: string;
  muted: boolean;
  headline: string;
  body: string;
  highlight: string;
  footer: string;
  text: string;
  author: string;
  url: string;
  caption: string;
  qrUrl: string;
  qrLabel: string;
  credit: string;
}

/** Bloco do roteiro onde o conteúdo novo vai entrar. */
export interface TargetBlock {
  id: string;
  title: string | null;
  source: BlockSource;
  sourceHandle: string | null;
  durationSeconds: number | null;
}

const QR_TYPES: ContentType[] = ["image", "video", "youtube", "announcement", "promotion"];
const CREDIT_TYPES: ContentType[] = ["image", "video", "youtube"];

function initialState(type: ContentType, content?: Content | null, block?: TargetBlock | null): FormState {
  const d = content?.data ?? {};
  const blockCredit = block?.source === "instagram" && CREDIT_TYPES.includes(type) ? (block.sourceHandle ?? "") : "";
  return {
    type,
    title: content?.title ?? "",
    duration: String(content?.duration_seconds ?? block?.durationSeconds ?? CONTENT_TYPES[type].defaultDuration),
    // Num bloco do roteiro o tempo do bloco manda; fora dele, vídeo toca até o fim.
    playFull: content?.play_full ?? (type === "video" && !block),
    isActive: content?.is_active ?? true,
    startsAt: toLocalInput(content?.starts_at),
    endsAt: toLocalInput(content?.ends_at),
    media: content?.media ?? null,
    youtubeUrl: d.video_id ? youtubeWatchUrl(String(d.video_id)) : "",
    youtubeStart: d.start_seconds ? formatClock(Number(d.start_seconds)) : "",
    muted: d.muted !== false,
    headline: String(d.headline ?? ""),
    body: String(d.body ?? ""),
    highlight: String(d.highlight ?? ""),
    footer: String(d.footer ?? ""),
    text: String(d.text ?? ""),
    author: String(d.author ?? ""),
    url: String(d.url ?? ""),
    caption: String(d.caption ?? ""),
    qrUrl: String(d.qr_url ?? ""),
    qrLabel: String(d.qr_label ?? ""),
    credit: String(d.credit ?? blockCredit),
  };
}

type Errors = Partial<Record<keyof FormState, string>>;

function buildPayload(f: FormState, keep: Record<string, unknown> = {}): { payload: Record<string, unknown>; errors: Errors } {
  const errors: Errors = {};
  let data: Record<string, unknown> = {};
  let title = f.title.trim();

  switch (f.type) {
    case "youtube": {
      const parsed = parseYoutube(f.youtubeUrl);
      const start = parseClock(f.youtubeStart);
      if (!parsed) errors.youtubeUrl = "Cole o link de um vídeo do YouTube (youtube.com/watch… ou youtu.be/…).";
      if (start !== null && (Number.isNaN(start) || start > 86400)) errors.youtubeStart = "Use minutos e segundos, como 1:30.";
      const startSeconds = start !== null && !Number.isNaN(start) ? start : parsed?.startSeconds;
      if (parsed) data = { video_id: parsed.videoId, ...(startSeconds ? { start_seconds: startSeconds } : {}), muted: f.muted };
      break;
    }
    case "image":
    case "video":
      if (!f.media) errors.media = f.type === "image" ? "Escolha uma imagem." : "Escolha um vídeo.";
      if (f.type === "video") data = { muted: f.muted };
      if (!title && f.media?.original_name) title = f.media.original_name.replace(/\.[^.]+$/, "");
      break;
    case "announcement":
    case "promotion":
      if (!f.headline.trim()) errors.headline = "Escreva o título que vai aparecer na TV.";
      if (f.headline.length > 140) errors.headline = "Use até 140 caracteres.";
      if (f.body.length > 600) errors.body = "Use até 600 caracteres.";
      if (f.highlight.length > 40) errors.highlight = "Use até 40 caracteres.";
      data = { headline: f.headline.trim(), body: f.body.trim() || undefined, footer: f.footer.trim() || undefined, ...(f.type === "promotion" ? { highlight: f.highlight.trim() || undefined } : {}) };
      if (!title) title = f.headline.trim();
      break;
    case "quote":
      if (!f.text.trim()) errors.text = "Escreva a frase.";
      if (f.text.length > 280) errors.text = "Use até 280 caracteres.";
      data = { text: f.text.trim(), author: f.author.trim() || undefined };
      if (!title) title = f.text.trim().slice(0, 60);
      break;
    case "qrcode":
      if (!/^https?:\/\/\S+$/i.test(f.url.trim())) errors.url = "Informe um link completo, começando com https://";
      data = { url: f.url.trim(), headline: f.headline.trim() || undefined, caption: f.caption.trim() || undefined };
      if (!title) title = f.headline.trim() || f.url.trim().replace(/^https?:\/\//, "").slice(0, 60);
      break;
  }

  if (QR_TYPES.includes(f.type) && f.qrUrl.trim()) {
    if (!/^https?:\/\/\S+$/i.test(f.qrUrl.trim())) errors.qrUrl = "Informe um link completo, começando com https://";
    data = { ...data, qr_url: f.qrUrl.trim(), qr_label: f.qrLabel.trim() || undefined };
  }
  if (CREDIT_TYPES.includes(f.type) && f.credit.trim()) {
    const credit = f.credit.trim().startsWith("@") || !/\s/.test(f.credit.trim()) ? (normalizeHandle(f.credit) ?? f.credit.trim()) : f.credit.trim();
    if (credit.length > 60) errors.credit = "Use até 60 caracteres.";
    data = { ...data, credit };
  }

  if (!title) errors.title = "Dê um nome para encontrar este conteúdo depois.";
  const duration = Number(f.duration);
  const timed = !(f.playFull && (f.type === "video" || f.type === "youtube"));
  if (timed && (!Number.isInteger(duration) || duration < 3 || duration > 7200)) {
    errors.duration = "Entre 3 e 7200 segundos.";
  }
  const startsAt = fromLocalInput(f.startsAt);
  const endsAt = fromLocalInput(f.endsAt);
  if (startsAt && endsAt && endsAt <= startsAt) errors.endsAt = "O fim precisa ser depois do início.";

  return {
    errors,
    payload: {
      type: f.type,
      title: title.slice(0, 160),
      data: JSON.parse(JSON.stringify({ ...keep, ...data })),
      media_id: f.type === "image" || f.type === "video" || f.type === "announcement" || f.type === "promotion" ? (f.media?.id ?? null) : null,
      duration_seconds: Number.isFinite(duration) && duration >= 3 ? Math.min(7200, Math.round(duration)) : CONTENT_TYPES[f.type].defaultDuration,
      play_full: (f.type === "video" || f.type === "youtube") && f.playFull,
      is_active: f.isActive,
      starts_at: startsAt,
      ends_at: endsAt,
    },
  };
}

export function ContentFormDialog({
  open,
  onOpenChange,
  content,
  initialType,
  block,
  allowedTypes,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Editar um conteúdo existente; null para criar. */
  content: Content | null;
  initialType?: ContentType | null;
  /** Ao criar: o conteúdo já entra neste bloco do roteiro. */
  block?: TargetBlock | null;
  /** Tipos oferecidos primeiro na escolha do tipo. */
  allowedTypes?: ContentType[];
  onSaved?: (contentId: string) => void;
}) {
  const gym = useCurrentGym();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [pickerOpen, setPickerOpen] = useState(false);
  const [allTypes, setAllTypes] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setAllTypes(false);
    if (content) setForm(initialState(content.type, content));
    else setForm(initialType ? initialState(initialType, null, block) : null);
    // block muda de referência a cada render do pai; o id basta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, content, initialType, block?.id]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => (f ? { ...f, [key]: value } : f));

  const save = useMutation({
    mutationFn: async (payload: Record<string, unknown>): Promise<string> => {
      if (content) {
        const { error } = await supabase.from("contents").update(payload).eq("id", content.id);
        if (error) throw error;
        return content.id;
      }
      if (block) {
        const { data, error } = await supabase.rpc("create_block_content", { p_item_id: block.id, p_content: payload });
        if (error) throw error;
        return data as string;
      }
      const { data, error } = await supabase.from("contents").insert({ ...payload, gym_id: gym.id }).select("id").single();
      if (error) throw error;
      return (data as { id: string }).id;
    },
    onSuccess: (id) => {
      toast.success(
        content
          ? "Conteúdo salvo. As TVs atualizam em segundos."
          : block
            ? `Adicionado ao bloco${block.title ? ` “${block.title}”` : ""}. As TVs atualizam em segundos.`
            : "Conteúdo criado. Adicione-o a uma playlist para ir ao ar.",
      );
      void queryClient.invalidateQueries({ queryKey: keys.contents(gym.id) });
      void queryClient.invalidateQueries({ queryKey: keys.playlists(gym.id) });
      void queryClient.invalidateQueries({ queryKey: ["playlist"] });
      onSaved?.(id);
      onOpenChange(false);
    },
  });

  const brand = useMemo(() => brandFromGym(gym), [gym]);
  const keep = useMemo(() => (content && form?.type === content.type ? preservedData(content.type, content.data) : {}), [content, form?.type]);
  const previewItem = useMemo(() => {
    if (!form) return null;
    const { payload } = buildPayload(form, keep);
    if (form.type === "youtube" && !(payload.data as { video_id?: string }).video_id) return null;
    if ((form.type === "image" || form.type === "video") && !form.media) return null;
    return contentToPlayable({
      id: content?.id ?? "preview",
      gym_id: gym.id,
      created_at: "",
      updated_at: "",
      ...(payload as Omit<Content, "id" | "gym_id" | "created_at" | "updated_at" | "media">),
      media: form.media,
    } as Content);
  }, [form, content, gym.id, keep]);

  const submit = () => {
    if (!form) return;
    const { payload, errors } = buildPayload(form, keep);
    setErrors(errors);
    if (Object.keys(errors).length === 0) save.mutate(payload);
  };

  // Passo 1: escolher o tipo
  if (open && !form) {
    const offered = allowedTypes?.length && !allTypes ? CONTENT_TYPE_ORDER.filter((t) => allowedTypes.includes(t)) : CONTENT_TYPE_ORDER;
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{block ? `Adicionar ao bloco${block.title ? ` “${block.title}”` : ""}` : "Novo conteúdo"}</DialogTitle>
            <DialogDescription>O que você quer mostrar nas TVs?</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-2 sm:grid-cols-2">
            {offered.map((type) => (
              <li key={type}>
                <button
                  type="button"
                  onClick={() => setForm(initialState(type, null, block))}
                  className="flex w-full items-start gap-3 rounded-lg border border-border p-3.5 text-left transition-colors hover:border-foreground/60 hover:bg-raised cursor-pointer focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <ContentTypeIcon type={type} />
                  <span>
                    <span className="block text-[14px] font-semibold">{CONTENT_TYPES[type].label}</span>
                    <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{CONTENT_TYPES[type].description}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {offered.length < CONTENT_TYPE_ORDER.length && (
            <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => setAllTypes(true)}>
              Ver todos os tipos
            </Button>
          )}
        </DialogContent>
      </Dialog>
    );
  }

  if (!form) return null;
  const meta = CONTENT_TYPES[form.type];
  const isMediaType = form.type === "image" || form.type === "video";
  const supportsBackground = form.type === "announcement" || form.type === "promotion";
  const timed = !(form.playFull && (form.type === "video" || form.type === "youtube"));
  const parsedYoutube = form.type === "youtube" ? parseYoutube(form.youtubeUrl) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-w-5xl flex-col gap-0 overflow-hidden p-0 sm:p-0">
        <DialogHeader className="border-b border-border px-5 py-4 sm:px-6">
          <DialogTitle className="flex items-center gap-2.5">
            <ContentTypeIcon type={form.type} className="size-6" />
            {content ? `Editar ${meta.label.toLowerCase()}` : block ? `Novo no bloco: ${meta.label.toLowerCase()}` : `Novo conteúdo: ${meta.label.toLowerCase()}`}
          </DialogTitle>
          <DialogDescription className="sr-only">{meta.description}</DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <form
            id="content-form"
            className="grid content-start gap-4 px-5 py-5 sm:px-6"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            noValidate
          >
            {save.error && <ErrorState error={errorMessage(save.error)} />}

            {form.type === "youtube" && (
              <>
                <Field label="Link do vídeo" htmlFor="yt" error={errors.youtubeUrl} hint="O vídeo precisa permitir incorporação. Vídeos privados não tocam.">
                  <Input
                    id="yt"
                    placeholder="https://www.youtube.com/watch?v=…"
                    value={form.youtubeUrl}
                    onChange={(e) => {
                      const value = e.target.value;
                      const parsed = parseYoutube(value);
                      setForm((f) => (f ? { ...f, youtubeUrl: value, youtubeStart: parsed?.startSeconds ? formatClock(parsed.startSeconds) : f.youtubeStart } : f));
                    }}
                    autoFocus
                  />
                </Field>
                <Field label="Começar em (opcional)" htmlFor="yt-start" error={errors.youtubeStart} hint="Minutos e segundos, como 1:30. Vazio: do início.">
                  <Input id="yt-start" inputMode="numeric" placeholder="0:00" value={form.youtubeStart} onChange={(e) => set("youtubeStart", e.target.value)} className="w-32" />
                </Field>
              </>
            )}
            {parsedYoutube && (
              <div className="flex items-center gap-3 rounded-lg border border-border p-2">
                <img src={youtubeThumbnail(parsedYoutube.videoId)} alt="" className="h-14 rounded aspect-video object-cover" />
                <span className="text-[12.5px] text-muted-foreground">Vídeo {parsedYoutube.videoId}</span>
              </div>
            )}

            {(isMediaType || supportsBackground) && (
              <Field
                label={isMediaType ? (form.type === "image" ? "Imagem" : "Vídeo") : "Imagem de fundo (opcional)"}
                error={errors.media}
                hint={isMediaType && form.type === "image" ? "Ideal: 1920×1080 (16:9). Outros formatos aparecem inteiros, sem cortes." : undefined}
              >
                {form.media ? (
                  <div className="flex items-center gap-3 rounded-lg border border-border p-2">
                    <MediaThumb media={form.media} className="h-14 aspect-video rounded" />
                    <span className="min-w-0 flex-1 truncate text-[13px]">{form.media.original_name}</span>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setPickerOpen(true)}>
                      Trocar
                    </Button>
                    {supportsBackground && (
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Remover imagem" onClick={() => set("media", null)}>
                        <X />
                      </Button>
                    )}
                  </div>
                ) : (
                  <Button type="button" variant="secondary" className="justify-start" onClick={() => setPickerOpen(true)}>
                    <ImageIcon />
                    {form.type === "video" ? "Escolher vídeo" : "Escolher imagem"}
                  </Button>
                )}
              </Field>
            )}

            {(form.type === "announcement" || form.type === "promotion" || form.type === "qrcode") && (
              <Field label={form.type === "qrcode" ? "Chamada (opcional)" : "Título na TV"} htmlFor="headline" error={errors.headline}>
                <Input
                  id="headline"
                  value={form.headline}
                  onChange={(e) => set("headline", e.target.value)}
                  maxLength={140}
                  placeholder={form.type === "promotion" ? "Plano anual" : form.type === "qrcode" ? "Matricule-se pelo app" : "Feriado: abrimos das 8h às 14h"}
                  autoFocus={!content}
                />
              </Field>
            )}
            {form.type === "promotion" && (
              <Field label="Destaque" htmlFor="highlight" error={errors.highlight} hint="Preço ou benefício em letras gigantes.">
                <Input id="highlight" value={form.highlight} onChange={(e) => set("highlight", e.target.value)} maxLength={40} placeholder="R$ 99/mês" />
              </Field>
            )}
            {(form.type === "announcement" || form.type === "promotion") && (
              <>
                <Field label="Texto (opcional)" htmlFor="body" error={errors.body}>
                  <Textarea id="body" value={form.body} onChange={(e) => set("body", e.target.value)} maxLength={600} rows={3} />
                </Field>
                <Field label="Rodapé (opcional)" htmlFor="footer">
                  <Input id="footer" value={form.footer} onChange={(e) => set("footer", e.target.value)} maxLength={80} placeholder="Fale com a recepção" />
                </Field>
              </>
            )}
            {form.type === "quote" && (
              <>
                <Field label="Frase" htmlFor="text" error={errors.text}>
                  <Textarea id="text" value={form.text} onChange={(e) => set("text", e.target.value)} maxLength={280} rows={3} autoFocus={!content} />
                </Field>
                <Field label="Autor (opcional)" htmlFor="author">
                  <Input id="author" value={form.author} onChange={(e) => set("author", e.target.value)} maxLength={80} />
                </Field>
              </>
            )}
            {form.type === "qrcode" && (
              <>
                <Field label="Link do QR Code" htmlFor="url" error={errors.url}>
                  <Input id="url" type="url" value={form.url} onChange={(e) => set("url", e.target.value)} placeholder="https://" />
                </Field>
                <Field label="Texto de apoio (opcional)" htmlFor="caption">
                  <Input id="caption" value={form.caption} onChange={(e) => set("caption", e.target.value)} maxLength={140} placeholder="Aponte a câmera do celular" />
                </Field>
              </>
            )}

            {CREDIT_TYPES.includes(form.type) && (
              <Field label="Crédito na tela (opcional)" htmlFor="credit" error={errors.credit} hint="Aparece no canto de cima, como “@muscleworldct”.">
                <Input id="credit" value={form.credit} onChange={(e) => set("credit", e.target.value)} maxLength={60} placeholder="@perfil" />
              </Field>
            )}

            {QR_TYPES.includes(form.type) && (
              <fieldset className="grid gap-3 rounded-lg border border-border p-3.5">
                <legend className="px-1 text-[13px] font-medium">QR Code no canto (opcional)</legend>
                <Field label="Link" htmlFor="qr-url" error={errors.qrUrl} hint="Para o aluno abrir no celular: site, WhatsApp ou cupom do parceiro.">
                  <Input id="qr-url" type="url" value={form.qrUrl} onChange={(e) => set("qrUrl", e.target.value)} placeholder="https://" />
                </Field>
                {form.qrUrl.trim() && (
                  <Field label="Texto embaixo do QR" htmlFor="qr-label">
                    <Input id="qr-label" value={form.qrLabel} onChange={(e) => set("qrLabel", e.target.value)} maxLength={60} placeholder="Aponte a câmera" />
                  </Field>
                )}
              </fieldset>
            )}

            <Field label="Nome no painel" htmlFor="title" error={errors.title} hint={form.type === "youtube" || isMediaType ? undefined : "Se ficar vazio, usamos o título."}>
              <Input id="title" value={form.title} onChange={(e) => set("title", e.target.value)} maxLength={160} />
            </Field>

            {(form.type === "video" || form.type === "youtube") && (
              <div className="grid gap-2 rounded-lg border border-border p-3.5">
                <label className="flex items-center justify-between gap-3 text-[13.5px]">
                  Tocar até o fim do vídeo
                  <Switch checked={form.playFull} onCheckedChange={(v) => set("playFull", v)} />
                </label>
                <label className="flex items-center justify-between gap-3 text-[13.5px]">
                  Sem som
                  <Switch checked={form.muted} onCheckedChange={(v) => set("muted", v)} />
                </label>
              </div>
            )}

            {timed && (
              <Field label="Tempo na tela (segundos)" htmlFor="duration" error={errors.duration} hint={`Sugestão para ${meta.label.toLowerCase()}: ${meta.defaultDuration} s.`}>
                <Input id="duration" type="number" inputMode="numeric" min={3} max={7200} value={form.duration} onChange={(e) => set("duration", e.target.value)} className="w-32" />
              </Field>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Começa em (opcional)" htmlFor="starts">
                <Input id="starts" type="datetime-local" value={form.startsAt} onChange={(e) => set("startsAt", e.target.value)} />
              </Field>
              <Field label="Termina em (opcional)" htmlFor="ends" error={errors.endsAt}>
                <Input id="ends" type="datetime-local" value={form.endsAt} onChange={(e) => set("endsAt", e.target.value)} />
              </Field>
            </div>

            <label className="flex items-center justify-between gap-3 rounded-lg border border-border px-3.5 py-3 text-[13.5px]">
              <span>
                <span className="block font-medium">Ativo</span>
                <span className="block text-[12.5px] text-muted-foreground">Desligado, sai de todas as TVs sem ser excluído.</span>
              </span>
              <Switch checked={form.isActive} onCheckedChange={(v) => set("isActive", v)} />
            </label>
          </form>

          <aside className="border-t border-border bg-background/50 px-5 py-5 sm:px-6 lg:sticky lg:top-0 lg:self-start lg:border-l lg:border-t-0">
            <p className="mb-2 text-[12.5px] text-muted-foreground">Como aparece na TV</p>
            <ContentPreview item={previewItem} brand={brand} />
          </aside>
        </div>

        <DialogFooter className="border-t border-border px-5 py-4 sm:px-6">
          {!content && (
            <Button type="button" variant="ghost" className="sm:mr-auto" onClick={() => setForm(null)}>
              Trocar tipo
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="content-form" loading={save.isPending}>
            {content ? "Salvar conteúdo" : block ? "Adicionar ao bloco" : "Criar conteúdo"}
          </Button>
        </DialogFooter>

        <MediaPicker
          gymId={gym.id}
          kind={form.type === "video" ? "video" : "image"}
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          onSelect={(m) => {
            setForm((f) => {
              if (!f) return f;
              const next = { ...f, media: m };
              if (f.type === "video" && m.duration_seconds) next.duration = String(Math.max(3, Math.round(Number(m.duration_seconds))));
              return next;
            });
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
