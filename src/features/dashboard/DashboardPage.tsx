import { Check, Tv } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ContentTypeIcon, ContentTypeLabel } from "@/components/ContentTypeIcon";
import { ErrorState } from "@/components/EmptyState";
import { PageHeader, Section } from "@/components/PageHeader";
import { isOnline, StatusDot } from "@/components/StatusDot";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CONTENT_TYPES } from "@/domain/content-types";
import { contentStatus } from "@/domain/playlist";
import { WEEKDAY_SHORT, weekdayOf, zonedMoment } from "@/domain/schedule";
import { errorMessage } from "@/lib/errors";
import { formatDate, formatDuration, formatNumber, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAuth } from "../auth/AuthProvider";
import { useCurrentGym } from "../gym/GymProvider";
import { useContents, useDashboardStats, usePlaylists, useSchedules, useScreens } from "../queries";
import { DayTimeline } from "../schedules/DayTimeline";

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="px-4 py-3.5 sm:px-5">
      <p className="text-[12.5px] text-muted-foreground">{label}</p>
      <p className="mt-1 text-[24px] font-bold leading-none semi-condensed tabular">{value}</p>
      {hint && <p className="mt-1 text-[12px] text-subtle-foreground">{hint}</p>}
    </div>
  );
}

function FirstSteps({ hasScreens, hasContents, hasItems }: { hasScreens: boolean; hasContents: boolean; hasItems: boolean }) {
  const steps = [
    { done: hasContents, title: "Crie os primeiros conteúdos", text: "Um vídeo do YouTube, uma promoção, um aviso.", to: "/conteudos", cta: "Criar conteúdo" },
    { done: hasItems, title: "Monte a playlist", text: "Arraste os conteúdos na ordem em que devem aparecer.", to: "/playlists", cta: "Abrir playlists" },
    { done: hasScreens, title: "Conecte a primeira TV", text: `Na TV, abra ${window.location.host}/player e digite o código no painel.`, to: "/tvs", cta: "Adicionar TV" },
  ];
  const next = steps.find((s) => !s.done);
  if (!next) return null;
  return (
    <Section title="Primeiros passos" description="Três passos para a academia sair do YouTube no automático." className="mb-6">
      <ol className="grid gap-3 md:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.title} className={cn("rounded-lg border p-4", s === next ? "border-accent/60 bg-accent/5" : "border-border")}>
            <div className="flex items-center gap-2.5">
              <span
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-bold",
                  s.done ? "bg-success text-white" : s === next ? "bg-accent text-accent-foreground" : "bg-raised text-muted-foreground",
                )}
              >
                {s.done ? <Check className="size-3.5" /> : i + 1}
              </span>
              <p className={cn("text-[14px] font-semibold", s.done && "text-muted-foreground line-through")}>{s.title}</p>
            </div>
            <p className="mt-2 text-[13px] text-muted-foreground">{s.text}</p>
            {s === next && (
              <Button asChild size="sm" className="mt-3">
                <Link to={s.to}>{s.cta}</Link>
              </Button>
            )}
          </li>
        ))}
      </ol>
    </Section>
  );
}

