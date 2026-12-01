# Roteiro

## Etapa 1 — MVP (implementada)

Login, cadastro de academias, equipe com papéis e convites, TVs com pareamento por código, dashboard, biblioteca de mídia, conteúdos (imagem, vídeo, YouTube, comunicado, promoção, frase, QR Code), tempo de exibição, período de validade, playlists com arrastar e soltar, programação por dia/horário/TV com prioridade, player em tela cheia com cache offline e atualização remota, comandos remotos, registro de exibições, super admin.

## Etapa 2 — Piloto e conteúdo

- Homologação com uma academia real (docs/DEPLOYMENT.md §4)
- Instagram pela API oficial da Meta (Instagram API com login do Instagram, conta profissional): seleção de posts, galeria como tipo de conteúdo, renovação de token e de URLs de mídia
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
