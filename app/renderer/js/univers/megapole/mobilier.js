// Le mobilier de Mégapole, à l'échelle et sans gadgets : lampadaires de rue, bancs, arbres d'alignement,
// distributeurs, poubelles qui débordent, sacs entassés, cartons, conteneurs, caisses, scooters, voitures de série,
// climatiseurs, descentes d'eau, escaliers de secours, câbles, poteaux électriques, caméras, armoires techniques,
// carriole de rue, enseignes en drapeau, lanternes, un chat, équipements de toit. Chaque pièce s'ajoute à un parent.
// Tout ce qui est opaque et immobile est fusionné ensuite (mergeStatic) : des dizaines de pièces pour quelques appels
// de dessin.
import * as THREE from 'three';
import { box, cyl, place, mat, rng } from '../../kit.js';
import { neonTex, glow, vendingTex, dotTex, ROSE, LILAC, WHITE, MAGENTA } from './peintures.js';

export const METAL = '#4A4566', DARK = '#15131F', STEEL = '#6B6680';
export const neon = (c, i = 2.2) => ({ opts: { emissive: c, emissiveIntensity: i } });

// Groupe tourné de rot (radians) et posé en x, z.
function group(parent, x, z, rot = 0, y = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rot;
  parent.add(g);
  return g;
}
// Boîte sans arrondi (bien plus légère) pour le décor lointain.
export const block = (w, h, d, color, opts) => box(w, h, d, color, { r: 0, ...opts });

// Plan lumineux (enseigne, écran) ; double : une seconde face dos à dos, lisible de l'autre côté.
export function signPlane(parent, tex, w, h, x, y, z, rotY = 0, { double = false, opacity = 1 } = {}) {
  const m = glow(tex, opacity);
  const geo = new THREE.PlaneGeometry(w, h);
  const out = [];
  for (const back of double ? [0, 1] : [0]) {
    const p = new THREE.Mesh(geo, m);
    p.position.set(x, y, z);
    p.rotation.y = rotY + back * Math.PI;
    if (back) p.translateZ(0.002);
    p.renderOrder = 3;
    parent.add(p);
    out.push(p);
  }
  return m;
}

// Lampadaire de rue : socle, mât fin, crosse vers la chaussée, luminaire plat à LED. h : hauteur du mât (plus bas
// sur une place). Renvoie la position de la lampe (pour une lumière).
export function lamp(parent, x, z, rot, h = 5.2) {
  const g = group(parent, x, z, rot);
  place(cyl(0.11, 0.13, 0.5, '#2E2D34', 8), g, 0, 0.25, 0);
  place(cyl(0.055, 0.08, h, '#3B3A42', 8), g, 0, h / 2, 0);
  place(block(0.06, 0.06, 1.3, '#3B3A42'), g, 0, h - 0.08, 0.6).rotation.x = -0.1;
  place(block(0.3, 0.09, 0.62, '#2A2930'), g, 0, h - 0.08, 1.25);
  place(block(0.24, 0.02, 0.52, '#F4F0FF', neon('#F2EEFF', 2.6)), g, 0, h - 0.13, 1.25);
  g.updateMatrixWorld(true);
  return g.localToWorld(new THREE.Vector3(0, h - 0.3, 1.25));
}

// Banc public : lattes de bois composite sur deux flasques de fonte, accoudoirs. On s'y assied face à +z (son
// repère), l'assise à 42 cm.
export function bench(parent, x, z, rot) {
  const g = group(parent, x, z, rot);
  const wood = '#4E4152', iron = '#22202A';
  for (let i = 0; i < 3; i++) place(block(1.72, 0.035, 0.12, wood), g, 0, 0.405, -0.14 + i * 0.14);
  for (let i = 0; i < 2; i++) place(block(1.72, 0.11, 0.03, wood), g, 0, 0.58 + i * 0.15, -0.25 - i * 0.025).rotation.x = -0.16;
  for (const sx of [-0.74, 0.74]) {
    place(block(0.05, 0.4, 0.05, iron), g, sx, 0.2, 0.14);
    place(block(0.05, 0.82, 0.05, iron), g, sx, 0.41, -0.26).rotation.x = -0.12;
    place(block(0.05, 0.04, 0.44, iron), g, sx, 0.37, -0.05);
    place(block(0.06, 0.04, 0.38, iron), g, sx, 0.63, -0.03);
    place(block(0.04, 0.24, 0.04, iron), g, sx, 0.51, 0.13);
  }
  return g;
}

