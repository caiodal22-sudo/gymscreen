/**
 * Traduz erros do Supabase/Postgres para mensagens que dizem o que houve e
 * o que fazer. Os códigos curtos vêm das funções SQL (raise exception '...').
 */
const MESSAGES: Record<string, string> = {
  not_authenticated: "Sua sessão expirou. Entre novamente.",
  forbidden: "Seu perfil não tem permissão para esta ação. Peça a um administrador da academia.",
  invalid_name: "Informe um nome com pelo menos 2 caracteres.",
  gym_limit_reached: "Você já tem o número máximo de academias. Fale com o suporte para criar mais.",
  already_member: "Essa pessoa já faz parte da equipe.",
  invalid_role: "Papel inválido para convite.",
  invite_not_found: "Convite não encontrado. Peça um novo link a quem convidou você.",
  invite_already_used: "Este convite já foi usado.",
  invite_expired: "Este convite expirou. Peça um novo link a quem convidou você.",
  invite_email_mismatch: "Este convite foi enviado para outro e-mail. Entre com o e-mail convidado.",
  member_not_found: "Membro não encontrado.",
  last_owner: "A academia precisa de pelo menos um proprietário. Promova outra pessoa antes.",
  pairing_code_invalid: "Código não encontrado ou expirado. Confira o código na TV — ele muda a cada 15 minutos.",
  pairing_code_used: "Este código já foi usado. Recarregue a página do player na TV para gerar outro.",
  screen_limit_reached: "Seu plano atingiu o limite de TVs. Remova uma TV ou fale com o suporte para ampliar.",
  screen_not_found: "TV não encontrada.",
  invalid_command: "Comando inválido.",
  reorder_mismatch: "A playlist mudou em outra aba. Recarregue a página e tente de novo.",
};

interface MaybePgError {
  message?: string;
  code?: string;
  details?: string;
  error_description?: string;
}

export function errorMessage(error: unknown, fallback = "Algo deu errado. Tente novamente."): string {
  if (!error) return fallback;
  const e = error as MaybePgError;
  const msg = e.message ?? (typeof error === "string" ? error : "");

  if (msg && MESSAGES[msg]) return MESSAGES[msg];

  if (e.code === "23503") {
    if (msg.includes("media_assets")) return "Esta mídia está em uso por um conteúdo. Exclua o conteúdo antes.";
    return "Este item está em uso e não pode ser removido.";
  }
  if (e.code === "23514") return "Algum campo está fora do formato esperado. Revise e tente de novo.";
  if (e.code === "23505") return "Já existe um registro com esses dados.";
  if (e.code === "42501" || msg.includes("row-level security")) return MESSAGES.forbidden;

  if (/Invalid login credentials/i.test(msg)) return "E-mail ou senha incorretos.";
  if (/Email not confirmed/i.test(msg)) return "Confirme seu e-mail pelo link que enviamos antes de entrar.";
  if (/User already registered/i.test(msg)) return "Já existe uma conta com este e-mail. Entre ou recupere a senha.";
  if (/Password should be at least/i.test(msg)) return "A senha precisa ter pelo menos 8 caracteres.";
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return "Sem conexão com o servidor. Verifique a internet.";
  if (/rate limit/i.test(msg)) return "Muitas tentativas seguidas. Aguarde um minuto.";
  if (/exceeded the maximum allowed size|Payload too large/i.test(msg)) return "Arquivo maior que o limite permitido.";

  return msg || fallback;
}
