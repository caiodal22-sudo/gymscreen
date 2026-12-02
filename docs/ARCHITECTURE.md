# Arquitetura

## Visão geral

```mermaid
flowchart LR
  subgraph Clientes
    A["Painel (navegador / celular)<br/>React + Supabase JS com sessão"]
    T["Player (TV, TV Box, mini PC)<br/>/player em modo quiosque"]
  end
  subgraph Supabase
    AU[Auth]
    PG[(PostgreSQL<br/>RLS + funções)]
    ST[Storage<br/>bucket media]
    RT[Realtime<br/>broadcast]
  end
  A -- login --> AU
  A -- tabelas via PostgREST (RLS) --> PG
  A -- upload --> ST
  T -- "funções player_* (anon + segredo do aparelho)" --> PG
  T -- download e cache das mídias --> ST
  PG -- "content_changed / command" --> RT
  RT -- aviso instantâneo --> T
```

Um único app React com duas entradas carregadas sob demanda (`src/main.tsx`): o painel e o player. A TV baixa só o código do player (cerca de 150 KB gzip, sem nada do painel).

## Por que esta stack

| Decisão | Motivo |
| --- | --- |
| Supabase sem servidor próprio | Auth, Postgres, Storage e Realtime gerenciados. Custo inicial baixo e nada para operar. As regras críticas ficam no banco (RLS e funções), não no cliente. |
| Regras de negócio em SQL | Isolamento entre academias, limite de TVs do plano, pareamento e papéis valem para qualquer cliente que fale com o banco, não só para a nossa interface. |
| Player como web app | Funciona em Android TV, TV Box e mini PC com o mesmo código; atualização é instantânea (sem loja de apps). Um app nativo empacotando este mesmo player pode vir depois (ADR-004). |
| Manifesto + resolução local da programação | A TV continua seguindo a programação por horário mesmo sem internet. |
| Realtime + heartbeat | Realtime dá a atualização em segundos; o heartbeat de 30 s garante a entrega se o WebSocket cair. |

## Multi-tenant

- Cada academia é um registro em `gyms`; toda tabela de dados de cliente tem `gym_id`.
- Políticas RLS liberam linhas apenas para membros da academia (`gym_members`), com papel mínimo por operação.
- Referências entre tabelas usam **chaves compostas `(id, gym_id)`**: uma playlist da academia A não consegue apontar para um conteúdo da academia B nem conhecendo o UUID. Verificado em teste.
- Arquivos ficam em `media/<gym_id>/...`; as políticas do Storage validam a primeira pasta.

## Papéis

| Ação | Editor | Administrador | Proprietário |
| --- | :-: | :-: | :-: |
| Ver painel, TVs e programação | sim | sim | sim |
| Mídia, conteúdos e playlists | sim | sim | sim |
| Identificar / recarregar TV | sim | sim | sim |
| Parear, editar e remover TVs | | sim | sim |
| Programação por horário | | sim | sim |
| Configurações e convites | | sim | sim |
| Promover a administrador / proprietário | | | sim |

Super administrador (`profiles.is_super_admin`) opera a plataforma: lista academias, ajusta planos e pode abrir o painel de qualquer academia para suporte. Só é concedido direto no banco.

## Fluxos principais

### Pareamento da TV

```mermaid
sequenceDiagram
  participant TV as TV (/player)
  participant DB as Postgres
  participant Adm as Painel (admin)
  TV->>TV: gera segredo aleatório (localStorage)
  TV->>DB: player_request_pairing(segredo)
  DB-->>TV: código "K7PX2M" (15 min)
  Note over TV: mostra o código em tela cheia
  Adm->>DB: pair_screen(academia, código, nome)
  DB->>DB: cria screens + guarda SHA-256 do segredo
  loop a cada 3 s
    TV->>DB: player_pairing_status(segredo)
  end
  DB-->>TV: paired, screen_id
  TV->>DB: player_get_manifest(segredo)
```

O segredo nunca trafega de volta e o banco só guarda o hash. "Trocar aparelho" usa o mesmo fluxo com `p_replace_screen_id` e mantém nome, programação e histórico da TV.

### Atualização remota

1. Editor salva um conteúdo, playlist, regra ou configuração.
2. Triggers por instrução incrementam `gyms.content_version` (uma vez por instrução, não por linha) e chamam `realtime.send` no tópico `gym:<id>` com apenas o número da versão.
3. A TV recebe o aviso, espera 1,5 s (agrupa salvamentos seguidos) e baixa o manifesto.
4. Sem Realtime, o heartbeat (30 s) devolve a versão atual e a TV percebe a diferença.

Comandos remotos (`identify`, `reload`) seguem o mesmo caminho no tópico `screen:<id>` e também ficam pendentes em `screens.pending_command` até o próximo heartbeat.

### Reprodução e programação

