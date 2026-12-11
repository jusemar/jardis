// Avaliação profissional do agente Pesquisa de Fornecedores com fontes SIMULADAS (dados fictícios).
// Uso: NODE_OPTIONS=--conditions=react-server npx tsx scripts/avaliacao/avaliar-pesquisador.ts [--sem-modelo] [--json saida.json]
// Com modelo: usa o Qwen 3.5 2B local (Ollama, gratuito). Nenhuma consulta real; nenhum crédito.
import { writeFileSync } from "node:fs";

const semModelo = process.argv.includes("--sem-modelo");
if (semModelo) process.env.JARDIS_AGENTES_MODELO = "desligado";
const iJson = process.argv.indexOf("--json");

async function main() {
  const { CENARIOS, executarCenario, medir } =
    await import("./pesquisador-cenarios");
  const pct = (x: number | null) =>
    x === null ? "—" : `${Math.round(x * 100)}%`;
  const relatorio: unknown[] = [];
  let falhasTotal = 0;
  const concordancia = {
    tipoIgual: 0,
    tipoDiferente: 0,
    tipoIndeterminado: 0,
    ofereceSimEmIncompativel: 0,
    propostas: 0,
  };
  console.log(
    `Modelo: ${semModelo ? "desligado (só competências determinísticas)" : (process.env.JARDIS_MODELO_MOTOR ?? "qwen3.5:2b")}\n`,
  );
  for (const c of CENARIOS) {
    const x = await executarCenario(c);
    const m = medir(c, x.resultado, x.eventos);
    falhasTotal += m.falhas.length;
    const d = x.resultado.dados;
    console.log(
      `== ${c.segmento} (${c.id}) — ${x.ms} ms${x.modelo ? ` · modelo ${x.modelo}` : ""}`,
    );
    console.log(`   pedido: ${c.pedido}`);
    console.log(`   ${x.entendimento}`);
    console.log(
      `   relevância ${pct(m.relevancia)} · descarte ${pct(m.precisaoDescarte)} · cobertura ${pct(m.cobertura)} · contatos ${pct(m.qualidadeContatos)} · rastreabilidade ${pct(m.rastreabilidade)} · ${m.consumo}`,
    );
    for (const f of d.fornecedores)
      console.log(
        `   + ${f.situacao} ${f.nome} [${f.tipo}/${f.tipoOrigem}] ${f.cidade ?? "-"} tel=${f.contatos.telefones[0]?.valor ?? "-"} zap=${f.whatsapp?.[0]?.valor ?? "-"} ${f.pendencias?.length ? `falta: ${f.pendencias.join("; ")}` : ""}`,
      );
    for (const f of d.descartados ?? [])
      console.log(`   - ${f.nome}: ${f.motivo}`);
    // Concordância do modelo com a decisão final (avaliação do 2B, não do código).
    for (const ev of x.eventos.filter((e) => e.tipo === "modelo_proposta")) {
      const p = ev.dados as { url: string; tipo: string; oferece: string };
      concordancia.propostas++;
      const final =
        d.fornecedores.find(
          (f) => f.site === p.url || f.outrasFontes?.includes(p.url),
        )?.tipo ?? (d.descartados ?? []).find((f) => f.url === p.url)?.tipo;
      if (p.tipo === "indeterminado") concordancia.tipoIndeterminado++;
      else if (final && p.tipo === final) concordancia.tipoIgual++;
      else concordancia.tipoDiferente++;
      if (
        p.oferece === "sim" &&
        (d.descartados ?? []).some((f) => f.url === p.url)
      )
        concordancia.ofereceSimEmIncompativel++;
    }
    const divergModelo = d.fornecedores.flatMap((f) =>
      f.divergencias.filter((v) => /modelo local/.test(v)),
    );
    if (divergModelo.length)
      console.log(`   modelo × evidência: ${divergModelo.join(" | ")}`);
    console.log(
      m.falhas.length
        ? `   FALHAS: ${m.falhas.join(" ")}`
        : "   sem falhas profissionais",
    );
    relatorio.push({
      cenario: c.id,
      segmento: c.segmento,
      casos: c.casos,
      ms: x.ms,
      modelo: x.modelo,
      metricas: m,
      resumo: x.resultado.resumo,
      eventos: x.eventos,
    });
  }
  console.log(`\nTOTAL de falhas profissionais: ${falhasTotal}`);
  if (concordancia.propostas)
    console.log(
      `Modelo local: ${concordancia.propostas} proposta(s); tipo igual à decisão final em ${concordancia.tipoIgual}, diferente em ${concordancia.tipoDiferente}, indeterminado em ${concordancia.tipoIndeterminado}; disse “oferece” em ${concordancia.ofereceSimEmIncompativel} página(s) que o código descartou.`,
    );
  if (iJson > 0)
    writeFileSync(process.argv[iJson + 1]!, JSON.stringify(relatorio, null, 1));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
