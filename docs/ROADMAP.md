# Roteiro

## Etapa 1 — MVP (implementada)

Login, cadastro de academias, equipe com papéis e convites, TVs com pareamento por código, dashboard, biblioteca de mídia, conteúdos (imagem, vídeo, YouTube, comunicado, promoção, frase, QR Code), tempo de exibição, período de validade, playlists com arrastar e soltar, programação por dia/horário/TV com prioridade, player em tela cheia com cache offline e atualização remota, comandos remotos, registro de exibições, super admin.

## Etapa 1.1 — Roteiro automático (implementada em 01/12/2026)

Playlists em blocos com rodízio (um item por volta, em ordem ou sorteado), modelo pronto de 10 blocos, adição rápida por fonte (link do YouTube com segundo inicial, envio de arquivos, comunicado, propaganda com QR Code), vídeos que continuam de onde pararam, QR Code e crédito "@perfil" na tela.

## Etapa 1.2 — Fontes automáticas (implementada em 02/12/2026)

Blocos que seguem canal ou playlist do YouTube e o Instagram da academia (posts e reels, stories, atletas citados), molduras de Instagram e de atleta, conexão do Instagram em Configurações, relógio da TV pela hora do servidor.

## Etapa 2 — Piloto e conteúdo

- Homologação com uma academia real (docs/DEPLOYMENT.md §4)
- Instagram: análise do app na Meta (Acesso avançado) para atender academias que não têm papel no app; posts de atletas que marcam a academia (`/tags`, com lista de perfis autorizados); webhooks para stories em tempo real
- Horários de aulas (grade semanal editável → slide)
- Templates com a identidade da academia (variações visuais de comunicado e promoção)
- Alerta de TV offline (e-mail/WhatsApp) e log de auditoria
- Upload resumível (TUS) para vídeos grandes e conversão automática para MP4 1080p

## Etapa 3 — Publicidade e relatórios

- Patrocinadores e campanhas com período, frequência ("a cada N itens") e TVs-alvo
- QR Codes rastreáveis (redirecionador próprio com contagem)
- Relatórios por TV, conteúdo, campanha e período com exportação; relatório para o patrocinador
- Agregação diária de `play_logs`

## Etapa 4 — Rede e comercialização

- Redes com várias unidades: conteúdo central publicado para as filiais
- Cobrança recorrente (Stripe/Asaas/Pagar.me), planos e limites automáticos
- App nativo Android TV empacotando o player (inicialização no boot, sem navegador de quiosque)
