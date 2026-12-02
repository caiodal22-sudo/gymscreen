/**
 * Hora do servidor na TV.
 *
 * Muitos TV Boxes ficam com o relógio errado (sem sincronizar pela rede).
 * A programação, a validade dos conteúdos e o relógio na tela usam a hora do
 * servidor: o heartbeat traz `server_time` e guardamos a diferença em relação
 * ao relógio do aparelho. A diferença fica salva para valer também ao abrir
 * sem internet.
 */

const KEY = "gymscreen.clockOffsetMs";
/** Variações menores que isso são ruído de rede, não relógio errado. */
const JITTER_MS = 1500;

function load(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}

let offsetMs = typeof localStorage === "undefined" ? 0 : load();

/** Diferença estimada (servidor − aparelho) a partir de uma resposta. */
export function estimateOffset(serverIso: string, sentAt: number, receivedAt: number): number | null {
  const server = Date.parse(serverIso);
  if (!Number.isFinite(server) || receivedAt < sentAt) return null;
  // O servidor respondeu, em média, no meio do caminho de ida e volta.
  return server - (sentAt + (receivedAt - sentAt) / 2);
}

/** Atualiza a diferença com a hora informada pelo servidor. */
export function syncClock(serverIso: string | undefined, sentAt: number, receivedAt: number): void {
  if (!serverIso) return;
  const estimate = estimateOffset(serverIso, sentAt, receivedAt);
  if (estimate === null || Math.abs(estimate - offsetMs) < JITTER_MS) return;
  offsetMs = Math.round(estimate);
  try {
    localStorage.setItem(KEY, String(offsetMs));
  } catch {
    /* sem armazenamento: vale até recarregar */
  }
}

export function clockOffsetMs(): number {
  return offsetMs;
}

/** Agora, na hora do servidor. */
export function serverNow(): Date {
  return new Date(Date.now() + offsetMs);
}
