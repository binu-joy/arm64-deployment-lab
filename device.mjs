import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';

const host = document.querySelector("#scene");
const controls = document.querySelector("#view-controls");
const guide = document.querySelector("#scene-guide");
const hotspots = document.querySelector("#hotspots");
const explode = document.querySelector("#explode");
const state = document.querySelector("#device-status");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
let renderer;

try {
  renderer = new THREE.WebGLRenderer({antialias: true, alpha: true});
} catch {
  // The HTML board remains visible when WebGL is unavailable.
}

// Status light colours for each lab stage: amber idle, red mismatch, lime while flashing, green once running.
const LIGHT = {
  idle: {color: 0xd7a653, emissive: 0xa45c19, intensity: 0.8},
  fail: {color: 0xff6a55, emissive: 0xe0301c, intensity: 2.6},
  flash: {color: 0xe6ff8a, emissive: 0xb6e83a, intensity: 2.2},
  run: {color: 0xc8f883, emissive: 0x6fd62a, intensity: 2.6}
};

if (renderer) mountBoard(renderer);

async function mountBoard(renderer) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 50);
  const board = new THREE.Group();
  const initial = {azimuth: 0.44, elevation: 0.60, radius: 8.35};
  const view = {...initial};
  const projection = new THREE.Vector3();
  const surface = renderer.domElement;
  let explosionFrame = 0;
  let loopFrame = 0;
  let drag;

  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  board.rotation.y = -0.43;
  scene.add(board, new THREE.HemisphereLight(0xe0fff0, 0x334739, 1.2));
  const key = new THREE.DirectionalLight(0xfff4db, 2.4);
  key.position.set(-3, 5, 4);
  const rim = new THREE.DirectionalLight(0xb8ffd8, 1.4);
  rim.position.set(4, 2.5, -4);
  const glow = new THREE.PointLight(LIGHT.idle.emissive, 0, 3.2, 2);
  scene.add(key, rim, glow);

  const model = await loadModel(board).catch(() => buildProcedural(board));
  const {processor, portLayer, mount, ledMaterials, traceMaterials} = model;
  const hotspotsByPart = [
    {element: hotspots.querySelector('[data-part="processor"]'), ...model.points.processor},
    {element: hotspots.querySelector('[data-part="ports"]'), ...model.points.ports},
    {element: hotspots.querySelector('[data-part="led"]'), ...model.points.led}
  ];
  const ledLocal = model.points.led.point.clone();
  const ledGroup = model.points.led.group;

  host.append(surface);
  host.querySelector(".fallback").hidden = true;
  controls.hidden = false;
  guide.hidden = false;
  hotspots.hidden = false;
  surface.setAttribute("aria-hidden", "true");
  surface.addEventListener("webglcontextlost", () => {
    surface.hidden = true;
    host.querySelector(".fallback").hidden = false;
    controls.hidden = true;
    guide.hidden = true;
    hotspots.hidden = true;
  });

  new ResizeObserver(() => {
    if (!host.clientWidth || !host.clientHeight) return;
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.fov = camera.aspect < 1.35 ? 43 : 36;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight, false);
    draw();
  }).observe(host);

  // React to the lab's progress (lab.js sets data-stage on the status pill).
  let mode = "idle";
  let modeStart = performance.now();
  function setMode(next) {
    mode = next;
    modeStart = performance.now();
    cancelAnimationFrame(loopFrame);
    if (reduceMotion.matches || next === "idle") { paint(1); draw(); return; }
    loopFrame = requestAnimationFrame(tick);
  }
  function stageToMode() {
    const stage = Number(state.dataset.stage) || 0;
    return stage >= 3 ? "run" : stage === 2 ? "flash" : stage === 1 ? "fail" : "idle";
  }
  new MutationObserver(() => {
    const next = stageToMode();
    if (next !== mode) setMode(next);
  }).observe(state, {attributes: true, attributeFilter: ["data-stage"]});

  // pulse is 0..1; it scales the light and trace glow for the current mode.
  function paint(pulse) {
    const look = LIGHT[mode];
    for (const material of ledMaterials) {
      material.color.setHex(look.color);
      material.emissive.setHex(look.emissive);
      material.emissiveIntensity = look.intensity * (0.35 + 0.65 * pulse);
    }
    glow.color.setHex(look.emissive);
    glow.intensity = mode === "idle" ? 0 : 4.5 * pulse;
    const traceLevel = mode === "run" ? 0.55 + 0.45 * pulse : mode === "flash" ? pulse : 0;
    for (const material of traceMaterials) {
      material.emissive.setHex(mode === "flash" ? LIGHT.flash.emissive : LIGHT.run.emissive);
      material.emissiveIntensity = 5 * traceLevel;
    }
  }

  function tick(now) {
    const t = (now - modeStart) / 1000;
    let pulse = 1;
    board.position.x = 0;
    if (mode === "fail") {
      pulse = 0.5 + 0.5 * Math.cos(t * Math.PI * 2.4);
      if (t < 0.45) board.position.x = Math.sin(t * 70) * 0.05 * (1 - t / 0.45); // brief rejection shake
    } else if (mode === "flash") {
      pulse = Math.sin(t * Math.PI * 7) > 0 ? 1 : 0.15; // the image being written
    } else if (mode === "run") {
      pulse = 0.75 + 0.25 * Math.sin(t * Math.PI * 1.2); // slow heartbeat
    }
    paint(pulse);
    draw();
    loopFrame = requestAnimationFrame(tick);
  }

  const cameraActions = {
    left: () => orbit(-Math.PI / 5, 0),
    right: () => orbit(Math.PI / 5, 0),
    up: () => orbit(0, 0.18),
    down: () => orbit(0, -0.18),
    closer: () => zoom(-0.16),
    farther: () => zoom(0.16),
    home: () => { Object.assign(view, initial); draw(); },
  };
  controls.addEventListener("click", event => {
    const action = event.target.closest("button")?.dataset.camera;
    if (action) cameraActions[action]();
  });
  explode.addEventListener("click", () => {
    const opened = explode.getAttribute("aria-pressed") === "true";
    explode.setAttribute("aria-pressed", String(!opened));
    cancelAnimationFrame(explosionFrame);
    const from = processor.position.y - model.rest.processor;
    const to = opened ? 0 : 0.97;
    const start = performance.now();
    const duration = reduceMotion.matches ? 0 : 420;
    function animate(now) {
      const progress = duration ? Math.min(1, (now - start) / duration) : 1;
      const height = from + (to - from) * (1 - (1 - progress) ** 3);
      processor.position.y = model.rest.processor + height;
      portLayer.position.y = model.rest.ports + height * 0.48;
      mount.position.y = model.rest.mount - height * 0.55;
      draw();
      if (progress < 1) explosionFrame = requestAnimationFrame(animate);
    }
    explosionFrame = requestAnimationFrame(animate);
  });

  surface.addEventListener("pointerdown", event => {
    if (drag || event.button !== 0) return;
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY};
    surface.setPointerCapture(event.pointerId);
    surface.classList.add("dragging");
  });
  surface.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    orbit((drag.x - event.clientX) * 0.009, (event.clientY - drag.y) * 0.009);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    surface.addEventListener(type, event => {
      if (drag?.id !== event.pointerId) return;
      drag = undefined;
      surface.classList.remove("dragging");
    });
  }
  surface.addEventListener("wheel", event => {
    if (event.ctrlKey || event.metaKey) return; // Preserve browser-level zoom.
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 0.03 : event.deltaMode === 2 ? 0.3 : 0.0015;
    zoom(THREE.MathUtils.clamp(event.deltaY * unit, -0.3, 0.3));
  }, {passive: false});

  function orbit(azimuth, elevation) {
    view.azimuth += azimuth;
    view.elevation = THREE.MathUtils.clamp(view.elevation + elevation, -1.29, 1.42);
    draw();
  }

  function zoom(delta) {
    view.radius = THREE.MathUtils.clamp(view.radius * Math.exp(delta), 4.2, 14);
    draw();
  }

  function draw() {
    const level = view.radius * Math.cos(view.elevation);
    camera.position.set(level * Math.sin(view.azimuth), view.radius * Math.sin(view.elevation), level * Math.cos(view.azimuth));
    camera.lookAt(0, 0.05, 0);
    glow.position.copy(ledLocal);
    ledGroup.localToWorld(glow.position);
    glow.position.y += 0.25;
    renderer.render(scene, camera);
    hotspotsByPart.forEach(({element, point, group}) => {
      projection.copy(point);
      group.localToWorld(projection);
      projection.project(camera);
      const visible = Math.abs(projection.x) < 0.9 && Math.abs(projection.y) < 0.82 && projection.z < 1;
      element.hidden = !visible;
      element.style.left = `${(projection.x + 1) * 50}%`;
      element.style.top = `${(1 - projection.y) * 50}%`;
    });
  }

  // Arrive with a short turn into the resting angle, then settle into the current stage.
  mode = stageToMode();
  paint(1);
  if (reduceMotion.matches) {
    draw();
  } else {
    const start = performance.now();
    const settle = now => {
      const progress = Math.min(1, (now - start) / 1100);
      board.rotation.y = -0.43 - 1.1 * (1 - progress) ** 3;
      draw();
      if (progress < 1) requestAnimationFrame(settle);
      else if (mode !== "idle") setMode(mode);
    };
    requestAnimationFrame(settle);
  }
}

