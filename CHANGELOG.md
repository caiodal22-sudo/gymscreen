# Changelog

## 0.3.0 — 02/12/2026 (fontes automáticas)

### Adicionado
- Blocos que se atualizam sozinhos: canal ou playlist do YouTube, e o Instagram da academia (posts e reels, stories, atletas citados na legenda)
- Molduras para conteúdo de redes sociais: post do Instagram (@conta, legenda, há quanto tempo, QR do post) e destaque de atleta
- Configurações → Contas conectadas: conectar e desconectar o Instagram (Login do Facebook para Empresas)
- Edge functions `sync-feeds` e `instagram-auth`, agendamento a cada 10 min, migration 0008, ADR-007, docs/INSTAGRAM.md
- Chave do agendamento gerada no banco e guardada no Vault, sem passar por ninguém (migration 0009)

### Corrigido
- Editar um conteúdo no formulário não apaga mais dados que o formulário não mostra (moldura, legenda e link de posts do Instagram)
- A sincronização (service_role) tem permissão nas funções de validação usadas pelos conteúdos

## 0.2.1 — 02/12/2026

### Corrigido
- TV com o relógio errado (comum em TV Box): a programação, a validade dos conteúdos e o relógio na tela passam a usar a hora do servidor, medida a cada heartbeat e guardada para abrir sem internet
- Tela de pareamento pedia o código de novo a cada 3 s quando o relógio do aparelho estava adiantado; agora quem decide se o código venceu é o servidor

## 0.2.0 — 01/12/2026 (roteiro automático)

### Adicionado
- Playlists em blocos com rodízio: a cada volta a TV mostra o próximo item de cada bloco (em ordem ou sorteado, sem repetir)
- "Nova playlist" com roteiro pronto de 10 blocos (motivação, parceiros, outras unidades, desafio, comunicados, atletas, orientações)
- Painel do bloco: nome, objetivo, fonte, tempo, rodízio e adição rápida por fonte (link do YouTube com segundo inicial, envio de fotos e vídeos, comunicado, propaganda com QR Code, biblioteca)
- Vídeos que continuam de onde pararam na volta seguinte
- QR Code no canto e crédito "@perfil" sobre imagem, vídeo e YouTube
- Migration 0007, funções `create_playlist_with_blocks`, `create_block_content` e `reorder_block_contents`; ADR-006

### Alterado
- Itens de playlist existentes viram blocos com um conteúdo, sem perda de dados
- Manifesto do player traz os conteúdos de cada bloco (mantém o campo antigo para TVs ainda não atualizadas)

## 0.1.1 — 01/12/2026 (homologação)

### Adicionado
- Configuração de build do Netlify (`netlify.toml`, fallback de SPA e cabeçalhos)
- Ambiente de homologação no ar: Supabase (São Paulo) + Netlify com deploy contínuo da `main`

### Alterado
- Promoção na TV usa o logo da academia no cabeçalho e o adapta a fundos claros; o selo de logo do canto some nesse slide para não repetir
- Login e cadastro limpam a mensagem de erro ao editar o e-mail ou a senha

## 0.1.0 — 30/11/2026 (MVP)

### Adicionado
- Esquema multi-tenant com RLS, privilégios por coluna e chaves compostas por academia
- Autenticação (cadastro, login, recuperação de senha), onboarding da academia, convites e papéis
- Televisores: pareamento por código, troca de aparelho, status em tempo real, identificar e recarregar remotamente, limite por plano
- Biblioteca de mídia com envio com progresso, miniatura e duração de vídeo
- Conteúdos: imagem, vídeo, YouTube, comunicado, promoção, frase, QR Code; período de validade; prévia idêntica à TV
- Playlists com arrastar e soltar, tempo por item, itens desligáveis, prévia com o motor da TV
- Programação por dia, horário, período, TV e prioridade, com linha do tempo do dia
- Dashboard: TVs agora, indicadores, programação de hoje, exibições da semana, mais exibidos
- Player: tela cheia 16:9 escalada (HD a 4K), transições, YouTube oficial, vídeos até o fim, cache offline de mídia e do app, heartbeat, Realtime, registro de exibições, recarga diária, Wake Lock
- Super admin: lista de academias e ajuste de planos
- Testes: 32 unitários, 35 de banco, 14 E2E do player, verificação visual do painel; CI no GitHub Actions
