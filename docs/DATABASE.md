# Banco de dados

PostgreSQL (Supabase). Migrations versionadas em `supabase/migrations`, aplicadas em ordem:

| Migration | Conteúdo |
| --- | --- |
| `…0100_core_schema.sql` | Tabelas, tipos, validações, triggers comuns |
| `…0200_access_control.sql` | Privilégios por coluna, funções de papel, políticas RLS |
| `…0300_admin_functions.sql` | Onboarding, convites, papéis, pareamento, comandos, reordenação, dashboard, super admin |
| `…0400_change_tracking.sql` | Versão do conteúdo e avisos via Realtime |
| `…0500_player_api.sql` | API do player (pareamento, heartbeat, manifesto, exibições) |
| `…0600_storage.sql` | Bucket `media` e políticas do Storage |

## Modelo

```mermaid
erDiagram
  profiles ||--o{ gym_members : "participa"
  gyms ||--o{ gym_members : "tem"
  gyms ||--o{ gym_invites : ""
  gyms ||--o{ screens : ""
  gyms ||--o{ media_assets : ""
  gyms ||--o{ contents : ""
  gyms ||--o{ playlists : ""
  gyms ||--o{ schedules : ""
  gyms ||--o{ play_logs : ""
  media_assets |o--o{ contents : "usada por"
  playlists ||--o{ playlist_items : "blocos"
  playlist_items ||--o{ playlist_item_contents : "rodízio"
  contents ||--o{ playlist_item_contents : "aparece em"
  playlists |o--o{ screens : "padrão de"
  playlists ||--o{ schedules : "programada em"
  screens |o--o{ schedules : "específica de"
  screens ||--|| screen_credentials : "private"
  screens |o--o{ play_logs : ""
```

## Tabelas

| Tabela | Finalidade | Campos relevantes |
| --- | --- | --- |
| `profiles` | 1:1 com `auth.users`, criado por trigger no cadastro | `email`, `full_name`, `is_super_admin` |
| `gyms` | Academia (tenant) | `slug` único, `timezone`, `brand_color`, `logo_path`, `player_settings`, `plan`, `max_screens`, `trial_ends_at`, `content_version` |
| `gym_members` | Usuário ↔ academia com papel | PK `(gym_id, user_id)`, `role` (`editor` < `admin` < `owner`) |
| `gym_invites` | Convites por link (7 dias) | `token` aleatório de 48 hex, `email`, `role` (nunca `owner`) |
| `screens` | TVs pareadas | `default_playlist_id`, `is_active`, `last_seen_at`, `player_status`, `pending_command` |
| `media_assets` | Arquivos do Storage | `storage_path` obrigatoriamente em `<gym_id>/…`, `kind`, `mime_type`, dimensões, duração |
| `contents` | Conteúdos | `type`, `data` (JSON validado por tipo), `media_id`, `duration_seconds`, `play_full`, `starts_at`/`ends_at`, `is_active` |
| `playlists` | Playlists | `name` |
| `playlist_items` | Blocos do roteiro, em ordem | `position`, `title`, `purpose`, `source` (`youtube`, `instagram`, `announcement`, `ad`, `media`, `mixed`; só orienta o painel), `source_handle` (@perfil), `duration_seconds` (vale para cada conteúdo do bloco), `rotation` (`sequential` ou `shuffle`), `resume`, `is_enabled` |
| `playlist_item_contents` | Conteúdos de cada bloco (migration 0007) | `item_id`, `content_id` (único por bloco), `position`, `is_enabled`. Só posição e liga/desliga podem ser alterados |
| `schedules` | Regras de horário | `screen_id` nulo = todas as TVs, `days_of_week` (0=dom), `start_time`/`end_time` (fim ≤ início = vira a noite), `starts_on`/`ends_on`, `priority` |
| `play_logs` | Exibições | `client_event_id` único por academia (idempotente), `duration_ms`, `completed`, título e tipo copiados (o histórico sobrevive à exclusão) |
| `private.screen_credentials` | SHA-256 do segredo da TV | inacessível por API |
| `private.pairing_requests` | Códigos de pareamento | código de 6 símbolos sem I/O/0/1, expira em 15 min |

### Tipos de conteúdo e `data`

| `type` | `data` | Mídia |
| --- | --- | --- |
| `image` | — | obrigatória (imagem) |
| `video` | `muted` | obrigatória (vídeo) |
| `youtube` | `video_id` (11 caracteres), `start_seconds`, `muted` | — |
| `announcement` | `headline` (1–140), `body` (≤600), `footer` | opcional (fundo) |
| `promotion` | `headline`, `highlight` (≤40), `body`, `footer` | opcional (fundo) |
| `quote` | `text` (1–280), `author` | — |
| `qrcode` | `url` (http/https), `headline`, `caption` | — |

