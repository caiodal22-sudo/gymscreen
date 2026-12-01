# ADR-001: Supabase sem backend próprio no MVP

**Status:** aceita (30/11/2026)

**Contexto:** produto SaaS multi-tenant com equipe enxuta; precisa de login, banco relacional, arquivos e tempo real.

**Decisão:** usar Supabase (Postgres + Auth + Storage + Realtime) e colocar as regras de negócio sensíveis no banco: RLS, privilégios por coluna e funções `security definer` com validação explícita de papel.

**Consequências:** nada para operar além do Supabase e do host estático; regras valem para qualquer cliente. Em troca, regras em SQL exigem testes de banco (feitos, rodando no CI) e a lógica fica acoplada ao Postgres. Integrações externas (Instagram, cobrança) entram como Edge Functions ou n8n quando chegarem.
