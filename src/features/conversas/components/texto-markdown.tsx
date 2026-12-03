"use client";

import ReactMarkdown, { type Components } from "react-markdown";

// Markdown SEGURO das respostas do Jardis (react-markdown, mesma biblioteca da interface do
// OpenJarvis): HTML embutido NÃO é interpretado (vira texto), imagens não são carregadas e
// links só abrem http(s) em nova aba, sem acesso à página de origem.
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
      disallowedElements={["img"]}
      unwrapDisallowed
      components={COMPONENTES}
    >
      {texto}
    </ReactMarkdown>
  );
}
