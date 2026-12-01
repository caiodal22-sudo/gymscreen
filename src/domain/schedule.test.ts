import { describe, expect, it } from "vitest";
import {
  daySegments,
  describeDays,
  describeWindow,
  resolvePlaylist,
  ruleMatches,
  zonedMoment,
  type ScheduleRule,
} from "./schedule";

const rule = (over: Partial<ScheduleRule>): ScheduleRule => ({
  id: "r",
  playlist_id: "p",
  screen_id: null,
  days_of_week: [0, 1, 2, 3, 4, 5, 6],
  start_time: "00:00",
  end_time: "24:00",
  starts_on: null,
  ends_on: null,
  priority: 0,
  created_at: "2026-01-01T00:00:00Z",
  ...over,
});

describe("zonedMoment", () => {
  it("converte para o fuso da academia", () => {
    // 2026-12-01 02:30 UTC = 2026-11-30 23:30 em São Paulo (UTC-3), segunda-feira
    const m = zonedMoment(new Date("2026-12-01T02:30:00Z"), "America/Sao_Paulo");
    expect(m).toEqual({ dateKey: "2026-11-30", weekday: 1, minutes: 23 * 60 + 30 });
  });

  it("respeita fusos diferentes no Brasil", () => {
    const m = zonedMoment(new Date("2026-12-01T02:30:00Z"), "America/Manaus");
    expect(m.minutes).toBe(22 * 60 + 30);
  });

  it("usa São Paulo se o fuso for inválido", () => {
    const m = zonedMoment(new Date("2026-12-01T02:30:00Z"), "Nada/Aqui");
    expect(m.dateKey).toBe("2026-11-30");
  });
});

describe("ruleMatches", () => {
  const mon = (minutes: number, dateKey = "2026-11-30") => ({ dateKey, weekday: 1, minutes });

  it("janela no mesmo dia, fim exclusivo", () => {
    const r = rule({ start_time: "06:00", end_time: "10:00", days_of_week: [1] });
    expect(ruleMatches(r, mon(6 * 60))).toBe(true);
    expect(ruleMatches(r, mon(9 * 60 + 59))).toBe(true);
    expect(ruleMatches(r, mon(10 * 60))).toBe(false);
    expect(ruleMatches(r, { ...mon(7 * 60), weekday: 2 })).toBe(false);
  });

  it("janela que atravessa a meia-noite usa o dia de início", () => {
    // Sexta 22:00 → sábado 02:00
    const r = rule({ start_time: "22:00", end_time: "02:00", days_of_week: [5] });
    expect(ruleMatches(r, { dateKey: "2026-12-04", weekday: 5, minutes: 23 * 60 })).toBe(true);
    expect(ruleMatches(r, { dateKey: "2026-12-05", weekday: 6, minutes: 60 })).toBe(true);
    expect(ruleMatches(r, { dateKey: "2026-12-05", weekday: 6, minutes: 23 * 60 })).toBe(false);
    expect(ruleMatches(r, { dateKey: "2026-12-04", weekday: 5, minutes: 60 })).toBe(false);
  });

  it("respeita o período de datas", () => {
    const r = rule({ starts_on: "2026-12-01", ends_on: "2026-12-31" });
    expect(ruleMatches(r, mon(600, "2026-11-30"))).toBe(false);
    expect(ruleMatches(r, mon(600, "2026-12-31"))).toBe(true);
    expect(ruleMatches(r, mon(600, "2027-01-01"))).toBe(false);
  });

  it("ignora regras inativas", () => {
    expect(ruleMatches(rule({ is_active: false }), mon(600))).toBe(false);
  });
});

describe("resolvePlaylist", () => {
  const at = { dateKey: "2026-11-30", weekday: 1, minutes: 8 * 60 };

  it("sem regra, usa a playlist padrão da TV", () => {
    expect(resolvePlaylist([], "tv1", "padrao", at)).toEqual({ playlistId: "padrao", ruleId: null });
  });

  it("maior prioridade vence", () => {
    const rules = [
      rule({ id: "a", playlist_id: "manha", priority: 0 }),
      rule({ id: "b", playlist_id: "black-friday", priority: 50 }),
    ];
    expect(resolvePlaylist(rules, "tv1", "padrao", at).playlistId).toBe("black-friday");
  });

  it("no empate, a regra específica da TV vence a geral", () => {
    const rules = [
      rule({ id: "geral", playlist_id: "geral", created_at: "2026-02-01T00:00:00Z" }),
      rule({ id: "tv", playlist_id: "so-tv1", screen_id: "tv1", created_at: "2026-01-01T00:00:00Z" }),
    ];
    expect(resolvePlaylist(rules, "tv1", null, at).playlistId).toBe("so-tv1");
    expect(resolvePlaylist(rules, "tv2", null, at).playlistId).toBe("geral");
  });

  it("no empate total, a mais recente vence", () => {
    const rules = [
      rule({ id: "velha", playlist_id: "velha", created_at: "2026-01-01T00:00:00Z" }),
      rule({ id: "nova", playlist_id: "nova", created_at: "2026-03-01T00:00:00Z" }),
    ];
    expect(resolvePlaylist(rules, "tv1", null, at).playlistId).toBe("nova");
  });
});

describe("daySegments", () => {
  it("monta a linha do tempo do dia com a playlist padrão nos intervalos", () => {
    const rules = [
      rule({ id: "manha", playlist_id: "manha", start_time: "06:00", end_time: "10:00", days_of_week: [1] }),
      rule({ id: "noite", playlist_id: "noite", start_time: "18:00", end_time: "22:00", days_of_week: [1] }),
    ];
    expect(daySegments(rules, "tv1", "padrao", "2026-11-30")).toEqual([
      { start: 0, end: 360, playlistId: "padrao", ruleId: null },
      { start: 360, end: 600, playlistId: "manha", ruleId: "manha" },
      { start: 600, end: 1080, playlistId: "padrao", ruleId: null },
      { start: 1080, end: 1320, playlistId: "noite", ruleId: "noite" },
      { start: 1320, end: 1440, playlistId: "padrao", ruleId: null },
    ]);
  });

  it("mostra a cauda de uma janela que começou no dia anterior", () => {
    const rules = [rule({ id: "madrugada", playlist_id: "m", start_time: "22:00", end_time: "02:00", days_of_week: [0] })];
    // 2026-11-30 é segunda; a regra começa domingo 22h
    expect(daySegments(rules, "tv1", null, "2026-11-30")).toEqual([
      { start: 0, end: 120, playlistId: "m", ruleId: "madrugada" },
      { start: 120, end: 1440, playlistId: null, ruleId: null },
    ]);
  });
});

describe("descrições", () => {
  it("resume dias e janelas", () => {
    expect(describeDays([1, 2, 3, 4, 5])).toBe("Seg a Sex");
    expect(describeDays([6, 0])).toBe("Sáb e Dom");
    expect(describeDays([0, 1, 2, 3, 4, 5, 6])).toBe("Todos os dias");
    expect(describeDays([1, 3, 5])).toBe("Seg, Qua, Sex");
    expect(describeWindow("00:00", "24:00")).toBe("Dia inteiro");
    expect(describeWindow("06:00:00", "10:00:00")).toBe("06:00–10:00");
    expect(describeWindow("22:00", "02:00")).toBe("22:00–02:00 (vira a noite)");
  });
});
