# ADR-006: Roteiro em blocos, com o rodízio decidido na TV

**Status:** aceita (01/12/2026)

**Contexto:** as academias pensam a programação como uma grade fixa ("01 vídeo motivacional, 02 propaganda de parceiro, 03 vídeos de outras unidades…"), com o conteúdo de cada linha variando ao longo do dia. Montar isso como uma lista plana obriga a repetir a grade inteira para cada variação.

**Decisão:**
- `playlist_items` passa a ser o **bloco**; os conteúdos de cada bloco ficam em `playlist_item_contents`. Uma playlist comum é um roteiro com um conteúdo por bloco (migração sem perda de dados).
- A cada volta, a TV mostra um conteúdo por bloco: o seguinte ao último exibido ou um sorteado sem repetir o anterior. O ponteiro é guardado **no aparelho**, pelo id do conteúdo (não pela posição), junto com o ponto em que cada vídeo parou.
- A fonte do bloco (`youtube`, `instagram`, `announcement`, `ad`, `media`, `mixed`) só orienta o painel (adição rápida, textos); não restringe tipos.
- O manifesto continua trazendo `content` (o primeiro do bloco) além de `contents`, para TVs ainda na versão anterior.

**Motivo:** mesmo princípio do ADR-005: funciona sem internet e sem agendador no servidor. Guardar pelo id mantém a vez certa quando alguém inclui, remove ou reordena conteúdos.

**Consequências:** TVs diferentes podem estar em pontos diferentes do rodízio (aceitável para sinalização). Trocar de aparelho recomeça o rodízio. Relatórios continuam por conteúdo exibido (`play_logs`).