// Arbre d'alignement sur sa grille de pied : tronc, deux charpentières, houppier en boules irrégulières.
// kind : 'cerisier' (fleurs rose pâle) ou 'tilleul' (feuillage sombre) ; seed : son port (orientation, forme).
const LEAVES = { cerisier: ['#CFA0B6', '#C394AA'], tilleul: ['#3D4744', '#46504A'] };
export function tree(parent, x, z, { kind = 'tilleul', scale = 1, seed = 1 } = {}) {
  const g = group(parent, x, z, seed * 1.9);
  place(block(1.0, 0.03, 1.0, '#26252B'), g, 0, 0.015, 0);
  const bark = '#3A302C';
  place(cyl(0.08, 0.13, 2.1, bark, 7), g, 0, 1.05, 0);
  for (const [a, tilt] of [[0.4, 0.55], [2.7, 0.5], [4.6, 0.4]]) {
    const b = place(cyl(0.035, 0.065, 1.0, bark, 5), g, Math.cos(a) * 0.2, 2.25, Math.sin(a) * 0.2);
    b.rotation.set(Math.sin(a) * tilt, 0, -Math.cos(a) * tilt);
  }
  const [c1, c2] = LEAVES[kind] || LEAVES.tilleul;
  const blobs = [[0, 3.0, 0, 0.95, c1], [0.62, 2.7, 0.18, 0.7, c2], [-0.58, 2.78, -0.24, 0.72, c1], [0.12, 3.45, -0.22, 0.62, c2], [-0.22, 2.6, 0.58, 0.6, c2], [0.3, 2.62, -0.55, 0.55, c1]];
  for (const [ox, oy, oz, rad, c] of blobs.slice(0, 4 + (seed % 3))) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(rad, 1), mat(c, { flatShading: true, roughness: 0.95 }));
    m.scale.y = 0.82;
    m.castShadow = true;
    place(m, g, ox, oy, oz);
  }
  g.scale.setScalar(scale);
}

export function vending(parent, x, z, rot, color) {
  const g = group(parent, x, z, rot);
  place(block(0.82, 1.9, 0.72, '#24213A'), g, 0, 0.95, 0);
  place(block(0.86, 0.12, 0.76, color, neon(color, 1.6)), g, 0, 1.94, 0);
  const t = vendingTex(color);
  const p = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 1.5), new THREE.MeshBasicMaterial({ map: t.tex, toneMapped: false }));
  p.position.set(-0.06, 1.05, 0.365);
  g.add(p);
  place(block(0.14, 0.3, 0.04, '#0B0A12'), g, 0.3, 1.1, 0.37);
}

// ---------- Déchets ----------
// Le quartier n'est pas ramassé tous les jours : poubelles publiques qui débordent, sacs entassés au bord du
// trottoir, cartons aplatis, conteneurs à roulettes au couvercle entrouvert.

// Un sac poubelle gonflé : une boule cabossée (même bosse pour les sommets partagés), aplatie dessous. Quatre
// formes partagées par tous les sacs.
const bagGeos = [];
function bagGeo(k) {
  k %= 4;
  if (bagGeos[k]) return bagGeos[k];
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + k * 5.1) * 43758.5453;
    const f = 0.86 + (h - Math.floor(h)) * 0.26;
    p.setXYZ(i, x * f, Math.max(y * f, -0.5), z * f);
  }
  g.computeVertexNormals();
  return (bagGeos[k] = g);
}
const BAGS = ['#15131B', '#15131B', '#1E1C26', '#2C2935', '#BDB8C8', '#3A2F48'];
// Un tas de n sacs (le premier au milieu, les autres autour, quelques-uns par-dessus).
export function trashBags(parent, x, z, rot = 0, n = 4, seed = 1) {
  const g = group(parent, x, z, rot), r = rng(seed * 31 + 7);
  for (let i = 0; i < n; i++) {
    const s = 0.2 + r() * 0.11, color = BAGS[Math.floor(r() * BAGS.length)];
    const a = r() * Math.PI * 2, d = i === 0 ? 0 : 0.2 + r() * 0.22, top = i >= 3 && r() < 0.7;
    const bx = Math.cos(a) * d * (top ? 0.5 : 1), bz = Math.sin(a) * d * (top ? 0.5 : 1), by = s * 0.5 + (top ? 0.3 : 0);
    const m = new THREE.Mesh(bagGeo(i + seed), mat(color, { roughness: 0.32, flatShading: true }));
    m.scale.set(s, s * (0.85 + r() * 0.2), s * (0.85 + r() * 0.2));
    m.rotation.set(top ? r() * 0.4 : 0, r() * 6.28, 0);
    m.castShadow = true;
    place(m, g, bx, by, bz);
    place(cyl(0.012, 0.045, 0.1, color, 5), g, bx, by + s * 0.95, bz).castShadow = false;
  }
  return g;
}
// Cartons : un empilement, des cartons aplatis contre le mur (rot : face au mur, dans le dos de +z).
export function cardboard(parent, x, z, rot = 0, seed = 1) {
  const g = group(parent, x, z, rot), r = rng(seed * 13 + 3);
  const tints = ['#6E5A46', '#7C6650', '#5E4C3C'];
  place(block(0.6, 0.42, 0.45, tints[0]), g, -0.35, 0.21, 0.05).rotation.y = r() * 0.4;
  place(block(0.45, 0.32, 0.38, tints[1]), g, -0.3, 0.58, 0.06).rotation.y = r() * 0.6 - 0.3;
  for (let i = 0; i < 3; i++) place(block(0.7 + r() * 0.3, 0.9 + r() * 0.3, 0.02, tints[i % 3]), g, 0.35 + i * 0.16, 0.45, -0.2 + i * 0.03).rotation.x = -0.2 - i * 0.05;
  place(block(0.36, 0.006, 0.3, '#8A7A66', { shadow: false }), g, 0.2, 0.003, 0.4).rotation.y = r() * 3;
  return g;
}
// Poubelle publique : fût en tôle cerclé, collerette, voyant de remplissage ; full : déborde (un sac, un gobelet).
export function bin(parent, x, z, { full = true, rot = 0, seed = 1 } = {}) {
  const g = group(parent, x, z, rot);
  place(cyl(0.25, 0.22, 0.84, '#2E2B3A', 10), g, 0, 0.42, 0);
  for (const y of [0.18, 0.62]) place(cyl(0.256, 0.256, 0.035, '#454054', 10), g, 0, y, 0).castShadow = false;
  place(cyl(0.275, 0.275, 0.06, '#1E1C26', 10), g, 0, 0.86, 0);
  place(block(0.1, 0.022, 0.012, LILAC, { shadow: false, ...neon(LILAC, 1.6) }), g, 0, 0.74, 0.248);
  if (full) {
    const m = new THREE.Mesh(bagGeo(seed), mat('#15131B', { roughness: 0.32, flatShading: true }));
    m.scale.set(0.24, 0.16, 0.24);
    place(m, g, 0, 0.92, 0);
    place(cyl(0.035, 0.028, 0.1, '#E9E4F5', 8), g, 0.12, 1.0, 0.05).rotation.z = 0.5;
  }
  return g;
}
// Conteneur à roulettes (600 L) : cuve, couvercle entrouvert d'où dépasse un sac, quatre roues, poignée.
export function wheelieBin(parent, x, z, rot = 0, color = '#3A3848') {
  const g = group(parent, x, z, rot);
  place(block(1.2, 0.95, 0.9, color), g, 0, 0.62, 0);
  place(block(1.24, 0.06, 0.94, '#24222C'), g, 0, 0.12, 0);
  for (const sx of [-0.48, 0.48]) for (const sz of [-0.32, 0.32]) place(cyl(0.07, 0.07, 0.05, DARK, 8), g, sx, 0.07, sz).rotation.x = Math.PI / 2;
  const lid = new THREE.Group();
  lid.position.set(0, 1.11, -0.46);
  lid.rotation.x = -0.32;
  place(block(1.26, 0.05, 0.96, '#2A2834'), lid, 0, 0, 0.47);
  g.add(lid);
  const m = new THREE.Mesh(bagGeo(2), mat('#15131B', { roughness: 0.32, flatShading: true }));
  m.scale.set(0.3, 0.18, 0.26);
  place(m, g, -0.15, 1.1, 0.1);
  place(block(1.0, 0.04, 0.04, '#24222C'), g, 0, 0.98, -0.5);
  place(block(0.28, 0.2, 0.005, '#E9E4F5', { shadow: false }), g, 0.32, 0.72, 0.453);
  return g;
}

