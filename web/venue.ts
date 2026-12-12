import * as T from "three";
import { position, columns } from "./layout";
import type { Show } from "./model";

type XYZ = [number, number, number];
type Shape = "box" | "ball" | "rod" | "light";
type Part = { matrix: T.Matrix4; color: T.Color };

// Batch the static architecture and crowd by geometry, not by seat or material colour.
function model() {
  const parts: Record<Shape, Part[]> = {
    box: [],
    ball: [],
    rod: [],
    light: [],
  };
  const transform = new T.Object3D();
  function add(
    kind: Shape,
    color: string,
    at: XYZ,
    size: XYZ,
    angle: XYZ = [0, 0, 0],
  ) {
    transform.position.set(...at);
    transform.scale.set(...size);
    transform.rotation.set(...angle);
    transform.updateMatrix();
    parts[kind].push({
      matrix: transform.matrix.clone(),
      color: new T.Color(color),
    });
  }
  function limb(color: string, a: XYZ, b: XYZ, width: number) {
    const start = new T.Vector3(...a),
      end = new T.Vector3(...b);
    transform.position.lerpVectors(start, end, 0.5);
    transform.quaternion.setFromUnitVectors(
      new T.Vector3(0, 1, 0),
      end.clone().sub(start).normalize(),
    );
    transform.scale.set(width, start.distanceTo(end) + width * 0.3, width);
    transform.updateMatrix();
    parts.rod.push({
      matrix: transform.matrix.clone(),
      color: new T.Color(color),
    });
  }
  function finish() {
    const group = new T.Group();
    for (const key of Object.keys(parts) as Shape[]) {
      const items = parts[key];
      if (!items.length) continue;
      const shape =
        key === "ball"
          ? new T.SphereGeometry(0.5, 12, 8)
          : key === "rod"
            ? new T.CylinderGeometry(0.5, 0.5, 1, 10)
            : new T.BoxGeometry();
      const mesh = new T.InstancedMesh(
        shape,
        key === "light"
          ? new T.MeshBasicMaterial()
          : new T.MeshLambertMaterial(),
        items.length,
      );
      items.forEach((item, i) => {
        mesh.setMatrixAt(i, item.matrix);
        mesh.setColorAt(i, item.color);
      });
      group.add(mesh);
    }
    return group;
  }
  return { add, limb, finish };
}
type Model = ReturnType<typeof model>;
const skin = ["#9e5738", "#efb589", "#87452f", "#c78660", "#ecad8b"];
const shirts = [
  "#496bc7",
  "#777a94",
  "#d46858",
  "#b1aecc",
  "#5d439c",
  "#297b88",
  "#953657",
];

