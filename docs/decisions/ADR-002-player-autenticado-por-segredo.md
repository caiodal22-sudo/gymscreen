# ADR-002: TV autenticada por segredo do aparelho, não por usuário

**Status:** aceita (30/11/2026)

**Decisão:** a TV gera um segredo aleatório local, pede um código de 6 caracteres e é pareada pelo administrador. O banco guarda só o SHA-256. Todas as chamadas da TV vão para funções `player_*` acessíveis ao papel `anon`, que localizam a TV pelo hash.

**Alternativas descartadas:** login de usuário na TV (senha digitada com controle remoto, sessão que expira, permissões amplas demais); conta de serviço por TV no Supabase Auth (contas "falsas", conta no limite de MAU).

**Consequências:** a TV só enxerga o manifesto dela; remover a TV no painel invalida o aparelho na hora; trocar de aparelho preserva programação e histórico.