// Benne de ruelle : caisse d'acier cabossée, couvercle relevé contre le mur, sacs à côté, coulure de rouille.
export function dumpster(parent, x, z, rot, color = '#4C3E70') {
  const g = group(parent, x, z, rot);
  place(block(1.6, 1.0, 0.9, color), g, 0, 0.6, 0);
  place(block(1.66, 0.08, 0.06, '#2A2638'), g, 0, 1.08, 0.45);
  for (const s of [-1, 1]) place(cyl(0.07, 0.07, 0.06, DARK, 8), g, s * 0.65, 0.07, 0.35).rotation.x = Math.PI / 2;
  place(block(1.64, 0.9, 0.05, '#2A2638'), g, 0, 1.5, -0.5).rotation.x = -0.12;
  place(block(0.3, 0.5, 0.005, '#5A3E36', { shadow: false }), g, -0.4, 0.55, 0.453);
  place(block(0.4, 0.25, 0.005, '#E9E4F5', { shadow: false }), g, 0.35, 0.75, 0.453);
  trashBags(g, 1.15, -0.05, 0, 4, 9);
}

export function crates(parent, x, z, n = 3, color = '#5B4A7A') {
  const cols = [color, '#3E3654', '#6B5A3E'];
  for (let i = 0; i < n; i++) {
    const c = place(block(0.5, 0.36, 0.4, cols[i % cols.length]), parent, x + (i % 2) * 0.52 - 0.26, 0.18 + Math.floor(i / 2) * 0.37, z + (i % 3 === 2 ? 0.05 : 0));
    c.rotation.y = (i * 0.37) % 0.3;
  }
}

// Scooter garé : deux petites roues, plancher, coque arrière et selle, tablier et guidon, phare.
export function scooter(parent, x, z, rot, color = '#D8D4DE') {
  const g = group(parent, x, z, rot);
  for (const wz of [-0.55, 0.55]) {
    place(cyl(0.2, 0.2, 0.09, '#18171C', 12), g, 0, 0.2, wz).rotation.z = Math.PI / 2;
    place(cyl(0.09, 0.09, 0.1, '#7A7684', 8), g, 0, 0.2, wz).rotation.z = Math.PI / 2;
  }
  place(block(0.26, 0.08, 0.8, '#1A1820'), g, 0, 0.3, -0.02);
  place(block(0.3, 0.3, 0.6, color), g, 0, 0.5, -0.32);
  place(block(0.26, 0.08, 0.52, '#1A1820'), g, 0, 0.69, -0.3);
  place(block(0.24, 0.62, 0.12, color), g, 0, 0.6, 0.42).rotation.x = -0.28;
  place(block(0.58, 0.03, 0.03, STEEL), g, 0, 0.95, 0.52);
  place(block(0.12, 0.06, 0.03, WHITE, neon(WHITE, 1.2)), g, 0, 0.84, 0.55);
  return g;
}

