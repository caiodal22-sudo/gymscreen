/*
 * Service worker do player GymScreen.
 * Guarda a "casca" do app (HTML, JS, CSS, fontes) para a TV abrir mesmo sem
 * internet. Mídias ficam em outro cache, gerenciado pelo próprio player.
 * Chamadas ao Supabase nunca são interceptadas.
 */
const SHELL_CACHE = "gymscreen-shell-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith("gymscreen-shell-") && key !== SHELL_CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navegação: rede primeiro, cache se offline.
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        try {
          const fresh = await fetch(req);
          if (fresh.ok) cache.put("/index.html", fresh.clone());
          return fresh;
        } catch {
          return (await cache.match("/index.html")) || Response.error();
        }
      })(),
    );
    return;
  }

  // Arquivos com hash no nome (imutáveis): cache primeiro.
  if (url.pathname.startsWith("/assets/") || url.pathname.endsWith(".woff2")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      })(),
    );
  }
});
