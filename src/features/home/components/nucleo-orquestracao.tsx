"use client";

import "../styles/core.css";

import { useEffect, useId, useRef, useState } from "react";

const nodes = [
  {
    name: "Compras",
    task: "Comparando propostas de fornecedores.",
    x: 18,
    y: 26,
    path: "M108 130h39l31 30 51 13",
    icon: "M3 4h2l2 10h10l2-7H6 M9 18h.01 M16 18h.01",
  },
  {
    name: "Vendas",
    task: "Acompanhando os pedidos em aberto.",
    x: 80,
    y: 19,
    path: "M480 95h-37l-39 42-31 12",
    icon: "M3 16l6-6 4 3 6-8 M14 5h5v5",
  },
  {
    name: "Financeiro",
    task: "Analisando o fluxo de caixa.",
    x: 88,
    y: 47,
    path: "M528 235h-46l-35 19h-36",
    icon: "M4 17V11 M10 17V5 M16 17V8",
  },
  {
    name: "Marketing",
    task: "Preparando uma campanha de divulgação.",
    x: 76,
    y: 77,
    path: "M456 385h-28l-29-40-39-21",
    icon: "M4 9h4l9-4v12l-9-4H4z M7 14l2 5",
  },
  {
    name: "Operações",
    task: "Distribuindo tarefas entre departamentos.",
    x: 21,
    y: 81,
    path: "M126 405h28l42-46 44-24",
    icon: "M3 4h6v5H3z M13 13h6v5h-6z M6 9v6h7",
  },
  {
    name: "Atendimento",
    task: "Organizando as solicitações de clientes.",
    x: 12,
    y: 56,
    path: "M72 280h48l35-23h46",
    icon: "M4 13V9a6 6 0 0 1 12 0v6l-3 2h-3 M3 10h3v5H3z M15 10h3v5h-3z",
  },
];

const strands = 108;
const steps = 180;
const turn = Math.PI * 2;

// Unequal cross-sections braid the reflective wires around one continuous opening.
function wirePoint(u: number, v: number) {
  const phi = v + u * 2;
  const relief = 1 + 0.14 * Math.cos(3 * v + u) + 0.05 * Math.sin(5 * v - u);
  const radius =
    1.14 + 0.49 * relief * Math.cos(phi) + 0.1 * Math.sin(3 * u + 0.4);
  const x = radius * Math.cos(u);
  const y = radius * Math.sin(u);
  const z = 0.62 * relief * Math.sin(phi) + 0.27 * Math.sin(2 * u - 0.6);
  const yy = y * 0.72 - z * 0.695;
  const zz = y * 0.695 + z * 0.72;
  return [x * 0.84 - yy * 0.543, x * 0.543 + yy * 0.84, zz] as const;
}

function drawFallback(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = 800;
  canvas.height = 800;
  ctx.clearRect(0, 0, 800, 800);
  const segments: {
    z: number;
    x: number;
    y: number;
    a: number;
    b: number;
    c: string;
  }[] = [];
  for (let j = 0; j < strands; j++) {
    const v = (j / strands) * turn;
    let prev = wirePoint(0, v);
    for (let k = 1; k <= steps; k++) {
      const u = (k / steps) * turn;
      const p = wirePoint(u, v);
      const light = Math.max(
        0,
        Math.min(
          1,
          0.52 +
            0.32 * Math.sin(u * 2 + v) +
            0.28 * Math.cos(u - v) +
            0.12 * Math.cos(v * 4),
        ),
      );
      const colors = [
        13 + light ** 3 * 172,
        37 + light ** 1.4 * 191,
        48 + light ** 1.4 * 191,
      ];
      segments.push({
        z: (prev[2] + p[2]) / 2,
        x: 400 + prev[0] * 202,
        y: 400 - prev[1] * 202,
        a: 400 + p[0] * 202,
        b: 400 - p[1] * 202,
        c: "rgb(" + colors.map(Math.round).join(",") + ")",
      });
      prev = p;
    }
  }
  segments.sort((a, b) => a.z - b.z);
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  for (const s of segments) {
    ctx.strokeStyle = s.c;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(s.a, s.b);
    ctx.stroke();
  }
}

