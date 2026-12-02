import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Section } from "@/components/PageHeader";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { useCurrentGym } from "../gym/GymProvider";
import { useInstagramAvailability, useInstagramIntegration } from "../queries";

/**
 * Conexão com o Instagram da academia. Com a conta conectada, blocos do
 * roteiro podem seguir posts, reels, stories e atletas citados.
 */
export function InstagramSection() {
  const gym = useCurrentGym();
  const queryClient = useQueryClient();
  const integration = useInstagramIntegration(gym.id);
  const availability = useInstagramAvailability();
  const [params, setParams] = useSearchParams();
  const [confirm, setConfirm] = useState(false);
  const canAdmin = gym.can("admin");

  // Volta do login na Meta: ?instagram=conectado|erro&motivo=…
  useEffect(() => {
    const result = params.get("instagram");
    if (!result) return;
    if (result === "conectado") toast.success("Instagram conectado. Os blocos automáticos começam a atualizar em instantes.");
    else toast.error(params.get("motivo") ?? "Não foi possível conectar o Instagram.", { duration: 10_000 });
    const next = new URLSearchParams(params);
    next.delete("instagram");
    next.delete("motivo");
    setParams(next, { replace: true });
    void queryClient.invalidateQueries({ queryKey: ["integration", gym.id, "instagram"] });
  }, [params, setParams, queryClient, gym.id]);

  const start = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("instagram-auth", { body: { action: "start", gym_id: gym.id } });
      if (error) throw error;
      const url = (data as { url?: string }).url;
      if (!url) throw new Error("O servidor não devolveu o endereço de login da Meta.");
      return url;
    },
    onSuccess: (url) => window.location.assign(url),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const disconnect = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("disconnect_integration", { p_gym_id: gym.id, p_provider: "instagram" });
      if (error) throw error;
    },
    onSuccess: () => {
      setConfirm(false);
      toast.success("Instagram desconectado. Os itens que já estão nas TVs continuam até você tirá-los.");
      void queryClient.invalidateQueries({ queryKey: ["integration", gym.id, "instagram"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const data = integration.data;
  const configured = availability.data?.configured ?? false;

  return (
    <Section
      title="Instagram"
      description="Posts, reels e stories da academia entram sozinhos nos blocos automáticos do roteiro."
      actions={
        data ? (
          <Badge variant={data.status === "connected" ? "success" : "danger"}>{data.status === "connected" ? "Conectado" : "Com erro"}</Badge>
        ) : undefined
      }
    >
      <div className="grid gap-4 px-4 py-4 sm:px-5">
        {data ? (
          <>
            <div>
              <p className="text-[15px] font-semibold">@{data.account_username ?? data.account_id}</p>
              <p className="text-[13px] text-muted-foreground">
                {data.page_name ? `Página do Facebook: ${data.page_name}. ` : ""}
                Conectado em {formatDate(data.connected_at)}.
              </p>
            </div>
            {data.status === "error" && data.last_error && (
              <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px]" role="alert">
                {data.last_error}
              </p>
            )}
            {canAdmin && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => start.mutate()} loading={start.isPending} disabled={!configured}>
                  Conectar de novo
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirm(true)}>
                  Desconectar
                </Button>
              </div>
            )}
          </>
        ) : configured ? (
          <>
            <p className="text-[13.5px] text-muted-foreground">
              Você vai entrar com o Facebook de quem administra a Página ligada ao Instagram da academia. O GymScreen só lê as
              publicações; não publica nem responde nada.
            </p>
            {canAdmin ? (
              <div>
                <Button onClick={() => start.mutate()} loading={start.isPending}>
                  Conectar Instagram
                </Button>
              </div>
            ) : (
              <p className="text-[13px] text-subtle-foreground">Peça ao proprietário ou a um administrador para conectar.</p>
            )}
          </>
        ) : (
          <div className="grid gap-2 text-[13.5px] text-muted-foreground">
            <p>A conexão com o Instagram ainda não foi ativada neste servidor. Ela precisa de duas coisas:</p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Instagram da academia como conta profissional, ligado a uma Página do Facebook.</li>
              <li>Um app da Meta com o Login do Facebook para Empresas, com o ID e a chave guardados no servidor.</li>
            </ol>
            <p>Enquanto isso, os blocos do Instagram aceitam fotos e vídeos enviados à mão.</p>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Desconectar o Instagram?"
        description="Os blocos automáticos do Instagram param de atualizar. O que já está nas TVs continua até você tirar."
        confirmLabel="Desconectar"
        destructive
        loading={disconnect.isPending}
        onConfirm={() => disconnect.mutate()}
      />
    </Section>
  );
}
