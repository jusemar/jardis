/*! Esfera de Matheus Tilli © 2026, licença MIT em /licencas/esfera-matheus.txt.
 * Adaptada de web/index.html para um canvas redimensionável e estados do Jardis. */
import type { SinalVisual } from "../contratos";
import { desenharOrbitas } from "./orbitas";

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
  const paleta = getComputedStyle(tela);
  const cor = (nome: string) => paleta.getPropertyValue(nome).trim();
  const azul = cor("--azul"),
    ciano = cor("--ciano"),
    gelo = cor("--gelo"),
    ouro = cor("--ouro"),
    mel = cor("--mel");
  let anterior = -Infinity;
  const N = 2200;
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
    if (!movimento.matches && agora - anterior < 32) {
      frame = requestAnimationFrame(quadro);
      return;
    }
    anterior = agora;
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
      cy = H * 0.49;
    const R = Math.min(W * 0.19, H * 0.31, 176) * (1 + nivel * 0.08);
    ctx.save();
    ctx.translate(cx, cy);
    const aura = ctx.createRadialGradient(0, 0, R * 0.65, 0, 0, R * 1.85);
    aura.addColorStop(0, "rgba(0,160,255,.20)");
    aura.addColorStop(0.45, "rgba(0,159,255,.10)");
    aura.addColorStop(1, "rgba(0,144,255,0)");
    ctx.fillStyle = aura;
    ctx.fillRect(-R * 2, -R * 2, R * 4, R * 4);
    desenharOrbitas(ctx, R, t, false, ciano, ouro);
    const corpo = ctx.createRadialGradient(-R * 0.28, -R * 0.45, 0, 0, 0, R);
    corpo.addColorStop(0, "#07527a");
    corpo.addColorStop(0.68, "#032843");
    corpo.addColorStop(0.91, "#084366");
    corpo.addColorStop(1, "#19749a");
    ctx.fillStyle = corpo;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();
    const borda = ctx.createLinearGradient(-R, 0, R, -R * 0.25);
    borda.addColorStop(0, ciano);
    borda.addColorStop(0.36, azul);
    borda.addColorStop(0.63, gelo);
    borda.addColorStop(0.8, mel);
    borda.addColorStop(1, ouro);
    ctx.strokeStyle = borda;
    ctx.lineWidth = 1.2;
    ctx.shadowColor = ciano;
    ctx.shadowBlur = 7;
    ctx.stroke();
    ctx.shadowBlur = 0;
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
      if (z2 < -0.12) continue;
      const prof = Math.max(0, z2);
      const px = x1 * R,
        py = y1 * R;
      const bordaLuz = Math.pow(1 - prof, 2);
      const dourado = x1 + 0.22 * y1 + 0.1 * Math.sin(p[3]) > 0.4;
      ctx.fillStyle = dourado
        ? bordaLuz > 0.36
          ? mel
          : ouro
        : bordaLuz > 0.35
          ? gelo
          : ciano;
      ctx.globalAlpha = Math.min(1, 0.56 + 0.34 * prof + 0.38 * bordaLuz);
      const tam =
        (0.75 + prof * 1.08 + bordaLuz * 0.38) * Math.max(0.68, R / 145);
      ctx.beginPath();
      ctx.arc(px, py, tam, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    desenharOrbitas(ctx, R, t, true, ciano, ouro);
    ctx.restore();

    if (!movimento.matches) frame = requestAnimationFrame(quadro);
  }
  function medir() {
    cancelAnimationFrame(frame);
    anterior = -Infinity;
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
