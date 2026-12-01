/** Escolhe texto claro ou escuro para ficar legível sobre a cor informada (WCAG). */
export function readableTextOn(hex: string): "#0f1012" | "#ffffff" {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#ffffff";
  const n = parseInt(m[1], 16);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
  // Contraste com preto (#0f1012 ≈ 0.006) vs. branco (1.0)
  return (l + 0.05) / 0.056 >= 1.05 / (l + 0.05) ? "#0f1012" : "#ffffff";
}
