import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Link2, Trash2, UserMinus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/EmptyState";
import { Section } from "@/components/PageHeader";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { GymInvite, GymMember, MemberRole } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { useAuth } from "../auth/AuthProvider";
import { ROLE_LABEL, useCurrentGym } from "../gym/GymProvider";
import { keys } from "../queries";

const ROLE_HELP: Record<MemberRole, string> = {
  owner: "Tudo, inclusive equipe e proprietários.",
  admin: "TVs, programação, configurações e convites.",
  editor: "Mídia, conteúdos e playlists.",
};

function inviteLink(token: string) {
  return `${window.location.origin}/convite/${token}`;
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Link copiado. Envie para a pessoa por WhatsApp ou e-mail.");
  } catch {
    window.prompt("Copie o link do convite:", text);
  }
}

export function TeamSection() {
  const gym = useCurrentGym();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MemberRole>("editor");
  const [removing, setRemoving] = useState<GymMember | null>(null);
  const isOwner = gym.can("owner");

  const members = useQuery({
    queryKey: keys.members(gym.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("gym_members")
        .select("gym_id, user_id, role, created_at, profile:profiles(id, email, full_name)")
        .eq("gym_id", gym.id)
        .order("created_at");
      if (error) throw error;
      return data as unknown as GymMember[];
    },
  });

  const invites = useQuery({
    queryKey: keys.invites(gym.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("gym_invites")
        .select("*")
        .eq("gym_id", gym.id)
        .is("accepted_at", null)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as GymInvite[];
    },
  });

  const invite = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("create_gym_invite", { p_gym_id: gym.id, p_email: email.trim(), p_role: role });
      if (error) throw error;
      return data as GymInvite;
    },
    onSuccess: (inv) => {
      setEmail("");
      void queryClient.invalidateQueries({ queryKey: keys.invites(gym.id) });
      void copy(inviteLink(inv.token));
    },
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("gym_invites").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: keys.invites(gym.id) }),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const changeRole = useMutation({
    mutationFn: async ({ userId, next }: { userId: string; next: MemberRole }) => {
      const { error } = await supabase.rpc("update_member_role", { p_gym_id: gym.id, p_user_id: userId, p_role: next });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Papel atualizado");
      void queryClient.invalidateQueries({ queryKey: keys.members(gym.id) });
      void queryClient.invalidateQueries({ queryKey: ["memberships"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: async (userId: string) => {
      const { error } = await supabase.rpc("remove_member", { p_gym_id: gym.id, p_user_id: userId });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Pessoa removida da equipe");
      setRemoving(null);
      void queryClient.invalidateQueries({ queryKey: keys.members(gym.id) });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const roles: MemberRole[] = isOwner ? ["editor", "admin", "owner"] : ["editor"];

  return (
    <div className="grid gap-6">
      <Section title="Convidar pessoa" description="Gera um link de convite válido por 7 dias. A pessoa entra com o e-mail convidado.">
        <form
          className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (email.includes("@")) invite.mutate();
          }}
        >
          <Field label="E-mail" htmlFor="invite-email">
            <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@academia.com.br" />
          </Field>
          <Field label="Papel" htmlFor="invite-role">
            <Select value={role} onValueChange={(v) => setRole(v as MemberRole)}>
              <SelectTrigger id="invite-role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(["editor", "admin"] as MemberRole[]).map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Button type="submit" loading={invite.isPending} disabled={!email.includes("@")}>
            <Link2 />
            Gerar convite
          </Button>
        </form>
        <p className="mt-2 text-[12.5px] text-subtle-foreground">{ROLE_HELP[role]}</p>
        {invite.error && <div className="mt-3"><ErrorState error={errorMessage(invite.error)} /></div>}

        {(invites.data ?? []).length > 0 && (
          <ul className="mt-5 divide-y divide-border rounded-lg border border-border">
            {invites.data!.map((inv) => {
              const expired = new Date(inv.expires_at) < new Date();
              return (
                <li key={inv.id} className="flex items-center gap-3 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px]">{inv.email}</p>
                    <p className="text-[12px] text-muted-foreground">
                      {ROLE_LABEL[inv.role]}, {expired ? "expirou" : `vale até ${formatDate(inv.expires_at)}`}
                    </p>
                  </div>
                  {!expired && (
                    <Button variant="ghost" size="sm" onClick={() => void copy(inviteLink(inv.token))}>
                      <Copy />
                      Copiar link
                    </Button>
                  )}
                  <Button variant="ghost" size="icon-sm" aria-label={`Cancelar convite de ${inv.email}`} onClick={() => revoke.mutate(inv.id)}>
                    <Trash2 />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Equipe">
        {members.isLoading ? (
          <Skeleton className="h-24" />
        ) : members.error ? (
          <ErrorState error={errorMessage(members.error)} />
        ) : (
          <ul className="divide-y divide-border">
            {members.data!.map((m) => {
              const isMe = m.user_id === user?.id;
              const canEdit = isOwner || (gym.can("admin") && m.role === "editor");
              return (
                <li key={m.user_id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-raised text-[12.5px] font-semibold" aria-hidden>
                    {(m.profile?.full_name || m.profile?.email || "?").slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-medium">
                      {m.profile?.full_name || m.profile?.email}
                      {isMe && <Badge variant="muted">você</Badge>}
                    </p>
                    <p className="truncate text-[12.5px] text-muted-foreground">{m.profile?.email}</p>
                  </div>
                  {canEdit && !isMe ? (
                    <Select value={m.role} onValueChange={(v) => changeRole.mutate({ userId: m.user_id, next: v as MemberRole })}>
                      <SelectTrigger className="h-8 w-48" aria-label={`Papel de ${m.profile?.email}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {roles.map((r) => (
                          <SelectItem key={r} value={r}>
                            {ROLE_LABEL[r]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <span className="text-[13px] text-muted-foreground">{ROLE_LABEL[m.role]}</span>
                  )}
                  {(canEdit || isMe) && (
                    <Button variant="ghost" size="icon-sm" aria-label={isMe ? "Sair da equipe" : `Remover ${m.profile?.email}`} onClick={() => setRemoving(m)}>
                      <UserMinus />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={removing?.user_id === user?.id ? "Sair da equipe desta academia?" : `Remover ${removing?.profile?.full_name || removing?.profile?.email}?`}
        description="A pessoa perde o acesso ao painel desta academia. Os conteúdos que ela criou continuam."
        confirmLabel={removing?.user_id === user?.id ? "Sair da equipe" : "Remover da equipe"}
        destructive
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.user_id)}
      />
    </div>
  );
}
