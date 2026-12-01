# GymScreen

Plataforma SaaS multi-tenant que transforma as TVs da academia em painéis de comunicação, marketing e publicidade, controlados pelo celular ou computador.

- **Painel administrativo** (`/`): academias, equipe com papéis, TVs, biblioteca de mídia, conteúdos, playlists com arrastar e soltar, programação por horário e dashboard.
- **Player de TV** (`/player`): tela cheia, pareamento por código, transições suaves, YouTube oficial, cache offline, atualização remota em segundos.

Estado atual: **MVP (Etapa 1) implementado e testado localmente.** Nada publicado em produção. Veja [CHANGELOG.md](CHANGELOG.md) e [docs/TESTING.md](docs/TESTING.md).

## Stack

| Camada | Tecnologia |
| --- | --- |
| Front-end | React 18 + TypeScript, Vite, Tailwind CSS 4, componentes no padrão shadcn/ui (Radix) |
| Dados no cliente | TanStack Query, React Hook Form + Zod |
| Backend | Supabase: PostgreSQL com RLS, Auth, Storage, Realtime (broadcast) |
| Player | Mesmo app, rota `/player`, carregada em pacote separado; service worker + Cache Storage |

Sem servidor próprio no MVP: regras de negócio sensíveis estão em funções SQL (`security definer`) e políticas RLS.

## Começando

```bash
npm install
cp .env.example .env.local          # preencha com URL e anon key do seu projeto Supabase
npm run dev                          # painel em http://localhost:5173, player em /player
```

O banco é criado aplicando as migrations de `supabase/migrations` no projeto Supabase. Passo a passo completo em [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Typecheck + build de produção em `dist/` |
| `npm run typecheck` | Só o TypeScript |
| `npm run test:unit` | Testes de domínio (programação, playlist, YouTube) |
| `npm run test:db` | Migrations + RLS + API do player contra Postgres real |
| `npm run test:e2e` | Player no Chrome contra o banco real + painel com API simulada |

## Estrutura

```
src/
  app/            roteamento, layout do painel, providers
  components/     UI compartilhada (ui/ = componentes base no padrão shadcn)
  domain/         regras puras: programação por horário, durações, tipos
  features/       páginas do painel, uma pasta por módulo
  lib/            Supabase, upload de mídia, formatação, erros
  player/         player de TV: motor de reprodução, slides, runtime offline
supabase/
  migrations/     esquema, RLS, funções, API do player, storage (versionado)
  tests/          testes de banco (vitest + pg)
tests/e2e/        harness e roteiros de teste ponta a ponta
docs/             arquitetura, banco, API, implantação, segurança, testes, decisões
```

## Documentação

- [Arquitetura e fluxos](docs/ARCHITECTURE.md)
- [Banco de dados](docs/DATABASE.md)
- [API (funções RPC)](docs/API.md)
- [Implantação e instalação nas TVs](docs/DEPLOYMENT.md)
- [Segurança e LGPD](docs/SECURITY.md)
- [Testes](docs/TESTING.md)
- [Roteiro de evolução](docs/ROADMAP.md)
- [Decisões de arquitetura](docs/decisions/)
