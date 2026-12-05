# Implantação

Três partes: o projeto Supabase (banco, login, arquivos), a hospedagem do app (painel e player) e a instalação nas TVs.

## 0. Ambiente atual (homologação / demonstração)

Criado em 01/12/2026. É o único ambiente; ainda não há produção separada.

| Parte | Onde | Estado |
| --- | --- | --- |
| Supabase | projeto `gymscreen` (ref `atzevxwrnoynsibkuqyg`), São Paulo, plano Free | Migrations até a 0009 aplicadas (05/12); bucket `media` com limite de 50 MB por arquivo; pg_cron e pg_net ligados |
| App | Netlify, site `gymscreen-m444` → https://gymscreen-m444.netlify.app | Deploy contínuo a partir da branch `main` do GitHub; variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` configuradas |
| Código | github.com/caiodal22-sudo/gymscreen | Branch `main` |
| Dados | academia de demonstração "Musclefit Indaiatuba" com logo, 9 conteúdos, playlists Principal e Madrugada e uma regra 00:00–05:00 | Conteúdos de exemplo; a promoção é fictícia |

### Fontes automáticas (0.3.0)

- Edge functions `sync-feeds` e `instagram-auth`, publicadas com `verify_jwt = false` (cada uma confere o usuário ou o segredo por conta própria). Publicadas em 05/12.
- Chave do agendamento: gerada no próprio banco e guardada no Vault (`feeds_cron_secret`); a `sync-feeds` lê pela função `feed_worker_cron_secret()` (migration 0009). Ninguém copia nem digita. A secret `FEEDS_CRON_SECRET`, se existir, tem preferência.
- Para o Instagram: secrets `META_APP_ID`, `META_APP_SECRET` e `APP_URL` (passo a passo em docs/INSTAGRAM.md). Ainda não configuradas neste ambiente.
- Agendamento: job `gymscreen-sync-feeds` do pg_cron, criado com `supabase/cron/sync-feeds.sql` (a cada 10 min; stories atualizam a cada 10 min, o resto a cada 50 min).
- Primeira rodada real (05/12): YouTube trouxe 10 vídeos do NicandroVisionMotivation, 10 do Dr. Fernando Vitor e 6 do Aesthetics Soldiers; as fontes do Instagram ficaram com "Instagram não conectado", como esperado.
- O feed público do YouTube às vezes falha a partir de servidores de nuvem. A fonte fica com o erro registrado e tenta de novo na rodada seguinte, sem apagar o que já está na TV.

Pendências deste ambiente: Site URL e Redirect URLs do Auth apontando para o domínio do Netlify; SMTP próprio; tornar o repositório privado; apagar a edge function temporária `gymscreen-demo-seed` (já desativada, responde 410).

Plano Free do Supabase pausa o projeto após 7 dias sem uso e não tem backup diário. Antes de ter clientes pagantes: plano Pro e um projeto separado para produção.

## 1. Supabase

1. Crie um projeto em supabase.com. Região: **South America (São Paulo)** para menor latência.
2. Aplique as migrations, em ordem, de uma destas formas:
   - **CLI (recomendado):** `npx supabase login`, `npx supabase link --project-ref <ref>` e `npx supabase db push`.
   - **Painel:** SQL Editor → cole e execute cada arquivo de `supabase/migrations` na ordem do nome.
3. **Authentication → URL Configuration**
   - Site URL: `https://app.seudominio.com.br`
   - Redirect URLs: `https://app.seudominio.com.br/**` (e `http://localhost:5173/**` para desenvolvimento)
4. **Authentication → Providers → Email**: mantenha "Confirm email" ligado em produção. Configure um SMTP próprio (Resend, SES, Postmark) em **Authentication → Emails → SMTP**: o SMTP padrão do Supabase tem limite baixo de envios e não serve para clientes.
5. **Storage**: o bucket `media` é criado pela migration. No plano Free o limite por arquivo é 50 MB; no Pro, ajuste em **Storage → Settings** para 200 MB (limite que o app já valida).
6. **Realtime**: os avisos usam canais públicos de broadcast. Em **Realtime → Settings**, mantenha o acesso a canais públicos permitido. Se desligar, as TVs continuam atualizando pelo heartbeat (até 30 s).
7. **Project Settings → API**: copie a URL e a chave `anon` (pública). **Nunca** use a `service_role` no front-end.
8. Primeiro super administrador (operação da plataforma), depois de criar sua conta pelo app:
   ```sql
   update public.profiles set is_super_admin = true where email = 'voce@seudominio.com.br';
   ```

