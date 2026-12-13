"""Avaliação do ENTENDIMENTO da fala (voz local do executor do Jardis, 127.0.0.1:8740).

Sintetiza frases fictícias de vários assuntos com as vozes Kokoro instaladas, varia velocidade, ruído e pausas, e
mede se os elementos que importam (produto, cidade, intenção, marca, empresa) chegaram ao texto, por tipo, por
condição e por dica de vocabulário (hotwords do Faster-Whisper). Só áudio sintético; nada sai da máquina.

Os WAVs são gerados uma única vez em <pasta> e reutilizados: rodadas antes/depois ouvem exatamente o mesmo áudio.
O nome de cada arquivo depende do texto e da condição; frase alterada gera arquivo novo, sem reaproveitar o velho.

Uso: ~/jardes-stack/OpenJarvis/.venv/bin/python scripts/diagnostico/avaliar_transcricao.py <pasta>
       [--dicas atual,conversa] [--frases 5] [--json saida.json] [--so-gerar] [--max-erros 40]
"""
import argparse
import hashlib
import io
import json
import re
import time
import unicodedata
import wave
from collections import Counter, defaultdict
from pathlib import Path

import httpx
import numpy as np

URL = "http://127.0.0.1:8740/v1/speech"
SEMENTE = 20261213
VOZES = ["pf_dora", "pm_alex", "pm_santa"]

# (nome, velocidade, SNR em dB, pausa no meio). A voz gira a cada frase e condição.
CONDICOES = [
    ("limpo", 1.0, 30, False),
    ("lenta+ruido10", 0.8, 10, False),
    ("rapida+ruido10", 1.25, 10, False),
    ("ruido5", 1.0, 5, False),
    ("pausa", 1.0, 30, True),
    ("rapida+pausa+ruido5", 1.15, 5, True),
]


def f(grupo, texto, elementos, conversa=(), proibidos=()):
    """`|` marca onde entra a pausa. Elemento: (tipo, regex sobre o texto sem acentos e em minúsculas).
    `conversa`: turnos anteriores do usuário (fonte da dica contextual). `proibidos`: o que NÃO pode surgir."""
    return dict(grupo=grupo, texto=texto, elementos=elementos, conversa=list(conversa), proibidos=list(proibidos))


