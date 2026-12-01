import { describe, expect, it } from "vitest";
import { parseYoutube } from "./youtube";

describe("parseYoutube", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["youtube.com/watch?v=dQw4w9WgXcQ&list=PL123", "dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://m.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/embed/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/live/dQw4w9WgXcQ?si=abc", "dQw4w9WgXcQ"],
    ["dQw4w9WgXcQ", "dQw4w9WgXcQ"],
  ])("aceita %s", (input, id) => {
    expect(parseYoutube(input)?.videoId).toBe(id);
  });

  it("lê o tempo inicial", () => {
    expect(parseYoutube("https://youtu.be/dQw4w9WgXcQ?t=90")?.startSeconds).toBe(90);
    expect(parseYoutube("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s")?.startSeconds).toBe(90);
  });

  it.each([
    "https://vimeo.com/123",
    "https://www.youtube.com/@canal",
    "https://www.youtube.com/watch?v=curto",
    "https://evil.com/watch?v=dQw4w9WgXcQ",
    "",
  ])("rejeita %s", (input) => {
    expect(parseYoutube(input)).toBeNull();
  });
});
