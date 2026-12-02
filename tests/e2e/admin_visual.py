"""
Verificação visual do painel no Chrome com respostas da API SIMULADAS
(fixtures). Confere renderização, navegação, diálogos e erros de console.
Não testa a integração com o Supabase real — isso fica a cargo dos testes de
banco (supabase/tests) e do teste E2E do player.

Uso: python3 tests/e2e/admin_visual.py <base-url> <pasta-de-saída> <pasta-de-mídia>
"""
import base64
import json
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright

BASE, OUT, MEDIA = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
OUT.mkdir(parents=True, exist_ok=True)
API = "https://demo.supabase.co"
now = datetime.now(timezone.utc)
iso = lambda d: d.isoformat().replace("+00:00", "Z")

U = "11111111-1111-4111-8111-111111111111"
G = "22222222-2222-4222-8222-222222222222"
P1, P2, P3 = "p1000000-0000-4000-8000-000000000001", "p2000000-0000-4000-8000-000000000002", "p3000000-0000-4000-8000-000000000003"
S1, S2, S3 = "s1000000-0000-4000-8000-000000000001", "s2000000-0000-4000-8000-000000000002", "s3000000-0000-4000-8000-000000000003"

gym = {
    "id": G, "name": "Academia Força Total", "slug": "academia-forca-total", "timezone": "America/Sao_Paulo",
    "brand_color": "#F2B705", "logo_path": None, "player_settings": {"show_clock": True, "show_logo": True},
    "plan": "trial", "max_screens": 5, "trial_ends_at": iso(now + timedelta(days=11)), "content_version": 42,
    "created_at": iso(now - timedelta(days=3)),
}
profile = {"id": U, "email": "ana@forcatotal.com.br", "full_name": "Ana Ribeiro", "is_super_admin": False, "created_at": iso(now)}

img = {"id": "m1", "gym_id": G, "kind": "image", "storage_path": f"{G}/promo.jpg", "thumbnail_path": None, "original_name": "promo-verao.jpg",
       "mime_type": "image/jpeg", "size_bytes": 246211, "width": 1920, "height": 1080, "duration_seconds": None, "created_at": iso(now - timedelta(hours=5))}
vid = {"id": "m2", "gym_id": G, "kind": "video", "storage_path": f"{G}/clip.mp4", "thumbnail_path": f"{G}/promo.jpg", "original_name": "institucional-2026.mp4",
       "mime_type": "video/mp4", "size_bytes": 2142381, "width": 1280, "height": 720, "duration_seconds": 62, "created_at": iso(now - timedelta(days=1))}
post_img = {"id": "m3", "gym_id": G, "kind": "image", "storage_path": f"{G}/feeds/f2/post.jpg", "thumbnail_path": None, "original_name": "instagram-1.jpg",
            "mime_type": "image/jpeg", "size_bytes": 180000, "width": None, "height": None, "duration_seconds": None, "created_at": iso(now)}
reel_vid = {"id": "m4", "gym_id": G, "kind": "video", "storage_path": f"{G}/feeds/f2/reel.mp4", "thumbnail_path": None, "original_name": "instagram-2.mp4",
            "mime_type": "video/mp4", "size_bytes": 900000, "width": None, "height": None, "duration_seconds": 8, "created_at": iso(now)}


def content(cid, type_, title, data=None, media=None, duration=15, play_full=False, active=True, starts=None, ends=None, usage=1, age_h=1):
    return {"id": cid, "gym_id": G, "type": type_, "title": title, "data": data or {}, "media_id": media["id"] if media else None,
            "media": media, "duration_seconds": duration, "play_full": play_full, "starts_at": starts, "ends_at": ends,
            "is_active": active, "created_at": iso(now - timedelta(hours=age_h)), "updated_at": iso(now), "usage": [{"count": usage}]}


