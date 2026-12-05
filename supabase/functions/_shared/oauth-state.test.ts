import { describe, expect, it } from "vitest";
import { sameSecret, signState, verifyState } from "./oauth-state";

const secret = "segredo-do-app-meta";
const payload = { gym_id: "g1", user_id: "u1", exp: Date.now() + 60_000 };

describe("state do OAuth", () => {
  it("volta igual quando assinado com o mesmo segredo", async () => {
    const state = await signState(payload, secret);
    expect(await verifyState(state, secret)).toEqual(payload);
  });

  it("recusa alterado, assinado com outro segredo ou vencido", async () => {
    const state = await signState(payload, secret);
    const [body, sig] = state.split(".");
    const forged = btoa(JSON.stringify({ ...payload, gym_id: "outra" })).replace(/=+$/, "");
    expect(await verifyState(`${forged}.${sig}`, secret)).toBeNull();
    expect(await verifyState(`${body}.${sig.slice(0, -1)}x`, secret)).toBeNull();
    expect(await verifyState(state, "outro-segredo")).toBeNull();
    expect(await verifyState(await signState({ ...payload, exp: Date.now() - 1 }, secret), secret)).toBeNull();
    expect(await verifyState("lixo", secret)).toBeNull();
  });

  it("chave do agendamento só confere quando é igual e não vazia", () => {
    expect(sameSecret("abc123", "abc123")).toBe(true);
    expect(sameSecret("abc123", "abc124")).toBe(false);
    expect(sameSecret("abc123", "abc1234")).toBe(false);
    expect(sameSecret("", "")).toBe(false);
    expect(sameSecret("abc", "")).toBe(false);
  });
});
