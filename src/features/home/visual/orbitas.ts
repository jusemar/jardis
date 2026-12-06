// Trilhas elípticas projetadas em duas metades para a esfera ocultar a face posterior.
export function desenharOrbitas(
  ctx: CanvasRenderingContext2D,
  r: number,
  t: number,
  frente: boolean,
  azul: string,
  ouro: string,
) {
  const inicio = frente ? 0 : Math.PI,
    fim = inicio + Math.PI;
  for (const [indice, angulo] of [-0.34, 0.13].entries()) {
    ctx.save();
    ctx.rotate(angulo);
    const a = r * (indice ? 1.43 : 1.34),
      b = r * (indice ? 0.34 : 0.63);
    const grad = ctx.createLinearGradient(-a, 0, a, 0);
    grad.addColorStop(0, indice ? ouro : azul);
    grad.addColorStop(0.23, azul);
    grad.addColorStop(0.65, azul);
    grad.addColorStop(1, indice ? azul : ouro);
    ctx.strokeStyle = grad;
    ctx.lineWidth = 0.9;
    ctx.globalAlpha = frente ? 0.66 : 0.46;
    ctx.beginPath();
    ctx.ellipse(0, 0, a, b, 0, inicio, fim);
    ctx.stroke();
    ctx.globalAlpha = 0.16;
    ctx.beginPath();
    ctx.ellipse(0, 0, a + 5, b + 3, 0, inicio, fim);
    ctx.stroke();
    const phi = (t * 0.095 + indice * 2.8 + 3.54) % (Math.PI * 2);
    if (phi >= inicio && phi < fim) {
      const x = Math.cos(phi) * a,
        y = Math.sin(phi) * b;
      ctx.fillStyle = indice ? azul : ouro;
      ctx.globalAlpha = 1;
      ctx.shadowColor = indice ? azul : ouro;
      ctx.shadowBlur = 9;
      ctx.beginPath();
      ctx.arc(x, y, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