// The Blender model: named nodes Processor, Ports, Mount, LED, Traces and materials LED, TraceGlow.
async function loadModel(board) {
  const gltf = await new GLTFLoader().loadAsync("./assets/board.glb");
  const root = gltf.scene;
  const find = name => root.getObjectByName(name);
  const processor = find("Processor");
  const portLayer = find("Ports");
  const mount = find("Mount");
  const led = find("LED");
  if (!processor || !portLayer || !mount || !led) throw new Error("Model is missing named parts");
  const ledMaterials = new Set();
  const traceMaterials = new Set();
  root.traverse(node => {
    if (!node.isMesh) return;
    for (const material of [node.material].flat()) {
      if (material.name === "LED") ledMaterials.add(material);
      if (material.name === "TraceGlow") traceMaterials.add(material);
    }
  });
  // If no material is named LED, drive whatever the LED node is made of.
  if (!ledMaterials.size) {
    led.traverse(node => { if (node.isMesh) [node.material].flat().forEach(material => ledMaterials.add(material)); });
  }
  board.add(root);
  board.updateMatrixWorld(true);
  // Hotspot sits on top of the group's largest mesh, so a stray child (e.g. a side port) can't drag it off.
  const topOf = group => {
    let biggest = group;
    let volume = -1;
    group.traverse(node => {
      if (!node.isMesh) return;
      const size = new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3());
      if (size.x * size.y * size.z > volume) { volume = size.x * size.y * size.z; biggest = node; }
    });
    const box = new THREE.Box3().setFromObject(biggest);
    const point = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y + 0.38, (box.min.z + box.max.z) / 2);
    return {point: group.worldToLocal(point), group};
  };
  return {
    processor, portLayer, mount,
    ledMaterials: [...ledMaterials],
    traceMaterials: [...traceMaterials],
    rest: {processor: processor.position.y, ports: portLayer.position.y, mount: mount.position.y},
    points: {processor: topOf(processor), ports: topOf(portLayer), led: topOf(led)}
  };
}

