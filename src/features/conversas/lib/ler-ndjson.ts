// Lê uma resposta NDJSON (uma linha JSON por evento) conforme os dados chegam.
export async function* lerNdjson<T>(
  corpo: ReadableStream<Uint8Array>,
): AsyncGenerator<T> {
  const leitor = corpo.getReader();
  const decodificador = new TextDecoder();
  let pendente = "";
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      pendente += decodificador.decode(value, { stream: true });
      const linhas = pendente.split("\n");
      pendente = linhas.pop() ?? "";
      for (const linha of linhas)
        if (linha.trim()) yield JSON.parse(linha) as T;
    }
    if (pendente.trim()) yield JSON.parse(pendente) as T;
  } finally {
    leitor.releaseLock();
  }
}