Extras opcionais em qualquer tipo (`private.content_extras_are_valid`): `qr_url` (http/https, QR Code no canto da tela), `qr_label` (≤60), `credit` (≤60, ex.: "@muscleworldct") e `start_seconds` numérico (0–86400).

A validação estrutural está em `private.content_data_is_valid` (check constraint). `play_full` só é aceito para vídeo e YouTube.

### Fontes automáticas (migration 0008)

| Tabela | Finalidade |
| --- | --- |
| `block_feeds` | Fonte que atualiza um bloco: `kind` (`youtube`, `instagram_posts`, `instagram_stories`, `instagram_athletes`), `config` (canal/playlist; perfis a excluir), `max_items`, `is_enabled`; `last_status`, `last_error`, `last_count` e `last_synced_at` só são escritos pela sincronização |
| `gym_integrations` | Conta do Instagram conectada (sem token); a equipe lê |
| `private.integration_tokens` | Token da Página do Facebook; fora da API, lido só pelas funções `feed_worker_*` (service_role) |

A chave do agendamento fica no Vault (`feeds_cron_secret`) e só o service_role a lê, por `public.feed_worker_cron_secret()` (migration 0009).

`contents.feed_id` + `external_id` (únicos juntos) marcam o conteúdo criado por uma fonte; ele some junto com a fonte. `media_assets.origin = 'feed'` marca as cópias de mídia do Instagram, apagadas quando nenhum conteúdo as usa. O painel não consegue forjar nem apagar essas marcas (gatilho `protect_feed_columns`).

Extras de `data` para molduras: `frame` (`instagram` ou `athlete`), `caption` (até 2200), `permalink` (https), `mentions` (até 20), `posted_at`, `account`, `story`.

### Roteiro em blocos

Cada playlist é uma sequência de blocos. A TV toca os blocos em ordem e, em cada volta, mostra **um** conteúdo de cada bloco: o seguinte ao último exibido (`sequential`) ou um sorteado sem repetir o anterior (`shuffle`). A vez de cada bloco fica guardada no aparelho (ADR-006). Uma playlist comum é um roteiro em que cada bloco tem um conteúdo; a migration 0007 converteu os itens existentes assim.

## Integridade multi-tenant

- Chaves compostas: `playlist_items (playlist_id, gym_id) → playlists (id, gym_id)`, `playlist_item_contents (item_id, gym_id) → playlist_items (id, gym_id)` e `(content_id, gym_id) → contents (id, gym_id)`; o mesmo para `schedules`, `screens.default_playlist_id` e `contents.media_id`.
- `gym_id` é imutável (trigger `prevent_gym_change`).
- `created_by` é sempre preenchido pelo banco com `auth.uid()`.

## Controle de acesso

Privilégios começam zerados para `anon` e `authenticated` e são liberados por tabela e por coluna:

| Tabela | SELECT | INSERT | UPDATE | DELETE |
| --- | --- | --- | --- | --- |
| `profiles` | próprio, colegas de academia, super admin | trigger | só `full_name` do próprio | — |
| `gyms` | membros | via `create_gym` | admin+: nome, fuso, cor, logo, ajustes do player | — |
| `gym_members` | membros | via funções | via `update_member_role` | via `remove_member` |
| `gym_invites` | admin+ | via `create_gym_invite` | — | admin+ |
| `screens` | membros | via `pair_screen` | admin+: nome, local, playlist padrão, ativa | admin+ |
| `media_assets` | membros | editor+ | editor+: nome original | editor+ |
| `contents`, `playlists`, `playlist_items`, `playlist_item_contents` | membros | editor+ | editor+ | editor+ |
| `schedules` | membros | admin+ | admin+ | admin+ |
| `play_logs` | membros | via `player_log_plays` | — | — |

`anon` não lê nenhuma tabela (testado). O player usa só as funções `player_*`.

## Índices

Todas as FKs e filtros frequentes têm índice: `gym_id` em todas as tabelas, `(playlist_id, position)`, `(gym_id, started_at desc)` e `(screen_id, started_at desc)` em `play_logs`, `gym_members(user_id)`.

## Manutenção prevista

- `play_logs` cresce cerca de 5 mil linhas por TV por dia (item de 15 s, 20 h/dia). Ao passar de alguns milhões de linhas: particionar por mês ou agregar diariamente e apagar o detalhe antigo (Etapa 3).
- Pedidos de pareamento expirados são apagados a cada novo pedido.
- Backups: diários no plano Pro do Supabase (7 dias); PITR opcional.