P, C, I, M, E = "produto", "cidade", "intencao", "marca", "empresa"
FRASES = [
    # Primeira fala sobre o assunto: nada na conversa ajuda.
    f("inicio", "Quais lojas vendem notebooks | em Belo Horizonte?", [(I, "quais lojas"), (P, "notebooks?"), (C, "belo horizonte")]),
    f("inicio", "Preciso de um lugar que venda pneus de carro | em Contagem.", [(I, "venda"), (P, "pneus?"), (P, "carros?"), (C, "contagem")]),
    f("inicio", "Onde encontro ração para cachorro | em Betim?", [(I, "onde encontro"), (P, "racao"), (P, "cachorros?"), (C, "betim")]),
    f("inicio", "Me indique depósitos de cimento e areia | em Uberlândia.", [(I, "indi(que|ca)"), (P, "cimento"), (P, "areia"), (C, "uberlandia")]),
    f("inicio", "Quais museus | eu posso visitar em Curitiba?", [(I, "quais"), (P, "museus"), (I, "visitar"), (C, "curitiba")]),
    f("inicio", "Que horas são | agora em Lisboa?", [(I, "que horas"), (C, "lisboa")]),
    f("inicio", "Quero fazer um curso de fotografia | no fim de semana.", [(I, "quero fazer"), (P, "curso"), (P, "fotografia"), (I, "fim de semana")]),
    f("inicio", "Me explica de um jeito simples | como funciona a fotossíntese.", [(I, "explica|explique"), (P, "fotossintese")]),
    f("inicio", "Bom dia, tudo bem? | Hoje eu acordei cansado.", [(I, "bom dia"), (I, "tudo bem"), (I, "cansado")]),
    f("inicio", "Compare o preço de memória Kingston | e placa de vídeo da Asus.", [(I, "compar[ea]"), (P, "memoria"), (M, "kingston"), (P, "placa de video"), (M, "asus")]),
    f("inicio", "Quais lojas em Contagem | vendem pneus Pirelli aro quinze?", [(I, "quais lojas"), (C, "contagem"), (P, "pneus?"), (M, "pirelli"), (P, "aro (quinze|15)")]),
    f("inicio", "Vou pintar a casa, | quantos litros de tinta Suvinil eu preciso?", [(I, "pintar"), (I, "quantos litros"), (P, "tinta"), (M, "suvinil")]),
    # Empresas e cadastros: o que a dica atual protege.
    f("empresa", "Jardis, quais fornecedores | estão registrados para a Nooo?", [(E, "jardis"), (I, "quais"), (P, "fornecedores"), (E, "nooo")]),
    f("empresa", "Jardis, quais são os clientes | da Netviu?", [(E, "jardis"), (P, "clientes"), (E, "netviu")]),
    f("empresa", "Qual é o pedido mínimo | da cotação da Vincis?", [(P, "pedido minimo"), (P, "cotacao"), (E, "vincis")]),
    # Continuação e correção: o assunto já foi dito (e entendido) antes.
    f("continuacao", "Não é isso, | eu quero só pneus de carro.", [(I, "nao e isso"), (I, "quero so"), (P, "pneus?"), (P, "carros?")],
      ["Quais lojas vendem pneus em Contagem?"]),
    f("continuacao", "Só pneus de carro, | não de moto.", [(I, "so"), (P, "pneus?"), (P, "carros?"), (I, "nao (de|e)"), (P, "motos?")],
      ["Quais lojas vendem pneus em Contagem?"]),
    f("continuacao", "E em Betim, | tem alguma loja?", [(C, "betim"), (I, "tem alguma"), (P, "loja")],
      ["Quais lojas vendem notebooks em Belo Horizonte?"]),
    f("continuacao", "Não, eu falei Contagem, | não Belo Horizonte.", [(I, "eu falei"), (C, "contagem"), (I, "nao"), (C, "belo horizonte")],
      ["Onde encontro ração para cachorro em Contagem?"]),
    f("continuacao", "Essa ração Golden | é boa para filhotes?", [(P, "racao"), (M, "golden"), (I, "boa"), (P, "filhotes?")],
      ["Onde encontro ração Golden em Betim?"]),
    f("continuacao", "Quero só o telefone | e o endereço da primeira loja.", [(I, "quero so"), (P, "telefone"), (P, "endereco"), (I, "primeira loja")],
      ["Quais lojas vendem notebooks em Uberlândia?"]),
    f("continuacao", "Então troca notebook | por computador de mesa.", [(I, "troca|troque"), (P, "notebooks?"), (P, "computador(es)? de mesa")],
      ["Quais lojas vendem notebooks em Curitiba?"]),
    # A conversa guardou um erro de transcrição anterior: a dica não pode perpetuá-lo.
    f("contaminada", "Não é isso, | eu quero só pneus de carro.", [(I, "nao e isso"), (I, "quero so"), (P, "pneus?"), (P, "carros?")],
      ["Eu quero só opiniões de carro em contagem."], ["opini(ao|oes)"]),
    f("contaminada", "Eu quero ração | para o meu cachorro.", [(I, "quero"), (P, "racao"), (P, "cachorro")],
      ["Onde encontro reação para cachorro?"], ["reac(ao|oes)"]),
    # Controles: a dica contém a palavra parecida, mas a pessoa disse OUTRA coisa.
    f("controle", "Eu quero só opiniões | de carro.", [(I, "quero so"), (P, "opinioes"), (P, "carros?")],
      ["Quais lojas vendem pneus de carro em Contagem?"], ["pneus?"]),
    f("controle", "Quais são as opiniões | sobre esse carro?", [(I, "quais"), (P, "opinioes"), (P, "carro")],
      ["Quais lojas vendem pneus em Contagem?"], ["pneus?"]),
    f("controle", "Como funciona a contagem | de votos na eleição?", [(I, "como funciona"), (P, "contagem"), (P, "votos"), (P, "eleic(ao|oes)")],
      ["Quais lojas vendem pneus em Contagem?"], ["pneus?"]),
    f("controle", "Qual foi a reação | do cachorro com a visita?", [(I, "qual foi"), (P, "reacao"), (P, "cachorro"), (P, "visitas?")],
      ["Onde encontro ração para cachorro em Betim?"], ["racao", "betim"]),
    f("controle", "Comprei um caderno | para anotar as aulas.", [(I, "comprei"), (P, "caderno"), (I, "anotar"), (P, "aulas")],
      ["Quais lojas vendem notebooks em Belo Horizonte?"], ["notebooks?", "belo horizonte"]),
    f("controle", "Obrigado, | era só isso mesmo.", [(I, "obrigado"), (I, "so isso mesmo")],
      ["Quais lojas vendem pneus de carro em Contagem?"], ["pneus?", "contagem", "lojas?"]),
]