// ---------- Voitures ----------
// Des voitures de série, à l'échelle (les rues sont étroites, comme dans les vieux quartiers d'Asie) : citadine,
// berline, camionnette, taxi, coupé, tout-terrain, pick-up. La silhouette est extrudée (caisse peinte, puis
// l'habitacle vitré et son toit), quatre roues, phares et feux arrière ; celles qui roulent ont parfois des touches
// néon (style). Les géométries sont partagées entre les voitures d'un même modèle.
// Profils : [z (vers l'avant), y] le long de la voiture ; L longueur, W largeur, wheel rayon, axle demi-empattement.
const MODELS = {
  citadine: { L: 3.7, W: 1.62, wheel: 0.29, axle: 1.22, roof: [-1.45, 0.2, 1.42],
    body: [[-1.85, 0.24], [1.85, 0.24], [1.85, 0.6], [1.72, 0.72], [0.9, 0.82], [-1.72, 0.84], [-1.85, 0.7]],
    cab: [[0.9, 0.8], [0.2, 1.42], [-1.45, 1.42], [-1.74, 0.82]] },
  berline: { L: 4.4, W: 1.76, wheel: 0.31, axle: 1.45, roof: [-0.95, 0.25, 1.4],
    body: [[-2.2, 0.24], [2.2, 0.24], [2.2, 0.58], [2.06, 0.7], [1.0, 0.84], [-1.5, 0.86], [-2.14, 0.8], [-2.2, 0.62]],
    cab: [[1.0, 0.82], [0.25, 1.4], [-0.95, 1.4], [-1.62, 0.84]] },
  camionnette: { L: 4.5, W: 1.82, wheel: 0.32, axle: 1.55, painted: true,
    body: [[-2.25, 0.28], [2.25, 0.28], [2.25, 0.72], [2.05, 0.98], [-2.25, 0.98]],
    cab: [[2.05, 0.96], [1.5, 1.9], [-2.2, 1.9], [-2.25, 0.96]],
    glass: [[2.06, 0.98], [1.52, 1.86], [0.75, 1.86], [0.75, 0.98]] },
  // Le coupé : bas et long, l'habitacle en goutte d'eau, rejeté vers l'arrière.
  coupe: { L: 4.3, W: 1.84, wheel: 0.32, axle: 1.42, roof: [-1.05, -0.2, 1.16],
    body: [[-2.15, 0.22], [2.15, 0.22], [2.15, 0.48], [1.98, 0.6], [0.6, 0.72], [-1.75, 0.76], [-2.15, 0.68], [-2.15, 0.5]],
    cab: [[0.6, 0.7], [-0.2, 1.16], [-1.05, 1.16], [-1.78, 0.74]] },
  // Le tout-terrain blindé : haut, carré, de grosses roues, une rampe de phares sur le toit.
  suv: { L: 4.6, W: 1.96, wheel: 0.38, axle: 1.5, roof: [-2.1, 0.95, 1.74], lightbar: true,
    body: [[-2.3, 0.34], [2.3, 0.34], [2.3, 0.9], [2.12, 1.04], [-2.3, 1.06]],
    cab: [[1.45, 1.02], [0.95, 1.74], [-2.1, 1.74], [-2.28, 1.04]] },
  // Le pick-up : une cabine courte, un plateau à l'arrière.
  pickup: { L: 4.9, W: 1.9, wheel: 0.36, axle: 1.65, roof: [-0.65, 0.75, 1.66],
    body: [[-2.45, 0.3], [2.45, 0.3], [2.45, 0.82], [2.22, 0.96], [-2.45, 0.96]],
    cab: [[1.3, 0.94], [0.75, 1.66], [-0.65, 1.66], [-0.75, 0.94]] },
};
MODELS.taxi = MODELS.berline;
// Les silhouettes qui roulent (le taxi a celle de la berline).
export const CAR_MODELS = ['citadine', 'berline', 'taxi', 'coupe', 'suv', 'pickup', 'camionnette'];
export const carLength = (model) => (MODELS[model] || MODELS.berline).L;
const carGeo = new Map();
function extrude(pts, width) {
  const shape = new THREE.Shape(pts.map(([zz, y]) => new THREE.Vector2(zz, y)));
  const bevel = 0.04;
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1 });
  geo.translate(0, 0, -(width - 2 * bevel) / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}
