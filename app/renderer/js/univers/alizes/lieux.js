// Les quatre lieux des Alizés vus de dehors, chacun tourné vers la caméra (plan.js) : la paillote (son bar de bambou
// et son toit de chaume), l'école de surf (ses planches dressées, ses combinaisons qui sèchent), la cabane de pêcheurs
// (ses filets, ses casiers), les bungalows sur pilotis (trois cases, leurs terrasses, leurs échelles de bain).
// Comme à Mégapole : quand une tâche s'y installe, ses lumières s'allument (lampions, guirlande, lanterne, torches) ;
// quand quelqu'un y travaille, la porte s'éclaire et le panneau passe sur « OUVERT ». Un clic fait entrer dans la pièce
// (interieurs.js).
import * as THREE from 'three';
import { place, mergeStatic } from '../../kit.js';
import { C, openTex, netTex, tinTex } from './peintures.js';
import {
  block, flat, solid, post, textured, plankBox, planksMat, gableRoof, gableGeo, hipRoof, sign, signOf, ponton, glowMat, glowPane,
} from './mobilier.js';

function frame(parent, L) {
  const g = new THREE.Group();
  g.position.set(L.x, 0, L.z);
  g.rotation.y = L.rot || 0;
  parent.add(g);
  return g;
}
// Le panneau OUVERT / FERMÉ, sur son pied : les deux faces, l'une ou l'autre visible.
function openSign(g, x, z, rotY = 0) {
  const s = new THREE.Group();
  s.position.set(x, 0, z);
  s.rotation.y = rotY;
  g.add(s);
  post(s, -0.32, 0, 0.75, 0, 0.03, C.woodD, 5);
  post(s, 0.32, 0, 0.75, 0, 0.03, C.woodD, 5);
  const open = sign(s, openTex(true), 0.8, 0.3, 0, 0.9, 0.02);
  const closed = sign(s, openTex(false), 0.8, 0.3, 0, 0.9, 0.025);
  open.visible = false;
  return { open, closed };
}
// Une rangée de petites lumières (lampions, ampoules) entre deux points du repère du lieu.
function garland(g, a, b, n, colors, sag = 0.18) {
  const mats = colors.map((c) => glowMat(c));
  const geo = new THREE.IcosahedronGeometry(0.11, 0);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const m = new THREE.Mesh(geo, mats[i % mats.length]);
    m.position.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * sag, a[2] + (b[2] - a[2]) * t);
    m.userData.noMerge = true;
    g.add(m);
  }
  return mats;
}
function stool(g, x, z, h = 0.72) {
  post(g, x, 0, h, z, 0.04, C.woodD, 5);
  place(solid(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 10), C.bamboo), g, x, h, z);
}

// ---------- La paillote ----------
function paillote(g, L) {
  const { w, d } = L, y = 0.35;
  place(textured(new THREE.BoxGeometry(w + 0.8, y, d + 0.8), planksMat(C.woodD, true)), g, 0, y / 2, 0);
  for (let k = 0; k < 3; k++) place(block(1.8, 0.12, 0.34, C.woodD), g, w / 2 - 1.6, 0.06 + k * 0.11, d / 2 + 0.55 - k * 0.12);
  // Les poteaux de bambou, le mur tressé du fond, les murets des côtés.
  for (const [x, z] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [0, -d / 2]]) post(g, x, y, 2.65, z, 0.1, C.bamboo, 7);
  place(block(w, 2.2, 0.12, '#B39A72'), g, 0, y + 1.1, -d / 2 + 0.08);
  for (const s of [-1, 1]) place(block(0.12, 1.0, d - 0.2, C.bamboo), g, s * (w / 2 - 0.02), y + 0.5, 0);
  // Les étagères de bouteilles, au fond ; derrière, la lumière quand on y travaille.
  const glow = glowPane(g, w - 1.2, 1.4, 0, y + 1.25, -d / 2 + 0.15);
  for (const yy of [1.35, 1.85]) {
    place(block(w - 1.6, 0.05, 0.24, C.woodD), g, 0, y + yy, -d / 2 + 0.3);
    for (let i = 0; i < 9; i++) place(solid(new THREE.CylinderGeometry(0.045, 0.05, 0.28, 6), [C.glass, C.rose, C.lav, '#F4EBD8'][i % 4]), g, -2.4 + i * 0.6, y + yy + 0.16, -d / 2 + 0.3);
  }
  // Le comptoir et ses six tabourets.
  place(textured(new THREE.BoxGeometry(w - 1.0, 1.05, 0.5), planksMat('#9C7B58', true)), g, 0, y + 0.525, d / 2 - 0.35);
  place(block(w - 0.7, 0.08, 0.72, '#D9C29A'), g, 0, y + 1.09, d / 2 - 0.3);
  for (let i = 0; i < 6; i++) stool(g, -2.6 + i * 1.04, d / 2 + 0.35, 0.72);
  // Le toit de chaume, son enseigne, ses lampions.
  hipRoof(g, w + 1.8, d + 1.8, 2.0, 2.6, { thatch: true });
  sign(g, signOf('LA PAILLOTE', { sub: 'COCKTAILS · JUS FRAIS' }), 2.6, 0.82, -0.6, 2.45, d / 2 + 0.95, { tiltX: -0.08 });
  const lights = garland(g, [-w / 2 - 0.7, 2.5, d / 2 + 1.0], [w / 2 + 0.7, 2.5, d / 2 + 1.0], 11, [C.hibiscus, '#F4EBD8', C.lav]);
  return { glows: [glow], lights, sign: openSign(g, w / 2 + 0.55, d / 2 + 1.4, -0.3) };
}

