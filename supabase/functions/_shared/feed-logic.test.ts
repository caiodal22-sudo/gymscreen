import { describe, expect, it } from "vitest";
import {
  captionTitle,
  extractChannelId,
  extractMentions,
  fileTypeFor,
  parseYoutubeFeed,
  parseYoutubeSource,
  planSync,
  playableMedia,
  selectInstagram,
  youtubeFeedUrl,
  type IgMedia,
} from "./feed-logic";

describe("parseYoutubeSource", () => {
  it("entende playlist, canal, @perfil e vídeo dentro de playlist", () => {
    expect(parseYoutubeSource("https://www.youtube.com/playlist?list=PLYH8WvNV1YEnOwmzyWz4vR0HsX1Qn0PoU")).toEqual({
      kind: "playlist",
      playlistId: "PLYH8WvNV1YEnOwmzyWz4vR0HsX1Qn0PoU",
    });
    expect(parseYoutubeSource("https://youtube.com/watch?v=Bbgj8-Cy6lM&list=PLYH8WvNV1YEnOwmzyWz4vR0HsX1Qn0PoU")?.kind).toBe("playlist");
    expect(parseYoutubeSource("youtube.com/channel/UCsXVk37bltHxD1rDPwtNM8Q")).toEqual({ kind: "channel", channelId: "UCsXVk37bltHxD1rDPwtNM8Q" });
    expect(parseYoutubeSource("https://www.youtube.com/@JayCutlerTV/videos")).toEqual({ kind: "handle", handle: "JayCutlerTV" });
    expect(parseYoutubeSource("@JayCutlerTV")).toEqual({ kind: "handle", handle: "JayCutlerTV" });
    expect(parseYoutubeSource("https://m.youtube.com/c/Algum")).toEqual({ kind: "legacy", path: "/c/Algum" });
  });

  it("recusa vídeo solto, mix automático e outros sites", () => {
    expect(parseYoutubeSource("https://www.youtube.com/watch?v=Bbgj8-Cy6lM")).toBeNull();
    expect(parseYoutubeSource("https://www.youtube.com/watch?v=Bbgj8-Cy6lM&list=RDBbgj8-Cy6lM")).toBeNull();
    expect(parseYoutubeSource("https://vimeo.com/123")).toBeNull();
    expect(parseYoutubeSource("")).toBeNull();
  });
});

describe("feed do YouTube", () => {
  it("monta o endereço; canal sem Shorts usa a playlist UULF", () => {
    expect(youtubeFeedUrl({ channel_id: "UCsXVk37bltHxD1rDPwtNM8Q" })).toBe(
      "https://www.youtube.com/feeds/videos.xml?playlist_id=UULFsXVk37bltHxD1rDPwtNM8Q",
    );
    expect(youtubeFeedUrl({ channel_id: "UCsXVk37bltHxD1rDPwtNM8Q", exclude_shorts: false })).toBe(
      "https://www.youtube.com/feeds/videos.xml?channel_id=UCsXVk37bltHxD1rDPwtNM8Q",
    );
    expect(youtubeFeedUrl({ playlist_id: "PLabc1234567" })).toBe("https://www.youtube.com/feeds/videos.xml?playlist_id=PLabc1234567");
  });

  it("lê o Atom com entidades e ignora entradas inválidas", () => {
    const xml = `<?xml version="1.0"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
 <title>Jay Cutler &amp; Cia</title>
 <entry>
  <yt:videoId>Bbgj8-Cy6lM</yt:videoId>
  <title>RAMBO MODE &#8211; TRAINING &quot;ON&quot;</title>
  <author><name>JayCutlerTV</name><uri>https://www.youtube.com/channel/UC</uri></author>
  <published>2026-11-30T12:00:00+00:00</published>
 </entry>
 <entry><yt:videoId>curto</yt:videoId><title>x</title></entry>
</feed>`;
    const feed = parseYoutubeFeed(xml);
    expect(feed.title).toBe("Jay Cutler & Cia");
    expect(feed.entries).toEqual([
      { videoId: "Bbgj8-Cy6lM", title: 'RAMBO MODE – TRAINING "ON"', author: "JayCutlerTV", published: "2026-11-30T12:00:00+00:00" },
    ]);
  });

  it("acha o id do canal na página", () => {
    expect(extractChannelId('<link rel="canonical" href="https://www.youtube.com/channel/UCsXVk37bltHxD1rDPwtNM8Q">')).toBe("UCsXVk37bltHxD1rDPwtNM8Q");
    expect(extractChannelId('..."externalId":"UCsXVk37bltHxD1rDPwtNM8Q"...')).toBe("UCsXVk37bltHxD1rDPwtNM8Q");
    expect(extractChannelId("<html></html>")).toBeNull();
  });
});