function carGeometry(model) {
  if (carGeo.has(model)) return carGeo.get(model);
  const m = MODELS[model];
  const out = { body: extrude(m.body, m.W), cab: extrude(m.cab, m.W - (m.painted ? 0 : 0.14)), glass: m.glass ? extrude(m.glass, m.W + 0.02) : null };
  carGeo.set(model, out);
  return out;
}
const glassMat = () => mat('#14161C', { roughness: 0.08, metalness: 0.7 });
// La lueur néon sous la caisse, sur le sol mouillé : une tache de lumière additive (matériau partagé par couleur).
const underMats = new Map(), underGeos = new Map();
function underglow(g, m, model, color) {
  if (!underMats.has(color)) {
    underMats.set(color, new THREE.MeshBasicMaterial({ map: dotTex(), color, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false, fog: false, blending: THREE.AdditiveBlending }));
  }
  if (!underGeos.has(model)) underGeos.set(model, new THREE.PlaneGeometry(m.W + 1.3, m.L + 1.6));
  const pool = new THREE.Mesh(underGeos.get(model), underMats.get(color));
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.035;
  pool.renderOrder = 1;
  // Partagée, pas fusionnée avec la caisse.
  pool.userData.noMerge = true;
  pool.userData.shared = true;
  g.add(pool);
}
// Une voiture. style (facultatif, pour celles qui roulent) : ses touches cyberpunk, en couleur néon —
// glow (lueur sous la caisse), stripe (liseré sur les flancs), rims (jantes lumineuses), bar (phares et feux en
// bandeau continu plutôt qu'en paires).
export function car(parent, x, y, z, rot, color = '#B9B6BF', model = 'berline', style = {}) {
  const m = MODELS[model] || MODELS.berline, geo = carGeometry(model in MODELS ? model : 'berline');
  const g = group(parent, x, z, rot, y);
  const paint = mat(color, { roughness: 0.35, metalness: 0.45 });
  const body = new THREE.Mesh(geo.body, paint);
  body.castShadow = true;
  g.add(body);
  g.add(Object.assign(new THREE.Mesh(geo.cab, m.painted ? paint : glassMat()), { castShadow: true }));
  if (geo.glass) g.add(new THREE.Mesh(geo.glass, glassMat()));
  if (m.roof) {
    const [r0, r1, ry] = m.roof;
    place(block(m.W - 0.12, 0.05, r1 - r0 + 0.1, color, { opts: { roughness: 0.35, metalness: 0.45 } }), g, 0, ry + 0.01, (r0 + r1) / 2);
    place(block(m.W - 0.13, 0.5, 0.09, color, { opts: { roughness: 0.35, metalness: 0.45 } }), g, 0, ry - 0.28, (r0 + r1) / 2 - 0.15);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    place(cyl(m.wheel, m.wheel, 0.2, '#18171C', 14), g, sx * (m.W / 2 - 0.13), m.wheel, sz * m.axle).rotation.z = Math.PI / 2;
    const rim = place(cyl(m.wheel * 0.55, m.wheel * 0.55, 0.205, style.rims || '#8A8794', 10), g, sx * (m.W / 2 - 0.13), m.wheel, sz * m.axle);
    rim.rotation.z = Math.PI / 2;
    if (style.rims) rim.material = mat(style.rims, { emissive: style.rims, emissiveIntensity: 1.6 });
    if (!style.bar) place(block(0.32, 0.1, 0.04, sz > 0 ? '#F4F0FF' : '#C4204F', neon(sz > 0 ? '#F4F0FF' : '#C4204F', sz > 0 ? 2.2 : 1.6)), g, sx * (m.W / 2 - 0.3), sz > 0 ? 0.58 : 0.66, sz * (m.L / 2 + 0.01));
  }
  // Phares et feux en bandeau, d'un bord à l'autre.
  if (style.bar) for (const sz of [-1, 1]) place(block(m.W - 0.3, 0.05, 0.04, sz > 0 ? '#F4F0FF' : '#E0245E', neon(sz > 0 ? '#F4F0FF' : '#E0245E', sz > 0 ? 2.6 : 2.0)), g, 0, sz > 0 ? 0.6 : 0.68, sz * (m.L / 2 + 0.01));
  // Le liseré néon le long des flancs, sous la ligne de caisse.
  if (style.stripe) {
    const belt = Math.max(...m.body.map((p) => p[1])) - 0.2;
    for (const sx of [-1, 1]) place(block(0.02, 0.035, m.L * 0.72, style.stripe, neon(style.stripe, 2.4)), g, sx * (m.W / 2 + 0.006), belt, 0.05);
  }
  if (m.lightbar) place(block(m.W - 0.5, 0.08, 0.12, '#F4F0FF', neon('#F4F0FF', 2.4)), g, 0, m.roof[2] + 0.07, m.roof[1] - 0.15);
  if (model === 'taxi') place(block(0.55, 0.16, 0.24, '#F4F0FF', neon('#F4F0FF', 1.4)), g, 0, m.roof[2] + 0.12, -0.35);
  if (style.glow) underglow(g, m, model, style.glow);
  return g;
}

// Climatiseur accroché en façade.
export function acUnit(parent, x, y, z, rot) {
  const g = group(parent, x, z, rot, y);
  place(block(0.7, 0.5, 0.36, '#8A8598'), g, 0, 0, 0);
  place(cyl(0.17, 0.17, 0.02, '#4A4658', 12), g, 0.12, 0, 0.18).rotation.x = Math.PI / 2;
  place(block(0.04, 0.3, 0.3, '#5A566A'), g, -0.36, -0.2, -0.05);
}

