// Divide o texto que chega do modelo (token a token) em segmentos naturais para a fala.
// - O PRIMEIRO segmento é curto (primeira frase ou oração), para o áudio começar logo.
// - Os seguintes são frases inteiras (curtas são agrupadas), para a fala soar contínua.
// Regra pura (sem React, sem rede): testada em testes/integracao/voz.testes.ts.

const FIM_DE_FRASE = /[.!?…](?=\s)|\n{2,}/g;
const PAUSA = /[,;:](?=\s)/g;

export type OpcoesSegmentador = {
  primeiroMinimo: number; // não fala menos que isso no 1º segmento (evita "Sim." isolado e robótico)
  primeiroPausa: number; // a partir daqui, aceita vírgula/ponto e vírgula como corte do 1º segmento
  primeiroMaximo: number; // corte forçado do 1º segmento (no último espaço)
  demaisMinimo: number; // frases curtas são agrupadas até este tamanho
  demaisMaximo: number; // corte forçado (vírgula ou espaço) para não atrasar a fala
};

// Medido na Etapa 10: o modelo gera a resposta inteira em ~1 s; o que atrasa a 1ª fala é a
// síntese do 1º segmento (Kokoro na CPU ≈ 0,56 s por segundo de áudio). Por isso o 1º é curto.
const PADRAO: OpcoesSegmentador = {
  primeiroMinimo: 12,
  primeiroPausa: 20,
  primeiroMaximo: 70,
  demaisMinimo: 50,
  demaisMaximo: 160,
};

function ultimoIndice(
  texto: string,
  regex: RegExp,
  minimo: number,
  maximo: number,
) {
  let achado = -1;
  regex.lastIndex = 0;
  for (let m = regex.exec(texto); m; m = regex.exec(texto)) {
    const fim = m.index + m[0].length;
    if (fim > maximo) break;
    if (fim >= minimo) achado = fim;
  }
  return achado;
}

export class SegmentadorFala {
  private buffer = "";
  private emitidos = 0;
  constructor(private opcoes: OpcoesSegmentador = PADRAO) {}

  /** Acrescenta texto novo e devolve os segmentos que já podem ser falados. */
  adicionar(trecho: string): string[] {
    this.buffer += trecho;
    const saida: string[] = [];
    for (
      let corte = this.proximoCorte();
      corte > 0;
      corte = this.proximoCorte()
    ) {
      const segmento = this.buffer.slice(0, corte).trim();
      this.buffer = this.buffer.slice(corte);
      if (segmento) {
        saida.push(segmento);
        this.emitidos++;
      }
    }
    return saida;
  }

  /** Fim do texto: devolve o que sobrou. */
  finalizar(): string[] {
    const resto = this.buffer.trim();
    this.buffer = "";
    return resto ? [resto] : [];
  }

  private proximoCorte(): number {
    const o = this.opcoes;
    const t = this.buffer;
    const primeiro = this.emitidos === 0;
    const minimo = primeiro ? o.primeiroMinimo : o.demaisMinimo;
    const maximo = primeiro ? o.primeiroMaximo : o.demaisMaximo;

    // 1) Fim de frase (o mais tardio dentro do limite, para agrupar frases curtas).
    const frase = primeiro
      ? this.primeiroIndice(t, FIM_DE_FRASE, minimo, maximo)
      : ultimoIndice(t, FIM_DE_FRASE, minimo, maximo);
    if (frase > 0) return frase;
    // 2) Só no 1º segmento: uma pausa (vírgula) já basta depois de N caracteres.
    if (primeiro) {
      const pausa = this.primeiroIndice(t, PAUSA, o.primeiroPausa, maximo);
      if (pausa > 0) return pausa;
    }
    // 3) Passou do máximo: corta na última vírgula ou espaço antes dele.
    if (t.length > maximo) {
      const virgula = ultimoIndice(t, PAUSA, minimo, maximo);
      if (virgula > 0) return virgula;
      const espaco = t.lastIndexOf(" ", maximo);
      return espaco > minimo ? espaco : maximo;
    }
    return -1;
  }

  private primeiroIndice(
    texto: string,
    regex: RegExp,
    minimo: number,
    maximo: number,
  ) {
    regex.lastIndex = 0;
    for (let m = regex.exec(texto); m; m = regex.exec(texto)) {
      const fim = m.index + m[0].length;
      if (fim > maximo) return -1;
      if (fim >= minimo) return fim;
    }
    return -1;
  }
}