contents = [
    content("c1", "youtube", "Treino de mobilidade (15 min)", {"video_id": "dQw4w9WgXcQ", "muted": True}, duration=300, age_h=1),
    content("c2", "promotion", "Plano anual", {"headline": "Plano anual", "highlight": "R$ 99/mês", "body": "Matrícula grátis até 31 de dezembro.", "footer": "Fale com a recepção"}, duration=20, age_h=2),
    content("c3", "image", "Banner de verão", media=img, duration=15, age_h=3),
    content("c4", "quote", "Frase da semana", {"text": "Disciplina é fazer o que precisa ser feito, mesmo sem vontade.", "author": "Equipe Força Total"}, duration=12, age_h=4),
    content("c5", "announcement", "Horário de feriado", {"headline": "Feriado de Natal: abrimos das 8h às 14h", "body": "Dia 25/12. Aulas coletivas canceladas."}, duration=20,
            starts=iso(now + timedelta(days=10)), usage=1, age_h=5),
    content("c6", "video", "Vídeo institucional", {"muted": True}, media=vid, duration=62, play_full=True, age_h=20),
    content("c7", "qrcode", "Matrícula online", {"url": "https://forcatotal.com.br/matricula", "headline": "Matricule-se pelo celular"}, duration=20, age_h=30),
    content("c8", "promotion", "Black Friday", {"headline": "Black Friday", "highlight": "50% off"}, duration=20, ends=iso(now - timedelta(days=2)), usage=0, age_h=200),
    content("c9", "youtube", "Rotina de treino para hipertrofia", {"video_id": "aqz-KE-bpKQ", "muted": True, "start_seconds": 45}, duration=10, age_h=1),
    content("c10", "image", "Parceiro: clínica de estética", {"qr_url": "https://exemplo.com.br/parceiro", "qr_label": "Cupom para alunos"}, media=img, duration=10, age_h=1),
    content("c11", "video", "Treino na unidade Campinas", {"muted": True, "credit": "@muscleworldct"}, media=vid, duration=10, age_h=1),
    content("c12", "announcement", "Desafio Momento Selfie", {"headline": "Desafio Momento Selfie", "body": "Tire uma foto no espelho da academia e marque a gente nos stories."}, duration=10, age_h=1),
    dict(content("c14", "image", "Treino de costas com a equipe", {"frame": "instagram", "account": "@forcatotal", "credit": "@forcatotal",
         "caption": "Treino de costas com a equipe toda hoje cedo. Quem vem amanhã?\n\n#forcatotal #treino", "permalink": "https://www.instagram.com/p/x1/",
         "posted_at": iso(now - timedelta(hours=3)), "mentions": []}, media=post_img, duration=10), feed_id="f3"),
    dict(content("c15", "video", "Atleta @elizaburatoo", {"frame": "athlete", "account": "@forcatotal", "credit": "@elizaburatoo", "muted": True,
         "caption": "Preparação para o campeonato com @elizaburatoo e @ocarlamarombaofc", "permalink": "https://www.instagram.com/reel/x2/",
         "posted_at": iso(now - timedelta(days=1)), "mentions": ["@elizaburatoo", "@ocarlamarombaofc"]}, media=reel_vid, duration=10), feed_id="f2"),
    content("c13", "announcement", "Professores e equipamentos", {"headline": "Dúvida na execução? Chame um professor.", "body": "Devolva anilhas e halteres ao lugar depois de usar."}, duration=10, age_h=1),
]
by_id = {c["id"]: c for c in contents}


def feed(fid, bid, kind, config=None, status="ok", error=None, count=3, minutes=12):
    return {"id": fid, "gym_id": G, "item_id": bid, "kind": kind, "config": config or {}, "max_items": 10, "is_enabled": True,
            "last_synced_at": iso(now - timedelta(minutes=minutes)), "last_status": status, "last_error": error, "last_count": count, "created_at": iso(now)}