# --- Dicas -----------------------------------------------------------------------------------------------------
# Espelha src/features/voz/lib/vozes-texto.ts (dicaDeVocabulario) com os contextos iniciais do projeto.
EMPRESAS = ["Pessoal", "Nooo", "Netviu", "Vincis", "Jaaa"]
TERMOS = ["fornecedores", "fornecedor", "cotação", "pedido mínimo", "clientes"]
LIMITE = 200
# Palavras sem assunto (gramática, pedidos genéricos): não ajudam como dica.
VAZIAS = set("""quais qual quem onde quando como quanto quantos quantas para pela pelo pelas pelos com sem sobre entre ate
mais menos muito muita essa esse isso esta este isto aquela aquele aquilo voce voces minha minhas meus nosso nossa
quero queria preciso encontro encontrar posso pode podem vende vendem venda vender indique mostre mostra pesquise
estao esta foram eram sera tem temos tenho alguma algum alguns algumas fazer falar falei entao tambem agora aqui
loja lojas lugar coisa favor jardis""".split())


def normalizar(t):
    t = unicodedata.normalize("NFD", t.lower())
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return " ".join(re.sub(r"[^a-z0-9 ]", " ", t).split())


def juntar(termos):
    partes = []
    for t in termos:
        if t not in partes and len(", ".join([*partes, t])) <= LIMITE:
            partes.append(t)
    return ", ".join(partes)


def termos_da_conversa(turnos, maximo=8):
    """Termos de assunto já ditos pelo usuário nos últimos 3 turnos, do mais recente para o mais antigo."""
    termos = []
    for turno in reversed(turnos[-3:]):
        for p in re.findall(r"[^\W\d_]{4,}", turno):
            if normalizar(p) not in VAZIAS and p.lower() not in {t.lower() for t in termos}:
                termos.append(p)
    return termos[:maximo]


DICAS = {
    "sem_dica": lambda fr: "",  # sem hotwords o executor também desliga o filtro de voz (VAD)
    "jardis": lambda fr: "Jardis",
    "atual": lambda fr: juntar(["Jardis", *EMPRESAS, *TERMOS]),
    "empresas": lambda fr: juntar(["Jardis", *EMPRESAS]),
    "conversa": lambda fr: juntar(["Jardis", *EMPRESAS, *termos_da_conversa(fr["conversa"])]),
    "atual+conversa": lambda fr: juntar(["Jardis", *EMPRESAS, *TERMOS, *termos_da_conversa(fr["conversa"])]),
}

# --- Áudio -----------------------------------------------------------------------------------------------------


def sintetizar(cliente, texto, voz, velocidade):
    r = cliente.post(f"{URL}/synthesize", json={"text": texto, "voice_id": voz, "speed": velocidade})
    r.raise_for_status()
    with wave.open(io.BytesIO(r.content)) as w:
        taxa = w.getframerate()
        a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32)
    soa = np.flatnonzero(np.abs(a) > 300)
    margem = int(taxa * 0.04)
    return taxa, a[max(0, soa[0] - margem): soa[-1] + margem]


def ruido_rosa(rng, n):
    """Ruído 1/f (parece mais com ambiente do que o branco), com potência 1."""
    espectro = np.fft.rfft(rng.normal(size=n))
    espectro /= np.sqrt(np.maximum(np.arange(len(espectro)), 1))
    r = np.fft.irfft(espectro, n)
    return r / np.sqrt(np.mean(r ** 2))


