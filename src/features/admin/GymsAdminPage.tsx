import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ErrorState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/errors";
import { formatDate, fromLocalInput, toLocalInput } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { useAuth } from "../auth/AuthProvider";
import { useGym } from "../gym/GymProvider";

interface AdminGym {
  id: string;
  name: string;
  slug: string;
  plan: "trial" | "basic" | "pro" | "network";
  max_screens: number;
  trial_ends_at: string | null;
  created_at: string;
  owner_email: string | null;
  screens_count: number;
  screens_online: number;
  contents_count: number;
}

const PLANS = [
  { value: "trial", label: "Teste grátis" },
  { value: "basic", label: "Básico" },
  { value: "pro", label: "Profissional" },
  { value: "network", label: "Rede" },
];

/** Operação da plataforma: visível só para super administradores. */
export function GymsAdminPage() {
  const { profile } = useAuth();
  const { selectGym } = useGym();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<AdminGym | null>(null);
  const [plan, setPlan] = useState("trial");
  const [maxScreens, setMaxScreens] = useState("2");
  const [trialEnds, setTrialEnds] = useState("");

  const gyms = useQuery({
    queryKey: ["admin-gyms"],
    enabled: Boolean(profile?.is_super_admin),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_list_gyms");
      if (error) throw error;
      return data as AdminGym[];
    },
  });

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("admin_update_gym_plan", {
        p_gym_id: editing!.id,
        p_plan: plan,
        p_max_screens: Number(maxScreens),
        p_trial_ends_at: fromLocalInput(trialEnds),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Plano atualizado");
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-gyms"] });
    },
  });

  if (!profile?.is_super_admin) {
    return <ErrorState error="Área restrita à operação da plataforma." />;
  }

  return (
    <>
      <PageHeader title="Todas as academias" description="Clientes da plataforma, uso e planos." />
      {gyms.error && <ErrorState error={errorMessage(gyms.error)} />}
      {gyms.isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface">
          <table className="w-full min-w-[760px] text-left text-[13px]">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Academia</th>
                <th className="px-4 py-2.5 font-medium">Proprietário</th>
                <th className="px-4 py-2.5 font-medium">Plano</th>
                <th className="px-4 py-2.5 text-right font-medium">TVs</th>
                <th className="px-4 py-2.5 text-right font-medium">Conteúdos</th>
                <th className="px-4 py-2.5 font-medium">Desde</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {gyms.data!.map((g) => (
                <tr key={g.id}>
                  <td className="px-4 py-2.5 font-medium">{g.name}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{g.owner_email}</td>
                  <td className="px-4 py-2.5">{PLANS.find((p) => p.value === g.plan)?.label}</td>
                  <td className="px-4 py-2.5 text-right tabular">
                    {g.screens_online}/{g.screens_count} <span className="text-subtle-foreground">de {g.max_screens}</span>
                  </td>
                  <td className="px-4 py-2.5 text-right tabular">{g.contents_count}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{formatDate(g.created_at)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditing(g);
                        setPlan(g.plan);
                        setMaxScreens(String(g.max_screens));
                        setTrialEnds(toLocalInput(g.trial_ends_at));
                      }}
                    >
                      Plano
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        selectGym(g.id);
                        navigate("/");
                      }}
                    >
                      Abrir painel
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Plano de {editing?.name}</DialogTitle>
            <DialogDescription>Vale imediatamente. Reduzir o limite não desconecta TVs já pareadas.</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            {save.error && <ErrorState error={errorMessage(save.error)} />}
            <Field label="Plano" htmlFor="admin-plan">
              <Select value={plan} onValueChange={setPlan}>
                <SelectTrigger id="admin-plan">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PLANS.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Limite de TVs" htmlFor="admin-max">
              <Input id="admin-max" type="number" min={0} max={500} value={maxScreens} onChange={(e) => setMaxScreens(e.target.value)} className="w-28" />
            </Field>
            <Field label="Fim do teste (opcional)" htmlFor="admin-trial">
              <Input id="admin-trial" type="datetime-local" value={trialEnds} onChange={(e) => setTrialEnds(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
              <Button type="submit" loading={save.isPending}>
                Salvar plano
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