def block(pid, n, links, title=None, source="mixed", duration=None, purpose=None, rotation="sequential", resume=False, handle=None, enabled=True, feeds=None):
    bid = f"{pid}-b{n}"
    return {"id": bid, "gym_id": G, "playlist_id": pid, "position": n, "duration_seconds": duration, "is_enabled": enabled, "created_at": iso(now),
            "title": title, "purpose": purpose, "source": source, "source_handle": handle, "rotation": rotation, "resume": resume, "feeds": feeds or [],
            "contents": [{"id": f"{bid}-l{k}", "gym_id": G, "item_id": bid, "content_id": cid, "position": k, "is_enabled": True, "created_at": iso(now),
                          "content": {key: v for key, v in by_id[cid].items() if key != "usage"}} for k, cid in enumerate(links)]}


def simple(pid, specs):
    return [block(pid, n, [cid], duration=d, enabled=e) for n, (cid, d, e) in enumerate(specs)]


roteiro = [
    block(P1, 0, ["c1", "c9"], "Vídeo motivacional", "youtube", 10, "Motivação e inspiração", resume=True,
          feeds=[feed("f1", f"{P1}-b0", "youtube", {"channel_id": "UCabcdefghijklmnopqrstuv", "title": "JayCutlerTV", "exclude_shorts": True}, count=2)]),
    block(P1, 1, ["c10"], "Propaganda Instituto Lappidare", "ad", 10, "Divulgação comercial com QR Code"),
    block(P1, 2, ["c11"], "Vídeos de outras unidades", "instagram", 10, "Divulgação da rede e integração das unidades", resume=True, handle="@muscleworldct"),
    block(P1, 3, ["c2"], "Propaganda Restaurante", "ad", 10, "Divulgação de restaurante e promoção"),
    block(P1, 4, [], "Especialista e atletas", "youtube", 10, "Conteúdo fitness e autoridade", resume=True),
    block(P1, 5, ["c12"], "Desafio Momento Selfie", "announcement", 10, "Engajamento dos alunos"),
    block(P1, 6, ["c7", "c5"], "Comunicado institucional", "announcement", 10, "Informações e serviços da academia"),
    block(P1, 7, ["c1", "c9"], "Vídeo fitness", "youtube", 10, "Entretenimento e motivação", rotation="shuffle", resume=True),
    block(P1, 8, ["c15", "c3"], "Competidores e atletas", "media", 10, "Reconhecimento e divulgação dos alunos",
          feeds=[feed("f2", f"{P1}-b8", "instagram_athletes", {"exclude": ["fulano"]}, status="error",
                      error="A conexão com o Instagram perdeu a validade. Conecte de novo em Configurações.")]),
    block(P1, 10, ["c14"], "Instagram da academia", "instagram", 10, "Posts e reels publicados pela academia",
          feeds=[feed("f3", f"{P1}-b10", "instagram_posts", count=1, minutes=40), feed("f4", f"{P1}-b10", "instagram_stories", status="pending", count=None)]),
    block(P1, 9, ["c13"], "Professores e equipamentos", "announcement", 10, "Orientação e segurança dos alunos"),
]

playlists = [
    {"id": P1, "gym_id": G, "name": "Roteiro principal", "description": None, "created_at": iso(now - timedelta(days=3)), "updated_at": iso(now), "items": roteiro},
    {"id": P2, "gym_id": G, "name": "Manhã: aulas e mobilidade", "description": None, "created_at": iso(now - timedelta(days=2)), "updated_at": iso(now),
     "items": simple(P2, [("c1", 600, True), ("c4", None, True), ("c7", None, False)])},
    {"id": P3, "gym_id": G, "name": "Noite: promoções", "description": None, "created_at": iso(now - timedelta(days=1)), "updated_at": iso(now),
     "items": simple(P3, [("c2", None, True), ("c3", None, True), ("c7", None, True)])},
]

