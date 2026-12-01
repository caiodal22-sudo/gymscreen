import { describe, expect, it } from "vitest";
import type { ManifestContent, ManifestPlaylist } from "../types";
import { handleCredit, playlistBlocks } from "./manifest";

const content = (id: string, extra: Partial<ManifestContent> = {}): ManifestContent => ({
  id,
  type: "youtube",
  title: id,
  data: { video_id: "aaaaaaaaaaa" },
  duration_seconds: 300,
  play_full: false,
  starts_at: null,
  ends_at: null,
  media: null,
  ...extra,
});

describe("playlistBlocks", () => {
  it("monta um bloco por item, com o rodízio e o tempo do bloco", () => {
    const playlist: ManifestPlaylist = {
      id: "p1",
      name: "Roteiro",
      items: [
        {
          id: "b1",
          position: 0,
          duration_seconds: 10,
          title: "Motivação",
          source: "youtube",
          rotation: "shuffle",
          resume: true,
          contents: [content("c1"), content("c2")],
          content: content("c1"),
        },
      ],
    };
    const [block] = playlistBlocks(playlist);
    expect(block).toMatchObject({ key: "b1", playlistId: "p1", title: "Motivação", rotation: "shuffle", resume: true });
    expect(block.choices.map((c) => [c.key, c.blockKey, c.contentId, c.durationSeconds])).toEqual([
      ["b1:c1", "b1", "c1", 10],
      ["b1:c2", "b1", "c2", 10],
    ]);
  });

  it("lê manifestos antigos (sem blocos) guardados na TV", () => {
    const old = {
      id: "p1",
      name: "Antiga",
      items: [{ id: "i1", position: 0, duration_seconds: null, content: content("c9", { duration_seconds: 15 }) }],
    } as ManifestPlaylist;
    const [block] = playlistBlocks(old);
    expect(block).toMatchObject({ key: "i1", rotation: "sequential", resume: false });
    expect(block.choices[0]).toMatchObject({ contentId: "c9", durationSeconds: 15 });
  });

  it("tira conteúdos vencidos e blocos que ficaram vazios", () => {
    const playlist: ManifestPlaylist = {
      id: "p1",
      name: "R",
      items: [
        {
          id: "b1",
          position: 0,
          duration_seconds: 10,
          contents: [content("velho", { ends_at: "2026-01-01T00:00:00Z" })],
          content: content("velho", { ends_at: "2026-01-01T00:00:00Z" }),
        },
        { id: "b2", position: 1, duration_seconds: 10, contents: [content("ok")], content: content("ok") },
      ],
    };
    expect(playlistBlocks(playlist, new Date("2026-12-01T12:00:00Z")).map((b) => b.key)).toEqual(["b2"]);
  });

  it("crédito: o do conteúdo vence; bloco do Instagram usa o @perfil", () => {
    const playlist: ManifestPlaylist = {
      id: "p1",
      name: "R",
      items: [
        {
          id: "b1",
          position: 0,
          duration_seconds: 10,
          source: "instagram",
          source_handle: "muscleworldct",
          contents: [content("sem"), content("com", { data: { video_id: "bbbbbbbbbbb", credit: "@outro" } })],
          content: content("sem"),
        },
      ],
    };
    const [block] = playlistBlocks(playlist);
    expect(block.choices.map((c) => c.credit)).toEqual(["@muscleworldct", "@outro"]);
    expect(handleCredit("  ")).toBeNull();
  });
});
