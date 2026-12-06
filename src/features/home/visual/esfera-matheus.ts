/*! Esfera de Matheus Tilli © 2026, licença MIT em /licencas/esfera-matheus.txt.
 * Adaptada de web/index.html para um canvas redimensionável e estados do Jardis. */
import type { SinalVisual } from "../contratos";

export function montarEsfera(
  tela: HTMLCanvasElement,
  sinal: () => SinalVisual,
) {
  const ctx = tela.getContext("2d");
  if (!ctx) return;
  let W = 0,
    H = 0;
  const movimento = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  const N = 2400;
  const pontos: [number, number, number, number][] = [];
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const th = i * 2.399963229728653;
    pontos.push([
      Math.cos(th) * r,
      y,
      Math.sin(th) * r,
      Math.random() * Math.PI * 2,
    ]);
  }

  let nivel = 0,
    rot = 0,
    veloc = 0.002;
  const t0 = performance.now();
  function quadro(agora: number) {
    if (!ctx || document.hidden || !W || !H) return;
    const { estado: interacao, nivel: volume, nivelSaida } = sinal();
    const estado =
      interacao === "escutando"
        ? "ouvindo"
        : interacao === "respondendo"
          ? "falando"
          : interacao;
    const trabalhando = () =>
      interacao === "processando" || interacao === "executando";
    const t = (agora - t0) / 1000;
    let alvo;
    if (estado === "ouvindo") alvo = volume;
    else if (estado === "falando") alvo = nivelSaida?.() ?? 0;
    else if (trabalhando()) alvo = 0.16 + 0.1 * Math.sin(t * 3.4);
    else alvo = 0.04 + 0.03 * Math.sin(t * 1.2);
    nivel += (alvo - nivel) * 0.2;

    const vAlvo = trabalhando() ? 0.014 : estado === "falando" ? 0.006 : 0.0024;
    veloc += (vAlvo - veloc) * 0.04;
    rot += veloc;

    ctx.clearRect(0, 0, W, H);
    const cx = W / 2,
      cy = H * 0.42;
    const R = Math.min(W, H) * 0.2 * (1 + nivel * 0.3);

    const brilho = ctx.createRadialGradient(cx, cy, R * 0.05, cx, cy, R * 2.1);
    brilho.addColorStop(0, `rgba(255,255,255,${0.09 + nivel * 0.22})`);
    brilho.addColorStop(0.4, `rgba(255,255,255,${0.025 + nivel * 0.05})`);
    brilho.addColorStop(1, "rgba(255,255,255,0)");
    ctx.globalAlpha = 1;
    ctx.fillStyle = brilho;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#fff";
    const cr = Math.cos(rot),
      sr = Math.sin(rot);
    const inc = 0.42,
      ci = Math.cos(inc),
      si = Math.sin(inc);
    const forca = estado === "falando" || estado === "ouvindo" ? 0.6 : 0.35;
    for (let i = 0; i < N; i++) {
      const p = pontos[i];
      const onda = 1 + nivel * forca * Math.sin(p[3] + t * 6 + p[1] * 5);
      const x = p[0] * onda,
        y = p[1] * onda,
        z = p[2] * onda;
      const x1 = x * cr + z * sr,
        z1 = -x * sr + z * cr;
      const y1 = y * ci - z1 * si,
        z2 = y * si + z1 * ci;
      const prof = (z2 + 1.3) / 2.6;
      const esc = 1.4 / (1.9 - z2 * 0.5);
      const tam = (0.55 + 1.35 * prof) * (1 + nivel * 0.35);
      ctx.globalAlpha = Math.max(0.04, Math.min(1, 0.06 + 0.9 * prof * prof));
      ctx.fillRect(
        cx + x1 * R * esc - tam / 2,
        cy + y1 * R * esc - tam / 2,
        tam,
        tam,
      );
    }
    ctx.globalAlpha = 1;

    if (!movimento.matches) frame = requestAnimationFrame(quadro);
  }
  function medir() {
    cancelAnimationFrame(frame);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = tela.clientWidth;
    H = tela.clientHeight;
    tela.width = Math.round(W * dpr);
    tela.height = Math.round(H * dpr);
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    quadro(performance.now());
  }
  const tamanho = new ResizeObserver(medir);
  tamanho.observe(tela);
  document.addEventListener("visibilitychange", medir);
  movimento.addEventListener("change", medir);
  medir();
  return () => {
    cancelAnimationFrame(frame);
    tamanho.disconnect();
    movimento.removeEventListener("change", medir);
    document.removeEventListener("visibilitychange", medir);
    tela.width = 0;
    tela.height = 0;
  };
}
