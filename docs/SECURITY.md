# Segurança e privacidade

## Ameaças consideradas e controles

| Ameaça | Controle | Verificado em teste |
| --- | --- | --- |
| Usuário de uma academia ler ou alterar dados de outra | RLS em todas as tabelas; privilégios zerados e liberados por tabela/coluna | sim |
| Referenciar conteúdo/mídia de outra academia por UUID | Chaves estrangeiras compostas `(id, gym_id)`; `storage_path` precisa estar na pasta da academia | sim |
| Mover um registro para outra academia | `gym_id` imutável por trigger | sim |
| Escalar privilégio (virar super admin, mudar plano/limite) | Sem privilégio de UPDATE nessas colunas; funções de super admin conferem o perfil | sim |
| Editor executar ação de administrador | Papel mínimo por política e por função | sim |
| Remover o último proprietário | Regra nas funções de equipe | sim |
| Convite usado por outra pessoa | Token de 192 bits, validade de 7 dias, e-mail do convite precisa ser o do login | sim |
| TV falsa ler a programação | Funções do player exigem o segredo do aparelho (≥32 caracteres); banco guarda só SHA-256 | sim |
| Vazamento do segredo pelo banco | Tabela no esquema `private`, sem acesso pela API | sim |
| Abuso do pedido de código | Limite por IP (20/10 min) e global; limpeza de pedidos vencidos | parcial (limite por IP depende do cabeçalho do proxy do Supabase) |
| Injeção via status do heartbeat | Campos e tamanhos fixos, tipos validados | sim |
| Links maliciosos em QR Code | Apenas `http`/`https`, até 2.048 caracteres | sim |
| XSS | React escapa todo texto; nenhum `dangerouslySetInnerHTML` | revisão de código |
| Chave administrativa no front-end | Só a chave `anon`; `service_role` não é usada | revisão de código |

## Decisão consciente: mídia pública

O bucket `media` é público para leitura: as TVs baixam e guardam os arquivos sem URLs assinadas (que expiram e quebrariam o modo offline). Os caminhos contêm UUIDs aleatórios, então não são listáveis nem adivinháveis, mas **quem tiver o link consegue abrir o arquivo**. Isso é adequado para material exibido em TVs públicas da academia; não envie para a biblioteca documentos internos ou dados pessoais. Se surgir essa necessidade, a alternativa é um bucket privado com URLs assinadas de longa duração renovadas pelo manifesto (ADR-003).

## LGPD

- Dados pessoais tratados: nome e e-mail da equipe da academia (controladora: a academia; GymScreen como operador). Nenhum dado de aluno é coletado no MVP.
- `play_logs` não contém dados pessoais.
- Exclusão de conta: apagar o usuário em Authentication remove perfil e vínculos em cascata; conteúdos permanecem com `created_by` nulo.
- Pendências para venda: termos de uso e política de privacidade, contrato de operador (DPA) com as academias, e registro de operações de tratamento.

## Pendências de segurança (antes de escalar)

- Captcha (hCaptcha/Turnstile) no cadastro e na recuperação de senha, já suportado pelo Supabase Auth.
- Log de auditoria (quem alterou o quê) — Etapa 2.
- Cabeçalho Content-Security-Policy no host (liberando `*.supabase.co`, `youtube.com`, `youtube-nocookie.com`, `ytimg.com`).
- Rotação do segredo do aparelho (hoje: "Trocar aparelho" gera credencial nova).
