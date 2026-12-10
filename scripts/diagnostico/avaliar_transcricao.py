"""Diagnóstico da transcrição (voz local do executor do Jardis, 127.0.0.1:8740).

Sintetiza frases com as vozes Kokoro instaladas, acrescenta ruído e compara dicas de vocabulário (hotwords)
do Faster-Whisper. Só áudio sintético; nada sai da máquina.
Uso: ~/jardes-stack/OpenJarvis/.venv/bin/python scripts/diagnostico/avaliar_transcricao.py [repeticoes]
"""
import io, sys, wave, random, json
import httpx
import numpy as np

URL = "http://127.0.0.1:8740/v1/speech"
FRASES = [
    "Jardis, quais fornecedores estão registrados na sua memória para a empresa Nooo?",
    "Jardis, mostre meus fornecedores.",
    "Jardis, quais são os clientes da Netviu?",
    "Jardis, pesquise fornecedores de kits de transmissão para a Nooo.",
    "Jardis, qual é o pedido mínimo da cotação da Vincis?",
]
DICAS = {
    "atual": "Jardis",
    "contexto": "Jardis, Nooo, Netviu, Vincis, Jaaa, fornecedores, fornecedor, cotação, pedido mínimo, clientes",
}
VOZES = ["pf_dora", "pm_alex", "pm_santa"]


def sintetizar(texto, voz, velocidade):
    r = httpx.post(f"{URL}/synthesize", json={"text": texto, "voice_id": voz, "speed": velocidade}, timeout=120)
    r.raise_for_status()
    return r.content


def com_ruido(wav_bytes, snr_db):
    with wave.open(io.BytesIO(wav_bytes)) as w:
        p = w.getparams(); dados = np.frombuffer(w.readframes(p.nframes), dtype=np.int16).astype(np.float32)
    potencia = np.mean(dados ** 2) or 1.0
    ruido = np.random.default_rng(7).normal(0, np.sqrt(potencia / (10 ** (snr_db / 10))), dados.shape)
    saida = np.clip(dados + ruido, -32768, 32767).astype(np.int16)
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setparams(p); w.writeframes(saida.tobytes())
    return b.getvalue()


def transcrever(wav, dica):
    r = httpx.post(f"{URL}/transcribe", files={"file": ("f.wav", wav, "audio/wav")},
                   data={"language": "pt", "hotwords": dica}, timeout=120)
    r.raise_for_status()
    return r.json()["text"]


def norm(t):
    import unicodedata, re
    t = unicodedata.normalize("NFD", t.lower()); t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9 ]", " ", t).split()


def acertos(esperado, obtido):
    chave = [p for p in norm(esperado) if p in {"nooo", "netviu", "vincis", "fornecedores", "clientes", "cotacao", "quais", "mostre", "pesquise"}]
    o = set(norm(obtido))
    return sum(p in o for p in chave), len(chave)


def main():
    rep = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    total = {k: [0, 0] for k in DICAS}
    for frase in FRASES:
        for voz in VOZES:
            for snr in (30, 10):
                for _ in range(rep):
                    wav = com_ruido(sintetizar(frase, voz, round(random.uniform(1.0, 1.25), 2)), snr)
                    for nome, dica in DICAS.items():
                        t = transcrever(wav, dica); a, n = acertos(frase, t)
                        total[nome][0] += a; total[nome][1] += n
                        if a < n:
                            print(json.dumps({"dica": nome, "voz": voz, "snr": snr, "esperado": frase, "obtido": t}, ensure_ascii=False))
    for nome, (a, n) in total.items():
        print(f"RESUMO {nome}: {a}/{n} termos-chave corretos ({100*a/n:.0f}%)")


main()