// Escalier de secours en zigzag le long d'une façade (dans son repère : façade en z = 0, vers +z).
export function fireEscape(parent, x, z, rot, floors = 4, y0 = 3) {
  const g = group(parent, x, z, rot);
  for (let f = 0; f < floors; f++) {
    const y = y0 + f * 3;
    place(block(2.4, 0.06, 0.9, '#2E2A3A'), g, 0, y, 0.45);
    place(block(2.4, 0.04, 0.04, '#3E3950'), g, 0, y + 0.9, 0.9);
    for (const s of [-1, 1]) place(block(0.04, 0.9, 0.04, '#3E3950'), g, s * 1.18, y + 0.45, 0.9);
    // Volée de marches inclinée jusqu'au palier du dessous ; au premier palier, une échelle relevée.
    if (f > 0) place(block(3.72, 0.06, 0.6, '#2E2A3A'), g, 0, y - 1.5, 0.45).rotation.z = (f % 2 ? 1 : -1) * Math.atan2(3, 2.2);
    else place(block(0.4, 2.0, 0.04, '#3E3950'), g, 0.9, y - 1.0, 0.92);
  }
  return g;
}

// Câbles tendus (une seule géométrie de lignes pour tous) : list de [a, b, flèche], a et b des [x, y, z].
export function cables(parent, list, color = '#0A0910') {
  const pts = [];
  for (const [a, b, sag] of list) {
    const n = 14;
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const k = i / n;
      const p = new THREE.Vector3(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k - Math.sin(Math.PI * k) * sag, a[2] + (b[2] - a[2]) * k);
      if (prev) pts.push(prev, p);
      prev = p;
    }
  }
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color }));
  parent.add(lines);
  return lines;
}

// Enseigne en drapeau : caisson sombre bordé de néon, texte vertical sur les deux faces.
export function blade(parent, text, color, x, y, z, rot, h = 2.4) {
  const g = group(parent, x, z, rot, y);
  place(block(0.08, h, 0.6, DARK), g, 0, 0, 0);
  place(block(0.1, h + 0.06, 0.03, color, neon(color, 2)), g, 0, 0, 0.31);
  place(block(0.1, h + 0.06, 0.03, color, neon(color, 2)), g, 0, 0, -0.31);
  // Les deux potences qui la tiennent au mur (côté -z de son repère).
  for (const s of [-1, 1]) place(block(0.05, 0.05, 0.4, STEEL), g, 0, s * (h / 2 - 0.2), -0.5);
  const t = neonTex(text, color, { w: 96, h: 96 * Math.max(3, text.length * 0.8), vertical: true });
  return [signPlane(g, t.tex, 0.55, h - 0.1, 0.045, 0, 0, Math.PI / 2), signPlane(g, t.tex, 0.55, h - 0.1, -0.045, 0, 0, -Math.PI / 2)];
}

// Rambarde : poteaux et main courante de a à b (en x, z).
export function railing(parent, ax, az, bx, bz, h = 1.0, color = STEEL) {
  const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 0.8));
  const g = group(parent, (ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az));
  place(block(0.05, 0.05, len, color), g, 0, h, 0);
  place(block(0.03, 0.03, len, color), g, 0, h / 2, 0);
  for (let i = 0; i <= n; i++) place(block(0.05, h, 0.05, color), g, 0, h / 2, -len / 2 + (i * len) / n);
}

// Lanterne en papier suspendue (sa couleur est souvent celle de la tâche).
export function lantern(parent, x, y, z, color) {
  place(block(0.01, 0.4, 0.01, DARK), parent, x, y + 0.42, z);
  const l = place(cyl(0.16, 0.16, 0.36, color, 10), parent, x, y, z);
  l.material = mat(color, { emissive: color, emissiveIntensity: 1.3 });
  place(cyl(0.12, 0.12, 0.04, DARK, 10), parent, x, y + 0.2, z);
  place(cyl(0.12, 0.12, 0.04, DARK, 10), parent, x, y - 0.2, z);
}

// Un chat assis (sa queue bouge : animate).
export function cat(parent, x, y, z, rot, color = '#1E1B26') {
  const g = group(parent, x, z, rot, y);
  place(block(0.18, 0.2, 0.3, color), g, 0, 0.12, 0);
  place(block(0.16, 0.15, 0.15, color), g, 0, 0.3, 0.1);
  for (const s of [-1, 1]) place(block(0.04, 0.06, 0.03, color), g, s * 0.05, 0.4, 0.1);
  for (const s of [-1, 1]) place(block(0.03, 0.02, 0.01, '#E9D5FF', neon('#E9D5FF', 1.5)), g, s * 0.04, 0.32, 0.18);
  const tail = new THREE.Group();
  tail.position.set(0, 0.06, -0.15);
  place(block(0.04, 0.04, 0.26, color), tail, 0, 0, -0.12);
  tail.userData.noMerge = true;
  g.add(tail);
  return tail;
}

// Abri de bus : toit, vitre, banc, panneau publicitaire lumineux.
export function busStop(parent, x, z, rot, adTex) {
  const g = group(parent, x, z, rot);
  place(block(2.6, 0.08, 1.1, DARK), g, 0, 2.4, 0);
  place(block(2.6, 0.04, 0.04, LILAC, neon(LILAC, 2)), g, 0, 2.35, 0.55);
  for (const s of [-1, 1]) place(block(0.08, 2.4, 0.08, STEEL), g, s * 1.25, 1.2, -0.45);
  place(block(1.8, 0.06, 0.4, '#5A4A66'), g, 0.2, 0.45, -0.25);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.0, 0.03), mat('#2A2840', { transparent: true, opacity: 0.35, roughness: 0.1 }));
  glass.position.set(0, 1.25, -0.5);
  g.add(glass);
  place(block(0.1, 2.0, 1.0, DARK), g, -1.3, 1.2, 0);
  const p = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.6), new THREE.MeshBasicMaterial({ map: adTex, toneMapped: false }));
  p.position.set(-1.24, 1.25, 0);
  p.rotation.y = Math.PI / 2;
  g.add(p);
}

