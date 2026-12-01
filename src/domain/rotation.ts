/**
 * Rodízio dentro de um bloco do roteiro.
 *
 * Um bloco tem vários conteúdos e a cada volta da playlist mostra um deles.
 * O estado guarda o último conteúdo exibido em cada bloco (pelo id, não pela
 * posição), então incluir, remover ou reordenar conteúdos não bagunça a vez.
 *
 * "Continuar de onde parou": vídeos longos guardam até onde tocaram e, na
 * volta seguinte, seguem dali. Ao chegar ao fim, recomeçam.
 */

export type RotationMode = "sequential" | "shuffle";

export interface RotationChoice {
  contentId: string;
}

/**
 * Escolhe o índice do próximo conteúdo do bloco.
 *
 * - sequential: o seguinte ao último exibido (ou o primeiro), pulando os que
 *   não podem tocar agora.
 * - shuffle: sorteia entre os que podem tocar, sem repetir o último quando
 *   houver outra opção.
 *
 * Retorna null se nenhum conteúdo do bloco pode tocar.
 */
export function pickChoiceIndex(
  choices: readonly RotationChoice[],
  mode: RotationMode,
  lastContentId: string | undefined,
  isPlayable: (index: number) => boolean,
  random: () => number = Math.random,
): number | null {
  const n = choices.length;
  if (n === 0) return null;

  if (mode === "shuffle") {
    const playable = choices.map((_, i) => i).filter((i) => isPlayable(i));
    if (playable.length === 0) return null;
    const fresh = playable.length > 1 ? playable.filter((i) => choices[i].contentId !== lastContentId) : playable;
    return fresh[Math.min(fresh.length - 1, Math.floor(random() * fresh.length))];
  }

  const from = lastContentId ? choices.findIndex((c) => c.contentId === lastContentId) : -1;
  for (let step = 1; step <= n; step++) {
    const index = (from + step + n) % n;
    if (isPlayable(index)) return index;
  }
  return null;
}

/**
 * Próximo ponto de partida de um vídeo com "continuar de onde parou".
 *
 * @param offset segundos já avançados antes desta exibição
 * @param playedSeconds quanto tocou nesta exibição
 * @param reachedEnd o vídeo chegou ao fim
 * @param durationSeconds duração do vídeo, se conhecida
 * @param baseStart segundo em que o vídeo começa (ex.: link com ?t=30)
 */
export function nextResumeOffset(
  offset: number,
  playedSeconds: number,
  reachedEnd: boolean,
  durationSeconds: number | null | undefined,
  baseStart = 0,
): number {
  if (reachedEnd) return 0;
  const next = Math.max(0, offset) + Math.max(0, playedSeconds);
  // Perto do fim (menos de 3 s): recomeça em vez de mostrar um pedaço mínimo.
  if (durationSeconds && baseStart + next >= durationSeconds - 3) return 0;
  return Math.round(next * 10) / 10;
}
