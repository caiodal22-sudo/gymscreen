import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/EmptyState";
import { PageHeader, Section } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { useAuth } from "../auth/AuthProvider";

export function AccountPage() {
  const { user, profile, signOut } = useAuth();
  const queryClient = useQueryClient();
  const [name, setName] = useState(profile?.full_name ?? "");
  const [password, setPassword] = useState("");

  useEffect(() => setName(profile?.full_name ?? ""), [profile?.full_name]);

  const saveName = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("profiles").update({ full_name: name.trim() || null }).eq("id", user!.id);
      if (error) throw error;
      await supabase.auth.updateUser({ data: { full_name: name.trim() } });
    },
    onSuccess: () => {
      toast.success("Nome atualizado");
      void queryClient.invalidateQueries({ queryKey: ["profile"] });
    },
  });

  const savePassword = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
    },
    onSuccess: () => {
      setPassword("");
      toast.success("Senha alterada");
    },
  });

  return (
    <>
      <PageHeader title="Minha conta" description={user?.email} />
      <div className="grid max-w-2xl gap-6">
        <Section title="Perfil">
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              saveName.mutate();
            }}
          >
            {saveName.error && <ErrorState error={errorMessage(saveName.error)} />}
            <Field label="Nome" htmlFor="account-name">
              <Input id="account-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" />
            </Field>
            <Field label="E-mail" htmlFor="account-email" hint="Para trocar o e-mail, fale com o suporte.">
              <Input id="account-email" value={user?.email ?? ""} disabled />
            </Field>
            <div>
              <Button type="submit" loading={saveName.isPending}>
                Salvar nome
              </Button>
            </div>
          </form>
        </Section>

        <Section title="Senha">
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (password.length >= 8) savePassword.mutate();
            }}
          >
            {savePassword.error && <ErrorState error={errorMessage(savePassword.error)} />}
            <Field label="Nova senha" htmlFor="account-password" hint="Mínimo de 8 caracteres.">
              <Input id="account-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </Field>
            <div>
              <Button type="submit" disabled={password.length < 8} loading={savePassword.isPending}>
                Alterar senha
              </Button>
            </div>
          </form>
        </Section>

        <div>
          <Button variant="outline" onClick={() => void signOut()}>
            Sair desta conta
          </Button>
        </div>
      </div>
    </>
  );
}