function fan(
  m: Model,
  x: number,
  y: number,
  z: number,
  i: number,
  focus = false,
) {
  const face = skin[i % skin.length],
    shirt = focus ? "#cdff36" : shirts[i % shirts.length];
  const hair = ["#311f22", "#171521", "#572d26", "#241b1c"][i % 4];
  for (const s of [-1, 1]) {
    const knee: XYZ = [x + s * 0.115, y + 0.49, z - 0.39];
    m.limb("#23243e", [x + s * 0.1, y + 0.48, z], knee, 0.155);
    m.limb("#23243e", knee, [x + s * 0.14, y + 0.12, z - 0.46], 0.116);
    m.add(
      "ball",
      "#eceaf0",
      [x + s * 0.14, y + 0.08, z - 0.54],
      [0.145, 0.12, 0.28],
    );
    const up = focus || (i + s * 7) % 9 === 0;
    const shoulder: XYZ = [x + s * 0.19, y + 0.96, z];
    const elbow: XYZ = [
      x + s * (up ? 0.35 : 0.255),
      y + (up ? 1.16 : 0.7),
      z - 0.08,
    ];
    const hand: XYZ = [
      x + s * (up ? 0.26 : 0.22),
      y + (up ? 1.44 : 0.71),
      z - (up ? 0.19 : 0.34),
    ];
    m.limb(shirt, shoulder, elbow, 0.116);
    m.limb(face, elbow, hand, 0.083);
    m.add("ball", face, hand, [0.095, 0.14, 0.083]);
  }
  m.add("ball", shirt, [x, y + 0.76, z], [0.5, 0.66, 0.31]);
  m.add("rod", face, [x, y + 1.05, z], [0.135, 0.18, 0.14]);
  m.add("ball", face, [x, y + 1.21, z - 0.025], [0.26, 0.327, 0.28]);
  m.add("ball", hair, [x, y + 1.3, z], [0.29, 0.215, 0.305]);
  m.add("ball", hair, [x, y + 1.215, z + 0.068], [0.27, 0.24, 0.185]);
  if (i % 3 === 0)
    m.add("ball", hair, [x, y + 1.39, z + 0.06], [0.16, 0.16, 0.16]);
}
function seats(
  m: Model,
  capacity: number,
  sport: boolean,
  seat: number,
  behind: boolean,
) {
  const row = Math.floor((seat - 1) / columns);
  const first = Math.max(0, row - 16),
    last = Math.min(Math.ceil(capacity / columns), row + 6);
  for (let r = first; r < last; r++) {
    const { floor: y, z } = position(r * columns + 1, sport);
    m.add("box", "#28243f", [0, y - 0.16, z], [13, 0.32, 1.1]);
    for (const side of [-1, 1])
      m.add(
        "light",
        "#ffb55e",
        [side * 2.73, y + 0.01, z - 0.5],
        [0.52, 0.018, 0.032],
      );
    for (let c = 1; c <= columns; c++) {
      const n = r * columns + c;
      if (n > capacity) break;
      const { x } = position(n, sport);
      const fabric = n === seat ? "#b8e24d" : "#523466";
      m.add("box", fabric, [x, y + 0.4, z], [0.55, 0.105, 0.49]);
      m.add(
        "box",
        fabric,
        [x, y + 0.68, z + 0.208],
        [0.57, 0.62, 0.116],
        [-0.1, 0, 0],
      );
      m.add("box", "#151329", [x, y + 0.195, z], [0.23, 0.39, 0.21]);
      for (const s of [-1, 1])
        m.add(
          "box",
          "#201e2f",
          [x + 0.302 * s, y + 0.625, z],
          [0.065, 0.07, 0.5],
        );
      const inCameraPath =
        behind && r === row + 1 && Math.abs(x - position(seat, sport).x) < 1.1;
      if (n !== seat && n % 7 !== 0 && !inCameraPath) fan(m, x, y, z, n * 13);
    }
  }
}
function performer(
  m: Model,
  x: number,
  y: number,
  z: number,
  shirt: string,
  guitar = false,
) {
  const skin = "#c98863";
  for (const s of [-1, 1]) {
    m.limb(
      "#181533",
      [x + s * 0.12, y + 0.85, z],
      [x + s * 0.21, y + 0.08, z + 0.04 * s],
      0.168,
    );
    m.add(
      "ball",
      "#e2dfee",
      [x + s * 0.21, y + 0.08, z + 0.08],
      [0.18, 0.13, 0.305],
    );
    m.limb(
      shirt,
      [x + s * 0.19, y + 1.34, z],
      [x + s * 0.34, y + 1.13, z + 0.13],
      0.13,
    );
    const hand: XYZ = guitar
      ? [
          x + s * (s * x > 0 ? 0.51 : 0.06),
          y + (s * x > 0 ? 1.17 : 1.01),
          z + 0.365,
        ]
      : [x + s * 0.08, y + (s === 1 ? 1.52 : 1.22), z + 0.24];
    m.limb(skin, [x + s * 0.34, y + 1.13, z + 0.13], hand, 0.092);
    m.add("ball", skin, hand, [0.113, 0.12, 0.102]);
    m.add(
      "ball",
      "#251932",
      [x + s * 0.054, y + 1.604, z + 0.14],
      [0.032, 0.045, 0.023],
    );
    m.add("ball", skin, [x + s * 0.135, y + 1.58, z], [0.046, 0.079, 0.062]);
  }
  m.add("ball", shirt, [x, y + 1.12, z], [0.55, 0.76, 0.34]);
  m.add("rod", skin, [x, y + 1.43, z], [0.15, 0.17, 0.13]);
  m.add("ball", skin, [x, y + 1.59, z], [0.28, 0.36, 0.3]);
  m.add("ball", "#201324", [x, y + 1.71, z - 0.036], [0.32, 0.222, 0.34]);
  m.add("ball", "#432134", [x, y + 1.526, z + 0.145], [0.069, 0.03, 0.017]);
  m.add(
    "ball",
    "#201324",
    [x - 0.082, y + 1.72, z + 0.069],
    [0.178, 0.142, 0.174],
  );
}

