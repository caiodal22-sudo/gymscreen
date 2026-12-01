import { useEffect, useState } from "react";
import { LogoMark } from "@/components/Logo";
import { pairingStatus, requestPairing } from "./runtime/api";
import { deviceInfo } from "./runtime/device";

type State =
  | { kind: "loading" }
  | { kind: "code"; code: string; expiresAt: number }
  | { kind: "error"; message: string };

/**
 * Primeira tela da TV: mostra o código de 6 caracteres e espera o
 * administrador digitá-lo no painel. Renova o código quando expira.
 */
export function PairingScreen({ secret, onPaired }: { secret: string; onPaired: (screenId: string) => void }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  // Pede (ou recupera) o código
  useEffect(() => {
    let cancelled = false;
    requestPairing(secret, deviceInfo())
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === "paired") {
          const st = await pairingStatus(secret);
          if (st.status === "paired") onPaired(st.screen_id);
          return;
        }
        setState({ kind: "code", code: res.code, expiresAt: new Date(res.expires_at).getTime() });
      })
      .catch((e: Error) => {
        if (cancelled) return;
        setState({
          kind: "error",
          message: e.message === "rate_limited" ? "Muitas tentativas. Aguardando para tentar de novo…" : "Sem conexão com a internet. Tentando de novo…",
        });
        window.setTimeout(() => setAttempt((a) => a + 1), e.message === "rate_limited" ? 60_000 : 5_000);
      });
    return () => {
      cancelled = true;
    };
  }, [secret, attempt, onPaired]);

  // Consulta o pareamento a cada 3 s
  useEffect(() => {
    if (state.kind !== "code") return;
    const id = window.setInterval(async () => {
      if (Date.now() > state.expiresAt) {
        setAttempt((a) => a + 1);
        return;
      }
      try {
        const st = await pairingStatus(secret);
        if (st.status === "paired") onPaired(st.screen_id);
        if (st.status === "expired") setAttempt((a) => a + 1);
      } catch {
        /* rede instável: tenta no próximo ciclo */
      }
    }, 3000);
    return () => window.clearInterval(id);
  }, [state, secret, onPaired]);

  const panelUrl = window.location.host;

  return (
    <div className="absolute inset-0 flex bg-[#111214] text-white">
      <div className="flex w-[52%] flex-col justify-between px-[120px] py-[100px]">
        <div className="flex items-center gap-[22px]">
          <LogoMark className="size-[72px] text-white" />
          <span className="text-[56px] font-bold condensed">GymScreen</span>
        </div>
        <div>
          <h1 className="text-[96px] font-black leading-[0.95] condensed">Conecte esta TV à sua academia</h1>
          <ol className="mt-[56px] grid gap-[26px] text-[38px] leading-[1.3] text-white/80">
            <li>
              <span className="mr-[18px] font-bold text-[#f2b705]">1</span>
              No celular ou computador, abra <strong className="text-white">{panelUrl}</strong>
            </li>
            <li>
              <span className="mr-[18px] font-bold text-[#f2b705]">2</span>
              Vá em <strong className="text-white">Televisores</strong> e toque em <strong className="text-white">Adicionar TV</strong>
            </li>
            <li>
              <span className="mr-[18px] font-bold text-[#f2b705]">3</span>
              Digite o código que aparece ao lado
            </li>
          </ol>
        </div>
        <p className="text-[28px] text-white/45">O código muda a cada 15 minutos.</p>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center bg-[#f2b705] text-[#0f1012]">
        {state.kind === "code" && (
          <>
            <p className="text-[44px] font-bold">Código da TV</p>
            <div className="mt-[36px] flex gap-[18px]" aria-label={`Código ${state.code.split("").join(" ")}`}>
              {state.code.split("").map((ch, i) => (
                <span
                  key={i}
                  className="grid h-[210px] w-[132px] place-items-center rounded-[22px] bg-[#0f1012] text-[150px] font-black text-white condensed"
                >
                  {ch}
                </span>
              ))}
            </div>
          </>
        )}
        {state.kind === "loading" && <p className="text-[48px] font-bold">Gerando código…</p>}
        {state.kind === "error" && <p className="max-w-[640px] text-center text-[44px] font-bold">{state.message}</p>}
      </div>
    </div>
  );
}
