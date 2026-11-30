"use client";

// Cabeçalho e diálogo de visitante do protótipo (antes em main.tsx).
// É Client Component porque controla o menu móvel e o <dialog>.
import { ArrowRight, ArrowUpRight, Menu, X } from "lucide-react";
import { useRef, useState } from "react";

import { MARCA as brand } from "@/constants/marca";

import { Logo } from "./logo";

const links = [
  ["Como funciona", "#como-funciona"],
  ["Agentes", "#ambiente"],
  ["Soluções", "#compras"],
  ["Demonstração", "#demonstracao"],
];

export function CabecalhoPublico() {
  const [menu, setMenu] = useState(false),
    dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <header id="inicio">
        <div className="shell head">
          <Logo />
          <nav aria-label="Principal" className={menu ? "open" : ""}>
            {links.map(([t, h]) => (
              <a key={t} href={h} onClick={() => setMenu(false)}>
                {t}
              </a>
            ))}
          </nav>
          <div className="head-actions">
            <button
              className="login"
              onClick={() => dialog.current?.showModal()}
            >
              Entrar
            </button>
            <a className="outline" href="#demonstracao">
              Experimentar <ArrowUpRight size={15} />
            </a>
            <button
              className="hamb"
              aria-label="Menu de navegação"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              {menu ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      <dialog
        ref={dialog}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <button
          className="dismiss"
          aria-label="Fechar"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <h2>Acesso de visitante</h2>
        <p>
          Explore a central do {brand} com dados fictícios. Esta demonstração
          está aberta para avaliação.
        </p>
        <a
          className="primary"
          href="#demonstracao"
          onClick={() => dialog.current?.close()}
        >
          Entrar na demonstração <ArrowRight size={16} />
        </a>
      </dialog>
    </>
  );
}
