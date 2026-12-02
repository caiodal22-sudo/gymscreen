import { describe, expect, it } from "vitest";
import { cardAspect, postedLabel, tvCaption } from "./frame-text";

describe("tvCaption", () => {
  it("tira o bloco de hashtags do fim e junta as linhas", () => {
    expect(tvCaption("Treino de costas com @elizaburatoo 💪\nFoco total!\n\n#musclefit #treino #indaiatuba")).toBe(
      "Treino de costas com @elizaburatoo 💪 Foco total!",
    );
    expect(tvCaption("Bora treinar #segunda #foco")).toBe("Bora treinar");
  });

  it("corta em palavra inteira com reticências", () => {
    const out = tvCaption("palavra ".repeat(60), 50);
    expect(out.length).toBeLessThanOrEqual(50);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/pala…$/);
  });

  it("aceita vazio e não-texto", () => {
    expect(tvCaption(undefined)).toBe("");
    expect(tvCaption("#so #hashtags")).toBe("");
  });
});

describe("postedLabel", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  it("diz há quanto tempo foi publicado", () => {
    expect(postedLabel("2026-12-02T11:59:30Z", now)).toBe("agora");
    expect(postedLabel("2026-12-02T11:20:00Z", now)).toBe("há 40 min");
    expect(postedLabel("2026-12-02T09:00:00+0000", now)).toBe("há 3 h");
    expect(postedLabel("2026-12-01T10:00:00Z", now)).toBe("ontem");
    expect(postedLabel("2026-11-28T10:00:00Z", now)).toBe("há 4 dias");
    expect(postedLabel("2026-11-12T10:00:00Z", now)).toBe("12/11");
    expect(postedLabel(null, now)).toBeNull();
  });
});

describe("cardAspect", () => {
  it("limita entre 9:16 e 16:9, padrão 4:5", () => {
    expect(cardAspect(1080, 1920)).toBeCloseTo(9 / 16);
    expect(cardAspect(1080, 1350)).toBeCloseTo(0.8);
    expect(cardAspect(1080, 3000)).toBeCloseTo(9 / 16);
    expect(cardAspect(3000, 1000)).toBeCloseTo(16 / 9);
    expect(cardAspect(null, null)).toBeCloseTo(0.8);
  });
});
