# Conectar o Instagram da academia

O GymScreen lê o Instagram pela API oficial da Meta, pelo caminho **Instagram API com Login do Facebook**. É o caminho que entrega a legenda dos posts (onde aparecem os @ dos atletas), o tipo do post (reel, feed) e os stories. Ele só **lê** as publicações: não publica, não comenta e não responde nada.

São três etapas: preparar a conta da academia (no celular), criar o app da Meta (uma vez, para o GymScreen inteiro) e conectar (no painel).

## 1. Conta da academia (no celular, 5 minutos)

1. No app do Instagram, abra o perfil da academia → ☰ → **Configurações e privacidade** → **Tipo de conta e ferramentas**. Se aparecer "Mudar para conta profissional", a conta ainda é pessoal: mude para **Empresa** (ou Criador de conteúdo).
2. Ainda no perfil: **Editar perfil** → **Página** (ou "Conectar ou criar") → escolha a Página do Facebook da academia ou crie uma.
3. Quem for conectar no painel precisa ser **administrador dessa Página** no Facebook.

## 2. App da Meta (uma vez, quem administra o GymScreen)

1. Em <https://developers.facebook.com/apps>, **Criar app**, do tipo **Empresa**, com o caso de uso ligado a Páginas e Instagram (os nomes das opções mudam de vez em quando no painel da Meta).
2. Adicione o **Login do Facebook para Empresas** e a **API do Instagram com Login do Facebook**.
3. Em **Login do Facebook → Configurações → URIs de redirecionamento do OAuth válidos**, cole exatamente:
   `https://atzevxwrnoynsibkuqyg.supabase.co/functions/v1/instagram-auth`
   (o painel mostra esse endereço em Configurações → Contas conectadas, se for outro projeto).
4. Permissões pedidas: `instagram_basic`, `pages_show_list`, `pages_read_engagement`, `business_management`. Se o painel da Meta pedir uma "configuração" do Login para Empresas, crie uma com essas permissões e guarde o **ID da configuração**.
5. Enquanto o app estiver em modo de desenvolvimento, só funciona para quem tem papel no app: adicione a pessoa que vai conectar (e a conta do Instagram) como **testador/administrador** em Funções do app. Para atender outras academias é preciso **Análise do app** (Acesso avançado).
6. Copie o **ID do app** e a **Chave secreta do app** (Configurações → Básico).

### Guardar no servidor (Supabase → Edge Functions → Secrets)

| Nome | Valor |
| --- | --- |
| `META_APP_ID` | ID do app |
| `META_APP_SECRET` | Chave secreta do app (não envie por chat nem e-mail) |
| `APP_URL` | `https://gymscreen-m444.netlify.app` (endereço do painel, para voltar depois do login) |
| `META_LOGIN_CONFIG_ID` | Só se criou a configuração do Login para Empresas |
| `META_GRAPH_VERSION` | Opcional; padrão `v26.0` |

## 3. Conectar (no painel)

**Configurações → Contas conectadas → Conectar Instagram**, com o Facebook de quem administra a Página. Depois, em cada bloco do roteiro, **Atualização automática → Seguir o Instagram** e escolha:

- **Posts e reels**: as publicações mais recentes.
- **Stories**: os do momento; saem da TV quando vencem as 24 h.
- **Atletas citados**: posts da academia que citam alguém (@) na legenda, com a moldura de atleta. Dá para excluir perfis.

## Limites conhecidos

- A Meta não devolve quem foi **marcado na foto** (só quem foi citado na legenda). Para um atleta entrar no bloco, cite o @ dele na legenda do post.
- Reels com música protegida por direitos autorais podem vir **sem o arquivo**; esses são pulados.
- O token da Página não expira, mas deixa de valer se a senha do Facebook mudar ou a permissão for retirada. O painel mostra "Com erro" e pede para conectar de novo.
- Direito de imagem: só mostre na TV atletas e alunos que autorizaram.
