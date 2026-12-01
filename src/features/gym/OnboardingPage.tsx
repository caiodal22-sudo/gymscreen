import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Navigate, useNavigate } from "react-router-dom";
import { z } from "zod";
import { ErrorState } from "@/components/EmptyState";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { errorMessage } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { BRAZIL_TIMEZONES } from "@/lib/timezones";
import { useAuth } from "../auth/AuthProvider";
import { useGym } from "./GymProvider";

const schema = z.object({
  name: z.string().trim().min(2, "Informe o nome da academia.").max(120),
  timezone: z.string().min(1),
});
type Values = z.infer<typeof schema>;

export function OnboardingPage() {
  const { user, signOut } = useAuth();
  const { gym, loading, selectGym, refresh } = useGym();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [creatingAnother] = useState(() => new URLSearchParams(window.location.search).has("nova"));

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", timezone: "America/Sao_Paulo" },
  });

  if (!loading && gym && !creatingAnother) return <Navigate to="/" replace />;

  const onSubmit = form.handleSubmit(async ({ name, timezone }) => {
    setError(null);
    const { data, error } = await supabase.rpc("create_gym", { p_name: name, p_timezone: timezone });
    if (error) return setError(errorMessage(error));
    await queryClient.invalidateQueries({ queryKey: ["memberships"] });
    await refresh();
    selectGym(data as string);
    navigate("/", { replace: true });
  });

  const firstName = (user?.user_metadata?.full_name as string | undefined)?.split(" ")[0];

  return (
    <div className="flex min-h-dvh flex-col px-6 py-8 sm:px-10">
      <div className="flex items-center justify-between">
        <Logo />
        <Button variant="ghost" size="sm" onClick={() => void signOut()}>
          Sair
        </Button>
      </div>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
        <h1 className="text-[28px] font-bold leading-tight">
          {firstName ? `${firstName}, vamos cadastrar sua academia` : "Vamos cadastrar sua academia"}
        </h1>
        <p className="mt-2 text-muted-foreground">
          Leva um minuto. Depois você liga a primeira TV e monta a programação.
        </p>
        <form onSubmit={onSubmit} className="mt-7 grid gap-4" noValidate>
          {error && <ErrorState error={error} />}
          <Field label="Nome da academia" htmlFor="name" error={form.formState.errors.name?.message} hint="Aparece nas TVs quando não há conteúdo programado.">
            <Input id="name" autoFocus placeholder="Ex.: Academia Força Total" {...form.register("name")} />
          </Field>
          <Field label="Fuso horário" htmlFor="timezone" hint="Usado para seguir a programação por horário.">
            <Controller
              control={form.control}
              name="timezone"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="timezone">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BRAZIL_TIMEZONES.map((tz) => (
                      <SelectItem key={tz.value} value={tz.value}>
                        {tz.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Button type="submit" size="lg" loading={form.formState.isSubmitting}>
            Cadastrar academia
          </Button>
        </form>
      </main>
    </div>
  );
}
