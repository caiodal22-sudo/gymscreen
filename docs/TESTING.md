# Testes

## Como rodar

| Comando | Precisa de |
| --- | --- |
| `npm run test:unit` | nada |
| `npm run test:db` | Postgres 15+ acessível (padrão: socket `/tmp/pg`, porta 54322; ou `TEST_PG_HOST/PORT/USER/PASSWORD`) |
| `npm run test:e2e` | Postgres local, Google Chrome, Python 3 com `playwright` e `Pillow`, `ffmpeg` |

Postgres local rápido (Linux):

```bash
mkdir -p /tmp/pg && initdb -D /tmp/pg/data -A trust -U postgres
pg_ctl -D /tmp/pg/data -o "-p 54322 -k /tmp/pg" -l /tmp/pg/log start
```

Os testes de banco criam um banco descartável, aplicam `supabase/tests/supabase_stub.sql` (papéis `anon`/`authenticated`, `auth.uid()`, `storage`, `realtime.send` mínimos) e todas as migrations, e executam cada consulta com o papel e as claims de um usuário, como faz a API do Supabase. O CI (`.github/workflows/ci.yml`) roda typecheck, unitários, banco e build a cada push.

## O que está coberto

**Unitários (54)**: resolução da programação (fusos, janelas que viram a noite, prioridade, empate TV × geral, períodos), linha do tempo do dia, durações e validade de conteúdo, leitura de links do YouTube, rodízio dos blocos (ordem, sorteio sem repetir, conteúdos fora do ar, reordenação), "continuar de onde parou", duração do roteiro, leitura do manifesto (inclusive o formato antigo guardado na TV), @perfil.

**Fontes automáticas**: lógica pura (links do YouTube, feed Atom, @ citados, seleção de posts/reels/stories/atletas, plano de sincronização; 13 unitários), "state" assinado do OAuth e chave do agendamento (3), textos das molduras (5), dados preservados no formulário (2). Motor de sincronização contra o Postgres real com respostas gravadas do YouTube e do Instagram (10): só entra o que incorpora e é horizontal, limite de itens, falha não apaga, atletas com moldura e arquivo copiado, post apagado sai e o arquivo é limpo, story vence em 24 h, token revogado marca a conexão. Permissões das fontes, da conexão e da chave do agendamento no Vault (11).

**Banco (45)**, contra Postgres 16 real:
- cadastro cria perfil; onboarding cria academia, proprietário e playlist; slug único; fuso inválido rejeitado
- ninguém vira super admin nem altera o próprio plano
- convites: e-mail errado não aceita, convite não é reutilizável
- editor não convida, não muda papéis, não pareia TV, não cria regra de horário
- isolamento: outra academia não lê, não altera, não insere, não referencia por UUID, não aponta mídia para outra pasta, não muda `gym_id`
- `anon` não lê nenhuma tabela
- validação de dados por tipo de conteúdo; mídia em uso não pode ser apagada
- reordenação atômica e consistente (blocos e conteúdos de cada bloco)
- roteiro: criação com blocos numa transação, adição rápida no bloco com a duração do bloco, validação de QR Code/crédito/início, vínculo não troca de bloco, isolamento entre academias, excluir roteiro mantém os conteúdos
- manifesto com rodízio: conteúdos do bloco em ordem, sem desligados ou inativos, blocos vazios omitidos
- migration 0007 sobre dados existentes: cada item vira bloco com o mesmo conteúdo, ordem, tempo e liga/desliga; as TVs são avisadas
- pareamento completo, código idempotente, limite de TVs do plano, troca de aparelho
- segredo do aparelho só como hash
- manifesto: só conteúdo ativo e vigente, na ordem, sem dados de outra academia
- heartbeat: status saneado, não altera a versão do conteúdo
- edição de conteúdo incrementa a versão e emite exatamente um aviso Realtime
- comando remoto entregue uma vez
- exibições em lote, idempotentes, sem vínculo com conteúdo de outra academia; estatísticas do dashboard
- remover a TV desconecta o aparelho
- políticas do Storage por pasta da academia
- funções de super admin

**E2E do player (18 verificações)**, Chrome real + funções reais no Postgres via `tests/e2e/harness.mjs`:
(desde 0.3.0, 20 verificações: inclui post do Instagram e reel de atleta nas molduras) código na TV → pareamento → TV sai da tela de código sozinha → toca promoção, imagem, frase, vídeo até o fim, QR Code e comunicado → heartbeat grava status → comando "identificar" aparece → edição chega à TV e o texto novo aparece → exibições gravadas → YouTube indisponível é pulado → **bloco com rodízio mostra um item diferente por volta, em ordem** → **vídeo em trechos continua de onde parou na volta seguinte** → QR Code e @perfil sobre o vídeo → vez do rodízio guardada no aparelho → mídias em cache → indicador discreto sem internet → **recarregada sem internet, a TV abre do cache e continua tocando** → sem erros de JavaScript.

**Painel (verificação visual)**: todas as páginas e diálogos principais renderizados no Chrome em desktop (1440 px) e celular (390 px), com respostas da API **simuladas**. Confere layout, navegação, diálogos e erros de console. Não testa a integração com o Supabase real.

## Resultados (01/12/2026, roteiro em blocos)

| Suíte | Resultado |
| --- | --- |
| Typecheck (`tsc -b`) | sem erros |
| Unitários | 57/57 (inclui o relógio da TV, 02/12) |
| Banco | 45/45 |
| E2E do player | 18/18 |
| Painel visual | 27 telas sem erro de JavaScript (miniaturas do YouTube não carregam no ambiente de teste, sem acesso a i.ytimg.com); títulos cortados no celular encontrados e corrigidos |
| Build de produção | ok |

## O que ainda não foi testado

- Contra um projeto Supabase real: Auth (cadastro, confirmação, recuperação de senha), PostgREST (seleções com relacionamentos e contagens usadas pelo painel), upload no Storage e Realtime. O harness substitui só as funções do player.
- YouTube tocando de fato (o ambiente de teste não acessa youtube.com; foi testado apenas que a falha é pulada).
- Aparelhos físicos: Android TV, TV Box, mini PC, TVs 4K, reprodução com som.
- Funcionamento contínuo por dias (vazamento de memória, recarga das 4h).

Esses itens formam o roteiro de homologação do piloto (docs/DEPLOYMENT.md, seção 4).
