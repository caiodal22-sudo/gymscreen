"""
Teste ponta a ponta do player de TV, no Chrome real, contra o Postgres real
(migrations do projeto) através do harness (tests/e2e/harness.mjs).

Roteiro:
  1. TV abre /player e mostra o código de pareamento
  2. Proprietário pareia pelo código (função pair_screen)
  3. TV toca a playlist: promoção, imagem, frase, YouTube (sem internet no
     ambiente de teste: deve ser pulado), vídeo até o fim, QR Code, comunicado
  4. Edição de conteúdo chega à TV (versão do manifesto)
  5. Comando "identificar" chega pelo heartbeat
  6. Exibições são registradas no banco
  6b. Roteiro em blocos: rodízio (um item por volta, em ordem) e vídeo que
      continua de onde parou, com QR Code e crédito na tela
  7. Sem internet: TV continua tocando; após recarregar offline, abre do cache

Uso: python3 tests/e2e/player_e2e.py <seed.json> <pasta-de-saída>
"""
import json
import re
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

seed = json.loads(Path(sys.argv[1]).read_text())
out = Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
BASE = "http://localhost:8787"
DB = ["psql", "-h", "/tmp/pg", "-p", "54322", "-U", "postgres", "-d", "gymscreen_e2e", "-tAq", "-c"]
results = []


def sql(query: str) -> str:
    return subprocess.run(DB + [query], capture_output=True, text=True, check=True).stdout.strip()


def as_owner(query: str) -> str:
    claims = json.dumps({"sub": seed["owner"]["id"], "email": seed["owner"]["email"], "role": "authenticated"})
    out_ = sql(
        "begin; set local role authenticated; "
        f"select set_config('request.jwt.claims', '{claims}', true); {query}; commit;"
    )
    lines = [line for line in out_.splitlines() if line and not line.startswith("{")]
    return lines[-1] if lines else ""


def check(name: str, ok: bool, detail: str = ""):
    results.append({"teste": name, "ok": bool(ok), "detalhe": detail})
    print(("PASSOU " if ok else "FALHOU ") + name + (f" ({detail})" if detail else ""), flush=True)


def wait_for(fn, timeout: float, interval: float = 1.0):
    end = time.time() + timeout
    while time.time() < end:
        value = fn()
        if value:
            return value
        time.sleep(interval)
    return None


