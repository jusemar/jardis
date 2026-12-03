// Detector de credenciais: nada que pareça senha, token ou chave entra no conhecimento
// (nem no banco, nem nas notas). Padrões alinhados ao EgressGuard (SEGURANCA.md §3).
const PADROES: RegExp[] = [
  /\b(senha|password|passwd|pwd|token|api[\s_-]?key|chave de (api|acesso)|secret|segredo|credencia(l|is)|pin)\b\s*(do|da|de|e|é|eh|:|=)/i,
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\bghp_[A-Za-z0-9]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/, // JWT
  /\b[a-z]+:\/\/[^\s:@/]+:[^\s@/]+@/i, // URL com usuário:senha
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

/** O texto contém algo que parece credencial? */
export function contemCredencial(texto: string): boolean {
  return PADROES.some((p) => p.test(texto));
}
