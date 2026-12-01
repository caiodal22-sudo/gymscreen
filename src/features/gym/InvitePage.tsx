import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ErrorState } from "@/components/EmptyState";
import { FullPageSpinner } from "@/components/FullPageSpinner";
import { Button } from "@/components/ui/button";
import type { MemberRole } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { AuthLayout } from "../auth/AuthLayout";
import { useAuth } from "../auth/AuthProvider";
import { ROLE_LABEL, useGym } from "./GymProvider";

interface InviteInfo {
  status: "valid" | "not_found" | "accepted" | "expired";
  gym_name?: string;
  role?: MemberRole;
  email?: string;
}

const PENDING_KEY = "gymscreen.pendingInvite";

function rememberPendingInvite(token: string) {
  try {
    localStorage.setItem(PENDING_KEY, token);
  } catch {
    /* sem armazenamento */
  }
}

function forgetPendingInvite() {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    /* sem armazenamento */
  }
}

export function pendingInvite(): string | null {
  try {
    return localStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
}

export function InvitePage() {
  const { token = "" } = useParams();
  const { user, loading, signOut } = useAuth();
  const { selectGym } = useGym();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const info = useQuery({
    queryKey: ["invite", token],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_invite_info", { p_token: token });
      if (error) throw error;
      return data as InviteInfo;
    },
  });

  const accept = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("accept_gym_invite", { p_token: token });
      if (error) throw error;
      return data as string;
    },
    onSuccess: async (gymId) => {
      forgetPendingInvite();
      await queryClient.invalidateQueries({ queryKey: ["memberships"] });
      selectGym(gymId);
      navigate("/", { replace: true });
    },
  });

  if (loading || info.isLoading) return <FullPageSpinner />;

  const invite = info.data;
  if (!invite || invite.status !== "valid") {
    const messages: Record<string, string> = {
      not_found: "Este link de convite não existe. Confira se copiou o endereço inteiro.",
      accepted: "Este convite já foi usado. Se for seu, é só entrar.",
      expired: "Este convite expirou. Peça um novo link a quem convidou você.",
    };
    return (
      <AuthLayout title="Convite indisponível" description={messages[invite?.status ?? "not_found"]}>
        <Button asChild size="lg" className="w-full">
          <Link to="/login">Ir para o login</Link>
        </Button>
      </AuthLayout>
    );
  }

  const description = (
    <>
      Você foi convidado para a equipe da <strong className="text-foreground">{invite.gym_name}</strong> como{" "}
      {ROLE_LABEL[invite.role!].toLowerCase()}.
    </>
  );

  if (!user) {
    rememberPendingInvite(token);
    return (
      <AuthLayout title="Aceitar convite" description={description}>
        <p className="mb-4 text-[13.5px] text-muted-foreground">
          Entre ou crie sua conta com o e-mail <strong className="text-foreground">{invite.email}</strong> e volte a este link.
        </p>
        <div className="grid gap-2">
          <Button asChild size="lg">
            <Link to="/cadastro" state={{ from: `/convite/${token}` }}>
              Criar conta
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/login" state={{ from: `/convite/${token}` }}>
              Já tenho conta
            </Link>
          </Button>
        </div>
      </AuthLayout>
    );
  }

  const wrongEmail = user.email?.toLowerCase() !== invite.email?.toLowerCase();

  return (
    <AuthLayout title="Aceitar convite" description={description}>
      <div className="grid gap-4">
        {accept.error && <ErrorState error={errorMessage(accept.error)} />}
        {wrongEmail ? (
          <>
            <ErrorState error={`Você entrou como ${user.email}, mas o convite é para ${invite.email}.`} />
            <Button size="lg" variant="outline" onClick={() => void signOut()}>
              Sair e entrar com outro e-mail
            </Button>
          </>
        ) : (
          <Button size="lg" loading={accept.isPending} onClick={() => accept.mutate()}>
            Entrar na equipe
          </Button>
        )}
      </div>
    </AuthLayout>
  );
}