screens = [
    {"id": S1, "gym_id": G, "name": "Musculação", "location": "Parede dos espelhos", "default_playlist_id": P1, "is_active": True, "paired_at": iso(now),
     "last_seen_at": iso(now - timedelta(seconds=12)), "created_at": iso(now - timedelta(days=3)),
     "player_status": {"content_title": "Plano anual", "content_type": "promotion", "playlist_name": "Programação principal", "resolution": "3840x2160@2", "app_version": "0.1.0", "offline": False, "cached_items": 9}},
    {"id": S2, "gym_id": G, "name": "Recepção", "location": "Acima do balcão", "default_playlist_id": P1, "is_active": True, "paired_at": iso(now),
     "last_seen_at": iso(now - timedelta(seconds=20)), "created_at": iso(now - timedelta(days=2)),
     "player_status": {"content_title": "Treino de mobilidade (15 min)", "content_type": "youtube", "playlist_name": "Programação principal", "resolution": "1920x1080@1", "app_version": "0.1.0", "offline": False, "cached_items": 9}},
    {"id": S3, "gym_id": G, "name": "Sala de bike", "location": None, "default_playlist_id": P1, "is_active": True, "paired_at": iso(now),
     "last_seen_at": iso(now - timedelta(minutes=27)), "created_at": iso(now - timedelta(days=1)), "player_status": {"resolution": "1920x1080@1", "app_version": "0.1.0"}},
]

schedules = [
    {"id": "r1", "gym_id": G, "playlist_id": P2, "screen_id": None, "name": "Pico da manhã", "days_of_week": [1, 2, 3, 4, 5], "start_time": "06:00:00", "end_time": "10:00:00",
     "starts_on": None, "ends_on": None, "priority": 0, "is_active": True, "created_at": iso(now - timedelta(days=1))},
    {"id": "r2", "gym_id": G, "playlist_id": P3, "screen_id": S2, "name": None, "days_of_week": [0, 1, 2, 3, 4, 5, 6], "start_time": "18:00:00", "end_time": "22:00:00",
     "starts_on": None, "ends_on": iso(now + timedelta(days=31))[:10], "priority": 10, "is_active": True, "created_at": iso(now)},
]

today = (now - timedelta(hours=3)).date()
stats = {
    "timezone": "America/Sao_Paulo", "plays_today": 412, "seconds_today": 9240,
    "by_day": [{"day": str(today - timedelta(days=6 - i)), "plays": v, "seconds": v * 22} for i, v in enumerate([0, 180, 655, 702, 688, 590, 412])],
    "top_contents": [{"content_id": "c2", "title": "Plano anual", "type": "promotion", "plays": 318}, {"content_id": "c3", "title": "Banner de verão", "type": "image", "plays": 301},
                     {"content_id": "c4", "title": "Frase da semana", "type": "quote", "plays": 290}, {"content_id": "c1", "title": "Treino de mobilidade (15 min)", "type": "youtube", "plays": 152}],
}
members = [
    {"gym_id": G, "user_id": U, "role": "owner", "created_at": iso(now), "profile": {"id": U, "email": profile["email"], "full_name": "Ana Ribeiro"}},
    {"gym_id": G, "user_id": "u2", "role": "editor", "created_at": iso(now), "profile": {"id": "u2", "email": "bruno@forcatotal.com.br", "full_name": "Bruno Lima"}},
]
invites = [{"id": "i1", "gym_id": G, "email": "carla@forcatotal.com.br", "role": "admin", "token": "abc", "expires_at": iso(now + timedelta(days=6)), "accepted_at": None, "created_at": iso(now)}]

TABLES = {
    "gym_integrations": [],
    "profiles": [profile], "screens": screens, "contents": contents, "media_assets": [dict(img, usage=[{"count": 1}]), dict(vid, usage=[{"count": 1}])],
    "playlists": playlists, "schedules": schedules, "gym_invites": invites,
}


def b64(o):
    return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip("=")


