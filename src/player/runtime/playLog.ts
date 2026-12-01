import { uuid } from "@/lib/utils";
import { logPlays, type PlayEvent } from "./api";

/**
 * Fila de exibições para estatísticas. Fica no localStorage para não perder
 * registros sem internet; é enviada em lotes. Limite de 2.000 eventos.
 */
const KEY = "gymscreen.playlog";
const MAX = 2000;

function read(): PlayEvent[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as PlayEvent[];
  } catch {
    return [];
  }
}

function write(events: PlayEvent[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(events.slice(-MAX)));
  } catch {
    /* ignore */
  }
}

export function recordPlay(e: Omit<PlayEvent, "id">) {
  if (e.duration_ms < 1000) return;
  const events = read();
  events.push({ id: uuid(), ...e });
  write(events);
}

let flushing = false;

export async function flushPlays(secret: string) {
  if (flushing) return;
  const events = read();
  if (events.length === 0) return;
  flushing = true;
  try {
    const batch = events.slice(0, 500);
    await logPlays(secret, batch);
    const sent = new Set(batch.map((e) => e.id));
    write(read().filter((e) => !sent.has(e.id)));
  } catch {
    /* tenta de novo no próximo ciclo */
  } finally {
    flushing = false;
  }
}
