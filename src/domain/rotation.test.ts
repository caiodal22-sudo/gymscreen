import { describe, expect, it } from "vitest";
import { nextResumeOffset, pickChoiceIndex } from "./rotation";

const choices = ["a", "b", "c", "d"].map((contentId) => ({ contentId }));
const all = () => true;

describe("pickChoiceIndex (sequencial)", () => {
  it("começa pelo primeiro e segue a ordem a cada volta", () => {
    let last: string | undefined;
    const seen: string[] = [];
    for (let lap = 0; lap < 6; lap++) {
      const i = pickChoiceIndex(choices, "sequential", last, all)!;
      last = choices[i].contentId;
      seen.push(last);
    }
    expect(seen).toEqual(["a", "b", "c", "d", "a", "b"]);
  });

  it("pula conteúdos que não podem tocar agora", () => {
    const notB = (i: number) => choices[i].contentId !== "b";
    expect(choices[pickChoiceIndex(choices, "sequential", "a", notB)!].contentId).toBe("c");
  });

  it("se o último exibido saiu do bloco, recomeça do primeiro", () => {
    expect(pickChoiceIndex(choices, "sequential", "zzz", all)).toBe(0);
  });

  it("reordenar o bloco segue do conteúdo depois do último exibido", () => {
    const reordered = ["c", "a", "d", "b"].map((contentId) => ({ contentId }));
    expect(reordered[pickChoiceIndex(reordered, "sequential", "a", all)!].contentId).toBe("d");
  });

  it("um conteúdo só se repete sempre", () => {
    const one = [{ contentId: "x" }];
    expect(pickChoiceIndex(one, "sequential", "x", all)).toBe(0);
  });

  it("nada para tocar devolve null", () => {
    expect(pickChoiceIndex(choices, "sequential", undefined, () => false)).toBeNull();
    expect(pickChoiceIndex([], "sequential", undefined, all)).toBeNull();
  });
});

describe("pickChoiceIndex (aleatório)", () => {
  it("não repete o último quando há outra opção", () => {
    for (let r = 0; r < 1; r += 0.05) {
      const i = pickChoiceIndex(choices, "shuffle", "b", all, () => r)!;
      expect(choices[i].contentId).not.toBe("b");
    }
  });

  it("sorteia só entre os que podem tocar", () => {
    const onlyD = (i: number) => choices[i].contentId === "d";
    expect(pickChoiceIndex(choices, "shuffle", "d", onlyD, () => 0.99)).toBe(3);
  });

  it("cobre todas as opções ao longo do tempo", () => {
    const picked = new Set<number>();
    for (let r = 0; r < 1; r += 0.1) picked.add(pickChoiceIndex(choices, "shuffle", undefined, all, () => r)!);
    expect([...picked].sort()).toEqual([0, 1, 2, 3]);
  });
});

describe("nextResumeOffset", () => {
  it("avança o quanto tocou", () => {
    expect(nextResumeOffset(0, 10, false, 120)).toBe(10);
    expect(nextResumeOffset(10, 10.04, false, 120)).toBe(20);
  });

  it("recomeça ao chegar ao fim ou quando falta pouco", () => {
    expect(nextResumeOffset(50, 10, true, 120)).toBe(0);
    expect(nextResumeOffset(100, 10, false, 112)).toBe(0);
  });

  it("considera o segundo inicial do link", () => {
    // Começa em 30 s e já avançou 70 s: a próxima volta começa em 100 s de 110 s.
    expect(nextResumeOffset(60, 10, false, 110, 30)).toBe(70);
    // Avançaria até 115 s, além do fim: recomeça.
    expect(nextResumeOffset(75, 10, false, 110, 30)).toBe(0);
  });

  it("sem duração conhecida só avança", () => {
    expect(nextResumeOffset(500, 10, false, null)).toBe(510);
  });
});