export function DashboardPage() {
  const gym = useCurrentGym();
  const { profile } = useAuth();
  const screens = useScreens(gym.id, { live: true });
  const contents = useContents(gym.id);
  const playlists = usePlaylists(gym.id);
  const schedules = useSchedules(gym.id);
  const stats = useDashboardStats(gym.id);

  const now = zonedMoment(new Date(), gym.timezone);
  const list = screens.data ?? [];
  const online = list.filter((s) => isOnline(s.last_seen_at)).length;
  const live = (contents.data ?? []).filter((c) => contentStatus(c) === "live").length;
  const playlistNames = useMemo(() => new Map((playlists.data ?? []).map((p) => [p.id, p.name])), [playlists.data]);
  const playlistOrder = useMemo(() => (playlists.data ?? []).map((p) => p.id), [playlists.data]);
  const loading = screens.isLoading || contents.isLoading || playlists.isLoading;

  const chartData = (stats.data?.by_day ?? []).map((d) => ({
    ...d,
    label: d.day === now.dateKey ? "Hoje" : `${WEEKDAY_SHORT[weekdayOf(d.day)]} ${d.day.slice(8)}`,
  }));
  const weekPlays = chartData.reduce((s, d) => s + d.plays, 0);
  const firstName = profile?.full_name?.split(" ")[0];

  return (
    <>
      <PageHeader
        title={firstName ? `Olá, ${firstName}` : "Visão geral"}
        description={`${gym.name}, ${new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: gym.timezone }).format(new Date())}.`}
      />

      {screens.error && <ErrorState error={errorMessage(screens.error)} onRetry={() => void screens.refetch()} />}

      {!loading && (
        <FirstSteps
          hasScreens={list.length > 0}
          hasContents={(contents.data ?? []).length > 0}
          hasItems={(playlists.data ?? []).some((p) => p.items.length > 0)}
        />
      )}

      {/* Indicadores */}
      <div className="mb-6 grid grid-cols-2 divide-x divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface lg:grid-cols-4 lg:divide-y-0 [&>*:nth-child(3)]:border-l-0 lg:[&>*:nth-child(3)]:border-l">
        <Stat label="TVs online" value={loading ? "–" : `${online} de ${list.length}`} hint={`Plano: até ${gym.max_screens}`} />
        <Stat label="Conteúdos no ar" value={loading ? "–" : formatNumber(live)} hint={`${formatNumber((contents.data ?? []).length)} no total`} />
        <Stat label="Exibições hoje" value={stats.data ? formatNumber(stats.data.plays_today) : "–"} hint="Somando todas as TVs" />
        <Stat label="Tempo de tela hoje" value={stats.data ? formatDuration(stats.data.seconds_today) : "–"} hint="Conteúdo exibido" />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-6">
          <Section
            title="TVs agora"
            actions={
              <Button asChild variant="ghost" size="sm">
                <Link to="/tvs">Gerenciar</Link>
              </Button>
            }
          >
            {loading ? (
              <Skeleton className="h-24" />
            ) : list.length === 0 ? (
              <div className="flex items-center gap-3 text-[13.5px] text-muted-foreground">
                <Tv className="size-5 shrink-0" />
                Nenhuma TV conectada.
              </div>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {list.map((s) => {
                  const on = isOnline(s.last_seen_at);
                  const st = s.player_status ?? {};
                  return (
                    <li key={s.id} className="rounded-lg border border-border bg-background/50 p-3.5">
                      <div className="flex items-center gap-2">
                        <StatusDot online={on} />
                        <span className="truncate text-[14px] font-semibold">{s.name}</span>
                      </div>
                      <p className="mt-2 truncate text-[13px]">
                        {!s.is_active ? (
                          <span className="text-muted-foreground">Pausada</span>
                        ) : on && st.content_title ? (
                          st.content_title
                        ) : (
                          <span className="text-muted-foreground">{s.last_seen_at ? `Offline, visto ${formatRelative(s.last_seen_at)}` : "Aguardando o primeiro sinal"}</span>
                        )}
                      </p>
                      {on && st.content_type && (
                        <div className="mt-1">
                          <ContentTypeLabel type={st.content_type} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <Section
            title="Programação de hoje"
            actions={
              <Button asChild variant="ghost" size="sm">
                <Link to="/programacao">Ver programação</Link>
              </Button>
            }
          >
            {loading || schedules.isLoading ? (
              <Skeleton className="h-20" />
            ) : list.length === 0 ? (
              <p className="text-[13.5px] text-muted-foreground">Aparece aqui quando houver TVs conectadas.</p>
            ) : (
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-4">
                {list.map((s) => (
                  <li key={s.id} className="min-w-0">
                    <p className="mb-1.5 text-[13px] font-medium">{s.name}</p>
                    <DayTimeline
                      rules={schedules.data ?? []}
                      screenId={s.id}
                      defaultPlaylistId={s.default_playlist_id}
                      dateKey={now.dateKey}
                      playlistNames={playlistNames}
                      playlistOrder={playlistOrder}
                      nowMinutes={now.minutes}
                    />
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <div className="grid content-start gap-6">
          <Section title="Exibições nos últimos 7 dias" description={stats.data ? `${formatNumber(weekPlays)} no total` : undefined}>
            {stats.isLoading ? (
              <Skeleton className="h-48" />
            ) : stats.error ? (
              <ErrorState error={errorMessage(stats.error)} />
            ) : (
              <>
                <div className="h-48" aria-hidden>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="28%">
                      <CartesianGrid vertical={false} stroke="#30343a" />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "#9ba0a8", fontSize: 11.5 }} interval={0} />
                      <YAxis tickLine={false} axisLine={false} tick={{ fill: "#6f747c", fontSize: 11 }} allowDecimals={false} width={36} />
                      <Tooltip
                        cursor={{ fill: "rgba(255,255,255,0.04)" }}
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const d = payload[0].payload as (typeof chartData)[number];
                          return (
                            <div className="rounded-md border border-border bg-raised px-3 py-2 text-[12.5px] shadow-lg">
                              <p className="font-medium">{formatDate(`${d.day}T12:00:00`)}</p>
                              <p className="text-muted-foreground tabular">
                                {formatNumber(d.plays)} exibições, {formatDuration(d.seconds)}
                              </p>
                            </div>
                          );
                        }}
                      />
                      <Bar dataKey="plays" fill="#ecebe7" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <table className="sr-only">
                  <caption>Exibições por dia</caption>
                  <tbody>
                    {chartData.map((d) => (
                      <tr key={d.day}>
                        <th scope="row">{d.label}</th>
                        <td>{d.plays} exibições</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </Section>

          <Section title="Mais exibidos na semana">
            {(stats.data?.top_contents ?? []).length === 0 ? (
              <p className="text-[13.5px] text-muted-foreground">As TVs registram cada exibição. Os números aparecem aqui depois das primeiras horas.</p>
            ) : (
              <ol className="grid gap-2.5">
                {stats.data!.top_contents.map((c) => (
                  <li key={c.content_id} className="flex items-center gap-3">
                    <ContentTypeIcon type={c.type} className="size-6" />
                    <span className="min-w-0 flex-1 truncate text-[13.5px]">{c.title}</span>
                    <span className="text-[12.5px] text-muted-foreground tabular">{formatNumber(c.plays)}</span>
                  </li>
                ))}
              </ol>
            )}
          </Section>

          <Section
            title="Adicionados recentemente"
            actions={
              <Button asChild variant="ghost" size="sm">
                <Link to="/conteudos">Ver todos</Link>
              </Button>
            }
          >
            {contents.isLoading ? (
              <Skeleton className="h-24" />
            ) : (contents.data ?? []).length === 0 ? (
              <p className="text-[13.5px] text-muted-foreground">Nenhum conteúdo ainda.</p>
            ) : (
              <ul className="grid gap-2.5">
                {contents.data!.slice(0, 5).map((c) => (
                  <li key={c.id} className="flex items-center gap-3">
                    <ContentTypeIcon type={c.type} className="size-6" />
                    <span className="min-w-0 flex-1 truncate text-[13.5px]">{c.title}</span>
                    <span className="shrink-0 text-[12px] text-subtle-foreground">{CONTENT_TYPES[c.type].label}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
