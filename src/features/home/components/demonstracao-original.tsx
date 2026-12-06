// Home pública do protótipo (antes em main.tsx), agora como Server Component.
// As partes interativas são Client Components isolados (ilhas).
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  MousePointer2,
  Play,
  Radio,
  ShieldCheck,
  Workflow,
} from "lucide-react";

import { MARCA as brand } from "@/constants/marca";

import { AmbienteVirtual } from "./ambiente-virtual-carregador";
import { CabecalhoPublico } from "./cabecalho-publico";
import { CommandDemo, PurchaseDemo } from "./demonstracoes";
import { Logo } from "./logo";
import Core from "./nucleo-orquestracao";

export function DemonstracaoOriginal() {
  return (
    <>
      <a className="skip" href="#conteudo">
        Pular para conteúdo
      </a>
      <CabecalhoPublico />
      <main id="conteudo">
        <section className="hero">
          <div className="shell hero-grid">
            <div className="hero-copy">
              <p className="eyebrow">
                <i /> INTELIGÊNCIA EMPRESARIAL
              </p>
              <h1>
                Sua empresa
                <br />
                trabalhando.
                <br />
                <em>
                  Mesmo quando
                  <br />
                  você não está.
                </em>
              </h1>
              <p className="intro">
                O {brand} coordena agentes de IA para pesquisar, negociar e
                executar tarefas da sua empresa. Você define o rumo.
              </p>
              <div className="buttons">
                <a href="#demonstracao" className="primary">
                  Conheça o {brand} <ArrowUpRight size={17} />
                </a>
                <a href="#como-funciona" className="secondary">
                  <Play size={13} /> Como funciona
                </a>
              </div>
            </div>
            <div className="visual">
              <div className="visual-label">
                <span>
                  <Activity size={15} /> NÚCLEO DE ORQUESTRAÇÃO
                </span>
                <span className="live">SIMULAÇÃO</span>
              </div>
              <Core />
              <div className="figure-cap">
                <MousePointer2 size={13} /> Selecione um agente para explorar
              </div>
            </div>
          </div>
        </section>
        <div className="signal">
          <div className="shell signal-in">
            {[
              [Workflow, "Agentes especializados"],
              [Radio, "Operação contínua"],
              [ShieldCheck, "Controle humano"],
            ].map(([Icon, label]) => {
              const I = Icon as typeof Workflow;
              return (
                <div key={String(label)}>
                  <I size={20} />
                  {String(label)}
                </div>
              );
            })}
          </div>
        </div>
        <section id="como-funciona" className="shell how">
          <p className="eyebrow">
            <i /> COMO FUNCIONA
          </p>
          <h2>Do comando à execução.</h2>
          <div className="steps">
            {[
              [
                "Defina o objetivo",
                "Peça uma cotação, acompanhe um pedido ou organize as prioridades do dia.",
              ],
              [
                "Acompanhe os agentes",
                "O núcleo distribui o trabalho entre departamentos e reúne os resultados em uma conversa.",
              ],
              [
                "Decida com contexto",
                "Compare propostas e autorize a próxima etapa antes de assumir um compromisso.",
              ],
            ].map(([h, p], i) => (
              <article key={h}>
                <small>0{i + 1}</small>
                <h3>{h}</h3>
                <p>{p}</p>
              </article>
            ))}
          </div>
        </section>
        <CommandDemo />
        <AmbienteVirtual />
        <PurchaseDemo />
        <section className="shell closing">
          <h2>Você define o próximo passo.</h2>
          <a className="primary" href="#demonstracao">
            Explorar demonstração <ArrowRight size={16} />
          </a>
        </section>
      </main>
      <footer>
        <div className="shell">
          <Logo />
          <a href="#inicio">Voltar ao início ↑</a>
        </div>
      </footer>
    </>
  );
}
