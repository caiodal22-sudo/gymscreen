import { useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { MediaAsset } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { uploadMedia } from "@/lib/media-upload";
import { cn } from "@/lib/utils";
import { MediaThumb } from "../media/MediaLibraryPage";
import { keys, useMedia } from "../queries";

export function MediaPicker({
  gymId,
  kind,
  open,
  onOpenChange,
  onSelect,
}: {
  gymId: string;
  kind: "image" | "video";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (media: MediaAsset) => void;
}) {
  const media = useMedia(gymId);
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = (media.data ?? []).filter((m) => m.kind === kind);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setProgress(0);
    try {
      const { media: created } = await uploadMedia(gymId, file, setProgress);
      await queryClient.invalidateQueries({ queryKey: keys.media(gymId) });
      onSelect(created);
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setProgress(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{kind === "image" ? "Escolher imagem" : "Escolher vídeo"}</DialogTitle>
          <DialogDescription>Da biblioteca da academia, ou envie um arquivo novo.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={() => inputRef.current?.click()} loading={progress !== null}>
            <Upload />
            {progress !== null ? `Enviando ${Math.round(progress * 100)}%` : "Enviar do computador"}
          </Button>
          {error && <span className="text-[13px] text-[#f08a85]">{error}</span>}
          <input
            ref={inputRef}
            type="file"
            className="sr-only"
            accept={kind === "image" ? "image/jpeg,image/png,image/webp,image/gif" : "video/mp4,video/webm"}
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
        {media.isLoading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="aspect-video" />
            ))}
          </div>
        ) : list.length === 0 ? (
          <EmptyState title={kind === "image" ? "Nenhuma imagem na biblioteca" : "Nenhum vídeo na biblioteca"} description="Envie o primeiro arquivo pelo botão acima." />
        ) : (
          <ul className="grid max-h-[50dvh] grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3">
            {list.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => {
                    onSelect(m);
                    onOpenChange(false);
                  }}
                  className={cn(
                    "w-full overflow-hidden rounded-lg border border-border text-left transition-colors hover:border-foreground cursor-pointer focus-visible:outline-2 focus-visible:outline-ring",
                  )}
                >
                  <MediaThumb media={m} className="aspect-video" />
                  <span className="block truncate px-2.5 py-2 text-[12.5px]">{m.original_name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