// ---------- L'école de surf ----------
function surf(g, L) {
  const { w, d } = L, h = 3.0;
  place(block(w + 0.3, 0.2, d + 0.3, '#CFC3B2'), g, 0, 0.1, 0);
  place(plankBox(w, h, d, C.chaux, true), g, 0, 0.2 + h / 2, 0);
  // La grande porte roulante, ouverte : dedans, la lumière quand on y travaille.
  const glow = glowPane(g, 2.8, 2.3, -0.6, 0.2 + 1.15, d / 2 + 0.02, '#FFEBD2');
  place(block(3.0, 0.14, 0.1, C.slateD), g, -0.6, 0.2 + 2.37, d / 2 + 0.04);
  gableRoof(g, w + 0.8, d + 0.8, 1.3, 0.2 + h, flat(C.slate));
  place(block(w + 0.9, 0.12, 0.2, C.slateD), g, 0, 0.2 + h + 1.3, 0);
  sign(g, signOf('ÉCOLE DE SURF', { sub: 'COURS · LOCATION', accent: C.slateD }), 3.0, 0.62, -0.6, 0.2 + 2.85, d / 2 + 0.06);
  // La fenêtre, ses volets.
  place(block(0.9, 0.8, 0.04, '#5B6A72'), g, w / 2 - 1.0, 1.75, d / 2 + 0.03);
  for (const s of [-1, 1]) place(block(0.42, 0.8, 0.04, C.glass), g, w / 2 - 1.0 + s * 0.68, 1.75, d / 2 + 0.04);
  // Le râtelier de planches, à l'ouest de la porte ; deux planches plantées dans le sable à l'est.
  for (const x of [-w / 2 + 0.2, -w / 2 + 1.5]) post(g, x, 0, 1.6, d / 2 + 0.9, 0.05, C.woodD, 5);
  place(block(1.5, 0.06, 0.06, C.woodD), g, -w / 2 + 0.85, 1.55, d / 2 + 0.9);
  [C.hibiscus, '#F4EBD8', C.lav, C.glass, C.rose].forEach((c, i) => {
    const b = place(solid(new THREE.CapsuleGeometry(0.22, 1.6, 3, 8), c), g, -w / 2 + 0.25 + i * 0.3, 1.0, d / 2 + 0.7);
    b.scale.set(1, 1, 0.22);
    b.rotation.x = -0.28;
  });
  for (const [x, c, r] of [[w / 2 + 0.9, C.lav, 0.12], [w / 2 + 1.5, C.hibiscus, -0.1]]) {
    const b = place(solid(new THREE.CapsuleGeometry(0.24, 1.7, 3, 8), c), g, x, 0.9, d / 2 + 1.2);
    b.scale.set(1, 1, 0.22);
    b.rotation.z = r;
  }
  // Les combinaisons qui sèchent sur un fil.
  post(g, w / 2 + 0.4, 0, 1.9, -0.6, 0.04, C.woodD, 5);
  post(g, w / 2 + 0.4, 0, 1.9, 1.6, 0.04, C.woodD, 5);
  for (let i = 0; i < 3; i++) place(block(0.06, 1.05, 0.46, i % 2 ? C.slateD : '#3F4B5E'), g, w / 2 + 0.4, 1.3, -0.2 + i * 0.6);
  // La guirlande d'ampoules sous l'avant-toit.
  const lights = garland(g, [-w / 2 - 0.3, 3.05, d / 2 + 0.45], [w / 2 + 0.3, 3.05, d / 2 + 0.45], 9, ['#FFF1D8'], 0.12);
  return { glows: [glow], lights, sign: openSign(g, 3.3, d / 2 + 1.15, -0.2) };
}

