// La scène : rendu, vue d'ensemble isométrique et cadrage sur la zone libre de l'écran.
// Ce qui s'y voit (décor, lumières, jour et nuit) vient de l'univers (univers/).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/CSS2DRenderer.js';

const VIEW = 19;
// Zone de l'écran laissée libre par l'interface (barre du haut, panneau « À traiter »).
const INSETS = { left: 16, right: 358, top: 84, bottom: 16 };

export function createWorld(container, univers) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const labels = new CSS2DRenderer();
  labels.domElement.className = 'label-layer';
  container.appendChild(labels.domElement);

  const scene = new THREE.Scene();

  // La caméra est orthographique : sa distance ne change rien à l'image, mais elle doit rester en dehors du décor (sinon
  // ce qui est entre elle et le centre de la vue est coupé : le lagon des Alizés s'étend loin vers elle).
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  const home = { target: new THREE.Vector3(0, 0, 0), offset: new THREE.Vector3(60, 57, 60), zoom: 1 };
  camera.position.copy(home.offset);
  camera.lookAt(0, 0, 0);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableRotate = false;
  controls.screenSpacePanning = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.minZoom = 0.6;
  controls.maxZoom = 3.2;
  controls.zoomToCursor = true;
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
  let userMoved = false;
  controls.addEventListener('start', () => { userMoved = true; });
  // Ce que la vue d'ensemble doit montrer : tout l'univers, ou une seule pièce (un bâtiment où l'on est entré).
  let frame = univers.frame;

  // Calcule le cadrage « vue d'ensemble » qui fait tenir tous les points de frame dans la zone libre.
  function fitHome() {
    const w = container.clientWidth, h = container.clientHeight;
    camera.position.copy(home.offset);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const inv = camera.matrixWorldInverse;
    const v = frame.map((p) => new THREE.Vector3(...p).applyMatrix4(inv));
    const minX = Math.min(...v.map((p) => p.x)), maxX = Math.max(...v.map((p) => p.x));
    const minY = Math.min(...v.map((p) => p.y)), maxY = Math.max(...v.map((p) => p.y));
    const freeW = Math.max(200, w - INSETS.left - INSETS.right), freeH = Math.max(200, h - INSETS.top - INSETS.bottom);
    const ppu = h / VIEW;
    home.zoom = Math.min(freeW / (maxX - minX), freeH / (maxY - minY)) / ppu * 0.96;
    controls.minZoom = Math.min(0.6, home.zoom * 0.9);
    const s = ppu * home.zoom;
    const ux = (INSETS.left + freeW / 2 - w / 2) / s, uy = -(INSETS.top + freeH / 2 - h / 2) / s;
    const dx = (minX + maxX) / 2 - ux, dy = (minY + maxY) / 2 - uy;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const t = right.multiplyScalar(dx).add(up.multiplyScalar(dy));
    const dir = home.offset.clone().normalize();
    home.target.copy(t.sub(dir.multiplyScalar(t.y / dir.y)));
  }

  function goHome() {
    controls.target.copy(home.target);
    camera.position.copy(home.target).add(home.offset);
    camera.zoom = home.zoom;
    camera.updateProjectionMatrix();
  }

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    const a = w / h;
    camera.left = -VIEW * a / 2; camera.right = VIEW * a / 2;
    camera.top = VIEW / 2; camera.bottom = -VIEW / 2;
    renderer.setSize(w, h);
    labels.setSize(w, h);
    const keep = { t: controls.target.clone(), z: camera.zoom };
    fitHome();
    if (userMoved) {
      controls.target.copy(keep.t);
      camera.position.copy(keep.t).add(home.offset);
      camera.zoom = keep.z;
    } else goHome();
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  // Change ce que cadre la vue d'ensemble (points [x, y, z] ; rien : tout l'univers) et y va aussitôt.
  function setFrame(points = null) {
    frame = points?.length ? points : univers.frame;
    userMoved = false;
    fitHome();
    goHome();
  }

  // Le décor de l'univers : bureau du chef, entrée des recrues, jour et nuit, bâtiments et passage s'il en a.
  // Il reçoit aussi le moteur de rendu, s'il veut régler l'exposition ou le rythme des ombres.
  const decor = univers.build(scene, renderer);
  return { renderer, labels, scene, camera, controls, home, goHome, setFrame, ...decor };
}
