import type { MediaAsset } from "@/domain/types";
import { env } from "./env";
import { MEDIA_BUCKET } from "./media-url";
import { supabase } from "./supabase";
import { uuid } from "./utils";

export const ACCEPTED_TYPES: Record<string, { kind: "image" | "video"; ext: string }> = {
  "image/jpeg": { kind: "image", ext: "jpg" },
  "image/png": { kind: "image", ext: "png" },
  "image/webp": { kind: "image", ext: "webp" },
  "image/gif": { kind: "image", ext: "gif" },
  "video/mp4": { kind: "video", ext: "mp4" },
  "video/webm": { kind: "video", ext: "webm" },
};

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

export function validateFile(file: File): string | null {
  const type = ACCEPTED_TYPES[file.type];
  if (!type) {
    if (file.type === "video/quicktime") return "Vídeos .mov não tocam em todas as TVs. Exporte em MP4 (H.264).";
    return "Formato não suportado. Use JPG, PNG, WEBP, GIF, MP4 ou WEBM.";
  }
  const max = type.kind === "image" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (file.size > max) {
    return type.kind === "image"
      ? "Imagem acima de 20 MB. Exporte em JPG com resolução de até 3840×2160."
      : "Vídeo acima de 200 MB. Exporte em MP4 1080p para reduzir o tamanho.";
  }
  return null;
}

interface Probe {
  width: number | null;
  height: number | null;
  duration: number | null;
  thumbnail: Blob | null;
}

function probeImage(file: File): Promise<Probe> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight, duration: null, thumbnail: null });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      resolve({ width: null, height: null, duration: null, thumbnail: null });
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

/** Lê duração e dimensões do vídeo e captura um quadro como miniatura. */
function probeVideo(file: File): Promise<Probe> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    let settled = false;
    const done = (p: Probe) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(p);
    };
    const timeout = window.setTimeout(() => done({ width: null, height: null, duration: null, thumbnail: null }), 15000);

    video.onloadedmetadata = () => {
      video.currentTime = Math.min(1, (video.duration || 2) / 2);
    };
    video.onseeked = () => {
      const width = video.videoWidth || null;
      const height = video.videoHeight || null;
      const duration = Number.isFinite(video.duration) ? video.duration : null;
      const canvas = document.createElement("canvas");
      const scale = width ? Math.min(1, 640 / width) : 1;
      canvas.width = Math.round((width ?? 640) * scale);
      canvas.height = Math.round((height ?? 360) * scale);
      try {
        canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            window.clearTimeout(timeout);
            done({ width, height, duration, thumbnail: blob });
          },
          "image/jpeg",
          0.8,
        );
      } catch {
        window.clearTimeout(timeout);
        done({ width, height, duration, thumbnail: null });
      }
    };
    video.onerror = () => {
      window.clearTimeout(timeout);
      done({ width: null, height: null, duration: null, thumbnail: null });
    };
    video.src = url;
  });
}

/** Envio direto para o Storage com progresso (XHR), usando a sessão do usuário. */
async function putObject(path: string, body: Blob, contentType: string, onProgress?: (fraction: number) => void) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("not_authenticated");

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    xhr.open("POST", `${env.supabaseUrl}/storage/v1/object/${MEDIA_BUCKET}/${encoded}`);
    xhr.setRequestHeader("authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", env.supabaseAnonKey);
    xhr.setRequestHeader("content-type", contentType);
    xhr.setRequestHeader("cache-control", "max-age=31536000");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let message = `Falha no envio (HTTP ${xhr.status})`;
      try {
        const parsed = JSON.parse(xhr.responseText) as { message?: string; error?: string };
        message = parsed.message || parsed.error || message;
      } catch {
        /* resposta não-JSON */
      }
      reject(new Error(message));
    };
    xhr.onerror = () => reject(new Error("Failed to fetch"));
    xhr.send(body);
  });
}

export interface UploadResult {
  media: MediaAsset;
}

export async function uploadMedia(
  gymId: string,
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<UploadResult> {
  const problem = validateFile(file);
  if (problem) throw new Error(problem);
  const { kind, ext } = ACCEPTED_TYPES[file.type];
  const probe = kind === "image" ? await probeImage(file) : await probeVideo(file);

  const id = uuid();
  const path = `${gymId}/${id}.${ext}`;
  await putObject(path, file, file.type, onProgress);

  let thumbnailPath: string | null = null;
  if (probe.thumbnail) {
    thumbnailPath = `${gymId}/thumbs/${id}.jpg`;
    try {
      await putObject(thumbnailPath, probe.thumbnail, "image/jpeg");
    } catch {
      thumbnailPath = null; // miniatura é opcional
    }
  }

  const { data, error } = await supabase
    .from("media_assets")
    .insert({
      gym_id: gymId,
      kind,
      storage_path: path,
      thumbnail_path: thumbnailPath,
      original_name: file.name.slice(0, 255),
      mime_type: file.type,
      size_bytes: file.size,
      width: probe.width,
      height: probe.height,
      duration_seconds: probe.duration ? Math.round(probe.duration * 100) / 100 : null,
    })
    .select("*")
    .single();

  if (error) {
    // Não deixa arquivo órfão se o registro falhar.
    await supabase.storage.from(MEDIA_BUCKET).remove([path, ...(thumbnailPath ? [thumbnailPath] : [])]);
    throw error;
  }
  return { media: data as MediaAsset };
}

/** Exclui o registro (falha se estiver em uso) e depois os arquivos. */
export async function deleteMedia(media: MediaAsset) {
  const { error } = await supabase.from("media_assets").delete().eq("id", media.id);
  if (error) throw error;
  const paths = [media.storage_path, ...(media.thumbnail_path ? [media.thumbnail_path] : [])];
  await supabase.storage.from(MEDIA_BUCKET).remove(paths);
}

export function titleFromFileName(name: string): string {
  const base = name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  return (base.charAt(0).toUpperCase() + base.slice(1)).slice(0, 160) || "Sem título";
}
