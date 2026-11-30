"use client";

import "../styles/office.css";

import { useEffect, useRef, useState } from "react";
import type * as Three from "three";

import { MARCA as brand } from "@/constants/marca";

const departments = [
  {
    name: "Compras",
    task: "Comparando propostas",
    detail:
      "O agente confronta preços, prazos e condições de três fornecedores fictícios.",
    color: "#65ded2",
  },
  {
    name: "Vendas",
    task: "Acompanhando pedidos",
    detail:
      "O agente revisa o andamento dos pedidos e organiza os próximos contatos comerciais.",
    color: "#68acff",
  },
  {
    name: "Financeiro",
    task: "Conferindo o fluxo de caixa",
    detail:
      "O agente compara recebimentos previstos e despesas da semana simulada.",
    color: "#b299ff",
  },
  {
    name: "Marketing",
    task: "Preparando uma campanha",
    detail:
      "O agente reúne as peças da campanha e revisa o calendário editorial.",
    color: "#eeaab8",
  },
  {
    name: "Atendimento",
    task: "Organizando solicitações",
    detail:
      "O agente identifica a prioridade das mensagens e prepara respostas para revisão.",
    color: "#e7c487",
  },
  {
    name: "Operações",
    task: "Distribuindo tarefas",
    detail:
      "O agente acompanha dependências e atualiza a ordem das atividades entre equipes.",
    color: "#85b9cd",
  },
];

