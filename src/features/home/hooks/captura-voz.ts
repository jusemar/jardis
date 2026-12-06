// O mesmo AudioContext liberado pelo gesto do usuário mede entrada e reproduz a saída.
// Whisper recebe WAV PCM mono a 16 kHz, inclusive em navegadores que gravam MP4 por padrão.
export function wavMono(blocos: Float32Array[], taxa: number): Blob {
  const tamanho = blocos.reduce((n, bloco) => n + bloco.length, 0);
  const entrada = new Float32Array(tamanho);
  let pos = 0;
  for (const bloco of blocos) {
    entrada.set(bloco, pos);
    pos += bloco.length;
  }
  const amostras = Math.floor((tamanho * 16000) / taxa);
  const bytes = new ArrayBuffer(44 + amostras * 2);
  const v = new DataView(bytes);
  const etiqueta = (i: number, t: string) => {
    for (const c of t) v.setUint8(i++, c.charCodeAt(0));
  };
  etiqueta(0, "RIFF");
  v.setUint32(4, bytes.byteLength - 8, true);
  etiqueta(8, "WAVE");
  etiqueta(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true);
  v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  etiqueta(36, "data");
  v.setUint32(40, amostras * 2, true);
  for (let i = 0; i < amostras; i++) {
    const inicio = Math.floor((i * taxa) / 16000),
      fim = Math.min(
        tamanho,
        Math.max(inicio + 1, Math.floor(((i + 1) * taxa) / 16000)),
      );
    let soma = 0;
    for (let j = inicio; j < fim; j++) soma += entrada[j];
    const x = Math.min(1, Math.max(-1, soma / (fim - inicio)));
    v.setInt16(44 + i * 2, Math.round(x * (x < 0 ? 32768 : 32767)), true);
  }
  return new Blob([bytes], { type: "audio/wav" });
}

export function erroDeEntrada(e: unknown) {
  const nome = e instanceof DOMException ? e.name : "";
  if (nome === "NotAllowedError" || nome === "SecurityError")
    return "Microfone bloqueado. Nas permissões deste site, permita o microfone e tente novamente.";
  if (nome === "NotFoundError")
    return "Nenhum microfone encontrado. Conecte um dispositivo e confira a entrada escolhida no navegador.";
  if (nome === "NotReadableError")
    return "O navegador não conseguiu abrir o microfone. Confira a entrada do Windows e se outro aplicativo está usando o dispositivo.";
  return e instanceof Error
    ? e.message
    : "Falha na captura de áudio. Confira o dispositivo e tente novamente.";
}

export async function captarFrase(
  ctx: AudioContext,
  sinal: AbortSignal,
  silencio: number,
  eventos: {
    aoAbrir: () => void;
    nivel: (valor: number) => void;
    semSinal: () => void;
  },
): Promise<Blob> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  const soltar = () => stream.getTracks().forEach((t) => t.stop());
  let entrada: MediaStreamAudioSourceNode | undefined;
  let medidor: AudioWorkletNode | undefined;
  try {
    sinal.throwIfAborted();
    if (ctx.state !== "running")
      throw new Error(
        "O navegador pausou o áudio. Inicie a voz novamente para liberá-lo.",
      );
    entrada = ctx.createMediaStreamSource(stream);
    medidor = new AudioWorkletNode(ctx, "jardis-captura", {
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: "explicit",
    });
    const no = medidor;
    const trilha = stream.getAudioTracks()[0];
    if (!trilha || trilha.readyState !== "live")
      throw new Error("O microfone selecionado está desconectado.");
    return await new Promise<Blob>((resolver, rejeitar) => {
      let blocos: Float32Array[] = [],
        duracao = 0,
        acima = 0,
        pausa = 0,
        detectou = false,
        piso = 0.001,
        aviso = false;
      const cancelar = () =>
        rejeitar(new DOMException("Captura cancelada", "AbortError"));
      sinal.addEventListener("abort", cancelar, { once: true });
      trilha.onended = () =>
        rejeitar(
          new Error(
            "O microfone foi desconectado. Reconecte-o e inicie a voz novamente.",
          ),
        );
      no.onprocessorerror = () =>
        rejeitar(
          new Error(
            "A captura de áudio foi interrompida. Inicie a voz novamente.",
          ),
        );
      no.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (sinal.aborted) return;
        const ms = (data.length / ctx.sampleRate) * 1000;
        let energia = 0;
        for (const x of data) energia += x * x;
        const rms = Math.sqrt(energia / data.length);
        const limiar = Math.max(0.002, Math.min(0.025, piso * 2.4));
        const audivel = rms > limiar;
        if (!detectou && !audivel) piso = piso * 0.92 + rms * 0.08;
        eventos.nivel(Math.min(1, rms / Math.max(0.014, limiar * 3)));
        duracao += ms;
        blocos.push(data);
        acima = audivel ? acima + ms : 0;
        if (acima >= 110) detectou = true;
        if (!detectou) {
          if (blocos.length * ms > 550) blocos.shift();
          if (!aviso && duracao > 6500) {
            aviso = true;
            eventos.semSinal();
          }
          return;
        }
        pausa = audivel ? 0 : pausa + ms;
        if (pausa >= silencio || blocos.length * ms >= 55000) {
          no.port.onmessage = null;
          sinal.removeEventListener("abort", cancelar);
          resolver(wavMono(blocos, ctx.sampleRate));
          blocos = [];
        }
      };
      entrada!.connect(no);
      no.connect(ctx.destination);
      eventos.aoAbrir();
    });
  } finally {
    soltar();
    entrada?.disconnect();
    if (medidor) {
      medidor.port.onmessage = null;
      medidor.port.close();
      medidor.disconnect();
    }
  }
}
