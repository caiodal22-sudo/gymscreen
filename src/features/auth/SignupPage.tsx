import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation } from "react-router-dom";
import { z } from "zod";
import { ErrorState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { AuthLayout } from "./AuthLayout";
import { useAuth } from "./AuthProvider";

const schema = z.object({
  fullName: z.string().trim().min(2, "Informe seu nome.").max(120),
  email: z.email("Informe um e-mail válido."),
  password: z.string().min(8, "Use pelo menos 8 caracteres."),
});
type Values = z.infer<typeof schema>;

export function SignupPage() {
  const { user } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { fullName: "", email: "", password: "" } });

  if (user) return <Navigate to={from} replace />;

  const onSubmit = form.handleSubmit(async ({ fullName, email, password }) => {
    setError(null);
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName },
        emailRedirectTo: `${window.location.origin}${from}`,
      },
    });
    if (error) return setError(errorMessage(error));
    // Com confirmação de e-mail ligada, não há sessão até o usuário clicar no link.
    if (!data.session) setSentTo(email);
  });

  if (sentTo) {
    return (
      <AuthLayout
        title="Confira seu e-mail"
        description={
          <>
            Enviamos um link de confirmação para <strong className="text-foreground">{sentTo}</strong>. Abra o link para ativar a conta e cadastrar sua academia.
          </>
        }
        footer={<Link to="/login" className="font-medium text-foreground underline underline-offset-4">Voltar para entrar</Link>}
      >
        <p className="text-[13.5px] text-muted-foreground">Não chegou? Veja a caixa de spam ou tente cadastrar de novo em alguns minutos.</p>
      </AuthLayout>
    );
  }

  const { errors, isSubmitting } = form.formState;

  return (
    <AuthLayout
      title="Criar conta"
      description="14 dias grátis com até 2 TVs. Sem cartão de crédito."
      footer={
        <>
          Já tem conta?{" "}
          <Link to="/login" state={{ from }} className="font-medium text-foreground underline underline-offset-4">
            Entrar
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="grid gap-4" noValidate>
        {error && <ErrorState error={error} />}
        <Field label="Seu nome" htmlFor="fullName" error={errors.fullName?.message}>
          <Input id="fullName" autoComplete="name" autoFocus aria-invalid={!!errors.fullName} {...form.register("fullName")} />
        </Field>
        <Field label="E-mail" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register("email", { onChange: () => setError(null) })} />
        </Field>
        <Field label="Senha" htmlFor="password" error={errors.password?.message} hint="Mínimo de 8 caracteres.">
          <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register("password")} />
        </Field>
        <Button type="submit" size="lg" loading={isSubmitting}>
          Criar conta
        </Button>
      </form>
    </AuthLayout>
  );
}
