import { PageHeader } from "@/components/PageHeader";

const PAGES = {
  instagram: {
    title: "Instagram",
    phase: "Fase 2",
    description: "Mostrar posts da academia nas TVs sem baixar e reenviar arquivos.",
    items: [
      "Conectar a conta profissional pela API oficial da Meta (sem scraping).",
      "Escolher quais publicações podem ir para as TVs.",
      "Galeria de posts selecionados como um tipo de conteúdo, com atualização automática.",
      "Enquanto isso: salve a imagem do post e envie na Biblioteca de mídia.",
    ],
  },
  publicidade: {
    title: "Publicidade",
    phase: "Fase 3",
    description: "Vender espaço nas TVs para parceiros e provar a entrega.",
    items: [
      "Cadastro de patrocinadores e campanhas com período e frequência.",
      "Inserção automática dos anúncios entre os conteúdos das playlists.",
      "QR Codes rastreáveis com contagem de leituras por campanha.",
      "Relatório de exibições por patrocinador para enviar ao parceiro.",
    ],
  },
  relatorios: {
    title: "Relatórios",
    phase: "Fase 3",
    description: "Tempo de tela e exibições por TV, conteúdo e período, com exportação.",
    items: [
      "Os dados já estão sendo coletados: cada TV registra o que exibiu e por quanto tempo.",
      "Resumo dos últimos 7 dias disponível na Visão geral.",
      "Filtros por TV, playlist e período, com exportação em planilha.",
    ],
  },
} as const;

export function ComingSoonPage({ page }: { page: keyof typeof PAGES }) {
  const p = PAGES[page];
  return (
    <>
      <PageHeader title={p.title} description={p.description} />
      <div className="max-w-2xl rounded-xl border border-border bg-surface p-5 sm:p-6">
        <p className="text-[13px] font-medium text-accent">{p.phase} do roteiro</p>
        <ul className="mt-3 grid gap-2.5 text-[14px]">
          {p.items.map((item) => (
            <li key={item} className="flex gap-3">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-subtle-foreground" aria-hidden />
              <span className="text-muted-foreground">{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
