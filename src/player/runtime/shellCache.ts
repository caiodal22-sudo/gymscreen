/**
 * Guarda a "casca" do player (HTML + JS/CSS/fontes já carregados) no cache
 * que o service worker usa. Sem isso, a primeira visita não fica disponível
 * offline: o service worker só passa a controlar a página depois de instalado.
 */
const SHELL_CACHE = "gymscreen-shell-v1";

export async function primeShellCache(): Promise<number> {
  if (typeof caches === "undefined" || !window.isSecureContext) return 0;
  const cache = await caches.open(SHELL_CACHE);
  const urls = new Set<string>();
  for (const entry of performance.getEntriesByType("resource")) {
    const url = new URL(entry.name);
    if (url.origin === window.location.origin && (url.pathname.startsWith("/assets/") || url.pathname.endsWith(".woff2"))) {
      urls.add(url.pathname);
    }
  }
  let added = 0;
  for (const path of urls) {
    if (await cache.match(path)) continue;
    try {
      const res = await fetch(path, { cache: "force-cache" });
      if (res.ok) {
        await cache.put(path, res);
        added++;
      }
    } catch {
      /* tenta de novo na próxima abertura */
    }
  }
  try {
    const html = await fetch("/player", { cache: "no-cache" });
    if (html.ok) await cache.put("/index.html", html);
  } catch {
    /* offline: mantém a versão guardada */
  }
  return added;
}
