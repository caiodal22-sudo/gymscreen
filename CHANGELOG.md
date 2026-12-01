# Changelog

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