with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path="/usr/bin/google-chrome",
        headless=True,
        args=["--autoplay-policy=no-user-gesture-required", "--no-sandbox"],
    )
    context = browser.new_context(viewport={"width": 1280, "height": 720})
    page = context.new_page()
    console_errors = []
    page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: console_errors.append(f"pageerror: {e}"))

    # 1. Pareamento
    page.goto(f"{BASE}/player")
    page.wait_for_selector("text=Código da TV", timeout=15000)
    code_el = page.locator("[aria-label^='Código ']")
    code = code_el.get_attribute("aria-label").replace("Código ", "").replace(" ", "")
    page.screenshot(path=str(out / "01-pareamento.png"))
    check("TV mostra código de 6 caracteres", len(code) == 6, code)

    # 2. Proprietário pareia
    screen_id = as_owner(
        f"select public.pair_screen(p_gym_id => '{seed['gymId']}', p_code => '{code}', p_name => 'TV Musculação', p_location => 'Parede dos espelhos')"
    )
    check("pair_screen devolve o id da TV", len(screen_id) == 36, screen_id)
    paired = wait_for(lambda: page.locator("text=Código da TV").count() == 0, 15)
    check("TV sai da tela de código sozinha", bool(paired))

    # 3. Reprodução (captura a cada 2,5 s durante um ciclo)
    seen = set()
    start = time.time()
    shot = 0
    while time.time() - start < 48:
        time.sleep(2.5)
        text = page.inner_text("body")
        for marker, label in [
            ("Plano anual", "promoção"),
            ("Disciplina é fazer", "frase"),
            ("Matricule-se pelo celular", "qrcode"),
            ("Feriado de Natal", "comunicado"),
        ]:
            if marker in text:
                seen.add(label)
        if page.locator("img[alt='Banner de verão']").count():
            seen.add("imagem")
        if page.locator("video").count():
            seen.add("vídeo")
        shot += 1
        page.screenshot(path=str(out / f"02-reproducao-{shot:02d}.png"))
    check(
        "playlist toca os tipos esperados",
        {"promoção", "imagem", "frase", "vídeo", "qrcode", "comunicado"} <= seen,
        ", ".join(sorted(seen)),
    )

    status = json.loads(sql(f"select player_status from public.screens where id = '{screen_id}'") or "{}")
    last_seen = sql(f"select extract(epoch from now() - last_seen_at)::int from public.screens where id = '{screen_id}'")
    check("heartbeat atualiza status da TV", last_seen != "" and int(last_seen) < 40, f"visto há {last_seen}s, status={status}")

    # 4 e 5. Edição de conteúdo + comando identificar
    as_owner(
        f"update public.contents set data = jsonb_set(data, '{{highlight}}', '\"R$ 89/mês\"') where id = '{seed['contentIds'][0]}'"
    )
    new_version = sql(f"select content_version from public.gyms where id = '{seed['gymId']}'")
    as_owner(f"select public.send_screen_command(p_screen_id => '{screen_id}', p_command => 'identify')")
    identified = wait_for(lambda: page.locator("text=Esta é a TV").count() > 0, 40)
    if identified:
        page.screenshot(path=str(out / "03-identificar.png"))
    check("comando 'identificar' aparece na TV", bool(identified))

    got_version = wait_for(
        lambda: sql(f"select player_status->>'manifest_version' from public.screens where id = '{screen_id}'") == new_version,
        70,
        2,
    )
    check("TV baixa o manifesto novo após edição", bool(got_version), f"versão {new_version}")
    promo_updated = wait_for(lambda: "R$ 89/mês" in page.inner_text("body"), 60, 1)
    if promo_updated:
        page.screenshot(path=str(out / "04-promocao-editada.png"))
    check("texto editado aparece na TV", bool(promo_updated))

    # 6. Exibições registradas
    plays = wait_for(lambda: int(sql(f"select count(*) from public.play_logs where screen_id = '{screen_id}'") or 0) > 0, 45, 3)
    by_type = sql(
        f"select string_agg(content_type || ':' || n, ', ') from (select content_type, count(*) n from public.play_logs where screen_id = '{screen_id}' group by 1 order by 1) t"
    )
    check("exibições gravadas em play_logs", bool(plays), by_type)
    yt = sql(f"select count(*) from public.play_logs where screen_id = '{screen_id}' and content_type = 'youtube'")
    check("YouTube indisponível é pulado sem travar", yt == "0", "sem acesso ao youtube.com no ambiente de teste")

    # 6b. Roteiro em blocos
    rotation_seen, resume_starts = [], []
    last_rot, in_resume, overlay_ok = None, False, False
    framed = {"instagram": False, "athlete": False}

    def advanced(starts):
        return any(b >= 2.5 and abs(b - (a + 4)) <= 1.6 for a, b in zip(starts, starts[1:]))

    end = time.time() + 230
    while time.time() < end and not (len(rotation_seen) >= 3 and advanced(resume_starts) and overlay_ok and all(framed.values())):
        state = page.evaluate(
            """() => {
              const shown = [...document.querySelectorAll('[aria-hidden="false"]')];
              const text = shown.map((e) => e.innerText).join(' ');
              const long = shown.flatMap((e) => [...e.querySelectorAll('video')]).find((v) => v.duration > 12);
              return { text, t: long ? long.currentTime : null };
            }"""
        )
        if not framed["instagram"] and "@musclefitindaiatuba" in state["text"] and "Ver no Instagram" in state["text"] and "Treino de costas" in state["text"]:
            framed["instagram"] = True
            time.sleep(0.8)
            page.screenshot(path=str(out / "02c-moldura-instagram.png"))
        if not framed["athlete"] and "@elizaburatoo" in state["text"] and "Siga e apoie no Instagram" in state["text"]:
            framed["athlete"] = True
            time.sleep(0.8)
            page.screenshot(path=str(out / "02d-moldura-atleta.png"))
        m = re.search(r"Rodízio ([ABC])", state["text"])
        letter = m.group(1) if m else None
        if letter and letter != last_rot:
            rotation_seen.append(letter)
        last_rot = letter
        if state["t"] is not None:
            if not in_resume:
                resume_starts.append(round(state["t"], 1))
                in_resume = True
                page.screenshot(path=str(out / f"02b-trecho-{len(resume_starts)}.png"))
            if "@muscleworldct" in state["text"] and "Cupom do parceiro" in state["text"]:
                overlay_ok = True
        else:
            in_resume = False
        time.sleep(0.4)

    cyclic = all((ord(b) - ord(a)) % 3 == 1 for a, b in zip(rotation_seen, rotation_seen[1:]))
    check("bloco com rodízio mostra um item diferente por volta, em ordem", len(rotation_seen) >= 3 and cyclic, " → ".join(rotation_seen))
    check("vídeo do bloco continua de onde parou na volta seguinte", advanced(resume_starts), f"inícios: {resume_starts} s")
    check("QR Code e crédito @perfil aparecem sobre o vídeo", overlay_ok)
    check("post do Instagram aparece na moldura, com conta, legenda e QR do post", framed["instagram"])
    check("reel de atleta aparece na moldura de atleta, com o @ em destaque", framed["athlete"])
    stored = json.loads(page.evaluate("() => localStorage.getItem('gymscreen.rotation') || '{}'"))
    check("vez do rodízio fica guardada no aparelho", seed["resumeContent"] in stored.get("offsets", {}) or any(v in seed["rotationIds"] for v in stored.get("blocks", {}).values()), json.dumps(stored)[:160])

    # 7. Offline
    cached = page.evaluate("async () => (await (await caches.open('gymscreen-media-v1')).keys()).length")
    check("mídias guardadas no cache local", cached >= 2, f"{cached} arquivos")
    context.set_offline(True)
    went_offline = wait_for(lambda: page.locator("[title^='Sem internet']").count() > 0, 45)
    page.screenshot(path=str(out / "05-offline.png"))
    check("TV sinaliza discretamente que está sem internet", bool(went_offline))

    page.reload(wait_until="domcontentloaded")
    time.sleep(8)
    body = page.inner_text("body")
    playing_offline = "Aguardando conexão" not in body and page.locator("[aria-hidden='false']").count() > 0
    page.screenshot(path=str(out / "06-offline-apos-recarregar.png"))
    check("recarregada sem internet, TV abre do cache e continua tocando", playing_offline)
    context.set_offline(False)

    relevant = [e for e in console_errors if "realtime" not in e.lower() and "websocket" not in e.lower() and "youtube" not in e.lower() and "ERR_INTERNET_DISCONNECTED" not in e and "Failed to load resource" not in e]
    check("sem erros de JavaScript no console", len(relevant) == 0, "; ".join(relevant[:5]))
    browser.close()

(out / "resultado.json").write_text(json.dumps(results, ensure_ascii=False, indent=2))
failed = [r for r in results if not r["ok"]]
print(f"\n{len(results) - len(failed)}/{len(results)} verificações passaram")
sys.exit(1 if failed else 0)
