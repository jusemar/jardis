// Texto integral de uma resposta para a área de transferência: parágrafos, listas, quebras de linha e
// valores preservados; só as marcas de formatação Markdown saem (negrito, itálico, código, links).
// Nunca inclui tempo, botões nem a linha "Conhecimento ·" (não fazem parte do conteúdo).
export function textoParaCopiar(markdown: string): string {
  return markdown
    .replace(/\r\n/g, "\n")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)\*(?!\w)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
