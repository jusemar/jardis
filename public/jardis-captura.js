// AudioWorklet local. Agrupa amostras mono e mantém a saída silenciosa.
class CapturaJardis extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bloco = new Float32Array(2048);
    this.usado = 0;
  }
  process(entradas) {
    const canal = entradas[0]?.[0];
    if (!canal) return true;
    for (let i = 0; i < canal.length; i++) {
      this.bloco[this.usado++] = canal[i];
      if (this.usado === this.bloco.length) {
        this.port.postMessage(this.bloco, [this.bloco.buffer]);
        this.bloco = new Float32Array(2048);
        this.usado = 0;
      }
    }
    return true;
  }
}
registerProcessor("jardis-captura", CapturaJardis);
