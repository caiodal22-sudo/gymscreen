# ADR-004: Player como aplicação web em navegador de quiosque

**Status:** aceita (30/11/2026)

**Decisão:** o player é a rota `/player` do mesmo app, carregada em pacote separado, rodando em Chrome/Chromium ou navegador de quiosque (Fully Kiosk) em Android TV, TV Box e mini PC.

**Motivo:** um código para todos os aparelhos, atualização instantânea sem loja, mesma renderização na prévia do painel.

**Consequências:** depende do navegador para autoplay com som, inicialização no boot e manter a tela ligada (documentado em DEPLOYMENT.md). Se o piloto mostrar instabilidade em algum aparelho, o próximo passo é um app Android TV com WebView que carrega este mesmo player.
