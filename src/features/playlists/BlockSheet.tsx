import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Library, PenLine, Plus, QrCode, Search, Trash2, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ContentTypeIcon } from "@/components/ContentTypeIcon";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { BLOCK_SOURCE_ORDER, BLOCK_SOURCES, normalizeHandle } from "@/domain/blocks";
import { CONTENT_TYPES } from "@/domain/content-types";
import { contentStatus } from "@/domain/playlist";
import type { BlockSource, Content, ContentType, PlaylistItem, PlaylistItemContent } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { formatClock, parseClock } from "@/lib/format";
import { parseYoutube, youtubeThumbnail } from "@/lib/youtube";
import { cn } from "@/lib/utils";
import { ContentFormDialog, type TargetBlock } from "../contents/ContentFormDialog";
import { BlockFeeds } from "./BlockFeeds";
import { MediaThumb } from "../media/MediaLibraryPage";
import { fetchYoutubeTitle, useBlockUploader, useRoteiroMutations, type BlockPatch } from "./useRoteiro";

const STATUS_NOTE = { scheduled: "Agendado", expired: "Encerrado", inactive: "Desativado" } as const;

export function blockNumber(index: number) {
  return String(index + 1).padStart(2, "0");
}

export function blockDisplayTitle(block: PlaylistItem): string {
  return block.title ?? block.contents[0]?.content?.title ?? "Bloco sem nome";
}

