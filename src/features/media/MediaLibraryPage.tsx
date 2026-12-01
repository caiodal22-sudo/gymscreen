import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Film, ImagePlus, Images, Play, Trash2, Upload } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CONTENT_TYPES } from "@/domain/content-types";
import type { MediaAsset } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { formatBytes, formatClock, formatDate } from "@/lib/format";
import { mediaPublicUrl } from "@/lib/media-url";
import { deleteMedia, titleFromFileName, uploadMedia, validateFile } from "@/lib/media-upload";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { useCurrentGym } from "../gym/GymProvider";
import { keys, usageCount, useMedia } from "../queries";

interface UploadJob {
  id: string;
  name: string;
  progress: number;
  error?: string;
  done?: boolean;
}

export function MediaThumb({ media, className }: { media: MediaAsset; className?: string }) {
  const src = mediaPublicUrl(media.kind === "image" ? media.storage_path : media.thumbnail_path);
  return (
    <div className={cn("relative overflow-hidden bg-background", className)}>
      {src ? (
        <img src={src} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <div className="grid size-full place-items-center text-subtle-foreground">
          <Film className="size-6" />
        </div>
      )}
      {media.kind === "video" && (
        <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white tabular">
          <Play className="size-3 fill-current" />
          {media.duration_seconds ? formatClock(Number(media.duration_seconds)) : "Vídeo"}
        </span>
      )}
    </div>
  );
}

/** Envia arquivos e (opcionalmente) cria um conteúdo para cada um. */
export function useUploader(gymId: string, createContent: boolean) {
  const queryClient = useQueryClient();
  const [jobs, setJobs] = useState<UploadJob[]>([]);

  const upload = useCallback(
    async (files: File[]) => {
      const batch = files.map((f) => ({ file: f, job: { id: `${f.name}-${f.size}-${Math.random()}`, name: f.name, progress: 0 } as UploadJob }));
      setJobs((prev) => [...batch.map((b) => b.job), ...prev.filter((j) => !j.done)]);
      const update = (id: string, patch: Partial<UploadJob>) =>
        setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...patch } : j)));

      for (const { file, job } of batch) {
        const problem = validateFile(file);
        if (problem) {
          update(job.id, { error: problem });
          continue;
        }
        try {
          const { media } = await uploadMedia(gymId, file, (p) => update(job.id, { progress: p }));
          if (createContent) {
            const type = media.kind;
            const { error } = await supabase.from("contents").insert({
              gym_id: gymId,
              type,
              title: titleFromFileName(file.name),
              media_id: media.id,
              duration_seconds: type === "video" ? Math.max(3, Math.min(7200, Math.round(Number(media.duration_seconds) || 30))) : CONTENT_TYPES.image.defaultDuration,
              play_full: type === "video",
            });
            if (error) throw error;
          }
          update(job.id, { progress: 1, done: true });
        } catch (e) {
          update(job.id, { error: errorMessage(e) });
        }
      }
      void queryClient.invalidateQueries({ queryKey: keys.media(gymId) });
      void queryClient.invalidateQueries({ queryKey: keys.contents(gymId) });
      setTimeout(() => setJobs((prev) => prev.filter((j) => !j.done)), 4000);
    },
    [gymId, createContent, queryClient],
  );

  return { jobs, upload, dismiss: (id: string) => setJobs((prev) => prev.filter((j) => j.id !== id)) };
}