// ---------- La cabane de pêcheurs ----------
let netMat = null, tinMat = null;
function peche(g, L) {
  const { w, d } = L, h = 2.6;
  place(block(w + 0.4, 0.3, d + 0.4, C.woodD), g, 0, 0.15, 0);
  place(plankBox(w, h, d, '#A88A6A'), g, 0, 0.3 + h / 2, 0);
  tinMat ??= new THREE.MeshStandardMaterial({ map: tinTex().tex, roughness: 0.6, metalness: 0.2 });
  gableRoof(g, w + 0.7, d + 0.7, 1.1, 0.3 + h, tinMat);
  const glow = glowPane(g, 1.2, 1.95, 0.6, 0.3 + 0.98, d / 2 + 0.02);
  place(block(0.95, 0.8, 0.04, '#5B6A72'), g, -1.7, 1.6, d / 2 + 0.03);
  for (const s of [-1, 1]) place(block(0.45, 0.8, 0.04, C.glass), g, -1.7 + s * 0.7, 1.6, d / 2 + 0.04);
  sign(g, signOf('POISSON FRAIS', { sub: 'ARRIVAGE DU MATIN', accent: C.slateD, bg: '#DCD3C2' }), 2.2, 0.6, 0.6, 0.3 + 2.25, d / 2 + 0.06);
  // Le séchoir à filets, au nord de la cabane, ses flotteurs.
  netMat ??= new THREE.MeshStandardMaterial({ map: netTex().tex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 });
  for (const x of [w / 2 + 0.7, w / 2 + 3.5]) post(g, x, 0, 2.2, d / 2 + 0.2, 0.06, C.woodD);
  place(block(2.9, 0.06, 0.06, C.woodD), g, w / 2 + 2.1, 2.15, d / 2 + 0.2);
  const net = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 1.6), netMat);
  net.position.set(w / 2 + 2.1, 1.35, d / 2 + 0.2);
  net.userData.noMerge = true;
  g.add(net);
  for (let i = 0; i < 6; i++) place(solid(new THREE.SphereGeometry(0.09, 8, 6), i % 2 ? C.lav : '#F4EBD8'), g, w / 2 + 0.9 + i * 0.45, 2.02, d / 2 + 0.23);
  // Les casiers, empilés au sud.
  for (let k = 0; k < 4; k++) {
    const c = place(block(0.75, 0.5, 0.6, '#8F7255'), g, -w / 2 - 0.7, 0.25 + (k > 2 ? 0.5 : 0), 1.4 - (k % 3) * 0.75);
    c.rotation.y = 0.1 * k;
  }
  // La lanterne à côté de la porte.
  place(block(0.12, 0.5, 0.12, C.ink), g, 1.45, 2.15, d / 2 + 0.15);
  const lantern = glowMat('#FFE3C2');
  const l = place(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.22), lantern), g, 1.45, 1.8, d / 2 + 0.18);
  l.userData.noMerge = true;
  return { glows: [glow], lights: [lantern], sign: openSign(g, 2.1, d / 2 + 1.2, -0.15) };
}