exp = int(time.time()) + 3600
jwt = f"{b64({'alg': 'HS256', 'typ': 'JWT'})}.{b64({'sub': U, 'email': profile['email'], 'role': 'authenticated', 'exp': exp, 'aud': 'authenticated'})}.sig"
user = {"id": U, "aud": "authenticated", "role": "authenticated", "email": profile["email"], "user_metadata": {"full_name": "Ana Ribeiro"}, "app_metadata": {}, "created_at": iso(now)}
session = {"access_token": jwt, "token_type": "bearer", "expires_in": 3600, "expires_at": exp, "refresh_token": "r", "user": user}
calls = []


def handle(route):
    req = route.request
    url = urlparse(req.url)
    path = url.path
    calls.append(f"{req.method} {path}?{url.query}")
    single = "vnd.pgrst.object" in (req.headers.get("accept") or "")

    def ok(body, status=200):
        route.fulfill(status=status, content_type="application/json", body=json.dumps(body), headers={"access-control-allow-origin": "*"})

    if req.method == "OPTIONS":
        return route.fulfill(status=204, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
    if path.startswith("/functions/v1/"):
        fn = path.rsplit("/", 1)[-1]
        if fn == "instagram-auth":
            return ok({"configured": False, "redirect_uri": f"{API}/functions/v1/instagram-auth"})
        return ok({"ok": True, "added": 2, "removed": 0, "total": 2})
    if path.startswith("/storage/v1/object/public/media/"):
        name = path.rsplit("/", 1)[-1]
        f = MEDIA / (name if name in ("post.jpg", "reel.mp4") else ("promo.jpg" if name.endswith(".jpg") else "clip.mp4"))
        return route.fulfill(status=200, body=f.read_bytes(), content_type="image/jpeg" if f.suffix == ".jpg" else "video/mp4")
    if path == "/auth/v1/user":
        return ok(user)
    if path.startswith("/auth/v1/token"):
        return ok(session)
    if path.startswith("/realtime"):
        return route.abort()
    m = re.match(r"^/rest/v1/rpc/(\w+)$", path)
    if m:
        return ok(stats if m.group(1) == "gym_dashboard_stats" else None)
    m = re.match(r"^/rest/v1/(\w+)$", path)
    if m:
        table = m.group(1)
        q = parse_qs(url.query)
        if req.method != "GET":
            return ok([] if not single else {}, 201 if req.method == "POST" else 200)
        if table == "gym_members":
            rows = [dict(members[0], gym=gym)] if "gym:gyms" in q.get("select", [""])[0] else members
        else:
            rows = TABLES.get(table, [])
        idf = q.get("id", [None])[0]
        if idf and idf.startswith("eq."):
            rows = [r for r in rows if r.get("id") == idf[3:]]
        if single:
            return ok(rows[0] if rows else None)
        return ok(rows)
    return route.fulfill(status=404, body="{}")


errors = []
failed_hosts = set()
# Hosts externos que o ambiente de teste não alcança (miniaturas do YouTube):
# não são erros do app, mas ficam registrados no relatório.
EXTERNAL = {"i.ytimg.com", "www.youtube.com", "www.youtube-nocookie.com"}
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True, args=["--no-sandbox"])

    def new_page(viewport, logged=True):
        ctx = browser.new_context(viewport=viewport, device_scale_factor=1, locale="pt-BR", timezone_id="America/Sao_Paulo")
        if logged:
            ctx.add_init_script(f"localStorage.setItem('sb-demo-auth-token', {json.dumps(json.dumps(session))}); localStorage.setItem('gymscreen.currentGym', '{G}');")
        ctx.route(f"{API}/**", handle)
        pg = ctx.new_page()
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        pg.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        pg.on("requestfailed", lambda r: failed_hosts.add(urlparse(r.url).hostname))
        return pg

    def shot(pg, name, path=None, wait="h1"):
        if path:
            pg.goto(BASE + path)
        pg.wait_for_selector(wait, timeout=15000)
        time.sleep(1.2)
        pg.screenshot(path=str(OUT / f"{name}.png"), full_page=True)
        print("ok", name, flush=True)

    login = new_page({"width": 1440, "height": 900}, logged=False)
    shot(login, "01-login", "/login")

    d = new_page({"width": 1440, "height": 900})
    shot(d, "02-dashboard", "/")
    shot(d, "03-tvs", "/tvs")
    d.get_by_role("button", name="Adicionar TV").first.click()
    d.wait_for_selector("text=Código mostrado na TV")
    for ch in "K7PX2M":
        d.keyboard.type(ch)
    time.sleep(0.5)
    d.screenshot(path=str(OUT / "04-parear-tv.png"))
    d.keyboard.press("Escape")
    shot(d, "05-conteudos", "/conteudos")
    d.get_by_role("button", name="Editar Plano anual").first.click()
    d.wait_for_selector("text=Como aparece na TV")
    time.sleep(1.5)
    d.screenshot(path=str(OUT / "06-editar-promocao.png"))
    d.keyboard.press("Escape")
    time.sleep(0.4)
    d.get_by_role("button", name="Novo conteúdo").first.click()
    d.wait_for_selector("text=O que você quer mostrar nas TVs?")
    d.screenshot(path=str(OUT / "07-novo-conteudo.png"))
    d.keyboard.press("Escape")
    shot(d, "08-midia", "/midia")
    shot(d, "09-playlists", "/playlists")
    d.get_by_role("button", name="Nova playlist").first.click()
    d.wait_for_selector("text=Roteiro pronto")
    time.sleep(0.5)
    d.screenshot(path=str(OUT / "09b-novo-roteiro.png"))
    d.get_by_role("radio", name=re.compile("Em branco")).click()
    time.sleep(0.3)
    d.screenshot(path=str(OUT / "09c-nova-em-branco.png"))
    d.keyboard.press("Escape")
    shot(d, "10-playlist-editor", f"/playlists/{P1}")
    d.get_by_role("button", name=re.compile("^Vídeo motivacional")).first.click()
    d.wait_for_selector("text=Itens do bloco")
    time.sleep(0.8)
    d.screenshot(path=str(OUT / "10b-bloco-youtube.png"))
    d.keyboard.press("Escape")
    time.sleep(0.4)
    d.get_by_role("button", name=re.compile("^Propaganda Instituto")).first.click()
    d.wait_for_selector("text=Enviar arte do parceiro")
    time.sleep(0.6)
    d.screenshot(path=str(OUT / "10c-bloco-propaganda.png"))
    d.keyboard.press("Escape")
    time.sleep(0.4)
    d.get_by_role("button", name=re.compile("^Competidores e atletas")).first.click()
    d.wait_for_selector("text=Atualização automática")
    time.sleep(0.8)
    d.screenshot(path=str(OUT / "10f-bloco-atletas-automatico.png"))
    d.get_by_role("button", name="Seguir canal do YouTube").click()
    time.sleep(0.4)
    d.get_by_label("Link do canal ou da playlist").fill("youtube.com/@JayCutlerTV")
    d.screenshot(path=str(OUT / "10g-seguir-youtube.png"))
    d.keyboard.press("Escape")
    time.sleep(0.4)
    d.get_by_role("button", name=re.compile("^Instagram da academia")).first.click()
    d.wait_for_selector("text=Instagram: stories")
    d.get_by_role("button", name="Seguir o Instagram").click()
    time.sleep(0.5)
    d.screenshot(path=str(OUT / "10h-bloco-instagram-automatico.png"))
    d.keyboard.press("Escape")
    time.sleep(0.4)
    d.get_by_role("button", name=re.compile("^Vídeos de outras unidades")).first.click()
    d.wait_for_selector("text=Perfil do Instagram")
    time.sleep(0.6)
    d.screenshot(path=str(OUT / "10d-bloco-instagram.png"))
    d.keyboard.press("Escape")
    time.sleep(0.4)
    d.get_by_role("button", name=re.compile("^Especialista e atletas")).first.click()
    d.wait_for_selector("text=Vazio: a TV pula este bloco")
    d.get_by_role("button", name="Outro tipo").click()
    d.wait_for_selector("text=O que você quer mostrar nas TVs?")
    time.sleep(0.4)
    d.screenshot(path=str(OUT / "10e-bloco-outro-tipo.png"))
    d.keyboard.press("Escape")
    time.sleep(0.3)
    d.keyboard.press("Escape")
    time.sleep(0.4)
    d.get_by_role("button", name="Pré-visualizar").click()
    d.wait_for_selector("text=Mesmo motor de reprodução da TV")
    time.sleep(3)
    d.screenshot(path=str(OUT / "11-previa-playlist.png"))
    d.keyboard.press("Escape")
    shot(d, "11b-conteudos", "/conteudos")
    d.get_by_role("button", name="Editar Atleta @elizaburatoo").first.click()
    d.wait_for_selector("text=Crédito na tela (opcional)")
    time.sleep(2.5)
    d.screenshot(path=str(OUT / "11d-previa-atleta.png"))
    d.keyboard.press("Escape")
    time.sleep(0.4)
    d.get_by_role("button", name="Editar Treino de costas com a equipe").first.click()
    d.wait_for_selector("text=Crédito na tela (opcional)")
    time.sleep(2)
    d.screenshot(path=str(OUT / "11e-previa-instagram.png"))
    d.keyboard.press("Escape")
    d.get_by_role("button", name="Editar Parceiro: clínica de estética").first.click()
    d.wait_for_selector("text=QR Code no canto (opcional)")
    time.sleep(1.5)
    d.screenshot(path=str(OUT / "11c-editar-propaganda-qr.png"))
    d.keyboard.press("Escape")
    shot(d, "12-programacao", "/programacao")
    d.get_by_role("button", name="Nova regra").click()
    d.wait_for_selector("text=Nova regra de horário")
    d.screenshot(path=str(OUT / "13-nova-regra.png"))
    d.keyboard.press("Escape")
    shot(d, "14-configuracoes", "/configuracoes")
    d.get_by_role("tab", name="Equipe").click()
    time.sleep(0.8)
    d.screenshot(path=str(OUT / "15-equipe.png"), full_page=True)
    d.get_by_role("tab", name="Contas conectadas").click()
    time.sleep(0.8)
    d.screenshot(path=str(OUT / "15b-contas-conectadas.png"))
    shot(d, "16-instagram", "/instagram")

    m = new_page({"width": 390, "height": 844})
    shot(m, "17-mobile-dashboard", "/")
    shot(m, "18-mobile-playlist", f"/playlists/{P1}")
    m.get_by_role("button", name=re.compile("^Vídeo motivacional")).first.click()
    m.wait_for_selector("text=Itens do bloco")
    time.sleep(0.8)
    m.screenshot(path=str(OUT / "18b-mobile-bloco.png"))
    m.keyboard.press("Escape")
    time.sleep(0.4)
    m.get_by_role("button", name="Abrir menu").click()
    time.sleep(0.6)
    m.screenshot(path=str(OUT / "19-mobile-menu.png"))
    browser.close()

external_only = failed_hosts <= EXTERNAL
relevant = [
    e
    for e in errors
    if "youtube" not in e.lower()
    and "realtime" not in e.lower()
    and "websocket" not in e.lower()
    and "ERR_FAILED" not in e
    and not (external_only and "ERR_TUNNEL_CONNECTION_FAILED" in e)
]
print(f"hosts que falharam (rede do ambiente de teste): {sorted(h for h in failed_hosts if h)}")
print(f"\nerros de console relevantes: {len(relevant)}")
for e in relevant[:15]:
    print(" -", e[:300])
sys.exit(1 if relevant else 0)
