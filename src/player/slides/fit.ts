/** Tamanho de fonte por comprimento de texto, para caber na tela 1920×1080. */
export function fitSize(text: string | undefined, steps: [number, number][], min: number): number {
  const len = (text ?? "").length;
  for (const [maxLen, size] of steps) if (len <= maxLen) return size;
  return min;
}
