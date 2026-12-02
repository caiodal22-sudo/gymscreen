import { useMutation } from "@tanstack/react-query";
import { AtSign, MonitorPlay, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { BlockFeed, FeedKind, PlaylistItem } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { formatRelative } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { useInstagramIntegration } from "../queries";

const IG_KINDS: { kind: Exclude<FeedKind, "youtube">; label: string; hint: string }[] = [
  { kind: "instagram_posts", label: "Posts e reels", hint: "As publicações mais recentes do perfil da academia." },
  { kind: "instagram_stories", label: "Stories", hint: "Os stories do momento. Saem da TV quando vencem as 24 h." },
  { kind: "instagram_athletes", label: "Atletas citados", hint: "Posts da academia que citam alguém (@) na legenda, com moldura de atleta." },
];

export function feedLabel(feed: Pick<BlockFeed, "kind" | "config">): string {
  if (feed.kind === "youtube") return `YouTube: ${feed.config.title ?? (feed.config.playlist_id ? "playlist" : "canal")}`;
  return `Instagram: ${IG_KINDS.find((k) => k.kind === feed.kind)?.label.toLowerCase() ?? ""}`;
}

function parseHandles(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map((h) => h.trim().replace(/^@/, "").toLowerCase())
        .filter((h) => /^[a-z0-9._]{1,30}$/.test(h)),
    ),
  ];
}

async function syncNow(feedId: string) {
  const { data, error } = await supabase.functions.invoke("sync-feeds", { body: { feed_id: feedId } });
  if (error) throw error;
  return data as { ok: boolean; added: number; removed: number; total: number; error?: string };
}

