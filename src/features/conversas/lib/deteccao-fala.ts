// Detecção de fala por ENERGIA (pura: recebe o nível de cada quadro; sem navegador, testável com áudio simulado).
//
// Correção de 2026-12-12. Antes, o limiar era medido UMA vez, nos primeiros 300 ms após o clique, e valia até
// o fim. Quem já chegava falando calibrava o limiar pela própria voz: sílabas e palavras mais baixas passavam a
// contar como silêncio, e os 2 s do modo "Pausado" corriam com a pessoa ainda falando. Agora o piso de ruído é
// acompanhado o tempo todo (quase o menor nível de uma janela móvel) e há dois limiares: um para COMEÇAR e outro,
// menor, para CONTINUAR a fala.

export const QUADRO_MS = 50;
const JANELA_MS = 3000;
const FALA_MINIMA_MS = 350; // abaixo disso é estalo, tosse ou ruído
const INICIO_MS = 150;
const RETOMADA_MS = 100; // um estalo isolado numa pausa não é retomada da fala
const PISO_INICIAL = 0.003;

const entre = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

export type EventoDeteccao =
  /** Começou a falar (ou retomou depois de uma pausa já avisada). */
  | "fala"
  /** Silêncio do modo escolhido completado depois de fala válida. */
  | "pausa"
  /** Só houve um ruído curto: volta a aguardar. */
  | "ruido"
  | null;

export class DetectorDeFala {
  private janela: number[] = [];
  private acimaMs = 0;
  private falando = false;
  private avisouPausa = false;
  falaMs = 0;
  silencioMs = 0;
  limiar = 0.01;

  constructor(private silencioFinalMs: number) {}

  get captando() {
    return this.falando;
  }
  get temFala() {
    return this.falaMs >= FALA_MINIMA_MS;
  }

  quadro(rms: number, duracaoMs = QUADRO_MS): EventoDeteccao {
    // Aba lenta ou thread ocupada: um quadro atrasado não pode valer por segundos de silêncio.
    const ms = Math.min(duracaoMs, QUADRO_MS * 2);
    this.janela.push(rms);
    if (this.janela.length > JANELA_MS / QUADRO_MS) this.janela.shift();
    const ordenada = [...this.janela].sort((a, b) => a - b);
    // Piso = quase o menor nível da janela: na fala ele cai nos vãos entre as sílabas; num ruído constante,
    // fica no próprio ruído. Com pouca janela não dá para separar os dois: vale o piso de um ambiente comum.
    const poucos = this.janela.length < 10;
    const piso = poucos
      ? Math.min(PISO_INICIAL, ordenada[0]!)
      : ordenada[Math.floor(ordenada.length * 0.03)]!;
    this.limiar = this.falando
      ? entre(piso * 2, 0.004, this.janela.length < 30 ? 0.012 : 0.04)
      : // 0,006: voz baixa ou longe do microfone também começa (o reconhecimento descarta ruído sem fala).
        entre(piso * 3, 0.006, 0.06);

    if (rms > this.limiar) {
      this.acimaMs += ms;
      if (!this.falando) {
        if (this.acimaMs < INICIO_MS) return null;
        this.falando = true;
        this.falaMs = this.acimaMs;
        this.silencioMs = 0;
        return "fala";
      }
      this.falaMs += ms;
      if (this.acimaMs < RETOMADA_MS) {
        this.silencioMs += ms;
        return null;
      }
      this.silencioMs = 0;
      if (!this.avisouPausa) return null;
      this.avisouPausa = false;
      return "fala";
    }
    this.acimaMs = 0;
    if (!this.falando) return null;
    this.silencioMs += ms;
    if (this.avisouPausa || this.silencioMs < this.silencioFinalMs) return null;
    if (this.temFala) {
      this.avisouPausa = true;
      return "pausa";
    }
    this.falando = false;
    this.falaMs = 0;
    this.silencioMs = 0;
    return "ruido";
  }
}

/**
 * A transcrição parou no meio da frase ("Eu quero os distribuidores de...")? Vale a forma, não o assunto:
 * reticências, vírgula ou dois-pontos no fim, ou uma palavra que exige continuação (preposição, artigo,
 * conjunção).
 */
export function fraseIncompleta(texto: string): boolean {
  const t = texto.trim();
  if (!t) return false;
  if (/(\.{2,}|…|[,;:–—-])$/.test(t)) return true;
  if (/[?!]$/.test(t)) return false;
  const ultima = /([\p{L}]+)[.\s]*$/u.exec(t.toLowerCase())?.[1] ?? "";
  return /^(de|do|da|dos|das|em|no|na|nos|nas|num|numa|para|pra|pro|por|pelo|pela|pelos|pelas|com|sem|sobre|entre|até|e|ou|mas|que|porque|se|o|a|os|as|ao|aos|à|às|um|uma|uns|umas)$/.test(
    ultima,
  );
}

/** Silêncio total que se espera por uma frase incompleta antes de enviar o que houver. */
export function esperaMaximaDaFrase(silencioFinalMs: number) {
  return Math.min(8000, silencioFinalMs * 3);
}