async function createOffice(
  host: HTMLDivElement,
  selected: { current: number },
  select: (i: number) => void,
  cancelled: () => boolean,
) {
  const T = await import("three");
  if (cancelled()) return;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", {
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  });
  if (!context) throw new Error("WebGL indisponível");
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));
  renderer.setClearColor(0, 0);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  host.appendChild(renderer.domElement);
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-9, 9, 7, -7, 0.1, 80);
  camera.position.set(12, 14, 18);
  camera.lookAt(0, 0.2, 0);
  scene.add(new T.HemisphereLight(0xe0f6ff, 0x48577b, 2));
  const key = new T.DirectionalLight(0xdcf3ff, 3);
  key.position.set(-6, 12, 8);
  scene.add(key);
  const rim = new T.DirectionalLight(0x7184ff, 2.6);
  rim.position.set(6, 7, -6);
  scene.add(rim);
  const std = (color: string, metalness = 0.3) =>
    new T.MeshStandardMaterial({ color, metalness, roughness: 0.43 });
  const glow = (color: string) => new T.MeshBasicMaterial({ color });
  const steel = std("#3f5667"),
    base = std("#1b3042"),
    white = std("#b2c8d4"),
    dark = std("#172534"),
    shell = std("#7893a4"),
    visor = std("#172d3d", 0.7);
  const cube = new T.BoxGeometry(1, 1, 1),
    sphere = new T.SphereGeometry(1, 24, 16),
    drum = new T.CylinderGeometry(1, 1, 1, 48);
  function piece(
    parent: Three.Object3D,
    geometry: Three.BufferGeometry,
    mat: Three.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const m = new T.Mesh(geometry, mat);
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    parent.add(m);
    return m;
  }
  function limb(
    parent: Three.Object3D,
    a: number[],
    b: number[],
    r: number,
    mat: Three.Material,
  ) {
    const start = new T.Vector3(...a),
      end = new T.Vector3(...b),
      axis = end.clone().sub(start);
    const mesh = piece(parent, drum, mat, 0, 0, 0, r, axis.length(), r);
    mesh.position.copy(start.add(end).multiplyScalar(0.5));
    mesh.quaternion.setFromUnitVectors(
      new T.Vector3(0, 1, 0),
      axis.normalize(),
    );
  }
  piece(scene, drum, base, 0, -0.27, 0, 5.85, 0.3, 5.85);
  piece(scene, drum, steel, 0, -0.45, 0, 5.78, 0.08, 5.78);
  const orbit = (radius: number, y: number, mat: Three.Material) => {
    const ring = new T.Mesh(new T.TorusGeometry(radius, 0.015, 6, 120), mat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    scene.add(ring);
    return ring;
  };
  orbit(5.62, -0.1, steel);
  orbit(5.48, -0.1, steel);
  piece(scene, drum, steel, 0, 0.04, 0, 0.85, 0.33, 0.85);
  piece(scene, drum, dark, 0, 0.22, 0, 0.7, 0.1, 0.7);
  const teal = glow("#83e3ed");
  orbit(0.66, 0.28, teal);
  const core = piece(
    scene,
    new T.IcosahedronGeometry(0.47, 1),
    std("#71dedb", 0.65),
    0,
    0.92,
    0,
    1,
    1,
    1,
  );
  const coreEdges = new T.LineSegments(
    new T.EdgesGeometry(core.geometry),
    new T.LineBasicMaterial({ color: "#cbffff" }),
  );
  core.add(coreEdges);
  const halo = new T.Mesh(new T.TorusGeometry(0.68, 0.013, 6, 80), teal);
  halo.position.y = 0.88;
  halo.rotation.x = 1.02;
  scene.add(halo);
  const stations: Three.Group[] = [],
    heads: Three.Group[] = [],
    hands: Three.Mesh[] = [],
    packets: Three.Mesh[] = [],
    paths: Three.Vector3[] = [],
    highlights: Three.Mesh[] = [];
  const picks: Three.Object3D[] = [];
  departments.forEach((dep, i) => {
    const angle = (i * Math.PI) / 3 + 0.28;
    const axis = new T.Vector3(Math.cos(angle), 0, Math.sin(angle));
    paths.push(axis);
    const station = new T.Group();
    station.position.copy(axis).multiplyScalar(3.76);
    station.rotation.y = Math.PI / 2 - angle;
    scene.add(station);
    stations.push(station);
    const color = glow(dep.color);
    limb(
      scene,
      [axis.x * 0.85, -0.085, axis.z * 0.85],
      [axis.x * 3.72, -0.085, axis.z * 3.72],
      0.025,
      steel,
    );
    packets.push(piece(scene, sphere, color, 0, 0, 0, 0.055, 0.045, 0.055));
    piece(station, cube, steel, 0, -0.01, 0, 2.65, 0.18, 2.58);
    piece(station, cube, base, 0, 0.104, 0, 2.58, 0.05, 2.51);
    const highlight = piece(
      station,
      cube,
      color,
      0,
      0.1,
      1.3,
      2.4,
      0.026,
      0.026,
    );
    highlights.push(highlight);
    // Low glass partitions retain the view across the office floor.
    const divider = new T.MeshStandardMaterial({
      color: "#72a7b6",
      transparent: true,
      opacity: 0.15,
      roughness: 0.22,
      metalness: 0.32,
      depthWrite: false,
    });
    piece(station, cube, divider, -1.22, 0.77, -0.24, 0.025, 1.28, 1.74);
    for (const z of [-1.1, 0.62]) {
      piece(station, cube, steel, -1.22, 0.75, z, 0.045, 1.25, 0.045);
    }
    piece(station, cube, shell, -1.22, 1.41, -0.24, 0.035, 0.028, 1.76);
    piece(station, cube, color, -1.22, 0.3, -0.24, 0.04, 0.016, 1.72);
    // Work surface, frame, terminal stand and two instruments.
    piece(station, cube, white, 0, 0.84, -0.35, 2.16, 0.1, 0.83);
    for (const x of [-0.83, 0.83])
      piece(station, cube, shell, x, 0.47, -0.36, 0.09, 0.67, 0.62);
    piece(station, cube, steel, 0, 0.99, -0.54, 0.13, 0.23, 0.12);
    piece(station, cube, dark, 0, 1.35, -0.55, 1.5, 0.75, 0.085);
    piece(station, cube, visor, 0, 1.35, -0.494, 1.39, 0.64, 0.025);
    for (let j = 0; j < 5; j++) {
      const h = 0.11 + ((j * 7 + i * 3) % 9) * 0.035;
      piece(
        station,
        cube,
        color,
        -0.52 + j * 0.13,
        1.12 + h / 2,
        -0.469,
        0.068,
        h,
        0.012,
      );
    }
    for (let j = 0; j < 4; j++)
      piece(
        station,
        cube,
        j === 0 ? color : shell,
        0.35,
        1.52 - j * 0.09,
        -0.47,
        0.41 - j * 0.053,
        0.021,
        0.012,
      );
    piece(station, cube, steel, 0, 0.911, -0.03, 0.75, 0.03, 0.22);
    // A translucent telemetry pane floats above the small side projector.
    piece(station, drum, steel, 0.85, 0.93, -0.18, 0.115, 0.07, 0.115);
    const panel = new T.Group();
    panel.position.set(0.88, 1.21, -0.17);
    panel.rotation.y = -0.35;
    station.add(panel);
    const glass = new T.MeshBasicMaterial({
      color: dep.color,
      transparent: true,
      opacity: 0.19,
      depthWrite: false,
      side: T.DoubleSide,
    });
    piece(panel, cube, glass, 0, 0, 0, 0.32, 0.28, 0.018);
    for (let line = 0; line < 3; line++)
      piece(
        panel,
        cube,
        color,
        -0.02,
        0.07 - line * 0.061,
        0.013,
        0.22 - line * 0.034,
        0.01,
        0.01,
      );
    // Seated synthetic operator with articulated arms and a wraparound visor.
    piece(station, drum, dark, 0, 0.36, 0.67, 0.15, 0.42, 0.15);
    piece(station, cube, steel, 0, 0.57, 0.68, 0.61, 0.15, 0.55);
    piece(station, cube, shell, 0, 0.85, 0.91, 0.58, 0.65, 0.1);
    piece(station, sphere, white, 0, 0.96, 0.54, 0.29, 0.36, 0.19);
    const head = new T.Group();
    head.position.set(0, 1.45, 0.51);
    station.add(head);
    heads.push(head);
    piece(head, sphere, white, 0, 0, 0, 0.238, 0.25, 0.22);
    piece(head, sphere, visor, 0, 0.008, -0.12, 0.222, 0.122, 0.145);
    piece(head, cube, color, 0, 0.022, -0.26, 0.14, 0.023, 0.014);
    for (const sign of [-1, 1]) {
      limb(
        station,
        [sign * 0.14, 0.64, 0.5],
        [sign * 0.16, 0.58, 0.15],
        0.095,
        white,
      );
      limb(
        station,
        [sign * 0.16, 0.58, 0.15],
        [sign * 0.16, 0.26, 0.1],
        0.072,
        steel,
      );
      piece(station, sphere, dark, sign * 0.16, 0.22, 0.04, 0.1, 0.068, 0.15);
      limb(
        station,
        [sign * 0.265, 1.13, 0.49],
        [sign * 0.35, 0.93, 0.33],
        0.068,
        shell,
      );
      piece(
        station,
        sphere,
        dark,
        sign * 0.35,
        0.93,
        0.33,
        0.078,
        0.078,
        0.078,
      );
      limb(
        station,
        [sign * 0.35, 0.93, 0.33],
        [sign * 0.23, 0.95, 0.105],
        0.056,
        white,
      );
      hands.push(
        piece(
          station,
          sphere,
          shell,
          sign * 0.23,
          0.95,
          0.095,
          0.074,
          0.048,
          0.082,
        ),
      );
    }
    station.traverse((obj) => {
      obj.userData.department = i;
      if (obj instanceof T.Mesh) picks.push(obj);
    });
  });
  // Batch stationary furniture by geometry and finish. Animated joints remain independent.
  scene.updateMatrixWorld(true);
  const moving = new Set<Three.Object3D>([...hands, ...highlights]);
  for (const head of heads) head.traverse((part) => moving.add(part));
  const batches = new Map<string, Three.Mesh[]>();
  const selectable: Three.Object3D[] = [];
  for (const part of picks) {
    if (
      !(part instanceof T.Mesh) ||
      moving.has(part) ||
      part.material.transparent
    ) {
      selectable.push(part);
      continue;
    }
    const key = part.geometry.uuid + part.material.uuid;
    const batch = batches.get(key);
    if (batch) batch.push(part);
    else batches.set(key, [part]);
  }
  for (const batch of batches.values()) {
    const first = batch[0];
    const instances = new T.InstancedMesh(
      first.geometry,
      first.material,
      batch.length,
    );
    instances.userData.departments = batch.map((part, index) => {
      instances.setMatrixAt(index, part.matrixWorld);
      part.removeFromParent();
      return part.userData.department;
    });
    instances.instanceMatrix.needsUpdate = true;
    scene.add(instances);
    selectable.push(instances);
  }
  const picker = new T.Raycaster();
  const cursor = new T.Vector2();
  function target(e: PointerEvent) {
    const r = renderer.domElement.getBoundingClientRect();
    cursor.set(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      1 - ((e.clientY - r.top) / r.height) * 2,
    );
    picker.setFromCamera(cursor, camera);
    const hit = picker.intersectObjects(selectable, false)[0];
    if (!hit) return undefined;
    return hit.instanceId === undefined
      ? hit.object.userData.department
      : hit.object.userData.departments[hit.instanceId];
  }
  const click = (e: PointerEvent) => {
    const hit = target(e);
    if (typeof hit === "number") select(hit);
  };
  const move = (e: PointerEvent) => {
    renderer.domElement.style.cursor =
      target(e) === undefined ? "default" : "pointer";
  };
  renderer.domElement.addEventListener("pointerup", click);
  renderer.domElement.addEventListener("pointermove", move);
  let frame = 0,
    time = 0,
    prev = 0,
    visible = false;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  function draw(now: number) {
    frame = 0;
    if (!visible || document.hidden) return;
    if (prev) time += Math.min(now - prev, 60) / 1000;
    prev = now;
    halo.rotation.z = time * 0.28;
    core.rotation.y = time * 0.23;
    core.position.y = 0.88 + Math.sin(time * 1.12) * 0.05;
    stations.forEach((_, i) => {
      heads[i].rotation.y = Math.sin(time * 0.72 + i) * 0.13;
      hands[2 * i].position.y = 0.95 + Math.sin(time * 3.2 + i) * 0.023;
      hands[2 * i + 1].position.y = 0.95 + Math.cos(time * 2.8 + i) * 0.018;
      packets[i].position
        .copy(paths[i])
        .multiplyScalar(0.85 + ((time * 0.34 + i * 0.17) % 1) * 2.25);
      packets[i].position.y = -0.04;
      highlights[i].scale.y = i === selected.current ? 0.11 : 0.026;
    });
    renderer.render(scene, camera);
    if (!reduce.matches) frame = requestAnimationFrame(draw);
  }
  const refresh = () => {
    cancelAnimationFrame(frame);
    prev = 0;
    frame = requestAnimationFrame(draw);
  };
  const resize = new ResizeObserver(() => {
    const { width, height } = host.getBoundingClientRect();
    if (!width || !height) return;
    const aspect = width / height,
      half = Math.max(3.9, 6.4 / aspect);
    camera.top = half;
    camera.bottom = -half;
    camera.left = -half * aspect;
    camera.right = half * aspect;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    refresh();
  });
  resize.observe(host);
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    refresh();
  });
  observer.observe(host);
  host.addEventListener("office-selection", refresh);
  document.addEventListener("visibilitychange", refresh);
  reduce.addEventListener("change", refresh);
  return () => {
    resize.disconnect();
    observer.disconnect();
    cancelAnimationFrame(frame);
    document.removeEventListener("visibilitychange", refresh);
    reduce.removeEventListener("change", refresh);
    host.removeEventListener("office-selection", refresh);
    renderer.domElement.removeEventListener("pointerup", click);
    renderer.domElement.removeEventListener("pointermove", move);
    const geos = new Set<Three.BufferGeometry>(),
      mats = new Set<Three.Material>();
    scene.traverse((obj) => {
      if (obj instanceof T.InstancedMesh) obj.dispose();
      if (obj instanceof T.Mesh || obj instanceof T.LineSegments) {
        geos.add(obj.geometry);
        for (const m of Array.isArray(obj.material)
          ? obj.material
          : [obj.material])
          mats.add(m);
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    renderer.dispose();
    renderer.domElement.remove();
  };
}

export default function Office() {
  const [active, setActive] = useState(0),
    [fallback, setFallback] = useState(false);
  const host = useRef<HTMLDivElement>(null),
    current = useRef(active);
  useEffect(() => {
    current.current = active;
    host.current?.dispatchEvent(new Event("office-selection"));
  }, [active]);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false,
      dispose: (() => void) | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        createOffice(el, current, setActive, () => cancelled)
          .then((fn) => {
            if (cancelled) fn?.();
            else dispose = fn;
          })
          .catch(() => {
            if (!cancelled) setFallback(true);
          });
      },
      { rootMargin: "180px" },
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
      dispose?.();
    };
  }, []);
  const dep = departments[active];
  return (
    <section id="ambiente" className="office-section">
      <div className="office-heading">
        <div>
          <span className="office-kicker">Ambiente virtual</span>
          <h2>Uma operação conectada.</h2>
        </div>
        <p>
          Explore os departamentos e acompanhe o trabalho que {brand} coordena
          em cada estação.
        </p>
      </div>
      <div className="office-layout">
        <div className="office-stage">
          <div className="office-stage-caption">
            <i /> Estações de trabalho <span>Simulação</span>
          </div>
          <div ref={host} className="office-canvas" aria-hidden="true" />
          {fallback && (
            <div className="office-map">
              {departments.map((d, i) => (
                <button
                  key={d.name}
                  onClick={() => setActive(i)}
                  aria-pressed={i === active}
                >
                  {d.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="office-controls">
          <h3>Departamentos</h3>
          <div className="office-options">
            {departments.map((d, i) => (
              <button
                type="button"
                key={d.name}
                onClick={() => setActive(i)}
                aria-pressed={active === i}
              >
                <i style={{ background: d.color }} />
                {d.name}
                <span aria-hidden="true">↗</span>
              </button>
            ))}
          </div>
          <div className="office-detail" aria-live="polite">
            <small>Atividade simulada</small>
            <strong>{dep.task}</strong>
            <p>{dep.detail}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
