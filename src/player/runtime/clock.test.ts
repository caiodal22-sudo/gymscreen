import { describe, expect, it } from "vitest";
import { clockOffsetMs, estimateOffset, serverNow, syncClock } from "./clock";

describe("relógio da TV", () => {
  it("estima a diferença considerando metade do tempo de ida e volta", () => {
    // Aparelho 10 min adiantado: pediu às 12:10:00.000, recebeu 400 ms depois;
    // o servidor marcou 12:00:00.200.
    const sent = Date.parse("2026-12-02T12:10:00.000Z");
    expect(estimateOffset("2026-12-02T12:00:00.200Z", sent, sent + 400)).toBe(-600_000);
  });

  it("ignora respostas inválidas", () => {
    expect(estimateOffset("ontem", 1000, 2000)).toBeNull();
    expect(estimateOffset("2026-12-02T12:00:00Z", 2000, 1000)).toBeNull();
  });

  it("corrige a hora usada pela TV e ignora ruído de rede", () => {
    const sent = Date.now();
    syncClock(new Date(sent - 600_000 + 100).toISOString(), sent, sent + 200);
    expect(clockOffsetMs()).toBe(-600_000);
    expect(Math.abs(serverNow().getTime() - (Date.now() - 600_000))).toBeLessThan(50);

    // 1 s de diferença na próxima medição: é ruído, não muda.
    syncClock(new Date(sent - 599_000 + 100).toISOString(), sent, sent + 200);
    expect(clockOffsetMs()).toBe(-600_000);

    // Relógio acertado no aparelho: a diferença volta a zero.
    syncClock(new Date(sent + 100).toISOString(), sent, sent + 200);
    expect(clockOffsetMs()).toBe(0);
  });
});