describe("Instagram", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const media = (id: string, extra: Partial<IgMedia> = {}): IgMedia => ({
    id,
    media_type: "IMAGE",
    media_product_type: "FEED",
    media_url: `https://cdn.example/${id}.jpg`,
    permalink: `https://www.instagram.com/p/${id}/`,
    timestamp: "2026-12-01T10:00:00+0000",
    ...extra,
  });

  it("@ citados: sem repetir, sem a própria conta, sem e-mail", () => {
    expect(extractMentions("Treino pesado com @ElizaBuratoo e @ocarlamarombaofc. @elizaburatoo de novo! contato@musclefit.com", "musclefitindaiatuba")).toEqual([
      "elizaburatoo",
      "ocarlamarombaofc",
    ]);
    expect(extractMentions("Bem-vindos @musclefitindaiatuba", "musclefitindaiatuba")).toEqual([]);
    expect(extractMentions(undefined)).toEqual([]);
  });

  it("carrossel usa o 1º item; sem arquivo (direitos autorais) é pulado", () => {
    const carousel = media("c", {
      media_type: "CAROUSEL_ALBUM",
      media_url: undefined,
      children: { data: [media("c1", { media_type: "VIDEO", media_url: "https://cdn.example/c1.mp4" })] },
    });
    expect(playableMedia(carousel)).toEqual({ kind: "video", url: "https://cdn.example/c1.mp4" });
    expect(playableMedia(media("x", { media_url: undefined }))).toBeNull();
  });

  it("posts: mais novos primeiro, respeitando o limite e os filtros", () => {
    const list = [
      media("antigo", { timestamp: "2026-11-01T10:00:00+0000" }),
      media("reel", { media_type: "VIDEO", media_product_type: "REELS", media_url: "https://cdn.example/r.mp4", timestamp: "2026-12-01T11:00:00+0000" }),
      media("novo", { timestamp: "2026-12-01T12:00:00+0000" }),
    ];
    expect(selectInstagram("instagram_posts", list, {}, "musclefitindaiatuba", 2, now).map((s) => s.media.id)).toEqual(["novo", "reel"]);
    expect(selectInstagram("instagram_posts", list, { reels: false }, null, 5, now).map((s) => s.media.id)).toEqual(["novo", "antigo"]);
  });

  it("atletas: só posts que citam alguém; respeita incluir e excluir", () => {
    const list = [
      media("a", { caption: "Foco total @elizaburatoo 💪" }),
      media("b", { caption: "Parabéns @ocarlamarombaofc pelo pódio" }),
      media("c", { caption: "Horário de feriado" }),
      media("d", { caption: "Com @fulano" }),
    ];
    expect(selectInstagram("instagram_athletes", list, {}, "musclefitindaiatuba", 10, now).map((s) => s.media.id)).toEqual(["a", "b", "d"]);
    expect(selectInstagram("instagram_athletes", list, { exclude: ["@fulano"] }, null, 10, now).map((s) => s.mentions)).toEqual([
      ["elizaburatoo"],
      ["ocarlamarombaofc"],
    ]);
    expect(selectInstagram("instagram_athletes", list, { include: ["elizaburatoo"] }, null, 10, now).map((s) => s.media.id)).toEqual(["a"]);
  });

  it("stories: só das últimas 24 h", () => {
    const list = [media("s1", { timestamp: "2026-12-02T08:00:00+0000" }), media("s0", { timestamp: "2026-11-30T08:00:00+0000" })];
    expect(selectInstagram("instagram_stories", list, {}, null, 10, now).map((s) => s.media.id)).toEqual(["s1"]);
  });

  it("nome no painel vem da legenda", () => {
    expect(captionTitle("#treino #foco\nTreino de pernas com a equipe\nmais texto", "Post")).toBe("Treino de pernas com a equipe");
    expect(captionTitle("", "Post do Instagram")).toBe("Post do Instagram");
    expect(captionTitle("a".repeat(100), "x")).toHaveLength(80);
  });
});

describe("sincronização", () => {
  it("insere os novos e remove os que saíram", () => {
    const existing = [
      { id: "c1", external_id: "v1" },
      { id: "c2", external_id: "v2" },
    ];
    expect(planSync(existing, ["v3", "v1"])).toEqual({ insert: ["v3"], remove: ["c2"] });
    expect(planSync([], [])).toEqual({ insert: [], remove: [] });
  });

  it("tipo do arquivo baixado", () => {
    expect(fileTypeFor("image", "image/jpeg")).toEqual({ ext: "jpg", mime: "image/jpeg" });
    expect(fileTypeFor("image", null)).toEqual({ ext: "jpg", mime: "image/jpeg" });
    expect(fileTypeFor("video", "video/mp4; codecs=avc1")).toEqual({ ext: "mp4", mime: "video/mp4" });
    expect(fileTypeFor("image", "text/html")).toBeNull();
  });
});