export function UploadProgress({ jobs, onDismiss }: { jobs: UploadJob[]; onDismiss: (id: string) => void }) {
  if (jobs.length === 0) return null;
  return (
    <ul className="grid gap-2" aria-live="polite">
      {jobs.map((job) => (
        <li key={job.id} className="rounded-lg border border-border bg-surface px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-3 text-[13px]">
            <span className="truncate">{job.name}</span>
            {job.error ? (
              <button type="button" className="shrink-0 text-muted-foreground hover:text-foreground cursor-pointer" onClick={() => onDismiss(job.id)}>
                Dispensar
              </button>
            ) : (
              <span className="shrink-0 text-muted-foreground tabular">{job.done ? "Enviado" : `${Math.round(job.progress * 100)}%`}</span>
            )}
          </div>
          {job.error ? (
            <p className="mt-1 text-[12.5px] text-[#f08a85]">{job.error}</p>
          ) : (
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-raised">
              <div className="h-full rounded-full bg-foreground transition-[width]" style={{ width: `${Math.round(job.progress * 100)}%` }} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function MediaLibraryPage() {
  const gym = useCurrentGym();
  const media = useMedia(gym.id);
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"all" | "image" | "video">("all");
  const [createContent, setCreateContent] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [removing, setRemoving] = useState<MediaAsset | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { jobs, upload, dismiss } = useUploader(gym.id, createContent);

  const remove = useMutation({
    mutationFn: deleteMedia,
    onSuccess: () => {
      toast.success("Arquivo excluído");
      setRemoving(null);
      void queryClient.invalidateQueries({ queryKey: keys.media(gym.id) });
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      setRemoving(null);
    },
  });

  const list = (media.data ?? []).filter((m) => filter === "all" || m.kind === filter);
  const totalBytes = (media.data ?? []).reduce((s, m) => s + Number(m.size_bytes), 0);

  const onFiles = (files: FileList | null) => {
    if (files && files.length > 0) void upload(Array.from(files));
  };

  return (
    <>
      <PageHeader
        title="Biblioteca de mídia"
        description={
          media.data
            ? `${media.data.length} ${media.data.length === 1 ? "arquivo" : "arquivos"}, ${formatBytes(totalBytes)} no total. As TVs baixam e guardam tudo para tocar mesmo sem internet.`
            : "Imagens e vídeos da academia."
        }
        actions={
          <Button onClick={() => inputRef.current?.click()}>
            <Upload />
            Enviar arquivos
          </Button>
        }
      />
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"
        className="sr-only"
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          onFiles(e.dataTransfer.files);
        }}
        className={cn(
          "mb-6 flex flex-col gap-3 rounded-xl border border-dashed border-input px-5 py-5 transition-colors sm:flex-row sm:items-center sm:justify-between",
          dragging && "border-accent bg-accent/5",
        )}
      >
        <div className="flex items-center gap-3">
          <ImagePlus className="size-5 shrink-0 text-muted-foreground" />
          <p className="text-[13.5px] text-muted-foreground">
            Arraste arquivos para cá. Imagens até 20 MB (ideal 1920×1080), vídeos MP4 até 200 MB.
          </p>
        </div>
        <label className="flex shrink-0 items-center gap-2.5 text-[13px]">
          <Switch checked={createContent} onCheckedChange={setCreateContent} />
          Criar conteúdo para cada arquivo
        </label>
      </div>

      <div className="mb-6">
        <UploadProgress jobs={jobs} onDismiss={dismiss} />
      </div>

      <Tabs value={filter} onValueChange={(v) => setFilter(v as typeof filter)}>
        <TabsList className="mb-5">
          <TabsTrigger value="all">Tudo</TabsTrigger>
          <TabsTrigger value="image">Imagens</TabsTrigger>
          <TabsTrigger value="video">Vídeos</TabsTrigger>
        </TabsList>
      </Tabs>

      {media.error && <ErrorState error={errorMessage(media.error)} onRetry={() => void media.refetch()} />}

      {media.isLoading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="aspect-video" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={Images}
          title={filter === "all" ? "Nenhum arquivo ainda" : filter === "image" ? "Nenhuma imagem" : "Nenhum vídeo"}
          description="Envie artes de promoções, fotos da academia ou vídeos institucionais."
          action={
            <Button variant="secondary" onClick={() => inputRef.current?.click()}>
              <Upload />
              Enviar arquivos
            </Button>
          }
        />
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {list.map((m) => {
            const uses = usageCount(m);
            return (
              <li key={m.id} className="group overflow-hidden rounded-lg border border-border bg-surface">
                <MediaThumb media={m} className="aspect-video" />
                <div className="flex items-start justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium" title={m.original_name ?? undefined}>
                      {m.original_name ?? "Sem nome"}
                    </p>
                    <p className="mt-0.5 text-[12px] text-muted-foreground tabular">
                      {[m.width && m.height ? `${m.width}×${m.height}` : null, formatBytes(Number(m.size_bytes)), formatDate(m.created_at)]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                    <p className="mt-0.5 text-[12px] text-subtle-foreground">
                      {uses === 0 ? "Não usado" : uses === 1 ? "Usado em 1 conteúdo" : `Usado em ${uses} conteúdos`}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Excluir ${m.original_name ?? "arquivo"}`}
                    onClick={() => setRemoving(m)}
                    disabled={uses > 0}
                    title={uses > 0 ? "Exclua os conteúdos que usam este arquivo antes" : undefined}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Excluir arquivo?"
        description="O arquivo é apagado do armazenamento e some do cache das TVs na próxima atualização."
        confirmLabel="Excluir arquivo"
        destructive
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </>
  );
}
