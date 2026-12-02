# API

O painel usa o PostgREST do Supabase (tabelas com RLS) e as funções abaixo via `supabase.rpc()`. Erros de regra de negócio voltam como `message` curta (ex.: `screen_limit_reached`), traduzida em `src/lib/errors.ts`.

## Player (papel `anon`)

Todas recebem `p_device_secret` (32–128 caracteres, gerado na TV) e devolvem JSON com `ok`. TV desconhecida → `{ "ok": false, "error": "unpaired" }`.

### `player_request_pairing(p_device_secret, p_device_info)`

```json
{ "ok": true, "status": "pending", "code": "K7PX2M", "expires_at": "2026-12-01T03:15:00Z" }
{ "ok": true, "status": "paired" }
{ "ok": false, "error": "invalid_secret" | "rate_limited" }
```
Idempotente: pedir de novo devolve o mesmo código enquanto ele vale. Limite de 20 pedidos por IP a cada 10 minutos.

### `player_pairing_status(p_device_secret)`

```json
{ "ok": true, "status": "paired", "screen_id": "…", "gym_id": "…" }
{ "ok": true, "status": "pending", "code": "K7PX2M", "expires_at": "…" }
{ "ok": true, "status": "expired" }
```

### `player_heartbeat(p_device_secret, p_status)`

Envie a cada 30 s. `p_status` aceita só campos conhecidos, com tamanho limitado: `app_version`, `content_id`, `content_title`, `content_type`, `playlist_id`, `playlist_name`, `resolution`, `user_agent`, `offline`, `cached_items`, `uptime_seconds`, `manifest_version`.

```json
{ "ok": true, "screen_id": "…", "version": 42, "command": "identify" | "reload" | null, "server_time": "…" }
```
`version` diferente do manifesto em cache → baixar de novo. O comando é entregue uma única vez.

### `player_get_manifest(p_device_secret)`

```json
{
  "ok": true,
  "version": 42,
  "generated_at": "…",
  "screen": { "id": "…", "name": "Musculação", "location": "…", "is_active": true, "default_playlist_id": "…" },
  "gym": { "id": "…", "name": "…", "timezone": "America/Sao_Paulo", "brand_color": "#F2B705", "logo_path": null,
           "player_settings": { "show_clock": true, "show_logo": true } },
  "schedules": [{ "id": "…", "playlist_id": "…", "screen_id": null, "days_of_week": [1,2,3,4,5],
                  "start_time": "06:00", "end_time": "10:00", "starts_on": null, "ends_on": null, "priority": 0, "created_at": "…" }],
  "playlists": [{ "id": "…", "name": "…", "items": [{ "id": "…", "position": 0, "duration_seconds": 10,
                  "title": "Vídeo motivacional", "source": "youtube", "source_handle": null,
                  "rotation": "sequential", "resume": true,
                  "contents": [{ "id": "…", "type": "image", "title": "…", "data": {}, "duration_seconds": 15, "play_full": false,
                               "starts_at": null, "ends_at": null,
                               "media": { "id": "…", "kind": "image", "path": "<gym>/<uuid>.jpg", "mime_type": "image/jpeg",
                                          "size_bytes": 1, "width": 1920, "height": 1080, "duration_seconds": null } }],
                  "content": { "…": "o primeiro de contents (compatibilidade com TVs ainda na versão anterior)" } }] }]
}
```
Cada item é um bloco do roteiro. Inclui só blocos habilitados e, dentro deles, só conteúdos habilitados, ativos e não encerrados; blocos que ficam sem conteúdo não vêm. Conteúdos agendados para o futuro vêm junto; a TV respeita `starts_at`.
Mídia: `https://<projeto>.supabase.co/storage/v1/object/public/media/<path>`.

### `player_log_plays(p_device_secret, p_events)`

Até 500 eventos: `{ id (uuid do cliente), content_id, playlist_id, started_at, duration_ms, completed }`. Reenvios não duplicam. Eventos com mais de 30 dias são ignorados.

