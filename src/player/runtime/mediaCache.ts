/**
 * Cache local de imagens e vídeos (Cache Storage do navegador).
 * - prefetch(): baixa em segundo plano, um arquivo por vez, para não
 *   disputar banda com o vídeo que está tocando;
 * - resolve(): devolve uma URL local (blob:) se o arquivo já estiver salvo,
 *   senão a URL da internet;
 * - prune(): remove do cache o que saiu da programação.
 * Vídeos do YouTube não entram no cache (não é permitido pelos termos).
 */
const CACHE_NAME = "gymscreen-media-v1";

const objectUrls = new Map<string, string>();
let queue: string[] = [];
let running = false;

function cacheAvailable(): boolean {
  return typeof caches !== "undefined" && window.isSecureContext;
}

export async function requestPersistentStorage() {
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* opcional */
  }
}

export async function isCached(url: string): Promise<boolean> {
  if (!cacheAvailable()) return false;
  const cache = await caches.open(CACHE_NAME);
  return Boolean(await cache.match(url));
}

export async function resolve(url: string): Promise<string> {
  const existing = objectUrls.get(url);
  if (existing) return existing;
  if (!cacheAvailable()) return url;
  try {
    const cache = await caches.open(CACHE_NAME);
    const res = await cache.match(url);
    if (!res) return url;
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    objectUrls.set(url, objectUrl);
    return objectUrl;
  } catch {
    return url;
  }
}

async function download(url: string) {
  const cache = await caches.open(CACHE_NAME);
  if (await cache.match(url)) return;
  const res = await fetch(url, { mode: "cors", credentials: "omit" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  await cache.put(url, res);
}

async function pump() {
  if (running) return;
  running = true;
  try {
    while (queue.length > 0) {
      const url = queue.shift()!;
      try {
        await download(url);
      } catch {
        // Sem internet ou arquivo indisponível: tenta de novo no próximo ciclo.
      }
    }
  } finally {
    running = false;
  }
}

export function prefetch(urls: string[]) {
  if (!cacheAvailable()) return;
  const pending = new Set(queue);
  for (const url of urls) if (!pending.has(url)) queue.push(url);
  void pump();
}

export async function prune(keep: string[]) {
  if (!cacheAvailable()) return;
  const keepSet = new Set(keep);
  queue = queue.filter((u) => keepSet.has(u));
  const cache = await caches.open(CACHE_NAME);
  for (const req of await cache.keys()) {
    if (!keepSet.has(req.url)) {
      await cache.delete(req);
      const obj = objectUrls.get(req.url);
      if (obj) {
        URL.revokeObjectURL(obj);
        objectUrls.delete(req.url);
      }
    }
  }
}

export async function cachedCount(): Promise<number> {
  if (!cacheAvailable()) return 0;
  const cache = await caches.open(CACHE_NAME);
  return (await cache.keys()).length;
}