function FeedRow({ feed, onChanged }: { feed: BlockFeed; onChanged: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [exclude, setExclude] = useState((feed.config.exclude ?? []).map((h) => `@${h}`).join(" "));
  const update = useMutation({
    mutationFn: async (patch: Partial<Pick<BlockFeed, "max_items" | "is_enabled" | "config">>) => {
      const { error } = await supabase.from("block_feeds").update(patch).eq("id", feed.id);
      if (error) throw error;
    },
    onSuccess: onChanged,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("block_feeds").delete().eq("id", feed.id);
      if (error) throw error;
    },
    onSuccess: () => {
      setConfirm(false);
      toast.success("Fonte removida. Os itens automáticos dela saíram do bloco.");
      onChanged();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const sync = useMutation({
    mutationFn: () => syncNow(feed.id),
    onSuccess: (r) => {
      if (r.ok) toast.success(r.added || r.removed ? `Atualizado: ${r.added} novos, ${r.removed} saíram.` : "Atualizado. Nada novo por enquanto.");
      else toast.error(r.error ?? "Não foi possível atualizar.");
      onChanged();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const status =
    feed.last_status === "error"
      ? feed.last_error
      : feed.last_status === "pending"
        ? "Aguardando a primeira atualização"
        : `Atualizado ${formatRelative(feed.last_synced_at)}, ${feed.last_count ?? 0} ${feed.last_count === 1 ? "item" : "itens"} no bloco`;

  return (
    <li className={cn("grid gap-2 px-3 py-3", !feed.is_enabled && "opacity-60")}>
      <div className="flex items-start gap-2.5">
        {feed.kind === "youtube" ? (
          <MonitorPlay className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        ) : (
          <AtSign className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-medium">{feedLabel(feed)}</p>
          <p className={cn("text-[12px]", feed.last_status === "error" ? "text-[#f08a85]" : "text-muted-foreground")} role={feed.last_status === "error" ? "alert" : undefined}>
            {status}
          </p>
        </div>
        <Switch
          checked={feed.is_enabled}
          onCheckedChange={(v) => update.mutate({ is_enabled: v })}
          aria-label={feed.is_enabled ? `Pausar ${feedLabel(feed)}` : `Retomar ${feedLabel(feed)}`}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-6">
        <Select value={String(feed.max_items)} onValueChange={(v) => update.mutate({ max_items: Number(v) })}>
          <SelectTrigger className="h-8 w-[8.5rem] text-[12.5px]" aria-label="Quantos itens manter no bloco">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[3, 5, 10, 20, 30].map((n) => (
              <SelectItem key={n} value={String(n)}>
                Até {n} itens
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" variant="secondary" className="h-8" onClick={() => sync.mutate()} loading={sync.isPending}>
          <RefreshCw />
          Atualizar agora
        </Button>
        <Button size="icon-sm" variant="ghost" onClick={() => setConfirm(true)} aria-label={`Remover ${feedLabel(feed)}`}>
          <Trash2 />
        </Button>
      </div>
      {feed.kind === "instagram_athletes" && (
        <div className="grid gap-1 pl-6">
          <label htmlFor={`exclude-${feed.id}`} className="text-[12px] text-muted-foreground">
            Não mostrar estes perfis
          </label>
          <Input
            id={`exclude-${feed.id}`}
            value={exclude}
            onChange={(e) => setExclude(e.target.value)}
            onBlur={() => {
              const list = parseHandles(exclude);
              setExclude(list.map((h) => `@${h}`).join(" "));
              if (list.join() !== (feed.config.exclude ?? []).join()) update.mutate({ config: { ...feed.config, exclude: list } });
            }}
            placeholder="@perfil @outro"
            className="h-8 text-[12.5px]"
          />
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Remover ${feedLabel(feed)}?`}
        description="Os itens que esta fonte trouxe saem do bloco e da biblioteca. Itens que você adicionou à mão continuam."
        confirmLabel="Remover fonte"
        destructive
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </li>
  );
}

/** Seção "Atualização automática" do painel do bloco. */
export function BlockFeeds({ block, gymId, onChanged }: { block: PlaylistItem; gymId: string; onChanged: () => void }) {
  const feeds = block.feeds ?? [];
  const integration = useInstagramIntegration(gymId);
  const [adding, setAdding] = useState<"youtube" | "instagram" | null>(null);
  const [ytInput, setYtInput] = useState("");
  const [onlyVideos, setOnlyVideos] = useState(true);
  const [igKind, setIgKind] = useState<Exclude<FeedKind, "youtube">>(block.source === "media" ? "instagram_athletes" : "instagram_posts");
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: async (input: { kind: FeedKind; config: Record<string, unknown> }) => {
      const { data, error } = await supabase
        .from("block_feeds")
        .insert({ gym_id: gymId, item_id: block.id, kind: input.kind, config: input.config, max_items: input.kind === "instagram_stories" ? 20 : 10 })
        .select("id")
        .single();
      if (error) throw error;
      return (data as { id: string }).id;
    },
  });

  const addYoutube = useMutation({
    mutationFn: async () => {
      setError(null);
      const { data, error } = await supabase.functions.invoke("sync-feeds", { body: { action: "resolve_youtube", input: ytInput } });
      if (error) throw error;
      const r = data as { config?: Record<string, unknown>; error?: string };
      if (!r.config) throw new Error(r.error ?? "Não encontramos essa fonte no YouTube.");
      const id = await create.mutateAsync({ kind: "youtube", config: { ...r.config, exclude_shorts: onlyVideos } });
      return { id, title: r.config.title as string | undefined, sync: await syncNow(id).catch(() => null) };
    },
    onSuccess: ({ title, sync }) => {
      setAdding(null);
      setYtInput("");
      toast.success(sync?.ok ? `${title ?? "Fonte"} seguida: ${sync.added} vídeos no bloco.` : `${title ?? "Fonte"} seguida. Os vídeos entram na próxima atualização.`);
      onChanged();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const addInstagram = useMutation({
    mutationFn: async () => {
      setError(null);
      const id = await create.mutateAsync({ kind: igKind, config: {} });
      return integration.data ? await syncNow(id).catch(() => null) : null;
    },
    onSuccess: (sync) => {
      setAdding(null);
      toast.success(sync?.ok ? `Instagram ligado ao bloco: ${sync.added} itens.` : "Fonte criada. Ela atualiza assim que o Instagram estiver conectado.");
      onChanged();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <section className="border-b border-border px-5 py-5" aria-labelledby="block-feeds-title">
      <h3 id="block-feeds-title" className="text-[14px] font-semibold">
        Atualização automática
      </h3>
      <p className="mb-3 text-[12.5px] text-muted-foreground">
        {feeds.length ? "Itens novos entram sozinhos; os mais antigos saem." : "Siga um canal do YouTube ou o Instagram da academia e o bloco se atualiza sozinho."}
      </p>

      {feeds.length > 0 && (
        <ul className="mb-3 divide-y divide-border rounded-lg border border-border">
          {feeds.map((f) => (
            <FeedRow key={f.id} feed={f} onChanged={onChanged} />
          ))}
        </ul>
      )}

      {adding === null && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setAdding("youtube")}>
            <MonitorPlay />
            Seguir canal do YouTube
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setAdding("instagram")}>
            <AtSign />
            Seguir o Instagram
          </Button>
        </div>
      )}

      {adding === "youtube" && (
        <form
          className="grid gap-2 rounded-lg bg-background/60 p-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            addYoutube.mutate();
          }}
        >
          <label htmlFor="yt-source" className="text-[13px] font-medium">
            Link do canal ou da playlist
          </label>
          <Input
            id="yt-source"
            autoFocus
            value={ytInput}
            onChange={(e) => setYtInput(e.target.value)}
            placeholder="youtube.com/@canal ou youtube.com/playlist?list=…"
          />
          <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <Switch checked={onlyVideos} onCheckedChange={setOnlyVideos} aria-label="Só vídeos, sem Shorts" />
            Só vídeos deitados (sem Shorts)
          </label>
          <p className="text-[12px] text-subtle-foreground">Dica: crie uma playlist no YouTube e adicione vídeos nela pelo celular. Eles entram na TV sozinhos.</p>
          {error && (
            <p className="text-[12.5px] text-destructive" role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" loading={addYoutube.isPending} disabled={!ytInput.trim()}>
              Seguir
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(null)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}

      {adding === "instagram" && (
        <div className="grid gap-2.5 rounded-lg bg-background/60 p-3.5">
          <p className="text-[13px] font-medium" id="ig-kind-label">
            O que trazer do Instagram{integration.data?.account_username ? ` @${integration.data.account_username}` : ""}
          </p>
          <ToggleGroup type="single" value={igKind} aria-labelledby="ig-kind-label" onValueChange={(v) => v && setIgKind(v as typeof igKind)}>
            {IG_KINDS.map((k) => (
              <ToggleGroupItem key={k.kind} value={k.kind}>
                {k.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <p className="text-[12.5px] text-muted-foreground">{IG_KINDS.find((k) => k.kind === igKind)?.hint}</p>
          {!integration.data && (
            <p className="text-[12.5px] text-accent">
              O Instagram da academia ainda não está conectado. A fonte fica pronta e começa a atualizar quando{" "}
              <Link to="/configuracoes?aba=contas" className="underline underline-offset-4">
                a conta for conectada
              </Link>
              .
            </p>
          )}
          {error && (
            <p className="text-[12.5px] text-destructive" role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button size="sm" onClick={() => addInstagram.mutate()} loading={addInstagram.isPending}>
              Seguir
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAdding(null)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
