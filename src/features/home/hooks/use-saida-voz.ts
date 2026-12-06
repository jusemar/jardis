/*! Reprodução e medição adaptadas da interface de Matheus Tilli (MIT).
 * Licença completa em /licencas/esfera-matheus.txt. */
export class SaidaDeVoz {
  readonly ctx = new AudioContext();
  private medidor = this.ctx.createAnalyser();
  private amostras = new Uint8Array(1024);
  private fontes = new Set<AudioBufferSourceNode>();
  private fila = Promise.resolve();
  private proximo = 0;
  private geracao = 0;
  private erro = false;
  private terminou?: () => void;
  constructor() {
    this.medidor.fftSize = 1024;
    this.medidor.connect(this.ctx.destination);
  }
  nivel = () => {
    if (!this.fontes.size) return 0;
    this.medidor.getByteTimeDomainData(this.amostras);
    let soma = 0;
    for (const v of this.amostras) soma += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(soma / this.amostras.length) * 4.5);
  };
  adicionar(wav: string, aoTocar?: () => void) {
    const geracao = this.geracao;
    this.fila = this.fila
      .then(async () => {
        if (geracao !== this.geracao || this.erro) return;
        const dados = Uint8Array.from(atob(wav), (c) => c.charCodeAt(0));
        const buffer = await this.ctx.decodeAudioData(dados.buffer);
        if (geracao !== this.geracao) return;
        if (this.ctx.state !== "running") throw new Error("Saída suspensa");
        const fonte = this.ctx.createBufferSource();
        fonte.buffer = buffer;
        fonte.connect(this.medidor);
        this.fontes.add(fonte);
        fonte.onended = () => {
          fonte.disconnect();
          this.fontes.delete(fonte);
          if (!this.fontes.size) this.terminou?.();
        };
        const inicio = Math.max(this.ctx.currentTime, this.proximo);
        fonte.start(inicio);
        if (aoTocar) {
          setTimeout(
            () => {
              if (geracao === this.geracao && this.fontes.has(fonte)) aoTocar();
            },
            Math.max(0, (inicio - this.ctx.currentTime) * 1000),
          );
        }
        this.proximo = inicio + buffer.duration;
        window.dispatchEvent(new Event("jardis:audio-inicio"));
      })
      .catch(() => {
        if (geracao === this.geracao) this.erro = true;
      });
  }
  async concluir() {
    const geracao = this.geracao;
    await this.fila;
    if (geracao !== this.geracao) return;
    if (this.erro || this.ctx.state !== "running")
      throw new Error(
        "Reprodução bloqueada. Confira a saída e o som da aba e inicie a voz novamente.",
      );
    if (this.fontes.size)
      await new Promise<void>((resolve) => {
        this.terminou = resolve;
      });
    this.terminou = undefined;
  }
  interromper() {
    this.geracao++;
    this.erro = false;
    this.proximo = 0;
    this.fila = Promise.resolve();
    for (const fonte of this.fontes) {
      fonte.onended = null;
      fonte.stop();
      fonte.disconnect();
    }
    this.fontes.clear();
    this.terminou?.();
    this.terminou = undefined;
  }
  fechar() {
    this.interromper();
    this.medidor.disconnect();
    void this.ctx.close().catch(() => undefined);
  }
}
