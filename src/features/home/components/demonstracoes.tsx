"use client";

import "../styles/demo.css";

import {
  Activity,
  ArrowRight,
  ArrowUp,
  Brain,
  Check,
  ChevronRight,
  Circle,
  ClipboardList,
  Cpu,
  LayoutDashboard,
  MessageSquare,
  Mic,
  Network,
  Plug,
  RotateCcw,
  Settings2,
  ShoppingBag,
} from "lucide-react";
import type { FormEvent } from "react";
import { useEffect, useRef, useState } from "react";

import { MARCA as brand } from "@/constants/marca";

import { agents, purchaseSteps } from "../constants/demo-data";

const tabs = [
  ["Visão geral", LayoutDashboard],
  ["Conversas", MessageSquare],
  ["Agentes", Network],
  ["Tarefas", ClipboardList],
  ["Integrações", Plug],
  ["Memória", Brain],
  ["Configurações", Settings2],
] as const;
type Tab = (typeof tabs)[number][0];
type Exchange = { question: string; answer: string; agent: string };
const otherPanels = {
  Integrações: [
    "Catálogo de fornecedores",
    "Planilha de pedidos",
    "Agenda operacional",
  ],
  Memória: [
    "Preferência de entrega · até 7 dias",
    "Moeda de comparação · BRL",
    "Aprovação de compras · pelo responsável",
  ],
  Configurações: [
    "Idioma · Português do Brasil",
    "Ambiente · Demonstração local",
    "Execução · Dados fictícios",
  ],
};
export function CommandDemo() {
  const [tab, setTab] = useState<Tab>("Visão geral");
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<Exchange[]>([]);
  const [running, setRunning] = useState("");
  const [mic, setMic] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const stream = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [history, running, tab]);
  function run(question: string) {
    if (!question.trim() || running) return;
    const words = question.toLocaleLowerCase("pt-BR");
    const index = [
      /compr|cota|materi|fornec/,
      /vend|pedido/,
      /finan|despes|gast/,
      /market|campanha/,
      /atend|solicita|client/,
      /oper|tarefa/,
    ].findIndex((pattern) => pattern.test(words));
    const agent = agents[index < 0 ? 5 : index];
    setTab("Conversas");
    setInput("");
    setMic(false);
    setRunning(agent.name);
    timer.current = setTimeout(() => {
      setHistory((items) => [
        ...items,
        {
          question: question.trim(),
          answer:
            index < 0
              ? "Registrei sua solicitação no exemplo de triagem. Nesta demonstração, você também pode experimentar um dos comandos sugeridos."
              : agent.reply,
          agent: agent.name,
        },
      ]);
      setRunning("");
    }, 850);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    run(input);
  }
  const conversation = tab === "Visão geral" || tab === "Conversas";
  return (
    <section
      className="jd-demo shell"
      id="demonstracao"
      aria-labelledby="jd-command-title"
    >
      <p className="jd-kicker">
        <Activity size={15} /> Demonstração interativa
      </p>
      <h2 id="jd-command-title">Central de comando.</h2>
      <p className="jd-intro">
        Experimente um comando e acompanhe o trabalho dos agentes em um ambiente
        simulado.
      </p>
      <div className="jd-console">
        <div className="jd-bar">
          <span>
            <Cpu size={17} /> {brand} <i>/</i> Workspace
          </span>
          <span className="jd-sim">
            <b /> Simulação
          </span>
        </div>
        <div className="jd-layout">
          <nav aria-label="Navegação da central simulada" className="jd-tabs">
            {tabs.map(([name, Icon]) => (
              <button
                key={name}
                aria-pressed={tab === name}
                onClick={() => setTab(name)}
              >
                <Icon size={15} />
                {name}
              </button>
            ))}
          </nav>
          <div className="jd-work">
            <div className="jd-caption">{tab}</div>
            {conversation ? (
              <>
                <div
                  ref={stream}
                  className="jd-stream"
                  role="log"
                  aria-label="Conversa simulada"
                  aria-live="polite"
                >
                  {(!history.length || tab === "Visão geral") && (
                    <div className="jd-greeting">
                      <div className="jd-orb" aria-hidden="true" />
                      <h3>O que vamos executar?</h3>
                      <p>Selecione uma sugestão ou escreva seu comando.</p>
                    </div>
                  )}
                  {tab === "Conversas" &&
                    history.slice(-3).map((item, i) => (
                      <div className="jd-exchange" key={i}>
                        <strong>Você</strong>
                        <p>{item.question}</p>
                        <strong>{item.agent}</strong>
                        <p>{item.answer}</p>
                      </div>
                    ))}
                  {running && (
                    <p className="jd-progress">
                      {running} está preparando o resultado…
                    </p>
                  )}
                </div>
                <div className="jd-suggestions">
                  {agents.slice(0, 3).map((a) => (
                    <button
                      disabled={!!running}
                      key={a.name}
                      onClick={() => run(a.command)}
                    >
                      {a.command}
                      <ChevronRight size={12} />
                    </button>
                  ))}
                </div>
                <form onSubmit={submit} className="jd-input">
                  <input
                    aria-label="Comando simulado"
                    placeholder="Escreva um comando…"
                    value={input}
                    maxLength={350}
                    onChange={(e) => setInput(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label="Simular comando por voz"
                    disabled={!!running}
                    onClick={() => {
                      setInput(agents[0].command);
                      setMic(true);
                    }}
                  >
                    <Mic size={16} />
                  </button>
                  <button
                    className="jd-submit"
                    aria-label="Executar comando"
                    disabled={!input.trim() || !!running}
                  >
                    <ArrowUp size={16} />
                  </button>
                </form>
                {mic && (
                  <small role="status">
                    Voz simulada. Envie para executar o exemplo.
                  </small>
                )}
              </>
            ) : tab === "Agentes" || tab === "Tarefas" ? (
              <div className="jd-panel-list">
                {agents.map((a) => (
                  <button
                    disabled={!!running}
                    key={a.name}
                    onClick={() => run(a.command)}
                  >
                    <span>{tab === "Agentes" ? a.name : a.command}</span>
                    <ArrowRight size={14} />
                  </button>
                ))}
              </div>
            ) : (
              <ul className="jd-readout">
                {otherPanels[tab].map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
          </div>
          <aside className="jd-watch">
            <div className="jd-caption">Atividade dos agentes</div>
            {agents.map((a) => (
              <div key={a.name}>
                <span className="jd-dot" />
                <p>
                  <strong>{a.name}</strong>
                  <small>
                    {running === a.name ? "Executando comando…" : a.task}
                  </small>
                </p>
              </div>
            ))}
          </aside>
        </div>
      </div>
    </section>
  );
}

export function PurchaseDemo() {
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    if (!auto || step >= 6) return;
    const timer = setTimeout(() => setStep((n) => n + 1), 1800);
    return () => clearTimeout(timer);
  }, [step, auto]);
  const current = purchaseSteps[step];
  function action() {
    if (step === 7) {
      setAuto(false);
      setStep(0);
    } else if (step === 6) {
      setAuto(false);
      setStep(7);
    } else setAuto((a) => !a);
  }
  return (
    <section
      className="jd-demo shell"
      id="compras"
      aria-labelledby="jd-purchase-title"
    >
      <p className="jd-kicker">
        <ShoppingBag size={15} /> Agente de compras
      </p>
      <h2 id="jd-purchase-title">Da cotação à aprovação.</h2>
      <p className="jd-intro">
        Acompanhe uma negociação fictícia. O agente compara as condições e você
        decide se a compra deve avançar.
      </p>
      <div className="jd-purchase">
        <div className="jd-bar">
          <span>
            <ClipboardList size={16} /> Cotação de materiais
          </span>
          <span className="jd-sim">
            <b /> Simulação
          </span>
        </div>
        <ol className="jd-steps">
          {purchaseSteps.map(([label], i) => (
            <li
              key={label}
              className={i <= step ? "jd-past" : ""}
              aria-current={i === step ? "step" : undefined}
            >
              {i < step ? <Check size={14} /> : <Circle size={12} />}
              <span>{label}</span>
            </li>
          ))}
        </ol>
        <div className="jd-proposal">
          <div aria-live="polite">
            <span className="jd-caption">Etapa {step + 1} de 8</span>
            <h3>{current[0]}</h3>
            <div className="jd-message" key={step}>
              <strong>{current[1]}</strong>
              <p>{current[2]}</p>
            </div>
          </div>
          <div className="jd-comparison">
            <div className="jd-caption">Propostas fictícias · 20 kits</div>
            {[
              ["Ateliê Norte", step >= 4 ? "R$ 920,00" : "R$ 980,00", "5 dias"],
              ["Papelaria Íris", "R$ 960,00", "6 dias"],
              ["Mesa Clara", "R$ 1.040,00", "4 dias"],
            ].map(([name, value, time], i) => (
              <div key={name} className={i === 0 && step >= 5 ? "jd-best" : ""}>
                <span>
                  {name}
                  <small>{step >= 3 ? time : "Aguardando"}</small>
                </span>
                <strong>{step >= 3 ? value : "—"}</strong>
              </div>
            ))}
          </div>
        </div>
        <div className="jd-controls">
          <button onClick={action}>
            {step === 7 ? (
              <RotateCcw size={15} />
            ) : step === 6 ? (
              <Check size={15} />
            ) : (
              <Activity size={15} />
            )}{" "}
            {step === 7
              ? "Reiniciar jornada"
              : step === 6
                ? "Autorizar compra simulada"
                : auto
                  ? "Pausar simulação"
                  : step === 0
                    ? "Iniciar simulação"
                    : "Continuar simulação"}
          </button>
          {step < 6 && (
            <button
              onClick={() => {
                setAuto(false);
                setStep((s) => s + 1);
              }}
            >
              Avançar etapa <ArrowRight size={15} />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
