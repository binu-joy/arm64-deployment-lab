import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js';

const host = document.querySelector("#scene");
const controls = document.querySelector("#view-controls");
const guide = document.querySelector("#scene-guide");
const hotspots = document.querySelector("#hotspots");
const explode = document.querySelector("#explode");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
let renderer;

try {
  renderer = new THREE.WebGLRenderer({antialias: true, alpha: true});
} catch {
  // The HTML board remains visible when WebGL is unavailable.
}

if (renderer) mountBoard(renderer);

function mountBoard(renderer) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 50);
  const board = new THREE.Group();
  const initial = {azimuth: 0.44, elevation: 0.60, radius: 8.35};
  const view = {...initial};
  const processor = new THREE.Group();
  const portLayer = new THREE.Group();
  const mount = new THREE.Group();
  const hotspotsByPart = [
    {element: hotspots.querySelector('[data-part="processor"]'), point: new THREE.Vector3(-0.27, 0.61, 0.01), group: processor},
    {element: hotspots.querySelector('[data-part="ports"]'), point: new THREE.Vector3(1.89, 0.56, -0.37), group: portLayer},
    {element: hotspots.querySelector('[data-part="led"]'), point: new THREE.Vector3(1.2, 0.46, 0.78), group: board}
  ];
  const projection = new THREE.Vector3();
  const surface = renderer.domElement;
  let explosionFrame = 0;
  let drag;
  board.rotation.y = -0.43;
  board.add(processor, portLayer, mount);
  scene.add(board, new THREE.HemisphereLight(0xe0fff0, 0x334739, 2.1));
  const lamp = new THREE.DirectionalLight(0xfff4db, 2.8);
  lamp.position.set(-3, 5, 4);
  scene.add(lamp);

  const laminate = new THREE.MeshStandardMaterial({color: 0x27654e, roughness: 0.78});
  const copper = new THREE.MeshStandardMaterial({color: 0xb2ab5f, metalness: 0.45, roughness: 0.37});
  const ceramic = new THREE.MeshStandardMaterial({color: 0x182d2a, roughness: 0.7});
  const steel = new THREE.MeshStandardMaterial({color: 0x8fa7a4, metalness: 0.55, roughness: 0.38});
  const led = new THREE.MeshStandardMaterial({color: 0xd7a653, emissive: 0xa45c19, emissiveIntensity: 0.6});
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

  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.append(renderer.domElement);
  host.querySelector(".fallback").hidden = true;
  controls.hidden = false;
  guide.hidden = false;
  hotspots.hidden = false;
  surface.setAttribute("aria-hidden", "true");
  renderer.domElement.addEventListener("webglcontextlost", () => {
    renderer.domElement.hidden = true;
    host.querySelector(".fallback").hidden = false;
    controls.hidden = true;
    guide.hidden = true;
    hotspots.hidden = true;
  });

  new ResizeObserver(() => {
    if (!host.clientWidth || !host.clientHeight) return;
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight, false);
    camera.fov = camera.aspect < 1.35 ? 43 : 36;
    camera.updateProjectionMatrix();
    draw();
  }).observe(host);

  const state = document.querySelector("#device-status");
  new MutationObserver(() => {
    const running = Number(state.dataset.stage) >= 3;
    led.color.setHex(running ? 0xc8f883 : 0xd7a653);
    led.emissive.setHex(running ? 0x80cc26 : 0xa45c19);
    draw();
  }).observe(state, {attributes: true, attributeFilter: ["data-stage"]});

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
    const from = processor.position.y;
    const to = opened ? 0 : 0.97;
    const start = performance.now();
    const duration = reduceMotion.matches ? 0 : 420;
    function animate(now) {
      const progress = duration ? Math.min(1, (now - start) / duration) : 1;
      const height = from + (to - from) * (1 - (1 - progress) ** 3);
      processor.position.y = height;
      portLayer.position.y = height * 0.48;
      mount.position.y = -height * 0.55;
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
  function box(width, height, depth, x, y, z, material, parent = board) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
  }
}
