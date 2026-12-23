// Petites briques de construction partagées : matériaux, boîtes arrondies, étiquettes HTML.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { CSS2DObject } from 'three/addons/CSS2DRenderer.js';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';

// Performance : fusionne des maillages en un seul par « type de matière ». La couleur de chaque pièce
// est copiée dans les sommets, ce qui permet de dessiner des dizaines de pièces en un seul appel.
const bakedMats = new Map();
const tmpMatrix = new THREE.Matrix4();
// ?nomerge dans l'adresse désactive la fusion, pour comparer les performances.
const MERGE = !new URLSearchParams(location.search).has('nomerge');
export function bakeMerge(meshes, parent) {
  if (!MERGE || meshes.length < 2) return;
  parent.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const groups = new Map();
  for (const m of meshes) {
    const mt = m.material;
    const key = [mt.roughness, mt.metalness, mt.flatShading, mt.emissive.getHex(), mt.emissiveIntensity, m.castShadow].join('|');
    let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    g.applyMatrix4(tmpMatrix.multiplyMatrices(inv, m.matrixWorld));
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = mt.color.r; col[i * 3 + 1] = mt.color.g; col[i * 3 + 2] = mt.color.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (!groups.has(key)) groups.set(key, { geos: [], mt, cast: m.castShadow });
    groups.get(key).geos.push(g);
  }
  for (const [key, { geos, mt, cast }] of groups) {
    if (!bakedMats.has(key)) {
      bakedMats.set(key, new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: mt.roughness, metalness: mt.metalness, flatShading: mt.flatShading,
        emissive: mt.emissive, emissiveIntensity: mt.emissiveIntensity,
      }));
    }
    const merged = new THREE.Mesh(mergeGeometries(geos), bakedMats.get(key));
    merged.castShadow = cast;
    merged.receiveShadow = true;
    parent.add(merged);
    geos.forEach((g) => g.dispose());
  }
  for (const m of meshes) {
    for (const child of [...m.children]) parent.attach(child);
    m.removeFromParent();
  }
}

// Tout le décor opaque qui ne bouge jamais (sauf personnages, écrans, vitres et éléments marqués noMerge).
export function mergeStatic(scene) {
  const meshes = [];
  scene.traverse((o) => {
    if (!o.isMesh || o.userData.person) return;
    const mt = o.material;
    if (!mt.isMeshStandardMaterial || mt.transparent || mt.map || mt.vertexColors) return;
    for (let p = o; p; p = p.parent) if (p.userData.noMerge) return;
    meshes.push(o);
  });
  bakeMerge(meshes, scene);
  return meshes.length;
}

const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...opts }));
  }
  return matCache.get(key);
}

const geoCache = new Map();
export function box(w, h, d, color, { r = 0.03, shadow = true, opts } = {}) {
  const key = [w, h, d, r].join('|');
  if (!geoCache.has(key)) {
    const radius = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
    geoCache.set(key, radius > 0.002 ? new RoundedBoxGeometry(w, h, d, 2, radius) : new THREE.BoxGeometry(w, h, d));
  }
  const m = new THREE.Mesh(geoCache.get(key), mat(color, opts));
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

export function cyl(rTop, rBottom, h, color, seg = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), mat(color));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function place(obj, parent, x, y, z) {
  obj.position.set(x, y, z);
  parent.add(obj);
  return obj;
}

// Étiquette HTML ancrée dans la scène (toujours nette, taille constante à l'écran).
export function label(html, className, parent, x, y, z) {
  const el = document.createElement('div');
  el.className = className;
  el.innerHTML = html;
  const obj = new CSS2DObject(el);
  obj.position.set(x, y, z);
  parent.add(obj);
  return obj;
}

// Texture dessinée en code (sol, murs, ciel, enseignes) : draw(ctx, w, h) la peint ; repeat [rx, ry] la répète.
// redraw(fn) la repeint (jour et nuit, animation).
export function canvasTexture(w, h, draw, { repeat = null } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) { tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(repeat[0], repeat[1]); }
  return { tex, ctx, w, h, redraw(fn = draw) { fn(ctx, w, h); tex.needsUpdate = true; } };
}

// Hasard reproductible (le même décor à chaque lancement) : rng(seed)() donne un nombre entre 0 et 1.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function plant(parent, x, z, scale = 1) {
  const g = new THREE.Group();
  place(cyl(0.22, 0.17, 0.42, '#D8D2C8'), g, 0, 0.21, 0);
  const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 0), mat('#6E8F5E', { flatShading: true }));
  leaves.castShadow = true;
  place(leaves, g, 0, 0.78, 0);
  const top = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 0), mat('#7FA06C', { flatShading: true }));
  top.castShadow = true;
  place(top, g, 0.08, 1.12, -0.05);
  g.scale.setScalar(scale);
  return place(g, parent, x, 0, z);
}
