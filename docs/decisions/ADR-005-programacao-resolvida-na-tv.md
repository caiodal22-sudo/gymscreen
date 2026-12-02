# ADR-005: Programação resolvida na TV

**Status:** aceita (30/11/2026)

**Decisão:** o manifesto entrega todas as regras de horário que podem valer para a TV; a TV decide localmente, a cada 15 s, qual playlist toca. O painel usa o mesmo código (`src/domain/schedule.ts`) para desenhar a linha do tempo.

**Motivo:** a TV segue a programação sem internet; o servidor não precisa de agendador.

**Consequências:** a TV precisa saber a hora certa. Desde 02/12/2026 ela usa a hora do servidor (diferença medida a cada heartbeat e guardada no aparelho), porque um TV Box testado estava com o relógio 10 minutos adiantado. A regra de desempate está documentada e testada.
