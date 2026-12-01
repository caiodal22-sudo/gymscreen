import { describe, expect, it } from "vitest";
import { normalizeHandle, ROTEIRO_MODELO } from "./blocks";
import { blockAsTimed, roteiroDuration } from "./playlist";

const quote = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "quote" as const,
  duration_seconds: 12,
  play_full: false,
  starts_at: null,
  ends_at: null,
  ...extra,
});

describe("normalizeHandle", () => {
  it("aceita @perfil, perfil e link do Instagram", () => {
    expect(normalizeHandle("@muscleworldct")).toBe("@muscleworldct");
    expect(normalizeHandle("muscleworldct")).toBe("@muscleworldct");
    expect(normalizeHandle("https://www.instagram.com/muscleworldct/")).toBe("@muscleworldct");
    expect(normalizeHandle(" @muscle.world_ct ")).toBe("@muscle.world_ct");
  });

  it("rejeita o que não é perfil", () => {
    expect(normalizeHandle("")).toBeNull();
    expect(normalizeHandle("muscle world")).toBeNull();
    expect(normalizeHandle("@" + "a".repeat(31))).toBeNull();
  });
});

describe("modelo de roteiro", () => {
  it("tem os 10 blocos com objetivo", () => {
    expect(ROTEIRO_MODELO).toHaveLength(10);
    expect(ROTEIRO_MODELO.every((b) => b.title && b.purpose)).toBe(true);
  });
});

describe("duração do roteiro", () => {
  it("cada bloco conta uma vez por volta, com o tempo do bloco", () => {
    const blocks = [
      { duration_seconds: 10, contents: [{ content: quote("a") }, { content: quote("b") }] },
      { duration_seconds: null, contents: [{ content: quote("c") }] },
      { duration_seconds: 10, contents: [] },
      { duration_seconds: 10, is_enabled: false, contents: [{ content: quote("d") }] },
    ];
    expect(roteiroDuration(blocks)).toBe(10 + 12);
  });

  it("o primeiro conteúdo no ar representa o bloco", () => {
    const block = {
      duration_seconds: 10,
      contents: [
        { content: quote("vencido", { ends_at: "2000-01-01T00:00:00Z" }) },
        { is_enabled: false, content: quote("desligado") },
        { content: quote("vale") },
      ],
    };
    expect(blockAsTimed(block).content?.id).toBe("vale");
  });
});
