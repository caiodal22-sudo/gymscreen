/** Textos das molduras de redes sociais (puros, testáveis). */

/** Legenda para a TV: sem o bloco de hashtags do fim, até `max` caracteres. */
export function tvCaption(caption: unknown, max = 220): string {
  if (typeof caption !== "string") return "";
  const lines = caption
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  // Remove linhas finais que são só hashtags/menções.
  while (lines.length && /^([#@][^\s]+\s*)+$/.test(lines[lines.length - 1])) lines.pop();
  const text = lines
    .join(" ")
    .replace(/(\s#[^\s#]+)+\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).trimEnd()}…`;
}

/** "agora", "há 3 h", "há 2 dias", "12/11" */
export function postedLabel(iso: unknown, now: Date): string | null {
  if (typeof iso !== "string") return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const minutes = Math.max(0, Math.round((now.getTime() - t) / 60000));
  if (minutes < 60) return minutes <= 1 ? "agora" : `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.round(hours / 24);
  if (days <= 6) return days === 1 ? "ontem" : `há ${days} dias`;
  const d = new Date(t);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Proporção do cartão: entre 9:16 (reels, stories) e 16:9 (vídeo deitado). */
export function cardAspect(width: number | null | undefined, height: number | null | undefined): number {
  if (!width || !height) return 4 / 5;
  return Math.min(16 / 9, Math.max(9 / 16, width / height));
}