function Sculpture() {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = container.current;
    if (!host) return;
    let disposed = false;
    let cleanup = () => {};
    const fallback = document.createElement("canvas");
    host.appendChild(fallback);
    drawFallback(fallback);
    async function init() {
      const T = await import("three");
      if (disposed || !host) return;
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("webgl2", {
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
      });
      if (!context) return;
      const renderer = new T.WebGLRenderer({
        canvas,
        context,
        alpha: true,
        antialias: true,
      });
      renderer.setClearColor(0, 0);
      const camera = new T.OrthographicCamera(
        -1.98,
        1.98,
        1.98,
        -1.98,
        0.1,
        20,
      );
      camera.position.z = 6;
      const scene = new T.Scene();
      const positions: number[] = [],
        normals: number[] = [],
        indices: number[] = [];
      const sides = 5;
      for (let j = 0; j < strands; j++) {
        const v = (j * turn) / strands;
        const start = positions.length / 3;
        for (let k = 0; k <= steps; k++) {
          const u = (k * turn) / steps;
          const p = new T.Vector3(...wirePoint(u, v));
          const along = new T.Vector3(...wirePoint(u + 0.001, v))
            .sub(p)
            .normalize();
          const across = new T.Vector3(...wirePoint(u, v + 0.001))
            .sub(p)
            .normalize();
          const normal = along.clone().cross(across).normalize();
          across.copy(normal).cross(along);
          for (let side = 0; side < sides; side++) {
            const a = (side * turn) / sides;
            const n = normal
              .clone()
              .multiplyScalar(Math.cos(a))
              .addScaledVector(across, Math.sin(a));
            positions.push(
              p.x + n.x * 0.0108,
              p.y + n.y * 0.0108,
              p.z + n.z * 0.0108,
            );
            normals.push(n.x, n.y, n.z);
            if (k < steps) {
              const index = start + k * sides + side,
                next = start + k * sides + ((side + 1) % sides);
              indices.push(
                index,
                index + sides,
                next,
                next,
                index + sides,
                next + sides,
              );
            }
          }
        }
      }
      const geometry = new T.BufferGeometry();
      geometry.setAttribute(
        "position",
        new T.Float32BufferAttribute(positions, 3),
      );
      geometry.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
      geometry.setIndex(indices);
      const material = new T.ShaderMaterial({
        side: T.DoubleSide,
        vertexShader:
          "varying vec3 N; varying vec3 P; void main(){ N=normalize(normalMatrix*normal); P=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
        fragmentShader: `varying vec3 N; varying vec3 P;
          void main(){
            vec3 n=normalize(N);
            float band=0.54+0.46*sin(P.x*3.1-P.y*2.9+P.z*2.5);
            float key=pow(max(0.,dot(n,normalize(vec3(-.5,.75,.95)))),2.);
            float edge=pow(max(0.,dot(n,normalize(vec3(.65,-.35,.85)))),3.);
            float accent=pow(max(0.,dot(n,normalize(vec3(.14,.48,.91)))),12.);
            vec3 c=vec3(.031,.080,.102)+key*mix(vec3(.15,.39,.42),vec3(.87,.94,.89),band)+edge*vec3(.17,.65,.67)+accent*vec3(.23,.28,.27);
            gl_FragColor=vec4(c,1.);
          }`,
      });
      const mesh = new T.Mesh(geometry, material);
      scene.add(mesh);
      host.appendChild(canvas);
      const pref = window.matchMedia("(prefers-reduced-motion: reduce)");
      let frame = 0,
        visible = true,
        last = 0,
        phase = 0;
      const render = (now: number) => {
        frame = 0;
        if (disposed || !visible || document.hidden) return;
        if (now - last > 32 || pref.matches) {
          phase += Math.min(now - last, 35) * 0.00016;
          mesh.rotation.set(
            pref.matches ? 0 : Math.sin(phase) * 0.1,
            pref.matches ? 0 : Math.sin(phase * 0.82) * 0.19,
            0,
          );
          renderer.render(scene, camera);
          fallback.hidden = true;
          last = now;
        }
        if (!pref.matches) frame = requestAnimationFrame(render);
      };
      const refresh = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(render);
      };
      const resize = () => {
        const size = host.clientWidth;
        if (!size) return;
        renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
        renderer.setSize(size, size, false);
        refresh();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(host);
      const io = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        refresh();
      });
      io.observe(host);
      const contextLost = () => {
        fallback.hidden = false;
        cancelAnimationFrame(frame);
      };
      canvas.addEventListener("webglcontextlost", contextLost);
      pref.addEventListener("change", refresh);
      document.addEventListener("visibilitychange", refresh);
      resize();
      cleanup = () => {
        cancelAnimationFrame(frame);
        ro.disconnect();
        io.disconnect();
        pref.removeEventListener("change", refresh);
        document.removeEventListener("visibilitychange", refresh);
        canvas.removeEventListener("webglcontextlost", contextLost);
        geometry.dispose();
        material.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
        canvas.remove();
      };
    }
    void init().catch(() => {
      fallback.hidden = false;
    });
    return () => {
      disposed = true;
      cleanup();
      fallback.remove();
    };
  }, []);
  return <div ref={container} className="core-sculpture" aria-hidden="true" />;
}