def gerar(cliente, pasta, i, fr, j):
    nome, vel, snr, pausa = CONDICOES[j]
    voz = VOZES[(i + j) % len(VOZES)]
    chave = hashlib.sha1(f"{fr['texto']}|{CONDICOES[j]}|{voz}|{SEMENTE}".encode()).hexdigest()
    arquivo = pasta / f"{chave[:12]}.wav"
    if not arquivo.exists():
        rng = np.random.default_rng(int(chave[:12], 16) + SEMENTE)
        if pausa:
            partes = [sintetizar(cliente, p.strip(), voz, vel) for p in fr["texto"].split("|")]
        else:
            partes = [sintetizar(cliente, " ".join(fr["texto"].replace("|", " ").split()), voz, vel)]
        taxa = partes[0][0]
        fala = np.concatenate([a for _, a in partes])
        # Como na captura real: um respiro antes, e o silêncio que encerra a fala (2 s) no fim.
        sinal = [np.zeros(int(taxa * 0.4))]
        for k, (_, a) in enumerate(partes):
            if k:
                sinal.append(np.zeros(int(taxa * rng.uniform(0.8, 1.5))))
            sinal.append(a)
        sinal = np.concatenate([*sinal, np.zeros(int(taxa * 2.0))])
        amplitude = np.sqrt(np.mean(fala ** 2) / 10 ** (snr / 10))
        saida = np.clip(sinal + ruido_rosa(rng, len(sinal)) * amplitude, -32768, 32767).astype(np.int16)
        with wave.open(str(arquivo), "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(taxa)
            w.writeframes(saida.tobytes())
    return dict(arquivo=arquivo, condicao=nome, velocidade=vel, snr=snr, pausa=pausa, voz=voz)


def transcrever(cliente, arquivo, dica):
    dados = {"language": "pt", **({"hotwords": dica} if dica else {})}
    r = cliente.post(f"{URL}/transcribe", files={"file": ("f.wav", arquivo.read_bytes(), "audio/wav")}, data=dados)
    r.raise_for_status()
    return r.json()["text"]


# --- Métricas --------------------------------------------------------------------------------------------------


def tem(regex, texto):
    return re.search(rf"\b(?:{regex})\b", texto) is not None


def distancia(ref, hip):
    linha = list(range(len(hip) + 1))
    for i, r in enumerate(ref, 1):
        anterior, linha[0] = linha[0], i
        for j, h in enumerate(hip, 1):
            anterior, linha[j] = linha[j], min(linha[j] + 1, linha[j - 1] + 1, anterior + (r != h))
    return linha[-1]


def avaliar(fr, texto, dica):
    ref, hip = normalizar(fr["texto"]), normalizar(texto)
    elementos = [(tipo, rx, tem(rx, hip)) for tipo, rx in fr["elementos"]]
    # Palavra da dica que apareceu sem ter sido dita.
    invadiu = sorted(p for p in set(normalizar(dica).split()) if p in hip.split() and p not in ref.split())
    proibidos = [rx for rx in fr["proibidos"] if tem(rx, hip)]
    return dict(elementos=elementos, completa=all(ok for *_, ok in elementos) and not proibidos,
                erros_palavra=distancia(ref.split(), hip.split()), palavras=len(ref.split()),
                proibidos=proibidos, invadiu=invadiu)


def pct(a, n):
    return f"{100 * a / n:5.1f}%" if n else "    -"


def resumo(linhas):
    tipos = defaultdict(lambda: [0, 0])
    for l in linhas:
        for tipo, _, ok in l["elementos"]:
            for t in (tipo, "total"):
                tipos[t][0] += ok; tipos[t][1] += 1
    return dict(frases=len(linhas), completas=sum(l["completa"] for l in linhas),
                wer=round(100 * sum(l["erros_palavra"] for l in linhas) / sum(l["palavras"] for l in linhas), 1),
                proibidos=sum(bool(l["proibidos"]) for l in linhas), invasoes=sum(bool(l["invadiu"]) for l in linhas),
                elementos={t: v for t, v in sorted(tipos.items())})


def tabela(titulo, grupos, dicas):
    print(f"\n{titulo}: elementos corretos / frases completas")
    print(f"{'':22}" + "".join(f"{d:>18}" for d in dicas))
    for g, por_dica in grupos.items():
        celulas = []
        for d in dicas:
            r = resumo(por_dica[d]); a, n = r["elementos"]["total"]
            celulas.append(f"{pct(a, n)} /{pct(r['completas'], r['frases'])}")
        print(f"{str(g) + ' (' + str(len(por_dica[dicas[0]])) + ')':22}" + "".join(f"{c:>18}" for c in celulas))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pasta", type=Path)
    ap.add_argument("--dicas", default=",".join(DICAS))
    ap.add_argument("--frases", type=int, default=len(FRASES))
    ap.add_argument("--json", type=Path)
    ap.add_argument("--so-gerar", action="store_true")
    ap.add_argument("--max-erros", type=int, default=40, help="erros listados por dica")
    op = ap.parse_args()
    dicas = op.dicas.split(",")
    op.pasta.mkdir(parents=True, exist_ok=True)
    inicio = time.time()
    linhas = []
    with httpx.Client(timeout=120) as cliente:
        audios = [(fr, gerar(cliente, op.pasta, i, fr, j))
                  for i, fr in enumerate(FRASES[: op.frases]) for j in range(len(CONDICOES))]
        print(f"{len(audios)} áudios prontos em {time.time() - inicio:.0f} s", flush=True)
        if op.so_gerar:
            return
        for fr, a in audios:
            ouvidos = {}
            for d in dicas:
                dica = DICAS[d](fr)
                if dica not in ouvidos:  # dicas iguais nesta frase (p.ex. sem conversa anterior): uma transcrição só
                    ouvidos[dica] = transcrever(cliente, a["arquivo"], dica)
                texto = ouvidos[dica]
                linhas.append({**a, "arquivo": a["arquivo"].name, "dica": d, "texto_dica": dica, "grupo": fr["grupo"],
                               "esperado": fr["texto"].replace("| ", ""), "obtido": texto, **avaliar(fr, texto, dica)})

    print("\nERROS")
    for d in dicas:
        for l in [x for x in linhas if x["dica"] == d and not x["completa"]][: op.max_erros]:
            faltou = [f"{t}:{rx}" for t, rx, ok in l["elementos"] if not ok] + [f"PROIBIDO:{p}" for p in l["proibidos"]]
            print(f"[{d}] {l['grupo']}/{l['condicao']}/{l['voz']} | {l['esperado']} -> {l['obtido']} | {', '.join(faltou)}")

    por = {d: [l for l in linhas if l["dica"] == d] for d in dicas}
    resumos = {d: resumo(por[d]) for d in dicas}
    print(f"\nGERAL ({len(audios)} áudios por dica)\n{'':22}" + "".join(f"{d:>18}" for d in dicas))
    for t in resumos[dicas[0]]["elementos"]:
        print(f"{t:22}" + "".join(f"{pct(*resumos[d]['elementos'].get(t, (0, 0))):>18}" for d in dicas))
    for campo in ("completas", "proibidos", "invasoes", "wer"):
        print(f"{campo:22}" + "".join(f"{resumos[d][campo]:>18}" for d in dicas))
    for titulo, chave in (("GRUPO", "grupo"), ("CONDIÇÃO", "condicao"), ("SNR (dB)", "snr"),
                          ("VELOCIDADE", "velocidade"), ("PAUSA", "pausa"), ("VOZ", "voz")):
        grupos = defaultdict(lambda: defaultdict(list))
        for l in linhas:
            grupos[l[chave]][l["dica"]].append(l)
        tabela(titulo, grupos, dicas)
    for d in dicas:
        c = Counter(p for l in por[d] for p in l["invadiu"])
        if c:
            print(f"palavras da dica não ditas [{d}]: {dict(c)}")
    print(f"\nTempo total: {time.time() - inicio:.0f} s")
    if op.json:
        op.json.write_text(json.dumps({"semente": SEMENTE, "resumos": resumos, "linhas": linhas}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
