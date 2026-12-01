# ADR-005: Programação resolvida na TV

**Status:** aceita (30/11/2026)

**Decisão:** o manifesto entrega todas as regras de horário que podem valer para a TV; a TV decide localmente, a cada 15 s, qual playlist toca. O painel usa o mesmo código (`src/domain/schedule.ts`) para desenhar a linha do tempo.

**Motivo:** a TV segue a programação sem internet; o servidor não precisa de agendador.

**Consequências:** o relógio do aparelho precisa estar certo (Android sincroniza por rede). A regra de desempate está documentada e testada.
