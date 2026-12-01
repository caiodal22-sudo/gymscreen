import { describe, expect, it } from "vitest";
import { contentStatus, effectiveDuration, isContentLive, totalDuration } from "./playlist";

const base = { type: "image" as const, duration_seconds: 15, play_full: false, starts_at: null, ends_at: null };

describe("duração", () => {
  it("o tempo do item sobrepõe o do conteúdo", () => {
    expect(effectiveDuration({ duration_seconds: 30, content: base })).toBe(30);
    expect(effectiveDuration({ duration_seconds: null, content: base })).toBe(15);
  });

  it("vídeo até o fim usa a duração do arquivo", () => {
    const video = { ...base, type: "video" as const, play_full: true, media: { duration_seconds: 92.4 } };
    expect(effectiveDuration({ duration_seconds: 10, content: video })).toBe(92);
  });

  it("soma só itens habilitados", () => {
    expect(
      totalDuration([
        { duration_seconds: 10, content: base },
        { duration_seconds: 20, content: base, is_enabled: false },
        { duration_seconds: null, content: base },
      ]),
    ).toBe(25);
  });
});

describe("validade", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  it("classifica o status", () => {
    expect(contentStatus(base, now)).toBe("live");
    expect(contentStatus({ ...base, is_active: false }, now)).toBe("inactive");
    expect(contentStatus({ ...base, starts_at: "2026-12-02T00:00:00Z" }, now)).toBe("scheduled");
    expect(contentStatus({ ...base, ends_at: "2026-12-01T11:59:59Z" }, now)).toBe("expired");
    expect(isContentLive({ ...base, ends_at: "2026-12-01T12:00:01Z" }, now)).toBe(true);
  });
});