// ---------- Les bungalows ----------
function hut(parent, x, z) {
  const h = new THREE.Group();
  h.position.set(x, 0, z);
  parent.add(h);
  for (const [px, pz] of [[-1.6, 2.3], [1.6, 2.3], [1.6, -1.7], [-1.6, -1.7], [0, 2.3]]) post(h, px, -0.6, 1.0, pz, 0.09, C.woodD);
  place(textured(new THREE.BoxGeometry(3.8, 0.16, 4.6), planksMat(C.wood, true)), h, 0, 1.0, 0.3);
  place(plankBox(3.2, 2.2, 2.6, '#C9A47C', true), h, 0, 2.18, -0.6);
  const glow = glowPane(h, 0.95, 1.75, -0.4, 1.95, 0.72);
  place(block(0.8, 0.7, 0.04, '#5B6A72'), h, 0.85, 2.15, 0.72);
  hipRoof(h, 4.3, 3.7, 1.8, 3.28, { thatch: true });
  // La rambarde de la terrasse, l'échelle de bain, une chaise longue (à l'est de la porte, le long de la rambarde :
  // l'allée de la terrasse reste libre, pauses.js).
  for (const px of [-1.8, -0.9, 0.9, 1.8]) post(h, px, 1.08, 1.7, 2.5, 0.035, C.woodD, 5);
  place(block(3.7, 0.05, 0.06, C.woodD), h, 0, 1.7, 2.5);
  for (const s of [-1, 1]) place(block(0.05, 1.5, 0.05, '#C9C4B8'), h, s * 0.25, 0.4, 2.65);
  for (let k = 0; k < 4; k++) place(block(0.5, 0.04, 0.05, '#C9C4B8'), h, 0, 0.05 + k * 0.32, 2.65);
  place(block(1.5, 0.22, 0.62, '#F1EADB'), h, 1.0, 1.2, 1.95);
  const back = place(block(0.06, 0.7, 0.62, C.glass), h, 0.3, 1.45, 1.95);
  back.rotation.z = 0.45;
  return glow;
}
function bungalows(parent, L) {
  const g = new THREE.Group();
  parent.add(g);
  ponton(g, L.ponton[0], L.ponton[1], 1.6, 0.9);
  // Les marches, du ponton jusqu'au sable.
  for (let k = 0; k < 4; k++) {
    const top = 0.9 - (k + 1) * 0.18;
    place(textured(new THREE.BoxGeometry(0.32, top, 1.5), planksMat(C.wood, true)), g, L.ponton[0][0] + 0.16 + k * 0.3, top / 2, L.ponton[0][1]);
  }
  const glows = L.huts.map(([x, z]) => hut(g, x, z));
  // Deux torches à l'entrée du ponton, allumées quand le lieu a une tâche.
  const flame = glowMat('#FFD9B0');
  for (const s of [-1, 1]) {
    const [x, z] = [L.ponton[0][0] + 0.4, L.ponton[0][1] + s * 1.2];
    post(g, x, 0, 1.6, z, 0.05, C.woodD, 5);
    place(block(0.22, 0.25, 0.22, C.thatch), g, x, 1.65, z);
    const f = place(new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.32, 6), flame), g, x, 1.92, z);
    f.userData.noMerge = true;
  }
  // Le panneau, à l'entrée du ponton.
  const s = openSign(g, L.ponton[0][0] + 0.5, L.ponton[0][1] - 2.3, Math.PI / 2 - 0.4);
  sign(g, signOf('BUNGALOWS', { sub: 'SUR PILOTIS', accent: C.boug }), 1.7, 0.5, L.ponton[0][0] + 0.5, 1.45, L.ponton[0][1] - 2.3, { rotY: Math.PI / 2 - 0.4 });
  return { g, glows, lights: [flame], sign: s };
}

// Les quatre lieux, dans leurs groupes (cliquables : userData.cell), chacun fusionné à part.
export function buildLieux(parent, LIEUX) {
  const MAKERS = { paillote, surf, peche };
  return LIEUX.map((L, cell) => {
    let group, parts;
    if (L.id === 'bungalows') { parts = bungalows(parent, L); group = parts.g; } else { group = frame(parent, L); parts = MAKERS[L.id](group, L); }
    group.userData.cell = cell;
    mergeStatic(group);
    group.userData.noMerge = true;
    return { cell, group, glows: parts.glows, lights: parts.lights, sign: parts.sign };
  });
}
export { gableGeo };
