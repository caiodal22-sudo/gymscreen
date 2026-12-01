import { daySegments, formatMinutes, type ScheduleRule } from "@/domain/schedule";
import { cn } from "@/lib/utils";

export const PLAYLIST_TONES = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];

export function toneFor(playlistId: string | null, order: string[]): string {
  if (!playlistId) return "transparent";
  const i = order.indexOf(playlistId);
  return PLAYLIST_TONES[(i < 0 ? 0 : i) % PLAYLIST_TONES.length];
}

/** Linha do tempo de 24 h de uma TV: o que toca em cada faixa do dia. */
export function DayTimeline({
  rules,
  screenId,
  defaultPlaylistId,
  dateKey,
  playlistNames,
  playlistOrder,
  nowMinutes,
  compact,
}: {
  rules: ScheduleRule[];
  screenId: string;
  defaultPlaylistId: string | null;
  dateKey: string;
  playlistNames: Map<string, string>;
  playlistOrder: string[];
  nowMinutes?: number | null;
  compact?: boolean;
}) {
  const segments = daySegments(rules, screenId, defaultPlaylistId, dateKey);

  return (
    <div className="min-w-0">
      <div className={cn("relative flex w-full min-w-0 overflow-hidden rounded-md border border-border bg-background", compact ? "h-7" : "h-10")}>
        {segments.map((seg) => {
          const width = ((seg.end - seg.start) / 1440) * 100;
          const name = seg.playlistId ? (playlistNames.get(seg.playlistId) ?? "Playlist") : "Nada programado";
          const label = `${formatMinutes(seg.start)}–${formatMinutes(seg.end)}: ${name}${seg.ruleId ? "" : seg.playlistId ? " (padrão)" : ""}`;
          return (
            <div
              key={`${seg.start}-${seg.end}`}
              title={label}
              className={cn(
                "relative flex h-full min-w-0 shrink-0 items-center overflow-hidden border-r-2 border-background px-2 text-[11.5px] font-medium last:border-r-0",
                seg.ruleId ? "text-[#18191c]" : "text-muted-foreground",
              )}
              style={{
                width: `${width}%`,
                background: seg.ruleId ? toneFor(seg.playlistId, playlistOrder) : undefined,
                backgroundImage: seg.ruleId
                  ? undefined
                  : "repeating-linear-gradient(135deg, transparent 0 6px, rgba(255,255,255,0.035) 6px 12px)",
              }}
            >
              {!compact && width > 9 && <span className="hidden truncate sm:inline">{name}</span>}
            </div>
          );
        })}
        {nowMinutes != null && (
          <div className="absolute inset-y-0 w-0.5 bg-accent" style={{ left: `${(nowMinutes / 1440) * 100}%` }} aria-label={`Agora, ${formatMinutes(nowMinutes)}`} />
        )}
      </div>
      {!compact && (
        <div className="mt-1 flex justify-between text-[11px] text-subtle-foreground tabular" aria-hidden>
          {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => (
            <span key={h}>{h}h</span>
          ))}
        </div>
      )}
    </div>
  );
}
