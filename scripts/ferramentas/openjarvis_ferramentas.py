"""Ponte do Jardis para ferramentas do OpenJarvis instalado (só leitura; o OpenJarvis não é modificado).

Executada com o Python do OpenJarvis (`~/jardes-stack/OpenJarvis/.venv/bin/python`). Lê um pedido JSON
da entrada padrão e escreve um resultado JSON na saída. Ferramentas reaproveitadas:
  - busca: WebSearchTool (motor DuckDuckGo via `ddgs`, gratuito e sem chave; o modo "auto" usaria You.com);
  - pagina: WebSearchTool._fetch_url (checagem SSRF a cada redirecionamento, sem PDF, texto limitado);
  - EgressGuard (política do executor do Jardis) antes de enviar qualquer termo para fora;
  - InjectionScanner sobre o conteúdo recebido (conteúdo externo é dado, nunca instrução);
  - verificar: as MESMAS proteções para provedores da central de pesquisa do Jardis (ex.: SerpApi), que
    chamam o provedor no servidor web: EgressGuard na consulta antes do envio e InjectionScanner nos textos.
Respeita robots.txt na leitura de páginas (sem contornar proteções de sites).
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.robotparser
from urllib.parse import urlparse

os.environ.setdefault("OPENJARVIS_WEB_SEARCH_ENGINE", "duckduckgo")
os.environ.setdefault("HF_HUB_OFFLINE", "1")

from openjarvis.security.egress_guard import EgressGuard  # noqa: E402
from openjarvis.security.injection_scanner import InjectionScanner  # noqa: E402
from openjarvis.security.ssrf import check_ssrf  # noqa: E402
from openjarvis.tools.web_search import WebSearchTool  # noqa: E402

AGENTE_HTTP = "Mozilla/5.0 (compatible; OpenJarvis/1.0; +https://github.com/openjarvis)"
LIMITE_TEXTO = 6000


def _achados(texto: str) -> list[str]:
    r = InjectionScanner().scan(texto or "")
    return sorted({f.pattern_name if hasattr(f, "pattern_name") else str(getattr(f, "name", f)) for f in r.findings})


def _robots_permite(url: str) -> bool | None:
    """True/False pelo robots.txt; None se não foi possível ler (tratado como permitido, registrado)."""
    import httpx

    p = urlparse(url)
    robots = f"{p.scheme}://{p.netloc}/robots.txt"
    if check_ssrf(robots):
        return False
    try:
        r = httpx.get(robots, timeout=10.0, follow_redirects=False, headers={"User-Agent": AGENTE_HTTP})
        if r.status_code >= 400:
            return None
        rp = urllib.robotparser.RobotFileParser()
        rp.parse(r.text.splitlines())
        return rp.can_fetch(AGENTE_HTTP, url)
    except Exception:
        return None


def busca(consulta: str, maximo: int) -> dict:
    guarda = EgressGuard()
    decisao = guarda.inspect(consulta)
    if not decisao.allowed:
        return {"ok": False, "erro": "egress", "categorias": decisao.categories}
    t = WebSearchTool(engine="duckduckgo", max_results=maximo).execute(query=consulta, max_results=maximo)
    if not t.success:
        return {"ok": False, "erro": "ferramenta", "detalhe": str(t.content)[:300]}
    resultados = []
    for bloco in str(t.content).split("\n\n---\n\n"):
        m = re.match(r"### (.*?)\nSource: (.*?)\nSummary: (.*)", bloco.strip(), re.S)
        if m and m.group(2).startswith(("http://", "https://")):
            resultados.append({"titulo": m.group(1).strip(), "url": m.group(2).strip(), "resumo": m.group(3).strip()[:500]})
    return {"ok": True, "motor": (t.metadata or {}).get("engine", "duckduckgo"), "resultados": resultados,
            "injecao": _achados(str(t.content))}


def pagina(url: str) -> dict:
    erro = check_ssrf(url)
    if erro:
        return {"ok": False, "erro": "ssrf", "detalhe": erro}
    robots = _robots_permite(url)
    if robots is False:
        return {"ok": False, "erro": "robots", "detalhe": "robots.txt não permite a leitura"}
    try:
        texto = WebSearchTool._fetch_url(url, max_chars=LIMITE_TEXTO)
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "erro": "leitura", "detalhe": str(exc)[:300]}
    return {"ok": True, "texto": texto, "robots": robots, "injecao": _achados(texto)}


def verificar(consulta: str, textos: list) -> dict:
    decisao = EgressGuard().inspect(consulta)
    if not decisao.allowed:
        return {"ok": True, "permitido": False, "categorias": decisao.categories, "injecao": []}
    return {"ok": True, "permitido": True, "categorias": [], "injecao": _achados("\n".join(str(t) for t in textos)[:50_000])}


def main() -> None:
    pedido = json.loads(sys.stdin.read() or "{}")
    t0 = time.time()
    if pedido.get("ferramenta") == "busca":
        r = busca(str(pedido.get("consulta", ""))[:300], int(pedido.get("maximo", 8)))
    elif pedido.get("ferramenta") == "verificar":
        r = verificar(str(pedido.get("consulta", ""))[:300], list(pedido.get("textos", []))[:50])
    elif pedido.get("ferramenta") == "pagina":
        r = pagina(str(pedido.get("url", ""))[:2000])
    else:
        r = {"ok": False, "erro": "ferramenta_desconhecida"}
    r["ms"] = int((time.time() - t0) * 1000)
    sys.stdout.write(json.dumps(r, ensure_ascii=False))


if __name__ == "__main__":
    main()
