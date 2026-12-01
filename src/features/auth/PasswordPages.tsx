import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { ErrorState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { AuthLayout } from "./AuthLayout";
import { useAuth } from "./AuthProvider";

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<{ email: string }>({
    resolver: zodResolver(z.object({ email: z.email("Informe um e-mail válido.") })),
    defaultValues: { email: "" },
  });

  const onSubmit = form.handleSubmit(async ({ email }) => {
    setError(null);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/redefinir-senha`,
    });
    if (error) return setError(errorMessage(error));
    setSent(true);
  });

  return (
    <AuthLayout
      title="Recuperar senha"
      description={sent ? "Se houver uma conta com esse e-mail, você vai receber um link para criar uma nova senha." : "Enviaremos um link para você criar uma nova senha."}
      footer={<Link to="/login" className="font-medium text-foreground underline underline-offset-4">Voltar para entrar</Link>}
    >
      {!sent && (
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          {error && <ErrorState error={error} />}
          <Field label="E-mail" htmlFor="email" error={form.formState.errors.email?.message}>
            <Input id="email" type="email" autoComplete="email" autoFocus {...form.register("email")} />
          </Field>
          <Button type="submit" size="lg" loading={form.formState.isSubmitting}>
            Enviar link
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<{ password: string }>({
    resolver: zodResolver(z.object({ password: z.string().min(8, "Use pelo menos 8 caracteres.") })),
    defaultValues: { password: "" },
  });

  const onSubmit = form.handleSubmit(async ({ password }) => {
    setError(null);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return setError(errorMessage(error));
    toast.success("Senha alterada");
    navigate("/", { replace: true });
  });

  if (!loading && !user) {
    return (
      <AuthLayout title="Link inválido ou expirado" description="Peça um novo link de recuperação.">
        <Button asChild size="lg" className="w-full">
          <Link to="/recuperar-senha">Pedir novo link</Link>
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Nova senha" description="Escolha a senha que vai usar daqui em diante.">
      <form onSubmit={onSubmit} className="grid gap-4" noValidate>
        {error && <ErrorState error={error} />}
        <Field label="Nova senha" htmlFor="password" error={form.formState.errors.password?.message}>
          <Input id="password" type="password" autoComplete="new-password" autoFocus {...form.register("password")} />
        </Field>
        <Button type="submit" size="lg" loading={form.formState.isSubmitting}>
          Salvar senha
        </Button>
      </form>
    </AuthLayout>
  );
}