// ---------- Réseaux et équipements de rue ----------
// Poteau électrique de béton (comme dans les vieux quartiers d'Asie) : deux traverses et leurs isolateurs, un
// transformateur, un boîtier, des affichettes collées. Renvoie les bouts des traverses (pour y tendre les câbles).
export function utilityPole(parent, x, z, rot = 0, { h = 8.5, transformer = true, seed = 1 } = {}) {
  const g = group(parent, x, z, rot);
  place(cyl(0.1, 0.15, h, '#5E5B66', 8), g, 0, h / 2, 0);
  const ends = [];
  for (const [y, w] of [[h - 0.35, 1.7], [h - 1.0, 1.3]]) {
    place(block(w, 0.08, 0.09, '#34323E'), g, 0, y, 0);
    for (const sx of [-w / 2 + 0.1, 0, w / 2 - 0.1]) {
      place(cyl(0.025, 0.035, 0.1, '#B9B4C8', 6), g, sx, y + 0.09, 0).castShadow = false;
      ends.push([sx, y + 0.14, 0]);
    }
  }
  if (transformer) {
    place(cyl(0.24, 0.24, 0.72, '#77748A', 10), g, 0, h - 2.2, 0.36);
    place(block(0.08, 0.5, 0.2, '#34323E'), g, 0, h - 2.2, 0.13);
    place(cyl(0.025, 0.025, 0.9, '#2A2834', 5), g, 0.12, h - 1.45, 0.3).rotation.z = 0.25;
  }
  place(block(0.32, 0.48, 0.2, '#4A4758'), g, 0, 2.6, 0.2);
  place(block(0.05, 0.05, 0.12, '#2A2834'), g, -0.12, 2.25, 0.2);
  const r = rng(seed * 17 + 5), papers = ['#E9E4F5', '#F9D5E8', '#D8CCF0', '#BDB8C8'];
  for (let i = 0; i < 4; i++) {
    const a = r() * Math.PI * 2, y = 1.2 + r() * 0.9;
    const p = place(block(0.14 + r() * 0.06, 0.2 + r() * 0.08, 0.004, papers[i % 4], { shadow: false }), g, Math.sin(a) * 0.135, y, Math.cos(a) * 0.135);
    p.rotation.y = a;
  }
  for (let y = 2.4; y < h - 2.6; y += 0.45) place(block(0.18, 0.025, 0.025, '#3A3846', { shadow: false }), g, 0, y, 0).rotation.y = (y * 7) % 2 > 1 ? Math.PI / 2 : 0;
  g.updateMatrixWorld(true);
  return ends.map((p) => g.localToWorld(new THREE.Vector3(...p)).toArray());
}

// Caméra de surveillance sur sa potence (y : hauteur de la fixation) ; rot : vers où elle regarde.
export function cctv(parent, x, y, z, rot = 0) {
  const g = group(parent, x, z, rot, y);
  place(block(0.08, 0.14, 0.04, '#2A2834'), g, 0, 0, 0);
  place(block(0.04, 0.04, 0.24, '#3A3846'), g, 0, 0, 0.12);
  const head = place(block(0.12, 0.1, 0.3, '#D8D4E2'), g, 0, -0.06, 0.3);
  head.rotation.x = 0.35;
  place(block(0.14, 0.02, 0.34, '#B9B4C8'), g, 0, 0.0, 0.29).rotation.x = 0.35;
  place(block(0.025, 0.025, 0.01, ROSE, { shadow: false, ...neon(ROSE, 2.4) }), g, 0.035, -0.09, 0.42);
  return g;
}

// Armoire technique de trottoir : caisson gris, portes, aération, autocollants et un tag.
export function cabinet(parent, x, z, rot = 0, seed = 1) {
  const g = group(parent, x, z, rot);
  place(block(0.9, 1.25, 0.42, '#5A5866'), g, 0, 0.66, 0);
  place(block(0.96, 0.05, 0.48, '#45434F'), g, 0, 1.31, 0);
  place(block(0.94, 0.06, 0.44, '#2E2C36'), g, 0, 0.03, 0);
  place(block(0.008, 1.05, 0.004, '#2E2C36', { shadow: false }), g, 0, 0.66, 0.212);
  for (let y = 1.0; y < 1.18; y += 0.05) place(block(0.3, 0.012, 0.004, '#2E2C36', { shadow: false }), g, -0.22, y, 0.212);
  const r = rng(seed * 7 + 1), stickers = [ROSE, LILAC, '#E9E4F5', MAGENTA, '#1E1C26'];
  for (let i = 0; i < 6; i++) place(block(0.06 + r() * 0.1, 0.05 + r() * 0.1, 0.004, stickers[i % 5], { shadow: false }), g, -0.35 + r() * 0.7, 0.3 + r() * 0.8, 0.214);
  return g;
}