// Fallback board built from primitives, used if the model file can't load.
function buildProcedural(board) {
  const processor = new THREE.Group();
  const portLayer = new THREE.Group();
  const mount = new THREE.Group();
  board.add(processor, portLayer, mount);
  const laminate = new THREE.MeshStandardMaterial({color: 0x27654e, roughness: 0.78});
  const copper = new THREE.MeshStandardMaterial({color: 0xb2ab5f, metalness: 0.45, roughness: 0.37});
  const ceramic = new THREE.MeshStandardMaterial({color: 0x182d2a, roughness: 0.7});
  const steel = new THREE.MeshStandardMaterial({color: 0x8fa7a4, metalness: 0.55, roughness: 0.38});
  const led = new THREE.MeshStandardMaterial({color: 0xd7a653, emissive: 0xa45c19, emissiveIntensity: 0.6});
  const box = (width, height, depth, x, y, z, material, parent = board) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
  };
  box(4.3, 0.14, 2.65, 0, 0, 0, laminate);
  box(1.35, 0.2, 1.1, -0.25, 0.18, 0, ceramic, processor);
  box(4.1, 0.16, 2.45, 0, -0.17, 0, ceramic, mount);
  for (let i = 0; i < 9; i += 1) {
    const offset = (i - 4) * 0.12;
    box(0.065, 0.04, 0.23, offset - 0.25, 0.11, -0.6, copper);
    box(0.065, 0.04, 0.23, offset - 0.25, 0.11, 0.6, copper);
    box(0.07, 0.01, 0.25 + Math.abs(i - 4) * 0.04, offset - 0.25, 0.083, 0.85 + Math.abs(i - 4) * 0.02, copper);
  }
  for (const x of [-1.86, 1.86]) {
    for (const z of [-1.05, 1.05]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.035, 10, 24), copper);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.085, z);
      board.add(ring);
    }
  }
  box(0.56, 0.34, 0.62, 1.86, 0.24, 0.37, steel, portLayer);
  box(0.56, 0.34, 0.62, 1.86, 0.24, -0.37, steel, portLayer);
  box(0.38, 0.1, 0.44, 1.08, 0.12, -0.68, ceramic);
  box(0.2, 0.13, 0.16, 1.12, 0.14, 0.78, led);
  for (let i = 0; i < 7; i += 1) box(0.12, 0.1, 0.12, -1.62 + i * 0.18, 0.12, -1.05, copper);

  const label = document.createElement("canvas");
  label.width = 512;
  label.height = 256;
  const ink = label.getContext("2d");
  ink.fillStyle = "#182d2a";
  ink.fillRect(0, 0, 512, 256);
  ink.font = "bold 78px monospace";
  ink.fillStyle = "#e9f6a9";
  ink.textAlign = "center";
  ink.fillText("ARM64", 256, 146);
  ink.font = "27px monospace";
  ink.fillText("EDGE PROCESSOR", 256, 196);
  const texture = new THREE.CanvasTexture(label);
  texture.colorSpace = THREE.SRGBColorSpace;
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.28, 0.95), new THREE.MeshBasicMaterial({map: texture}));
  plate.rotation.x = -Math.PI / 2;
  plate.position.set(-0.25, 0.282, 0);
  processor.add(plate);

  return {
    processor, portLayer, mount,
    ledMaterials: [led],
    traceMaterials: [],
    rest: {processor: 0, ports: 0, mount: 0},
    points: {
      processor: {point: new THREE.Vector3(-0.27, 0.61, 0.01), group: processor},
      ports: {point: new THREE.Vector3(1.89, 0.56, -0.37), group: portLayer},
      led: {point: new THREE.Vector3(1.2, 0.46, 0.78), group: board}
    }
  };
}
