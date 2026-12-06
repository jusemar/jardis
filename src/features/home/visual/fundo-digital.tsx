"use client";

import { useEffect, useRef } from "react";

// Trajetórias desenhadas uma única vez por tamanho. Só os sinais móveis são redesenhados.
export function FundoDigital() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const tela = ref.current;
    if (!tela) return;
    const ctx = tela.getContext("2d");
    if (!ctx) return;
    const mapa = document.createElement("canvas"),
      base = mapa.getContext("2d");
    if (!base) return;
    const cores = getComputedStyle(tela);
    const azul = cores.getPropertyValue("--ciano").trim(),
      ouro = cores.getPropertyValue("--ouro").trim();
    const movimento = window.matchMedia("(prefers-reduced-motion: reduce)");
    let w = 0,
      h = 0,
      dpr = 1,
      frame = 0,
      anterior = 0;
    function y(x: number, k: number) {
      return (
        h * ((k + 0.75) / 5.3) +
        h * 0.061 * Math.sin((x / w) * 6.3 + k * 2.7) +
        h * 0.021 * Math.sin((x / w) * 14.4 + k)
      );
    }
    function tick(agora: number) {
      if (!ctx || !tela || document.hidden || !w || !h) return;
      if (agora - anterior >= 48 || !frame || movimento.matches) {
        anterior = agora;
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(mapa, 0, 0, w, h);
        for (let k = 0; k < 5; k++)
          for (let j = 0; j < 3; j++) {
            const x =
              w *
              ((agora * (0.000009 + k * 0.0000007) + k * 0.187 + j * 0.37) % 1);
            const cor = (j + k) % 4 === 0 ? ouro : azul;
            const altura = y(x, k);
            ctx.strokeStyle = cor;
            ctx.lineWidth = 0.75;
            for (let a = 0; a < 8; a++) {
              const xx = x - a * 2;
              ctx.globalAlpha = (8 - a) * 0.052;
              ctx.beginPath();
              ctx.moveTo(xx, y(xx, k));
              ctx.lineTo(xx - 1.8, y(xx - 1.8, k));
              ctx.stroke();
            }
            ctx.globalAlpha = 0.87;
            ctx.shadowColor = cor;
            ctx.shadowBlur = 4;
            ctx.fillStyle = cor;
            ctx.fillRect(x, altura, 1.8, 1.3);
            ctx.shadowBlur = 0;
          }
        ctx.globalAlpha = 1;
      }
      if (!movimento.matches) frame = requestAnimationFrame(tick);
    }
    function preparar() {
      cancelAnimationFrame(frame);
      frame = 0;
      if (!ctx || !base || !tela || document.hidden) return;
      w = tela.clientWidth;
      h = tela.clientHeight;
      if (!w || !h) return;
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
      tela.width = mapa.width = Math.round(w * dpr);
      tela.height = mapa.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      base.setTransform(dpr, 0, 0, dpr, 0, 0);
      let seed = 7867;
      const sorte = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const n = Math.min(460, Math.floor((w * h) / 2300));
      for (let i = 0; i < n; i++) {
        const x = sorte() * w,
          y = sorte() * h;
        base.fillStyle = i % 23 === 0 ? ouro : azul;
        base.globalAlpha = 0.15 + sorte() * 0.55;
        base.fillRect(x, y, sorte() * 1.3 + 0.45, 1);
        if (i % 13 === 0) {
          for (let t = 1; t < 4; t++) {
            base.globalAlpha *= 0.75;
            base.fillRect(x + t * 6, y, 1, 1);
          }
        }
        if (i % 21 === 0) {
          for (let t = 0; t < 3; t++) {
            base.fillRect(x + t * 11, y + 5, 9 - t * 2, 0.8);
          }
        }
        if (i % 45 === 0) {
          base.font = "5px monospace";
          base.fillText("01·10", x + 3, y + 12);
        }
      }
      for (let k = 0; k < 5; k++) {
        base.fillStyle = azul;
        for (let x = -2; x < w; x += 4.2) {
          base.globalAlpha =
            0.12 + 0.2 * Math.pow(Math.abs(Math.cos((x / w) * Math.PI)), 2);
          base.fillRect(x, y(x, k), 1, 0.8);
        }
      }
      base.globalAlpha = 1;
      tick(performance.now());
    }
    const obs = new ResizeObserver(preparar);
    obs.observe(tela);
    movimento.addEventListener("change", preparar);
    document.addEventListener("visibilitychange", preparar);
    preparar();
    return () => {
      cancelAnimationFrame(frame);
      obs.disconnect();
      movimento.removeEventListener("change", preparar);
      document.removeEventListener("visibilitychange", preparar);
      mapa.width = mapa.height = 0;
    };
  }, []);
  return <canvas ref={ref} aria-hidden="true" className="fundo-digital" />;
}