- O manifesto traz a TV, a identidade da academia, **todas as regras que podem valer para a TV** e as playlists referenciadas.
- A TV usa a hora do servidor, não a do aparelho (`src/player/runtime/clock.ts`): cada heartbeat traz `server_time`, e a diferença fica guardada no aparelho. TV Box com relógio errado segue a programação certa e mostra a hora certa.
- A cada 15 s a TV resolve qual playlist vale agora (`src/domain/schedule.ts`): maior prioridade vence; empate, a regra específica da TV vence a regra de todas as TVs; depois a mais recente; sem regra, a playlist padrão da TV. Janelas que atravessam a meia-noite são suportadas.
- A playlist é um roteiro de blocos. O sequenciador (`src/player/Sequencer.tsx`) percorre os blocos em ordem e, em cada um, escolhe o conteúdo da vez (`src/domain/rotation.ts`): o seguinte ao último exibido, ou sorteado sem repetir. A vez de cada bloco e o ponto em que cada vídeo parou ("continuar de onde parou") ficam no `localStorage` da TV (ADR-006).
- O sequenciador monta o próximo slide invisível por baixo e só faz a transição quando ele avisa que está pronto. Nunca há tela preta entre itens.
- QR Code e crédito "@perfil" opcionais aparecem sobre imagem, vídeo e YouTube, nos cantos de cima (os de baixo são do logo e do relógio).
- Fotos e vídeos com `data.frame` (`instagram` ou `athlete`) tocam numa moldura própria (`FramedSlide`): mídia vertical num cartão com a proporção real, @conta, legenda sem hashtags, há quanto tempo foi publicado e QR Code para o post; a variante de atleta destaca o @ num painel na cor da academia.

### Fontes automáticas

- Um bloco pode seguir fontes (`block_feeds`). A edge function `sync-feeds` roda a cada 10 min (pg_cron) e no botão "Atualizar agora". O motor (`supabase/functions/_shared/sync-engine.ts`) não depende de Deno nem do supabase-js e é testado contra o Postgres local.
- YouTube: feed público de canal ou playlist (sem chave de API; canal sem Shorts usa a playlist `UULF…`); cada vídeo novo passa pelo oEmbed para confirmar que pode ser incorporado.
- Instagram: Login do Facebook para Empresas (conta profissional ligada a uma Página). A mídia é copiada para o Storage da academia porque as URLs da Meta expiram. Stories ganham `ends_at` igual à publicação + 24 h. Atletas são os @ citados na legenda dos posts da academia (a API não devolve quem foi marcado na foto).
- Cada item vira um conteúdo comum no fim do bloco; a seleção mantém os N mais novos e remove os que saíram da fonte. Falha de leitura não apaga nada.
- Itens que falham (arquivo indisponível, YouTube bloqueado, tempo esgotado) são pulados. Se todos falharem, a TV mostra marca e relógio e tenta de novo em 15 s.
- O painel usa o mesmo sequenciador e os mesmos slides para a prévia, então o que se vê no painel é o que a TV mostra.

### Offline

| O que | Onde fica | Como |
| --- | --- | --- |
| Código do app | Cache Storage `gymscreen-shell-v1` | Service worker (`public/sw.js`) + o player guarda a casca após carregar |
| Manifesto | `localStorage` | Atualizado a cada download |
| Imagens e vídeos | Cache Storage `gymscreen-media-v1` | Baixados em segundo plano, um por vez; removidos quando saem da programação |
| Exibições | `localStorage` (até 2.000) | Enviadas em lotes quando a internet volta |

YouTube não é armazenado (os termos não permitem) e é pulado enquanto a TV está offline. Testado: a TV recarregada sem internet abre do cache e segue tocando.

### Estabilidade do player

- Wake Lock para a tela não apagar (quando o navegador suporta).
- Recarga automática diária entre 4h e 4h30 (horário da academia) para liberar memória, só se estiver online.
- Recarga se houver mais de 20 erros em 5 minutos.
- Tela virtual de 1920×1080 escalada para qualquer resolução (HD, Full HD, 4K).

## Organização das páginas

| Rota | Página | Papel mínimo |
| --- | --- | --- |
| `/login`, `/cadastro`, `/recuperar-senha`, `/redefinir-senha` | Autenticação | público |
| `/convite/:token` | Aceitar convite | público |
| `/onboarding` | Cadastro da academia | logado |
| `/` | Visão geral (dashboard) | editor |
| `/tvs` | Televisores | editor (gestão: admin) |
| `/conteudos` | Conteúdos | editor |
| `/midia` | Biblioteca de mídia | editor |
| `/playlists`, `/playlists/:id` | Playlists e editor | editor |
| `/programacao` | Programação por horário | editor (edição: admin) |
| `/instagram`, `/publicidade`, `/relatorios` | Roteiro (fases 2 e 3) | editor |
| `/configuracoes` | Academia, identidade nas TVs, equipe | admin |
| `/conta` | Minha conta | logado |
| `/admin/academias` | Operação da plataforma | super admin |
| `/player` | Player de TV | aparelho pareado |

## Custos estimados (Supabase)

| Fase | Plano | Custo | Observação |
| --- | --- | --- | --- |
| Piloto (1 academia) | Free | US$ 0 | 50 MB por arquivo, 1 GB de storage, 5 GB de transferência (+5 GB via CDN), projeto pausa após 1 semana sem uso. Serve para validar, não para vender. |
| Comercial | Pro | US$ 25/mês + uso | 100 GB de storage e 250 GB de transferência inclusos; excedente US$ 0,09/GB. Limite por arquivo configurável. |

Valores conferidos em supabase.com/pricing em 30/11/2026.

O maior custo variável é transferência de vídeo. Como cada TV baixa uma mídia uma única vez e serve do cache local, uma academia com 3 TVs e 1 GB de vídeos gasta cerca de 3 GB de transferência por renovação completa da biblioteca. Hospedagem do front-end (Vercel/Netlify/Cloudflare Pages) cabe no plano gratuito no início.