function concert(m: Model, scene: T.Scene, show: Show) {
  const accent = show.art === 0 || show.art === 4 ? "#aa53ff" : "#ff4f24";
  m.add("box", "#242031", [0, 0.55, 0], [15, 1.1, 5]);
  m.add("light", accent, [0, 1.07, 2.51], [15, 0.045, 0.05]);
  m.add("box", "#0f0e1f", [0, 3.64, -2.42], [14, 5.4, 0.2]);
  for (const side of [-1, 1]) {
    m.add("box", "#19152a", [side * 8, 3, 2], [1, 7, 13]);
    for (let j = 0; j < 7; j++) {
      m.add(
        "box",
        "#17172a",
        [side * 5.8, 1.52 + j * 0.48, 0.32],
        [0.97, 0.45, 0.68],
      );
      m.add(
        "light",
        "#9998b9",
        [side * 5.8, 1.48 + j * 0.48, 0.67],
        [0.67, 0.018, 0.015],
      );
      m.add(
        "light",
        j % 2 ? accent : "#ffc784",
        [side * (4.45 + j * 0.39), 3.4, -2.18],
        [0.12, 4 - j * 0.17, 0.03],
      );
    }
    for (let j = 0; j < 18; j++)
      m.add(
        "light",
        j % 2 ? "#644bc6" : "#ffa350",
        [side * 6.6, 2.8 + j * 0.21, 3 + j * 1.1],
        [0.06, 0.04, 0.85],
      );
  }
  for (let i = 0; i < 3; i++) {
    m.add("box", "#35294b", [0, 6.08 + i * 0.16, -0.45], [15, 0.054, 0.08]);
    for (let x = -7; x <= 7; x += 0.5)
      m.add(
        "box",
        "#63617e",
        [x, 6.24, -0.45],
        [0.046, 0.55, 0.055],
        [0, 0, 0.88],
      );
  }
  const texture = new T.TextureLoader().load(
    show.art === -1 ? "/spotlight.webp" : "/events.webp",
  );
  texture.colorSpace = T.SRGBColorSpace;
  if (show.art >= 0) {
    texture.repeat.set(0.493, 0.327);
    texture.offset.set(
      (show.art % 2) * 0.5 + 0.003,
      (2 - Math.floor(show.art / 2)) / 3 + 0.003,
    );
  }
  const screen = new T.Mesh(
    new T.PlaneGeometry(8.7, 3.92),
    new T.MeshBasicMaterial({ map: texture }),
  );
  screen.position.set(0, 3.62, -2.29);
  scene.add(screen);
  performer(m, 0, 1.1, 1, "#f9c771");
  m.add("rod", "#c9bbce", [0.07, 1.86, 1.3], [0.025, 1.52, 0.025]);
  m.add("ball", "#242535", [0.07, 2.64, 1.25], [0.1, 0.09, 0.22]);
  if (show.category !== "Comedy") {
    for (const s of [-1, 1]) {
      performer(m, s * 2.75, 1.1, -0.18, s === 1 ? "#71cffe" : "#e85f4f", true);
      m.add("ball", "#4f233a", [s * 2.75, 2.07, 0.065], [0.51, 0.44, 0.21]);
      m.limb("#d29466", [s * 2.72, 2.07, 0.13], [s * 3.57, 2.39, 0.13], 0.085);
      m.add("ball", "#1c132a", [s * 2.81, 2.1, 0.18], [0.14, 0.14, 0.04]);
      m.add(
        "box",
        "#d29466",
        [s * 3.58, 2.39, 0.13],
        [0.175, 0.113, 0.081],
        [0, 0, s * 0.34],
      );
      m.add("box", "#ffe4b7", [s * 2.655, 2.03, 0.17], [0.035, 0.13, 0.02]);
    }
    m.add(
      "rod",
      "#1a132f",
      [-1.25, 1.5, -1],
      [0.81, 0.55, 0.81],
      [Math.PI / 2, 0, 0],
    );
    for (const x of [-1.86, -0.71]) {
      m.add("rod", "#c6ccde", [x, 1.75, -1], [0.025, 1.32, 0.025]);
      m.add("rod", "#e5b25d", [x, 2.4, -1], [0.62, 0.04, 0.62]);
    }
  }
  const beams: T.Group[] = [];
  const glow = document.createElement("canvas");
  glow.width = glow.height = 128;
  const ctx = glow.getContext("2d")!;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [p, a] of [
    [0, 1],
    [0.09, 0.76],
    [0.26, 0.24],
    [0.55, 0.08],
    [1, 0],
  ])
    gradient.addColorStop(p, `rgba(255,255,255,${a})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const halo = new T.CanvasTexture(glow);
  for (let i = 0; i < 11; i++) {
    const x = (i - 5) * 1.28;
    const color = i % 3 === 0 ? "#ffe4b1" : i % 3 === 1 ? accent : "#8d6dff";
    m.add("rod", "#252337", [x, 5.93, -0.45], [0.37, 0.4, 0.37]);
    m.add("light", color, [x, 5.756, -0.37], [0.31, 0.095, 0.31]);
    const pivot = new T.Group();
    pivot.position.set(x, 5.77, -0.4);
    const flare = new T.Sprite(
      new T.SpriteMaterial({
        map: halo,
        color,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    );
    flare.scale.set(2.4, 2.4, 1);
    flare.position.z = 0.26;
    pivot.add(flare);
    const cone = new T.CylinderGeometry(0.09, 0.92, 7, 20, 6, true);
    const fade = [];
    for (let j = 0; j < cone.attributes.uv.count; j++)
      fade.push(1, 1, 1, Math.pow(cone.attributes.uv.getY(j), 1.3));
    cone.setAttribute("color", new T.Float32BufferAttribute(fade, 4));
    const ray = new T.Mesh(
      cone,
      new T.MeshBasicMaterial({
        color,
        vertexColors: true,
        transparent: true,
        opacity: 0.18,
        blending: T.AdditiveBlending,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    );
    ray.position.y = -3.5;
    pivot.add(ray);
    scene.add(pivot);
    beams.push(pivot);
  }
  return beams;
}
function stadium(m: Model) {
  m.add("rod", "#238143", [0, -0.18, 0], [89, 0.34, 89]);
  for (let i = -7; i <= 7; i++)
    m.add(
      "box",
      i % 2 ? "#368b4c" : "#418f4e",
      [i * 5, 0, 0],
      [5, 0.02, Math.sqrt(40 ** 2 - (i * 5) ** 2) * 2],
    );
  m.add("box", "#d3b37a", [0, 0.03, 0], [3.5, 0.06, 21]);
  for (const s of [-1, 1]) {
    m.add("box", "#ffffff", [0, 0.069, s * 9], [4, 0.016, 0.09]);
    for (const x of [-0.15, 0, 0.15])
      m.add("rod", "#fff5cc", [x, 0.42, s * 10], [0.055, 0.84, 0.055]);
    performer(m, s * 0.74, 0.06, s * 9, "#5ccaff");
  }
  for (let i = 0; i < 96; i++) {
    const a = (i * Math.PI) / 48;
    const x = Math.sin(a),
      z = Math.cos(a);
    if (z < 0.98) {
      m.add("box", "#30365a", [46 * x, 4.7, 46 * z], [3.1, 10, 4], [0, a, 0]);
      for (let j = 1; j <= 6; j++)
        m.add(
          "light",
          j % 2 ? "#49727c" : "#91c4d6",
          [43.91 * x, 2 + j, 43.91 * z],
          [2.9, 0.09, 0.09],
          [0, a, 0],
        );
      if (i % 12 === 6) {
        m.add("rod", "#6e7685", [46 * x, 14, 46 * z], [0.4, 14, 0.4]);
        m.add("light", "#d1ffff", [46 * x, 21, 46 * z], [6, 3, 0.6], [0, a, 0]);
      }
    }
  }
  for (let j = 0; j < 10; j++)
    performer(
      m,
      Math.sin(j * 2.4) * (j + 15),
      0.02,
      Math.cos(j * 2.4) * 21,
      "#ff8d4c",
    );
}

export function createVenue(canvas: HTMLCanvasElement, show: Show) {
  const sport = show.category === "Sports";
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  const scene = new T.Scene();
  scene.background = new T.Color(sport ? "#132851" : "#100c20");
  scene.fog = new T.FogExp2(
    sport ? "#485985" : "#231134",
    sport ? 0.005 : 0.021,
  );
  const camera = new T.PerspectiveCamera(57, 1, 0.055, 1300);
  scene.add(new T.HemisphereLight(0xffebfc, 0x7361b3, sport ? 2.25 : 1.45));
  const key = new T.DirectionalLight(0xffdac9, 2.1);
  key.position.set(-2, 6, 5);
  scene.add(key);
  const rim = new T.DirectionalLight(0x8066ff, 2.2);
  rim.position.set(1, 2, -4);
  scene.add(rim);
  const set = model();
  const beams = sport ? [] : concert(set, scene, show);
  if (sport) stadium(set);
  scene.add(set.finish());
  const particles = new T.BufferGeometry();
  const dots = Array.from({ length: 750 }, () => [
    (Math.random() - 0.5) * 15,
    Math.random() * 6,
    Math.random() * 4 - 1,
  ]).flat();
  particles.setAttribute("position", new T.Float32BufferAttribute(dots, 3));
  const sparks = new T.Points(
    particles,
    new T.PointsMaterial({
      size: 0.023,
      color: 0xffd29a,
      transparent: true,
      opacity: 0.78,
    }),
  );
  if (!sport) scene.add(sparks);
  const body = model();
  fan(body, 0, 0, 0, 5, true);
  const viewer = body.finish();
  scene.add(viewer);
  let audience: T.Group | undefined;
  let current = 0,
    third = false,
    yaw = 0,
    pitch = 0,
    zoom = 1,
    paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const origin = new T.Vector3();
  function aim() {
    const { x, z, floor } = position(current, sport);
    viewer.visible = third;
    viewer.position.set(x, floor, z);
    camera.position.set(
      x + (third ? 0.49 : 0),
      floor + (third ? 1.81 : 1.26),
      z + (third ? 1.84 : 0),
    );
    origin.set(0, sport ? 0 : 2.48, 0);
    camera.lookAt(origin);
    if (third) camera.rotateX(sport ? -0.01 : -0.18);
    camera.rotateY(yaw);
    camera.rotateX(pitch);
    camera.zoom = zoom * (third ? 0.85 : 1);
    camera.updateProjectionMatrix();
  }
  function dispose(group: T.Object3D) {
    group.traverse((child) => {
      if (child instanceof T.Sprite) {
        child.material.map?.dispose();
        child.material.dispose();
      }
      if (child instanceof T.Mesh || child instanceof T.Points) {
        child.geometry.dispose();
        child.material.map?.dispose();
        child.material.dispose();
        if (child instanceof T.InstancedMesh) child.dispose();
      }
    });
  }
  function move(n: number, behind: boolean) {
    if (n !== current || third !== behind) {
      if (audience) {
        scene.remove(audience);
        dispose(audience);
      }
      const crowd = model();
      seats(crowd, show.seats, sport, n, behind);
      audience = crowd.finish();
      scene.add(audience);
      current = n;
    }
    third = behind;
    yaw = pitch = 0;
    zoom = 1;
    aim();
  }
  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (w && h) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = w / h < 1 ? 83 : 55;
      aim();
    }
  });
  resize.observe(canvas);
  let last = 0,
    elapsed = 0,
    frame = 0;
  function draw(ms: number) {
    frame = requestAnimationFrame(draw);
    if (ms - last < 32) return;
    if (!paused) elapsed += Math.min(70, ms - last) / 1000;
    last = ms;
    beams.forEach((b, i) => {
      b.rotation.z = 0.42 * Math.sin(elapsed * 0.86 + i * 1.9);
      b.rotation.x = -0.48 + 0.29 * Math.sin(elapsed + i);
    });
    viewer.rotation.z = Math.sin(elapsed * 3) * 0.052;
    sparks.position.y = 0.28 * Math.sin(elapsed);
    renderer.render(scene, camera);
    canvas.dataset.ready = "true";
    canvas.dataset.view = third ? "avatar" : "seat";
  }
  frame = requestAnimationFrame(draw);
  return {
    move,
    pan: (dx: number, dy: number) => {
      yaw += dx * 0.005;
      pitch = T.MathUtils.clamp(pitch + dy * 0.004, -0.86, 0.75);
      aim();
    },
    zoom: (d: number) => {
      zoom = T.MathUtils.clamp(zoom + d, 0.8, 2.5);
      aim();
    },
    pause: (p: boolean) => {
      paused = p;
    },
    destroy: () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      dispose(scene);
      if (sport) dispose(sparks);
      renderer.dispose();
    },
  };
}
