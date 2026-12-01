/**
 * Resolução da programação: qual playlist toca, em uma TV, em um instante.
 *
 * Usado em dois lugares com o mesmo código:
 *  - no player, a cada poucos segundos (funciona offline, com o manifesto em cache);
 *  - no painel, para desenhar a linha do tempo do dia.
 *
 * Regras (iguais às documentadas na migration 0001):
 *  - vale a regra ativa de maior prioridade;
 *  - empate: a regra específica da TV vence a regra "todas as TVs";
 *  - empate de novo: a mais recente;
 *  - sem regra ativa: playlist padrão da TV;
 *  - end_time <= start_time = janela que atravessa a meia-noite (o dia da
 *    semana e o período valem para o dia em que a janela começa).
 */

export interface ScheduleRule {
  id: string;
  playlist_id: string;
  screen_id: string | null;
  days_of_week: number[];
  start_time: string;
  end_time: string;
  starts_on: string | null;
  ends_on: string | null;
  priority: number;
  created_at: string;
  is_active?: boolean;
}

export interface ZonedMoment {
  /** "YYYY-MM-DD" no fuso da academia */
  dateKey: string;
  /** 0 = domingo … 6 = sábado */
  weekday: number;
  /** minutos desde a meia-noite (0–1439) */
  minutes: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Converte um instante para data/dia/minuto no fuso informado. */
export function zonedMoment(date: Date, timeZone: string): ZonedMoment {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = formatterFor(timeZone).formatToParts(date);
  } catch {
    parts = formatterFor("America/Sao_Paulo").formatToParts(date);
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  let hour = Number(get("hour"));
  if (hour === 24) hour = 0; // motores antigos devolvem "24" à meia-noite
  return {
    dateKey: `${get("year")}-${get("month")}-${get("day")}`,
    weekday: WEEKDAYS[get("weekday")] ?? 0,
    minutes: hour * 60 + Number(get("minute")),
  };
}

/** "HH:MM" ou "HH:MM:SS" → minutos. "24:00" → 1440. */
export function parseTime(value: string): number {
  const [h, m] = value.split(":");
  return Number(h) * 60 + Number(m ?? 0);
}

export function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Soma dias a uma data "YYYY-MM-DD" (aritmética em UTC, sem fuso). */
export function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function weekdayOf(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function dateInRange(rule: ScheduleRule, dateKey: string): boolean {
  if (rule.starts_on && dateKey < rule.starts_on) return false;
  if (rule.ends_on && dateKey > rule.ends_on) return false;
  return true;
}

export function ruleMatches(rule: ScheduleRule, at: ZonedMoment): boolean {
  if (rule.is_active === false) return false;
  const start = parseTime(rule.start_time);
  const end = parseTime(rule.end_time);
  const days = rule.days_of_week;

  if (end > start) {
    return days.includes(at.weekday) && dateInRange(rule, at.dateKey) && at.minutes >= start && at.minutes < end;
  }

  // Atravessa a meia-noite: parte de hoje (a partir do início)…
  if (at.minutes >= start && days.includes(at.weekday) && dateInRange(rule, at.dateKey)) {
    return true;
  }
  // …ou a cauda da janela que começou ontem.
  const yesterday = addDays(at.dateKey, -1);
  const yesterdayWeekday = (at.weekday + 6) % 7;
  return at.minutes < end && days.includes(yesterdayWeekday) && dateInRange(rule, yesterday);
}

function compareRules(a: ScheduleRule, b: ScheduleRule): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  const aSpecific = a.screen_id ? 1 : 0;
  const bSpecific = b.screen_id ? 1 : 0;
  if (aSpecific !== bSpecific) return bSpecific - aSpecific;
  return b.created_at.localeCompare(a.created_at);
}

export interface Resolution {
  playlistId: string | null;
  ruleId: string | null;
}

export function resolvePlaylist(
  rules: ScheduleRule[],
  screenId: string,
  defaultPlaylistId: string | null,
  at: ZonedMoment,
): Resolution {
  let best: ScheduleRule | null = null;
  for (const rule of rules) {
    if (rule.screen_id !== null && rule.screen_id !== screenId) continue;
    if (!ruleMatches(rule, at)) continue;
    if (!best || compareRules(rule, best) < 0) best = rule;
  }
  return best
    ? { playlistId: best.playlist_id, ruleId: best.id }
    : { playlistId: defaultPlaylistId, ruleId: null };
}

export interface DaySegment {
  start: number; // minutos
  end: number; // minutos (exclusivo)
  playlistId: string | null;
  ruleId: string | null;
}

/** Linha do tempo de um dia inteiro para uma TV, em blocos contínuos. */
export function daySegments(
  rules: ScheduleRule[],
  screenId: string,
  defaultPlaylistId: string | null,
  dateKey: string,
): DaySegment[] {
  const weekday = weekdayOf(dateKey);
  const marks = new Set<number>([0, 1440]);
  for (const r of rules) {
    if (r.screen_id !== null && r.screen_id !== screenId) continue;
    marks.add(Math.min(parseTime(r.start_time), 1440));
    marks.add(Math.min(parseTime(r.end_time), 1440));
  }
  const sorted = [...marks].sort((a, b) => a - b);

  const segments: DaySegment[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i];
    const end = sorted[i + 1];
    if (end <= start) continue;
    const res = resolvePlaylist(rules, screenId, defaultPlaylistId, { dateKey, weekday, minutes: start });
    const last = segments[segments.length - 1];
    if (last && last.playlistId === res.playlistId && last.ruleId === res.ruleId) {
      last.end = end;
    } else {
      segments.push({ start, end, playlistId: res.playlistId, ruleId: res.ruleId });
    }
  }
  return segments;
}

export const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
export const WEEKDAY_LONG = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** Resumo legível dos dias: "Todos os dias", "Seg a Sex", "Sáb e Dom", "Seg, Qua, Sex". */
export function describeDays(days: number[]): string {
  const set = [...new Set(days)].sort((a, b) => a - b);
  if (set.length === 7) return "Todos os dias";
  if (set.join() === "1,2,3,4,5") return "Seg a Sex";
  if (set.join() === "0,6") return "Sáb e Dom";
  if (set.join() === "1,2,3,4,5,6") return "Seg a Sáb";
  if (set.length === 1) return WEEKDAY_LONG[set[0]];
  const labels = set.map((d) => WEEKDAY_SHORT[d]);
  return labels.length === 2 ? labels.join(" e ") : labels.join(", ");
}

export function describeWindow(start: string, end: string): string {
  const s = parseTime(start);
  const e = parseTime(end);
  if (s === 0 && e === 1440) return "Dia inteiro";
  const label = `${formatMinutes(s)}–${formatMinutes(e === 1440 ? 1440 : e)}`.replace("24:00", "24h");
  return e <= s ? `${label} (vira a noite)` : label;
}
