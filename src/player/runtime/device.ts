/**
 * Identidade do aparelho. O segredo é gerado na TV e nunca sai dela, a não
 * ser nas chamadas HTTPS para o Supabase (o banco guarda apenas o SHA-256).
 */
const SECRET_KEY = "gymscreen.device.secret";
const SCREEN_KEY = "gymscreen.device.screen";

function randomSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function getDeviceSecret(): string {
  try {
    let secret = localStorage.getItem(SECRET_KEY);
    if (!secret || secret.length < 32) {
      secret = randomSecret();
      localStorage.setItem(SECRET_KEY, secret);
    }
    return secret;
  } catch {
    // Sem localStorage (modo anônimo restrito): segredo só desta sessão.
    return randomSecret();
  }
}

export function getPairedScreenId(): string | null {
  try {
    return localStorage.getItem(SCREEN_KEY);
  } catch {
    return null;
  }
}

export function setPairedScreenId(id: string) {
  try {
    localStorage.setItem(SCREEN_KEY, id);
  } catch {
    /* ignore */
  }
}

/** TV removida no painel: apaga tudo e volta para a tela de pareamento. */
export function resetDevice() {
  try {
    localStorage.removeItem(SECRET_KEY);
    localStorage.removeItem(SCREEN_KEY);
    localStorage.removeItem("gymscreen.manifest");
    localStorage.removeItem("gymscreen.playlog");
  } catch {
    /* ignore */
  }
}

export function deviceInfo(): Record<string, string | number> {
  return {
    user_agent: navigator.userAgent.slice(0, 300),
    screen: `${window.screen.width}x${window.screen.height}`,
    dpr: window.devicePixelRatio,
    language: navigator.language,
  };
}
