import {
  BarChart3,
  Bot,
  Database,
  ListChecks,
  type LucideIcon,
  MessageSquare,
  ScrollText,
  Settings,
} from "lucide-react";

// Módulos do painel administrativo. A estrutura segue a navegação da
// interface original do OpenJarvis (referência aprovada pelo proprietário).
// Etapa 11: só Conversas era operacional. Etapa 12.1: Agentes e Tarefas também; os demais estão "planejados".
export type ModuloAdmin = {
  /** Segmento da URL em /admin/<slug>. Vazio = visão geral (/admin). */
  slug: string;
  rotulo: string;
  descricao: string;
  /** Tela equivalente na interface do OpenJarvis. */
  equivalenteOpenJarvis: string;
  icone: LucideIcon;
  /** true = módulo funcional (Etapa 10: Conversas). */
  operacional?: boolean;
};

export const MODULOS_ADMIN: readonly ModuloAdmin[] = [
  {
    slug: "",
    rotulo: "Visão geral",
    descricao: "Resumo do estado da plataforma, das empresas e das tarefas.",
    equivalenteOpenJarvis: "Dashboard",
    icone: BarChart3,
  },
  {
    slug: "conversas",
    rotulo: "Conversas",
    descricao: "Histórico e acompanhamento das conversas com o Jardis.",
    equivalenteOpenJarvis: "Chat",
    icone: MessageSquare,
    operacional: true,
  },
  {
    slug: "agentes",
    rotulo: "Agentes",
    descricao: "Agentes especializados, permissões e execução por empresa.",
    equivalenteOpenJarvis: "Agents",
    icone: Bot,
    operacional: true,
  },
  {
    slug: "tarefas",
    rotulo: "Tarefas",
    descricao:
      "Atividades dos agentes: andamento real, resultados, fontes e histórico.",
    equivalenteOpenJarvis: "Agents (tasks)",
    icone: ListChecks,
    operacional: true,
  },
  {
    slug: "fontes-de-dados",
    rotulo: "Fontes de dados",
    descricao: "Conectores, bases de conhecimento e memória por empresa.",
    equivalenteOpenJarvis: "Data Sources",
    icone: Database,
  },
  {
    slug: "registros",
    rotulo: "Registros",
    descricao: "Auditoria, traces e registros de atividades.",
    equivalenteOpenJarvis: "Logs",
    icone: ScrollText,
  },
  {
    slug: "configuracoes",
    rotulo: "Configurações",
    descricao: "Provedores de IA e de pesquisa, consumo, limites e voz.",
    equivalenteOpenJarvis: "Settings",
    icone: Settings,
    operacional: true,
  },
] as const;

export function buscarModuloAdmin(slug: string) {
  return MODULOS_ADMIN.find((modulo) => modulo.slug === slug);
}