```json
{ "ok": true, "inserted": 2 }
```

## Painel (papel `authenticated`)

| Função | Papel mínimo | Retorno |
| --- | --- | --- |
| `create_gym(p_name, p_timezone)` | logado (até 5 academias como proprietário) | `uuid` da academia; cria a playlist "Programação principal" |
| `create_gym_invite(p_gym_id, p_email, p_role)` | admin | convite (com `token`) |
| `get_invite_info(p_token)` | público | `{ status, gym_name, role, email }` |
| `accept_gym_invite(p_token)` | logado com o e-mail convidado | `uuid` da academia |
| `update_member_role(p_gym_id, p_user_id, p_role)` | admin (editores); proprietário (demais) | — |
| `remove_member(p_gym_id, p_user_id)` | admin (editores); proprietário (demais); qualquer um para sair | — |
| `pair_screen(p_gym_id, p_code, p_name, p_location, p_default_playlist_id, p_replace_screen_id)` | admin | `uuid` da TV |
| `send_screen_command(p_screen_id, p_command)` | editor | — (`identify` ou `reload`) |
| `reorder_playlist_items(p_playlist_id, p_item_ids)` | editor (RLS) | — ; reordena os blocos; exige a lista completa |
| `create_playlist_with_blocks(p_gym_id, p_name, p_blocks)` | editor (RLS) | `uuid` da playlist; cria playlist e blocos numa transação (até 60 blocos: `title`, `purpose`, `source`, `source_handle`, `duration_seconds`, `rotation`, `resume`) |
| `create_block_content(p_item_id, p_content)` | editor (RLS) | `uuid` do conteúdo; cria o conteúdo já dentro do bloco (tempo padrão = tempo do bloco) |
| `reorder_block_contents(p_item_id, p_link_ids)` | editor (RLS) | — ; reordena os conteúdos de um bloco; exige a lista completa |
| `gym_dashboard_stats(p_gym_id, p_days)` | editor | `{ plays_today, seconds_today, by_day[], top_contents[] }` no fuso da academia |
| `admin_list_gyms()` | super admin | academias com uso |
| `admin_update_gym_plan(p_gym_id, p_plan, p_max_screens, p_trial_ends_at)` | super admin | — |

### Fontes automáticas

| Função | Papel | Uso |
| --- | --- | --- |
| `disconnect_integration(p_gym_id, p_provider)` | admin | desconecta o Instagram e apaga o token |
| `feed_worker_integration`, `feed_worker_save_integration`, `feed_worker_integration_error`, `feed_worker_create_content`, `feed_worker_orphan_media` | service_role | usadas só pelas edge functions |

Edge functions (`/functions/v1/…`):

| Função | Chamada | Quem |
| --- | --- | --- |
| `sync-feeds` | `{ feed_id }`: atualiza uma fonte agora | editor+ (JWT) |
| `sync-feeds` | `{ action: "resolve_youtube", input }` devolve `{ config: { channel_id ou playlist_id, title, url } }` | logado |
| `sync-feeds` | `{ mode: "cron" }` com cabeçalho `x-cron-secret` | agendamento |
| `instagram-auth` | `{ action: "status" }` devolve `{ configured, redirect_uri }` | público |
| `instagram-auth` | `{ action: "start", gym_id }` devolve `{ url }` do login da Meta | admin |
| `instagram-auth` | `GET ?code&state` (retorno da Meta), volta para `/configuracoes?instagram=conectado` ou `=erro` | Meta |

## Realtime (broadcast público)

| Tópico | Evento | Payload |
| --- | --- | --- |
| `gym:<gym_id>` | `content_changed` | `{ "version": 43 }` |
| `screen:<screen_id>` | `command` | `{ "command": "identify" }` |

Os payloads não carregam dados da academia. Quem não conhece o UUID não descobre o tópico.
