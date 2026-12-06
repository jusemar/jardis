"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

// Markdown SEGURO das respostas do Jardis (react-markdown, mesma biblioteca da interface do
// OpenJarvis): HTML embutido NÃO é interpretado (vira texto), imagens não são carregadas e
// links só abrem http(s) em nova aba, sem acesso à página de origem. Tabelas, tachado e links
// automáticos vêm do remark-gfm (mesma extensão da interface do OpenJarvis); caixas de seleção de
// listas de tarefas são removidas (o modelo não cria controles na página). Durante o streaming, uma
// tabela incompleta aparece como texto até a linha separadora chegar e então vira tabela.
const COMPONENTES: Components = {
  p: ({ children }) => <p className="my-1 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-1 list-disc pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-1 list-decimal pl-5">{children}</ol>,
  li: ({ children }) => <li className="my-0.5">{children}</li>,
  strong: ({ children }) => (
    <strong className="font-semibold">{children}</strong>
  ),
  h1: ({ children }) => <p className="my-1 font-semibold">{children}</p>,
  h2: ({ children }) => <p className="my-1 font-semibold">{children}</p>,
  h3: ({ children }) => <p className="my-1 font-semibold">{children}</p>,
  code: ({ children }) => (
    <code className="bg-muted rounded px-1 font-mono text-[0.85em]">
      {children}
    </code>
  ),
  pre: ({ children }) => (
    <pre className="bg-muted my-1 overflow-x-auto rounded p-2 text-xs">
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <div className="my-2 max-w-full overflow-x-auto">
      <table className="w-full border-collapse text-left text-[0.92em]">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-muted/60">{children}</thead>,
  th: ({ children, style }) => (
    <th
      style={style}
      className="border-border border px-2 py-1 align-top font-semibold"
    >
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td style={style} className="border-border border px-2 py-1 align-top">
      {children}
    </td>
  ),
  a: ({ href, children }) =>
    href && /^https?:\/\//i.test(href) ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="underline"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
};

export function TextoMarkdown({ texto }: { texto: string }) {
  return (
    <ReactMarkdown
      skipHtml
      remarkPlugins={[remarkGfm]}
      disallowedElements={["img", "input"]}
      unwrapDisallowed
      components={COMPONENTES}
    >
      {texto}
    </ReactMarkdown>
  );
}
