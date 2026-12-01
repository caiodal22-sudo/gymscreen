/**
 * Onde a TV guarda a vez de cada bloco e até onde cada vídeo tocou
 * ("continuar de onde parou"). Fica no aparelho para seguir funcionando
 * sem internet e depois de recarregar a página.
 */
export interface RotationStore {
  lastPlayed(blockKey: string): string | undefined;
  markPlayed(blockKey: string, contentId: string): void;
  offset(contentId: string): number;
  setOffset(contentId: string, seconds: number): void;
}

interface State {
  blocks: Record<string, string>;
  offsets: Record<string, number>;
}

const MAX_ENTRIES = 500;

function trim(record: Record<string, unknown>) {
  const keys = Object.keys(record);
  // Objetos JS mantêm a ordem de inserção: descarta os mais antigos.
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) delete record[k];
}

function createStore(load: () => State, save: (s: State) => void): RotationStore {
  const state = load();
  return {
    lastPlayed: (blockKey) => state.blocks[blockKey],
    markPlayed: (blockKey, contentId) => {
      delete state.blocks[blockKey];
      state.blocks[blockKey] = contentId;
      trim(state.blocks);
      save(state);
    },
    offset: (contentId) => state.offsets[contentId] ?? 0,
    setOffset: (contentId, seconds) => {
      delete state.offsets[contentId];
      if (seconds > 0) state.offsets[contentId] = seconds;
      trim(state.offsets);
      save(state);
    },
  };
}

/** Só em memória (prévia no painel). */
export function memoryRotationStore(): RotationStore {
  return createStore(
    () => ({ blocks: {}, offsets: {} }),
    () => undefined,
  );
}

const KEY = "gymscreen.rotation";

/** Persistente no aparelho (TV). */
export function localRotationStore(): RotationStore {
  return createStore(
    () => {
      try {
        const raw = localStorage.getItem(KEY);
        const parsed = raw ? (JSON.parse(raw) as Partial<State>) : {};
        return { blocks: parsed.blocks ?? {}, offsets: parsed.offsets ?? {} };
      } catch {
        return { blocks: {}, offsets: {} };
      }
    },
    (s) => {
      try {
        localStorage.setItem(KEY, JSON.stringify(s));
      } catch {
        /* cota cheia: segue em memória */
      }
    },
  );
}