// Carriole de cuisine de rue (brochettes) : caisson sur deux roues, plan de cuisson et sa marmite, bâche tendue sur
// quatre perches, deux lanternes, deux tabourets. Renvoie où monte la vapeur et où brillent les lanternes.
export function foodCart(parent, x, z, rot = 0) {
  const g = group(parent, x, z, rot);
  place(block(1.7, 0.85, 0.75, '#3A2F48'), g, 0, 0.55, 0);
  place(block(1.8, 0.05, 0.85, '#8A8798', { opts: { roughness: 0.3, metalness: 0.7 } }), g, 0, 1.0, 0);
  place(block(1.7, 0.12, 0.02, ROSE, { shadow: false, ...neon(ROSE, 1.4) }), g, 0, 0.9, 0.38);
  for (const sx of [-1, 1]) place(cyl(0.3, 0.3, 0.08, '#18171C', 12), g, sx * 0.7, 0.3, -0.42).rotation.x = Math.PI / 2;
  place(block(0.7, 0.06, 0.32, '#1E1C26'), g, -0.35, 1.06, -0.1);
  for (let i = 0; i < 6; i++) place(block(0.03, 0.02, 0.28, '#C9A08A', { shadow: false }), g, -0.6 + i * 0.1, 1.1, -0.1);
  place(cyl(0.17, 0.15, 0.26, '#6E6C78', 12), g, 0.45, 1.16, -0.12);
  for (const [sx, sz] of [[-0.82, -0.38], [0.82, -0.38], [-0.82, 0.38], [0.82, 0.38]]) place(block(0.035, 1.25, 0.035, '#2A2834'), g, sx, 1.62, sz);
  for (let i = 0; i < 6; i++) place(block(0.3, 0.03, 1.0, i % 2 ? '#E9E4F5' : '#6B3A66'), g, -0.75 + i * 0.3, 2.28, 0.05).rotation.x = -0.12;
  for (const sx of [-0.55, 0.55]) lantern(g, sx, 1.9, 0.42, ROSE);
  for (const sx of [-0.4, 0.4]) {
    place(cyl(0.16, 0.16, 0.05, '#4A4152', 10), g, sx, 0.62, 0.75);
    place(cyl(0.025, 0.04, 0.6, '#2A2834', 6), g, sx, 0.3, 0.75);
  }
  g.updateMatrixWorld(true);
  const w = (lx, ly, lz) => g.localToWorld(new THREE.Vector3(lx, ly, lz));
  return { steam: w(0.45, 1.3, -0.12), lanterns: [w(-0.55, 1.9, 0.42), w(0.55, 1.9, 0.42)] };
}

// Descente d'eau le long d'un mur (de y0 à y1), avec ses colliers.
export function downpipe(parent, x, z, y1, y0 = 0) {
  place(cyl(0.05, 0.05, y1 - y0, '#4A4658', 6), parent, x, (y0 + y1) / 2, z).castShadow = false;
  for (let y = y0 + 1.5; y < y1; y += 2) place(cyl(0.065, 0.065, 0.04, '#34313F', 6), parent, x, y, z).castShadow = false;
}

// ---------- Toits ----------
// Peu de choses sur un toit, mais vraies : un réservoir d'eau en bois sur pieds (immeuble de brique), une cuve
// sur châssis (logements), un caisson de ventilation, une cage d'escalier.
export function waterTower(parent, x, y, z) {
  for (const [a, b] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) place(block(0.07, 1.1, 0.07, DARK), parent, x + a, y + 0.55, z + b);
  place(cyl(0.72, 0.72, 1.5, '#5A4638', 12), parent, x, y + 1.85, z);
  place(cyl(0.78, 0.05, 0.5, '#3A3236', 12), parent, x, y + 2.85, z);
  for (const k of [1.35, 2.35]) place(cyl(0.735, 0.735, 0.05, '#2A2428', 12), parent, x, y + k, z);
}
export function roofTank(parent, x, y, z, rot = 0) {
  const g = group(parent, x, z, rot, y);
  for (const [a, b] of [[-0.6, -0.4], [0.6, -0.4], [-0.6, 0.4], [0.6, 0.4]]) place(block(0.08, 0.6, 0.08, '#3A3940'), g, a, 0.3, b);
  place(block(1.5, 0.9, 1.0, '#8E8A86'), g, 0, 1.05, 0);
  place(block(1.52, 0.04, 1.02, '#6A6662'), g, 0, 1.0, 0);
}
export function hvac(parent, x, y, z, rot = 0, w = 1.8) {
  const g = group(parent, x, z, rot, y);
  place(block(w, 0.9, 1.1, '#6E6C72'), g, 0, 0.45, 0);
  for (let k = 0; k < Math.floor(w / 0.6); k++) place(cyl(0.22, 0.22, 0.04, '#2A292E', 12), g, -w / 2 + 0.3 + k * 0.6, 0.92, 0);
}
export function stairHut(parent, x, y, z, rot = 0, color = '#4A4850') {
  const g = group(parent, x, z, rot, y);
  place(block(1.6, 2.3, 2.0, color), g, 0, 1.15, 0);
  place(block(0.9, 1.9, 0.04, '#24222A'), g, 0, 0.95, 1.01);
  place(block(1.7, 0.08, 2.1, '#34323A'), g, 0, 2.34, 0);
}
