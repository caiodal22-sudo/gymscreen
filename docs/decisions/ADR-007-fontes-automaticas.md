# ADR-007: Fontes automáticas sincronizadas no servidor

**Status:** aceita (02/12/2026)

**Contexto:** a academia quer que vídeos do YouTube e publicações do Instagram entrem na TV sem ninguém atualizar à mão, inclusive os atletas citados nos posts.

**Decisão:**
- A sincronização roda numa edge function agendada (pg_cron), não na TV: um só lugar fala com YouTube e Meta, guarda o token e copia a mídia. Cada item vira um conteúdo comum, então a TV, o cache offline, o rodízio e os relatórios funcionam sem mudança.
- YouTube pelo feed público de canal ou playlist (sem chave, sem cota). A YouTube Data API fica como alternativa se o feed falhar com frequência a partir da nuvem.
- Instagram pela **API com Login do Facebook**, porque, pela documentação atual, `caption` e `media_product_type` só vêm por esse caminho; sem a legenda não há como achar os atletas. A mídia é copiada para o Storage (as URLs da Meta expiram).
- Atletas = @ citados na legenda dos posts da própria academia. A Meta não devolve quem foi marcado na foto.
- O motor de sincronização é TypeScript puro com interfaces de banco e arquivos, testado contra o Postgres local; a edge function só liga essas interfaces ao Supabase.

**Consequências:** precisa de um app da Meta (e da análise do app para atender academias de fora). A academia precisa de conta profissional ligada a uma Página. O feed público do YouTube pode falhar a partir de servidores de nuvem; a falha fica registrada na fonte e não apaga o que já está na TV.