/** Miniatura 16:9 de um conteúdo (arquivo, YouTube ou tipo). */
export function ContentThumb({ content, className }: { content: Content; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (content.media && (content.type === "image" || content.type === "video")) {
    return <MediaThumb media={content.media} className={cn("aspect-video rounded", className)} />;
  }
  if (content.type === "youtube" && content.data.video_id && !broken) {
    return (
      <img
        src={youtubeThumbnail(String(content.data.video_id))}
        alt=""
        loading="lazy"
        onError={() => setBroken(true)}
        className={cn("aspect-video rounded object-cover", className)}
      />
    );
  }
  return (
    <span
      className={cn("grid aspect-video place-items-center rounded bg-background", className)}
      style={{ boxShadow: `inset 0 -3px 0 ${CONTENT_TYPES[content.type].plate}` }}
    >
      <ContentTypeIcon type={content.type} className="size-6 border-0 bg-transparent" />
    </span>
  );
}

function SortableLink({
  link,
  onToggle,
  onRemove,
  onEdit,
}: {
  link: PlaylistItemContent;
  onToggle: (enabled: boolean) => void;
  onRemove: () => void;
  onEdit: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: link.id });
  const content = link.content!;
  const status = contentStatus(content);
  const extras = [
    content.data.credit ? String(content.data.credit) : null,
    content.data.qr_url ? "QR Code" : null,
    content.type === "youtube" && content.data.start_seconds ? `começa em ${formatClock(Number(content.data.start_seconds))}` : null,
  ].filter(Boolean);

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex items-center gap-2 bg-surface py-2 pl-1 pr-2",
        isDragging && "z-10 rounded-lg shadow-2xl ring-1 ring-input",
        !link.is_enabled && "opacity-55",
      )}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        className="grid size-8 shrink-0 cursor-grab touch-none place-items-center rounded-md text-subtle-foreground hover:bg-raised hover:text-foreground active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-ring"
        aria-label={`Mover ${content.title}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </button>
      <ContentThumb content={content} className="h-10 shrink-0" />
      <div className="min-w-0 flex-1">
        <button type="button" onClick={onEdit} className="block max-w-full cursor-pointer truncate text-left text-[13.5px] font-medium underline-offset-4 hover:underline">
          {content.title}
        </button>
        <p className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-muted-foreground">
          <span>{CONTENT_TYPES[content.type].label}</span>
          {content.feed_id && (
            <Badge variant="default" className="px-1.5 py-0">
              Automático
            </Badge>
          )}
          {extras.length > 0 && <span className="truncate">· {extras.join(" · ")}</span>}
          {status !== "live" && (
            <Badge variant={status === "scheduled" ? "warning" : "muted"} className="px-1">
              {STATUS_NOTE[status]}
            </Badge>
          )}
        </p>
      </div>
      <Switch checked={link.is_enabled} onCheckedChange={onToggle} aria-label={link.is_enabled ? `Pular ${content.title}` : `Incluir ${content.title}`} />
      {/* Item automático volta na próxima atualização; para tirar, desligue. */}
      {content.feed_id ? (
        <span className="size-7 shrink-0" aria-hidden />
      ) : (
        <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label={`Tirar ${content.title} do bloco`}>
          <Trash2 />
        </Button>
      )}
    </li>
  );
}

function YouTubeQuickAdd({ onAdd, busy }: { onAdd: (input: { videoId: string; start: number | null }) => Promise<void>; busy: boolean }) {
  const [url, setUrl] = useState("");
  const [start, setStart] = useState("");
  const [error, setError] = useState<string | null>(null);
  const parsed = parseYoutube(url);

  const submit = async () => {
    setError(null);
    if (!parsed) return setError("Cole o link de um vídeo do YouTube.");
    const s = parseClock(start);
    if (s !== null && Number.isNaN(s)) return setError("Começar em: use minutos e segundos, como 1:30.");
    try {
      await onAdd({ videoId: parsed.videoId, start: s ?? parsed.startSeconds ?? null });
      setUrl("");
      setStart("");
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex gap-2">
        <Input
          aria-label="Link do vídeo do YouTube"
          placeholder="Cole o link do YouTube"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            const p = parseYoutube(e.target.value);
            if (p?.startSeconds) setStart(formatClock(p.startSeconds));
          }}
          className="min-w-0 flex-1"
        />
        <Input aria-label="Começar em (minutos:segundos)" placeholder="0:00" value={start} onChange={(e) => setStart(e.target.value)} inputMode="numeric" className="w-20 text-center tabular" />
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" loading={busy} disabled={!url.trim()}>
          <Plus />
          Adicionar vídeo
        </Button>
        {parsed && !error && <img src={youtubeThumbnail(parsed.videoId)} alt="" className="h-8 rounded aspect-video object-cover" />}
        {error && (
          <p className="text-[12.5px] text-destructive" role="alert">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}

function UploadQuickAdd({
  block,
  onUpload,
  jobs,
  onDismiss,
}: {
  block: PlaylistItem;
  onUpload: (files: File[], extras: Record<string, string | undefined>) => void;
  jobs: ReturnType<typeof useBlockUploader>["jobs"];
  onDismiss: (id: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const isAd = block.source === "ad";
  const [qrUrl, setQrUrl] = useState("");
  const [qrLabel, setQrLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const uploading = jobs.some((j) => !j.done && !j.error);

  const pick = () => {
    setError(null);
    if (isAd && qrUrl.trim() && !/^https?:\/\/\S+$/i.test(qrUrl.trim())) {
      setError("Link do QR Code: informe o endereço completo, começando com https://");
      return;
    }
    inputRef.current?.click();
  };

  return (
    <div className="grid gap-2">
      {isAd && (
        <div className="grid gap-2 sm:grid-cols-[1fr_9rem]">
          <Input aria-label="Link do QR Code (opcional)" type="url" placeholder="Link do QR Code (opcional)" value={qrUrl} onChange={(e) => setQrUrl(e.target.value)} />
          <Input aria-label="Texto do QR Code" placeholder="Aponte a câmera" value={qrLabel} onChange={(e) => setQrLabel(e.target.value)} maxLength={60} />
        </div>
      )}
      <div>
        <Button type="button" size="sm" variant={block.source === "ad" || block.source === "instagram" || block.source === "media" ? "default" : "secondary"} onClick={pick} loading={uploading}>
          <Upload />
          {isAd ? "Enviar arte do parceiro" : block.source === "instagram" ? "Enviar foto ou vídeo do post" : "Enviar fotos ou vídeos"}
        </Button>
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple={!isAd}
        className="sr-only"
        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (!files.length) return;
          onUpload(files, {
            credit: block.source === "instagram" ? (block.source_handle ?? undefined) : undefined,
            qr_url: isAd ? qrUrl.trim() || undefined : undefined,
            qr_label: isAd && qrUrl.trim() ? qrLabel.trim() || undefined : undefined,
          });
          if (isAd) {
            setQrUrl("");
            setQrLabel("");
          }
        }}
      />
      {error && (
        <p className="text-[12.5px] text-destructive" role="alert">
          {error}
        </p>
      )}
      {jobs.length > 0 && (
        <ul className="grid gap-1.5" aria-live="polite">
          {jobs.map((job) => (
            <li key={job.id} className="rounded-md border border-border px-3 py-2 text-[12.5px]">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate">{job.name}</span>
                {job.error ? (
                  <button type="button" className="shrink-0 cursor-pointer text-muted-foreground hover:text-foreground" onClick={() => onDismiss(job.id)}>
                    Dispensar
                  </button>
                ) : (
                  <span className="shrink-0 text-muted-foreground tabular">{job.done ? "No bloco" : `${Math.round(job.progress * 100)}%`}</span>
                )}
              </div>
              {job.error && <p className="mt-1 text-[#f08a85]">{job.error}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LibraryPicker({
  open,
  onOpenChange,
  contents,
  inBlock,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contents: Content[];
  inBlock: Set<string>;
  onPick: (content: Content) => void;
}) {
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const list = contents.filter((c) => !term || c.title.toLowerCase().includes(term));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Escolher da biblioteca</DialogTitle>
          <DialogDescription>Toque para colocar no bloco. O mesmo conteúdo pode estar em vários blocos.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle-foreground" />
          <Input autoFocus placeholder="Buscar" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" aria-label="Buscar conteúdo" />
        </div>
        <ul className="-mx-2 max-h-[50dvh] overflow-y-auto">
          {list.map((c) => {
            const already = inBlock.has(c.id);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={already}
                  onClick={() => onPick(c)}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-raised disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <ContentThumb content={c} className="h-9 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">{c.title}</span>
                    <span className="block text-[12px] text-muted-foreground">
                      {CONTENT_TYPES[c.type].label}
                      {already ? ", já está no bloco" : ""}
                    </span>
                  </span>
                  {!already && <Plus className="size-4 shrink-0 text-muted-foreground" />}
                </button>
              </li>
            );
          })}
          {list.length === 0 && <p className="px-3 py-6 text-[13px] text-muted-foreground">Nenhum conteúdo encontrado.</p>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** Painel lateral de um bloco: configuração, conteúdos e adição rápida. */
export function BlockSheet({
  block,
  index,
  playlistId,
  gymId,
  contents,
  open,
  onOpenChange,
  onLocalChange,
}: {
  block: PlaylistItem | null;
  index: number;
  playlistId: string;
  gymId: string;
  contents: Content[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Atualização otimista no editor antes do servidor responder. */
  onLocalChange: (blockId: string, patch: Partial<PlaylistItem>) => void;
}) {
  const m = useRoteiroMutations(playlistId, gymId);
  const uploader = useBlockUploader(gymId, m.refresh);
  const [title, setTitle] = useState("");
  const [purpose, setPurpose] = useState("");
  const [handle, setHandle] = useState("");
  const [duration, setDuration] = useState("");
  const [fieldError, setFieldError] = useState<Partial<Record<"handle" | "duration" | "title", string>>>({});
  const [form, setForm] = useState<{ type: ContentType | null; content: Content | null } | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const blockId = block?.id;
  useEffect(() => {
    if (!block) return;
    setTitle(block.title ?? "");
    setPurpose(block.purpose ?? "");
    setHandle(block.source_handle ?? "");
    setDuration(block.duration_seconds?.toString() ?? "");
    setFieldError({});
    // Só ao trocar de bloco ou abrir: edições em andamento não são sobrescritas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blockId, open]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const links = useMemo(() => (block?.contents ?? []).filter((l) => l.content), [block]);
  const inBlock = useMemo(() => new Set(links.map((l) => l.content_id)), [links]);

  if (!block) return null;
  const meta = BLOCK_SOURCES[block.source];

  const patch = (p: BlockPatch) => {
    onLocalChange(block.id, p);
    m.updateBlock.mutate({ id: block.id, patch: p });
  };

  const commitTitle = () => {
    const t = title.trim();
    if (t.length > 80) return setFieldError((e) => ({ ...e, title: "Use até 80 caracteres." }));
    setFieldError((e) => ({ ...e, title: undefined }));
    if ((t || null) !== block.title) patch({ title: t || null });
  };
  const commitPurpose = () => {
    const v = purpose.trim().slice(0, 160);
    if ((v || null) !== block.purpose) patch({ purpose: v || null });
  };
  const commitHandle = () => {
    if (!handle.trim()) {
      setFieldError((e) => ({ ...e, handle: undefined }));
      if (block.source_handle) patch({ source_handle: null });
      return;
    }
    const h = normalizeHandle(handle);
    if (!h) return setFieldError((e) => ({ ...e, handle: "Use o @ do perfil, como @muscleworldct." }));
    setFieldError((e) => ({ ...e, handle: undefined }));
    setHandle(h);
    if (h !== block.source_handle) patch({ source_handle: h });
  };
  const commitDuration = () => {
    const v = duration.trim();
    if (!v) {
      setFieldError((e) => ({ ...e, duration: undefined }));
      if (block.duration_seconds !== null) patch({ duration_seconds: null });
      return;
    }
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 3 || n > 7200) return setFieldError((e) => ({ ...e, duration: "Entre 3 e 7200 segundos." }));
    setFieldError((e) => ({ ...e, duration: undefined }));
    if (n !== block.duration_seconds) patch({ duration_seconds: n });
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = links.findIndex((l) => l.id === active.id);
    const to = links.findIndex((l) => l.id === over.id);
    const next = arrayMove(links, from, to).map((l, i) => ({ ...l, position: i }));
    onLocalChange(block.id, { contents: next });
    m.reorderLinks.mutate({ blockId: block.id, ids: next.map((l) => l.id) });
  };

  const addYoutube = async ({ videoId, start }: { videoId: string; start: number | null }) => {
    const fetched = await fetchYoutubeTitle(videoId);
    await m.createInBlock.mutateAsync({
      blockId: block.id,
      content: {
        type: "youtube",
        title: fetched ?? `Vídeo do YouTube ${videoId}`,
        data: { video_id: videoId, muted: true, ...(start ? { start_seconds: start } : {}) },
        play_full: false,
      },
    });
    toast.success(fetched ? `“${fetched}” no bloco` : "Vídeo no bloco");
  };

  const target: TargetBlock = {
    id: block.id,
    title: block.title,
    source: block.source,
    sourceHandle: block.source_handle,
    durationSeconds: block.duration_seconds,
  };
  const hasVideo = links.some((l) => l.content?.type === "video" || l.content?.type === "youtube");
  const showResume = hasVideo || block.source === "youtube" || block.source === "instagram" || block.source === "media";
  const enabledCount = links.filter((l) => l.is_enabled).length;

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          className="w-[min(100vw,540px)]"
          aria-describedby={undefined}
          // Não foca o nome do bloco ao abrir: no celular isso abriria o teclado.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
        >
          <div className="border-b border-border px-5 pb-4 pt-5">
            <p className="text-[12.5px] text-muted-foreground tabular">Bloco {blockNumber(index)}</p>
            <SheetTitle asChild>
              <h2 className="sr-only">{blockDisplayTitle(block)}</h2>
            </SheetTitle>
            <SheetDescription className="sr-only">Configuração e conteúdos do bloco</SheetDescription>
            <label className="sr-only" htmlFor="block-title">
              Nome do bloco
            </label>
            <Input
              id="block-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              maxLength={80}
              placeholder={block.contents[0]?.content?.title ?? "Nome do bloco"}
              className="mt-1 h-auto border-transparent bg-transparent px-0 py-0.5 text-[20px] font-bold shadow-none hover:border-input focus-visible:border-input focus-visible:px-2"
            />
            {fieldError.title && <p className="text-[12.5px] text-destructive">{fieldError.title}</p>}
            <label className="sr-only" htmlFor="block-purpose">
              Objetivo
            </label>
            <Input
              id="block-purpose"
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              onBlur={commitPurpose}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              maxLength={160}
              placeholder="Objetivo do bloco (opcional)"
              className="h-auto border-transparent bg-transparent px-0 py-0.5 text-[13.5px] text-muted-foreground shadow-none hover:border-input focus-visible:border-input focus-visible:px-2"
            />
          </div>

          <div className="flex-1 overflow-y-auto">
            <section className="grid gap-4 border-b border-border px-5 py-5" aria-label="Configuração do bloco">
              <div className="grid gap-1.5">
                <p className="text-[13px] font-medium" id="block-source-label">
                  Fonte
                </p>
                <ToggleGroup
                  type="single"
                  value={block.source}
                  aria-labelledby="block-source-label"
                  onValueChange={(v) => v && v !== block.source && patch({ source: v as BlockSource })}
                >
                  {BLOCK_SOURCE_ORDER.map((s) => (
                    <ToggleGroupItem key={s} value={s}>
                      {BLOCK_SOURCES[s].label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <p className="text-[12.5px] text-muted-foreground">{meta.hint}</p>
              </div>

              {block.source === "instagram" && (
                <Field label="Perfil do Instagram" htmlFor="block-handle" error={fieldError.handle} hint="Aparece como crédito na tela em fotos e vídeos deste bloco.">
                  <Input
                    id="block-handle"
                    value={handle}
                    onChange={(e) => setHandle(e.target.value)}
                    onBlur={commitHandle}
                    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                    placeholder="@muscleworldct"
                    className="max-w-64"
                  />
                </Field>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Tempo na tela (segundos)"
                  htmlFor="block-duration"
                  error={fieldError.duration}
                  hint={block.duration_seconds ? "Vale para cada item do bloco." : "Vazio: cada item usa o próprio tempo."}
                >
                  <Input
                    id="block-duration"
                    value={duration}
                    onChange={(e) => setDuration(e.target.value.replace(/\D/g, ""))}
                    onBlur={commitDuration}
                    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                    inputMode="numeric"
                    className="w-24 tabular"
                  />
                </Field>
                <div className="grid content-start gap-1.5">
                  <p className="text-[13px] font-medium" id="block-rotation-label">
                    A cada volta
                  </p>
                  <ToggleGroup
                    type="single"
                    value={block.rotation}
                    aria-labelledby="block-rotation-label"
                    onValueChange={(v) => v && v !== block.rotation && patch({ rotation: v as PlaylistItem["rotation"] })}
                  >
                    <ToggleGroupItem value="sequential">Próximo da lista</ToggleGroupItem>
                    <ToggleGroupItem value="shuffle">Sorteado</ToggleGroupItem>
                  </ToggleGroup>
                </div>
              </div>

              {showResume && (
                <label className="flex items-center justify-between gap-3 rounded-lg border border-border px-3.5 py-3 text-[13.5px]">
                  <span>
                    <span className="block font-medium">Vídeos continuam de onde pararam</span>
                    <span className="block text-[12.5px] text-muted-foreground">
                      {block.duration_seconds
                        ? `Um vídeo longo aparece em trechos de ${block.duration_seconds} s, volta após volta.`
                        : "Um vídeo longo aparece em trechos, volta após volta."}
                    </span>
                  </span>
                  <Switch checked={block.resume} onCheckedChange={(v) => patch({ resume: v })} />
                </label>
              )}
            </section>

            <BlockFeeds block={block} gymId={gymId} onChanged={m.refresh} />

            <section className="px-5 py-5" aria-labelledby="block-items-title">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h3 id="block-items-title" className="text-[14px] font-semibold">
                  Itens do bloco
                </h3>
                <p className="text-[12.5px] text-muted-foreground">
                  {enabledCount === 0
                    ? "Vazio: a TV pula este bloco"
                    : enabledCount === 1
                      ? "1 item, repete toda volta"
                      : `${enabledCount} itens, um por volta`}
                </p>
              </div>

              {links.length > 0 && (
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                  <SortableContext items={links.map((l) => l.id)} strategy={verticalListSortingStrategy}>
                    <ol className="mb-4 divide-y divide-border overflow-hidden rounded-lg border border-border">
                      {links.map((link) => (
                        <SortableLink
                          key={link.id}
                          link={link}
                          onToggle={(enabled) => {
                            onLocalChange(block.id, { contents: block.contents.map((l) => (l.id === link.id ? { ...l, is_enabled: enabled } : l)) });
                            m.updateLink.mutate({ id: link.id, is_enabled: enabled });
                          }}
                          onRemove={() => {
                            onLocalChange(block.id, { contents: block.contents.filter((l) => l.id !== link.id) });
                            m.removeLink.mutate(link.id);
                          }}
                          onEdit={() => setForm({ type: null, content: link.content! })}
                        />
                      ))}
                    </ol>
                  </SortableContext>
                </DndContext>
              )}

              <div className="grid gap-3 rounded-lg bg-background/60 p-3.5">
                <p className="text-[13px] font-medium">Adicionar</p>
                {block.source === "youtube" && <YouTubeQuickAdd busy={m.createInBlock.isPending} onAdd={addYoutube} />}
                {(block.source === "instagram" || block.source === "ad" || block.source === "media") && (
                  <UploadQuickAdd
                    block={block}
                    jobs={uploader.jobs}
                    onDismiss={uploader.dismiss}
                    onUpload={(files, extras) => void uploader.upload(block, files, extras)}
                  />
                )}
                {block.source === "instagram" && (
                  <p className="text-[12.5px] text-muted-foreground">
                    Puxar os posts sozinho exige conectar o Instagram da academia (conta profissional ligada a uma Página do Facebook).
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {block.source === "announcement" && (
                    <Button size="sm" onClick={() => setForm({ type: "announcement", content: null })}>
                      <PenLine />
                      Escrever comunicado
                    </Button>
                  )}
                  {block.source === "ad" && (
                    <Button size="sm" variant="secondary" onClick={() => setForm({ type: "promotion", content: null })}>
                      <QrCode />
                      Anúncio em texto
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => setForm({ type: null, content: null })}>
                    <Plus />
                    {block.source === "mixed" ? "Criar conteúdo" : "Outro tipo"}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setLibraryOpen(true)}>
                    <Library />
                    Da biblioteca
                  </Button>
                </div>
              </div>
            </section>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3">
            <Button variant="ghost" size="sm" className="text-[#f08a85] hover:text-[#f08a85]" onClick={() => setConfirmDelete(true)}>
              <Trash2 />
              Excluir bloco
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onOpenChange(false)}>
              Pronto
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <ContentFormDialog
        open={Boolean(form)}
        onOpenChange={(o) => !o && setForm(null)}
        content={form?.content ?? null}
        initialType={form?.type ?? null}
        block={form?.content ? null : target}
        allowedTypes={meta.types}
        onSaved={() => m.refresh()}
      />
      <LibraryPicker
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        contents={contents}
        inBlock={inBlock}
        onPick={(c) => {
          m.addFromLibrary.mutate(
            { block, contentId: c.id },
            { onSuccess: () => toast.success(`“${c.title}” no bloco`) },
          );
        }}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Excluir o bloco “${blockDisplayTitle(block)}”?`}
        description="Os conteúdos continuam na biblioteca e nas outras playlists."
        confirmLabel="Excluir bloco"
        destructive
        loading={m.deleteBlock.isPending}
        onConfirm={() =>
          m.deleteBlock.mutate(block.id, {
            onSuccess: () => {
              setConfirmDelete(false);
              onOpenChange(false);
              toast.success("Bloco excluído");
            },
          })
        }
      />
    </>
  );
}
