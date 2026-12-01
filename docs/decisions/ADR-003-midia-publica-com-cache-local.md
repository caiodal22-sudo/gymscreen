# ADR-003: Bucket de mídia público + cache local na TV

**Status:** aceita (30/11/2026)

**Decisão:** bucket `media` com leitura pública, caminhos `<gym_id>/<uuid>.<ext>`; escrita restrita por política. A TV baixa cada arquivo uma vez e serve do Cache Storage.

**Motivo:** URLs assinadas expiram e mudam, o que quebra o cache offline e obriga a TV a renovar links. O material é exibido em TVs públicas.

**Consequências:** quem tiver o link abre o arquivo (documentado em SECURITY.md). Se a privacidade da mídia virar requisito, migrar para bucket privado com URLs assinadas de longa duração geradas no manifesto e cache indexado pelo caminho, não pela URL.