export default function Core() {
  const [selected, select] = useState<number | null>(null);
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <div
      className="core-stage"
      aria-label="Núcleo tridimensional e agentes especializados"
      onKeyDown={(e) => {
        if (e.key === "Escape") select(null);
      }}
    >
      <svg className="core-orbits" viewBox="0 0 600 500" aria-hidden="true">
        <defs>
          <pattern
            id={id + "dots"}
            width="20"
            height="20"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1" cy="1" r=".7" fill="#648a95" opacity=".40" />
          </pattern>
        </defs>
        <rect width="600" height="500" fill={"url(#" + id + "dots)"} />
        <g fill="none" stroke="#80aeb8">
          <circle cx="300" cy="250" r="185" strokeOpacity=".12" />
          <circle
            cx="300"
            cy="250"
            r="172"
            strokeDasharray="1 7"
            strokeOpacity=".25"
          />
          <ellipse
            cx="300"
            cy="250"
            rx="220"
            ry="100"
            transform="rotate(-24 300 250)"
            strokeOpacity=".24"
          />
          <ellipse
            cx="300"
            cy="250"
            rx="206"
            ry="134"
            transform="rotate(36 300 250)"
            strokeOpacity=".10"
          />
        </g>
        {nodes.map((n) => (
          <g key={n.name}>
            <path
              d={n.path}
              fill="none"
              stroke="#4b8997"
              strokeOpacity=".65"
              strokeWidth=".85"
            />
            <path
              className="core-flow"
              d={n.path}
              fill="none"
              pathLength="100"
              stroke="#92fff2"
              strokeWidth="1.7"
              strokeDasharray="4 96"
              style={{ animationDelay: -n.x / 24 + "s" }}
            />
          </g>
        ))}
      </svg>
      <Sculpture />
      {nodes.map((n, i) => (
        <button
          type="button"
          key={n.name}
          className="core-node"
          style={{ left: n.x + "%", top: n.y + "%" }}
          aria-expanded={selected === i}
          onClick={() => select(selected === i ? null : i)}
        >
          <svg
            viewBox="0 0 22 22"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={n.icon} />
          </svg>
          {n.name}
        </button>
      ))}
      <div className="core-tooltip" aria-live="polite">
        {selected !== null && <span>{nodes[selected].task}</span>}
      </div>
    </div>
  );
}
