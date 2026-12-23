// Les briques des bâtiments des Alizés : boîtes, poteaux, toits à deux pans et en pavillon (de chaume ou d'ardoise),
// panneaux peints, pontons de bois. Ce qui est uni est fusionné avec le reste (kit.js, mergeStatic) ; ce qui porte une
// peinture (chaume, planches, enseignes) garde sa matière.
import * as THREE from 'three';
import { box, mat, place } from '../../kit.js';
import { C, thatchTex, planksTex, signTex } from './peintures.js';

export const block = (w, h, d, color) => box(w, h, d, color, { r: 0 });
export const flat = (color, opts = {}) => mat(color, { flatShading: true, ...opts });
export function solid(geo, color, opts) {
  const m = new THREE.Mesh(geo, flat(color, opts));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
export function post(parent, x, y0, y1, z, r = 0.08, color = C.woodD, seg = 6) {
  return place(solid(new THREE.CylinderGeometry(r * 0.9, r, y1 - y0, seg), color), parent, x, (y0 + y1) / 2, z);
}

// Les matières peintes, faites une fois.
const cache = new Map();
const once = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
export const thatchMat = () => once('thatch', () => new THREE.MeshStandardMaterial({ map: thatchTex().tex, roughness: 1, flatShading: true }));
export const planksMat = (base, vertical = false) => once(`planks|${base}|${vertical}`, () => new THREE.MeshStandardMaterial({ map: planksTex(base, vertical).tex, roughness: 0.9 }));
export function textured(geo, material) {
  const m = new THREE.Mesh(geo, material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
// Une boîte aux murs de planches.
export const plankBox = (w, h, d, base, vertical = false) => textured(new THREE.BoxGeometry(w, h, d), planksMat(base, vertical));

// Un toit à deux pans, faîte le long de x : w × d, haut de rh ; posé à y (son bas).
export function gableGeo(w, d, rh) {
  const A = [-w / 2, 0, -d / 2], B = [-w / 2, 0, d / 2], K = [-w / 2, rh, 0], D = [w / 2, 0, -d / 2], E = [w / 2, 0, d / 2], F = [w / 2, rh, 0];
  const tri = [A, B, K, D, F, E, B, E, F, B, F, K, A, K, F, A, F, D];
  const uv = [0, 0, 1, 0, 0.5, 1, 0, 0, 0.5, 1, 1, 0, 0, 0, 2, 0, 2, 1, 0, 0, 2, 1, 0, 1, 0, 0, 0, 1, 2, 1, 0, 0, 2, 1, 2, 0];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tri.flat(), 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}
export function gableRoof(parent, w, d, rh, y, material) {
  const m = textured(gableGeo(w, d, rh), material);
  m.position.y = y;
  parent.add(m);
  return m;
}
// Un toit en pavillon (quatre pans jusqu'à un sommet), w × d, haut de rh, posé à y. De chaume : un bord épais, effiloché.
const HIP = (() => { const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1); g.rotateY(Math.PI / 4); g.translate(0, 0.5, 0); return g; })();
export function hipRoof(parent, w, d, rh, y, { thatch = false, color = C.slate } = {}) {
  const m = textured(HIP, thatch ? thatchMat() : flat(color));
  m.scale.set(w, rh, d);
  m.position.y = y;
  parent.add(m);
  if (thatch) {
    // Le rebord du chaume : une bande plus sombre, un peu plus basse, tout autour.
    const edge = C.thatch, t = 0.16, hgt = 0.22;
    for (const [bw, bd, x, z] of [[w, t, 0, d / 2], [w, t, 0, -d / 2], [t, d, w / 2, 0], [t, d, -w / 2, 0]]) {
      place(block(bw, hgt, bd, edge), parent, x, y - hgt / 2 + 0.04, z).material = flat('#A88E64');
    }
  }
  return m;
}
// Un panneau peint (enseigne, ardoise) : w × h, tourné vers +z, à (x, y, z) dans parent.
export function sign(parent, tex, w, h, x, y, z, { rotY = 0, tiltX = 0, frame = C.woodD } = {}) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.set(tiltX, rotY, 0);
  parent.add(g);
  place(block(w + 0.1, h + 0.1, 0.06, frame), g, 0, 0, -0.04);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, emissive: '#FFFFFF', emissiveMap: tex, emissiveIntensity: 0.05 }));
  m.userData.noMerge = true;
  g.add(m);
  return m;
}
export const signOf = (text, opts) => once(`sign|${text}|${JSON.stringify(opts || {})}`, () => signTex(text, opts));

// Un ponton de bois, de a à b ([x, z] de la scène), large de w, son plancher à y ; ses pieux, tous les deux mètres.
export function ponton(parent, a, b, w = 1.6, y = 0.62) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const deck = textured(new THREE.BoxGeometry(len, 0.18, w), planksMat(C.wood, true));
  deck.position.set((a[0] + b[0]) / 2, y - 0.09, (a[1] + b[1]) / 2);
  deck.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
  parent.add(deck);
  const n = Math.max(2, Math.round(len / 2)), sx = Math.sin(deck.rotation.y), sz = Math.cos(deck.rotation.y);
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
    for (const s of [-1, 1]) post(parent, x + sx * s * (w / 2 - 0.05), -0.6, y, z + sz * s * (w / 2 - 0.05), 0.08, C.woodD);
  }
  return deck;
}

// Une lumière douce à allumer (lampions, ampoules, torches) : une matière émissive, réglée par le décor.
export const glowMat = (color) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.05, roughness: 0.6 });
// Ce qu'on voit par la porte quand on y travaille : un panneau sombre qui s'éclaire.
export function glowPane(parent, w, h, x, y, z, color = '#FFE3C2', rotY = 0) {
  const material = new THREE.MeshStandardMaterial({ color: '#3A332C', emissive: color, emissiveIntensity: 0.05, roughness: 0.6 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  m.userData.noMerge = true;
  parent.add(m);
  return material;
}
