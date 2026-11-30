"use client";

// Barra lateral do painel. Estrutura inspirada na Sidebar da interface original
// do OpenJarvis: largura de 260px, fundo translúcido, navegação no rodapé do
// cabeçalho e recolhimento no celular.
import { PanelLeft, PanelLeftClose } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { MARCA } from "@/constants/marca";
import { BotaoSair } from "@/features/autenticacao/components/botao-sair";
import { cn } from "@/lib/utils";

import { MODULOS_ADMIN } from "../constants/navegacao";

const ROTULO_PAPEL = {
  proprietario: "Proprietário",
  usuario_autorizado: "Usuário autorizado",
} as const;

export function BarraLateral({
  usuario,
  totalContextos,
}: {
  usuario: { nome: string; papel: keyof typeof ROTULO_PAPEL };
  totalContextos: number;
}) {
  const caminho = usePathname();
  const [aberta, setAberta] = useState(false);

  return (
    <>
      {/* Botão de abrir no celular (a barra fica oculta por padrão). */}
      <Button
        variant="ghost"
        size="icon"
        className="bg-muted fixed top-3 left-3 z-30 md:hidden"
        aria-label="Abrir menu do painel"
        aria-expanded={aberta}
        onClick={() => setAberta(true)}
      >
        <PanelLeft />
      </Button>

      {aberta && (
        <div
          className="fixed inset-0 z-20 bg-black/40 md:hidden"
          aria-hidden="true"
          onClick={() => setAberta(false)}
        />
      )}

      <aside
        className={cn(
          "bg-sidebar fixed z-30 flex h-dvh w-[260px] shrink-0 flex-col border-r backdrop-blur-xl transition-transform md:sticky md:top-0 md:translate-x-0",
          aberta ? "translate-x-0" : "-translate-x-full",
        )}
        aria-label="Navegação do painel administrativo"
      >
        <div className="flex items-center justify-between px-4 pt-4 pb-3">
          <div>
            <p className="text-sm font-semibold tracking-[0.12em]">
              {MARCA.toUpperCase()}
            </p>
            <p className="text-muted-foreground text-xs">
              Painel administrativo
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-label="Fechar menu do painel"
            onClick={() => setAberta(false)}
          >
            <PanelLeftClose />
          </Button>
        </div>

        <nav className="flex flex-1 flex-col gap-0.5 border-t px-2 pt-2">
          {MODULOS_ADMIN.map(({ slug, rotulo, icone: Icone }) => {
            const href = slug ? `/admin/${slug}` : "/admin";
            const ativo = caminho === href;
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setAberta(false)}
                aria-current={ativo ? "page" : undefined}
                className={cn(
                  "text-muted-foreground hover:bg-accent hover:text-foreground flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                  ativo &&
                    "bg-primary/10 text-primary hover:bg-primary/10 hover:text-primary",
                )}
              >
                <Icone className="size-4" />
                {rotulo}
              </Link>
            );
          })}
        </nav>

        <div className="text-muted-foreground space-y-2 border-t px-4 py-3 text-xs">
          <p>
            <span className="text-foreground block truncate text-sm">
              {usuario.nome}
            </span>
            {ROTULO_PAPEL[usuario.papel]} · {totalContextos} contexto(s)
          </p>
          <BotaoSair />
        </div>
      </aside>
    </>
  );
}
