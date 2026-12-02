import { describe, expect, it } from "vitest";
import { preservedData } from "./content-data";

describe("preservedData", () => {
  it("mantém moldura, legenda e link de um post do Instagram", () => {
    const data = { frame: "athlete", caption: "Treino com @eliza", permalink: "https://instagram.com/p/x", mentions: ["@eliza"], credit: "@eliza", muted: true };
    expect(preservedData("video", data)).toEqual({ frame: "athlete", caption: "Treino com @eliza", permalink: "https://instagram.com/p/x", mentions: ["@eliza"] });
  });

  it("não mantém o que o formulário edita", () => {
    expect(preservedData("qrcode", { url: "https://x", caption: "Aponte", headline: "Oi" })).toEqual({});
    expect(preservedData("youtube", { video_id: "abc", start_seconds: 3, credit: "x", extra: 1 })).toEqual({ extra: 1 });
    expect(preservedData("image", undefined)).toEqual({});
  });
});