Ambientes: use um projeto Supabase para homologação e outro para produção, com as mesmas migrations.

## 2. App (painel + player)

Qualquer hospedagem de site estático com HTTPS e fallback de SPA. `netlify.toml` (em uso) e `vercel.json` já estão no projeto.

| Variável | Valor |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | chave anon |

Build: `npm ci && npm run build`, pasta publicada: `dist`.

Vercel: importe o repositório, defina as variáveis acima (Production e Preview) e publique. Aponte o domínio `app.seudominio.com.br`. HTTPS é obrigatório: Cache Storage e service worker só funcionam em contexto seguro.

Atualizações: cada deploy chega às TVs na próxima recarga (diária às 4h ou pelo botão "Recarregar player" no painel).

## 3. Instalação nas TVs

Endereço do player: `https://app.seudominio.com.br/player`. Na primeira abertura aparece o código de 6 caracteres; no painel, **Televisores → Adicionar TV**.

### Recomendado: Android TV / Google TV ou TV Box Android

Use um navegador de quiosque, por exemplo **Fully Kiosk Browser** (licença paga por aparelho, necessária para os recursos de quiosque):

1. Instale pela Play Store do aparelho (ou por APK, em TV Boxes sem Play Store).
2. Start URL: endereço do player.
3. Ligue: iniciar com o aparelho (launch on boot), manter a tela ligada, reprodução automática de vídeos (autoplay), modo quiosque.
4. Desligue a proteção de tela e o modo de economia de energia do aparelho.
5. Conecte por cabo de rede quando possível; Wi-Fi funciona, mas a primeira sincronização de vídeos é mais lenta.

### Mini PC (Windows ou Linux) ligado por HDMI

Crie um atalho que inicie com o sistema:

```
chrome --kiosk --autoplay-policy=no-user-gesture-required --noerrdialogs \
  --disable-session-crashed-bubble --disable-infobars \
  https://app.seudominio.com.br/player
```

Desative suspensão de tela, protetor de tela e atualizações automáticas em horário de funcionamento.

### TVs com navegador próprio (Samsung Tizen, LG webOS)

Não são suportadas no MVP: os navegadores embutidos variam muito em reprodução automática, cache e versão do motor. Use um aparelho Google TV ou TV Box na entrada HDMI. Um app nativo para essas plataformas está no roteiro (ADR-004).

### Som

Por padrão os vídeos tocam sem som (o navegador bloqueia som sem interação). Para vídeos com som, desligue "Sem som" no conteúdo **e** libere autoplay com som no navegador da TV (flag acima no Chrome; opção de autoplay no Fully Kiosk). Se o navegador bloquear, o player toca sem som em vez de travar.

### Requisitos de rede da academia

Liberar acesso HTTPS (porta 443) a `*.supabase.co`, ao domínio do app e, para conteúdos do YouTube, a `youtube.com`, `youtube-nocookie.com`, `ytimg.com` e `googlevideo.com`.

## 4. Checklist antes do piloto

- [ ] Migrations aplicadas no projeto de produção e `npm run test:db` verde no CI
- [ ] SMTP próprio configurado e e-mail de confirmação testado
- [ ] Domínio com HTTPS e variáveis de ambiente de produção
- [ ] Limite de upload do Storage conferido com o plano
- [ ] Super admin criado
- [ ] Uma TV pareada e rodando por 24 h (incluindo a recarga das 4h)
- [ ] Teste sem internet: tirar o cabo, conferir que a TV continua tocando, e recolocar
- [ ] Backup diário confirmado (plano Pro)

## 5. Monitoramento

- **TVs**: página Televisores (online = sinal nos últimos 90 s; mostra o que está passando, versão do player e itens em cache).
- **Supabase**: Logs & Analytics (API, Postgres, Auth, Storage), Reports de uso e alertas de cota de egress.
- **Próximo passo** (Etapa 2): alerta por e-mail/WhatsApp quando uma TV ficar offline por mais de 10 minutos em horário de funcionamento (cron no banco + n8n).

## 6. Recuperação

| Situação | Ação |
| --- | --- |
| TV travada ou tela preta | Painel → TV → Recarregar player. Se não responder, reiniciar o aparelho (o player abre sozinho). |
| Aparelho queimou | Instale o novo, abra `/player`, e no painel use **Trocar aparelho** na TV antiga (mantém nome e programação). |
| Deploy com problema | Na Vercel, "Promote" no deploy anterior. As TVs pegam na próxima recarga. |
| Dado apagado por engano | Restore do backup diário do Supabase (plano Pro) ou PITR. |
