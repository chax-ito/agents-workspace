// Les intérieurs des quatre lieux des Alizés. Vus de l'île, les lieux sont des bâtiments (lieux.js) ; quand on entre
// dans l'un d'eux, sa pièce est construite ici (buildZone), au centre de la scène, et libérée quand on en ressort. Comme
// à Mégapole, la pièce est vue en coupe : deux murs au fond (nord et ouest), percés de fenêtres sur le lagon ; côté
// caméra, un muret et la porte de sortie. Chaque pièce a ses six postes (un ordinateur portable chacun), la place de son
// référent, son aménagement, ses lumières (les lampes des lieux, déplacées ici) et une natte à la couleur de la tâche.
// - La paillote : six tabourets au comptoir de bambou, le barman derrière, l'ardoise des cocktails, les lampions.
// - L'école de surf : deux rangées d'établis, le râtelier de planches, les combinaisons, le tableau des marées.
// - La cabane de pêcheurs : une longue table face aux filets qui sèchent, la glacière, les casiers, le vieux pêcheur.
// - Les bungalows : un salon de rotin face aux baies ouvertes sur le lagon, un plancher de verre, le gérant.
import * as THREE from 'three';
import { cyl, place } from '../../kit.js';
import { PLACES } from './fiche.js';
import { C, planksTex, vueTex, natteTex, menuTex, vagueTex, mareesTex, netTex, stripesTex, signTex } from './peintures.js';
import { block, solid, post, plankBox, planksMat, thatchMat, textured, glowMat } from './mobilier.js';
import { newDesk, paintScreen, stateRing, leadSpot } from '../megapole/postes.js';
import { laptop, stool, rattanChair, cup } from './postes.js';

const V3 = THREE.Vector3;
const H = 3.0; // hauteur des murs
const SIZES = { paillote: [11, 7.5], surf: [12, 8], peche: [11, 7.5], bungalows: [12, 8] };
// La porte de chaque pièce, dans le muret sud (côté caméra) : abscisse de son milieu.
const DOORS = { paillote: 3.6, surf: 3.4, peche: -3.4, bungalows: 3.6 };
const WALLS = { paillote: '#B39A72', surf: '#EDE6D8', peche: '#A88A6A', bungalows: '#C9A47C' };
const FLOORS = { paillote: '#B8936C', surf: '#CFC6B4', peche: '#9C8468', bungalows: '#C9A47C' };
const doorOf = (cell) => DOORS[PLACES[cell].id];

// L'emprise d'une pièce (centrée sur l'origine) et sa hauteur.
export function roomRect(cell) {
  const [W, D] = SIZES[PLACES[cell].id];
  return { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2, top: H };
}

// Matières faites une fois, réutilisées à chaque entrée.
const cache = new Map();
const once = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
const floorMat = (key, W, D, color) => once(`floor|${key}`, () => {
  const t = planksTex(color, true, 9).tex.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(W / 2.2, D / 2.2);
  t.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 });
});
const paintMat = (key, make, opts = {}) => once(key, () => new THREE.MeshStandardMaterial({ map: make().tex || make(), roughness: 0.9, ...opts }));
function picture(g, material, w, h, x, y, z, rotY = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  m.userData.noMerge = true;
  g.add(m);
  return m;
}
// Une fenêtre sur le lagon : la vue, son cadre de bois, ses deux volets ouverts. Dans le mur nord (rotY 0) ou ouest.
function window(g, x, y, z, w, h, rotY = 0) {
  const f = new THREE.Group();
  f.position.set(x, y, z);
  f.rotation.y = rotY;
  g.add(f);
  const seed = Math.round(w * 10);
  picture(f, once(`vue|${seed}`, () => { const t = vueTex(seed).tex; return new THREE.MeshStandardMaterial({ map: t, emissive: '#FFFFFF', emissiveMap: t, emissiveIntensity: 0.25, roughness: 0.9 }); }), w, h, 0, 0, 0.02);
  for (const s of [-1, 1]) {
    place(block(0.08, h + 0.12, 0.08, C.woodD), f, s * (w / 2 + 0.02), 0, 0.05);
    place(block(w / 2, h, 0.04, C.glass), f, s * (w * 0.75 + 0.06), 0, 0.06);
  }
  place(block(w + 0.2, 0.08, 0.1, C.woodD), f, 0, h / 2 + 0.04, 0.05);
  place(block(w + 0.3, 0.08, 0.2, C.woodD), f, 0, -h / 2 - 0.04, 0.1);
}

// La coque d'une pièce (W × D, centrée sur l'origine) : son plancher, ses deux murs du fond (et leur frange de chaume),
// ses fenêtres, le muret et la porte de sortie côté caméra (abscisse door). windows : [x, largeur] dans le mur nord ;
// side : [z, largeur] dans le mur ouest. key : le nom de sa matière de plancher (faite une fois). Les salles des
// services (salles.js) ont la même.
export function roomShell(g, { key, W, D, door, wall, floor: floorColor, vertical = true, windows = [], side = [] }) {
  const x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2, r = { x0, x1, z0, z1, top: H };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat(key, W, D, floorColor));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.004;
  floor.receiveShadow = true;
  floor.userData.noMerge = true;
  g.add(floor);
  place(plankBox(W + 0.4, H, 0.2, wall, vertical), g, 0, H / 2, z0 - 0.1);
  place(plankBox(0.2, H, D + 0.4, wall, vertical), g, x0 - 0.1, H / 2, 0);
  // La frange de chaume en haut des murs, et la plinthe.
  for (const [w, d, x, z] of [[W + 0.6, 0.5, 0, z0 + 0.1], [0.5, D + 0.6, x0 + 0.1, 0]]) {
    const t = place(textured(new THREE.BoxGeometry(w, 0.32, d), thatchMat()), g, x, H - 0.1, z);
    t.userData.noMerge = true;
  }
  place(block(W, 0.12, 0.05, C.woodD), g, 0, 0.06, z0 + 0.02);
  place(block(0.05, 0.12, D, C.woodD), g, x0 + 0.02, 0.06, 0);
  for (const [x, w] of windows) window(g, x, 1.75, z0 + 0.01, w, 1.15);
  for (const [z, w] of side) window(g, x0 + 0.01, 1.75, z, w, 1.15, Math.PI / 2);
  // Le muret côté caméra (sud et est), ouvert sur la porte.
  const dw = 1.3, da = door - dw / 2, db = door + dw / 2;
  place(block(da - x0 + 0.2, 0.3, 0.2, wall), g, (x0 - 0.2 + da) / 2, 0.15, z1 + 0.1);
  place(block(x1 + 0.2 - db, 0.3, 0.2, wall), g, (db + x1 + 0.2) / 2, 0.15, z1 + 0.1);
  place(block(0.2, 0.3, D + 0.4, wall), g, x1 + 0.1, 0.15, 0);
  // La porte de sortie : un cadre de bois, un battant entrouvert, un petit panneau « SORTIE ». Un clic dessus fait
  // ressortir (main.js) ; elle n'est pas fusionnée avec le reste, pour rester cliquable.
  const exit = new THREE.Group();
  exit.userData.noMerge = true;
  exit.userData.exit = true;
  for (const sx of [-1, 1]) place(block(0.12, 2.4, 0.2, C.woodD), exit, door + sx * (dw / 2 + 0.02), 1.2, z1 + 0.1);
  place(block(dw + 0.2, 0.14, 0.22, C.woodD), exit, door, 2.42, z1 + 0.1);
  // Le battant tourne autour de son gond (à gauche de la porte).
  const leaf = place(textured(new THREE.BoxGeometry(dw - 0.1, 2.25, 0.05).translate((dw - 0.1) / 2, 0, 0), planksMat('#9C7B58', true)), exit, door - dw / 2 + 0.05, 1.13, z1 + 0.12);
  leaf.rotation.y = -0.9;
  picture(exit, once('sortie', () => new THREE.MeshStandardMaterial({ map: signTex('SORTIE', { w: 256, h: 80, accent: C.boug }), roughness: 0.8 })), 0.7, 0.22, door, 2.68, z1 + 0.13);
  g.add(exit);
  g.userData.exitDoor = exit;
  return {
    ...r, W, D, door, doorOut: new V3(door, 0, z1 + 0.9), doorIn: new V3(door, 0, z1 - 0.6),
    exit: { at: [door, 2.95, z1 + 0.2], hits: [exit] },
    frame: [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1 + 0.3], [x0, 0, z1 + 0.3], [x0, H, z0], [x1, H, z0], [x0, H, z1]],
  };
}
// La coque d'une pièce de lieu (cell : son emplacement).
function shell(g, cell, opts = {}) {
  const id = PLACES[cell].id, [W, D] = SIZES[id];
  return roomShell(g, { key: id, W, D, door: doorOf(cell), wall: WALLS[id], floor: FLOORS[id], vertical: id !== 'peche', ...opts });
}

function finishDesk(desk, task, i, route) {
  desk.slot = i;
  desk.task = task.id;
  desk.cell = task.cell;
  desk.route = route;
  desk.cup = cup;
  paintScreen(desk, 'off', 0);
  return desk;
}
// Un poste à la place s ({ x, z, rot }) : le meuble selon le lieu (kind : bar, bench, table, low, desk), l'ordinateur
// portable, le siège ; desk : un bureau simple. Les salles des services (salles.js) en ont aussi.
export function islandDesk(parent, s, kind, i) {
  const g = new THREE.Group();
  g.position.set(s.x, 0, s.z);
  g.rotation.y = s.rot;
  parent.add(g);
  const desk = newDesk(g, s.rot, 'LIBRE');
  if (kind === 'bar') {
    laptop(g, desk, -0.05, 0.86, -0.18);
    stool(g, 0, 0.72);
    desk.cupAt = new V3(0.27, 0.86, -0.12);
  } else if (kind === 'bench') {
    place(block(1.3, 0.06, 0.66, '#B8936C'), g, 0, 0.78, 0);
    for (const sx of [-0.58, 0.58]) for (const sz of [-0.26, 0.26]) place(block(0.06, 0.75, 0.06, C.woodD), g, sx, 0.375, sz);
    place(block(1.2, 0.04, 0.55, C.woodD), g, 0, 0.25, 0);
    laptop(g, desk, 0.0, 0.81, -0.1);
    place(block(0.12, 0.07, 0.08, '#F4EBD8'), g, -0.42, 0.845, -0.12);
    const fin = place(block(0.02, 0.16, 0.14, i % 2 ? C.lav : C.glass), g, -0.25, 0.89, 0.08);
    fin.rotation.y = 0.4;
    stool(g, 0, 0.72, C.wood);
    desk.cupAt = new V3(0.36, 0.81, 0.06);
  } else if (kind === 'table') {
    laptop(g, desk, 0, 0.79, -0.12);
    if (i % 2) place(solid(new THREE.TorusGeometry(0.12, 0.035, 5, 12), '#C9B48C'), g, 0.32, 0.8, -0.1).rotation.x = Math.PI / 2;
    else place(block(0.3, 0.12, 0.2, '#8F7255'), g, -0.33, 0.85, -0.12);
    stool(g, 0, 0.72, C.woodD);
    desk.cupAt = new V3(i % 2 ? -0.3 : 0.3, 0.79, 0.02);
  } else if (kind === 'desk') {
    // Un bureau simple (poste de secours, phare) : un plateau sur quatre pieds, un carnet, un fauteuil de rotin.
    place(block(1.25, 0.05, 0.62, '#B8936C'), g, 0, 0.75, -0.02);
    for (const sx of [-0.56, 0.56]) for (const sz of [-0.26, 0.22]) place(block(0.05, 0.73, 0.05, C.woodD), g, sx, 0.365, sz);
    laptop(g, desk, -0.1, 0.775, -0.12);
    place(block(0.2, 0.02, 0.28, i % 2 ? C.lav : '#F4EBD8'), g, -0.45, 0.785, -0.05).rotation.y = 0.2;
    rattanChair(g, 0, 0.8);
    desk.cupAt = new V3(0.33, 0.775, 0.02);
  } else {
    place(block(0.95, 0.05, 0.6, '#B8936C'), g, 0, 0.7, -0.05);
    for (const sx of [-0.4, 0.4]) for (const sz of [-0.28, 0.18]) place(cyl(0.025, 0.025, 0.68, C.woodD, 6), g, sx, 0.34, sz);
    laptop(g, desk, -0.08, 0.725, -0.12);
    rattanChair(g, 0, 0.8);
    desk.cupAt = new V3(0.28, 0.725, 0.0);
  }
  g.updateMatrixWorld(true);
  desk.seat = g.localToWorld(new V3(0, 0, 0.72));
  desk.facing = s.rot + Math.PI;
  return desk;
}
const lamps = (list) => list.map(([x, y, z, color = '#FFE3C2', power = 5]) => [x, y, z, color, power]);
// Un parasol à rayures sur une table ronde, deux tabourets.
function tableParasol(g, x, z) {
  place(cyl(0.45, 0.45, 0.05, C.wood, 14), g, x, 0.74, z);
  place(cyl(0.04, 0.05, 0.72, C.woodD, 6), g, x, 0.36, z);
  for (const s of [-1, 1]) stool(g, x + s * 0.75, z, C.bamboo);
  place(cyl(0.03, 0.03, 2.2, '#E9E2D4', 6), g, x, 1.1, z);
  const u = new THREE.Mesh(new THREE.ConeGeometry(1.25, 0.4, 12, 1, true), once('stripes', () => new THREE.MeshStandardMaterial({ map: stripesTex(C.hibiscus, '#F4EBD8').tex, side: THREE.DoubleSide, roughness: 0.9 })));
  u.position.set(x, 2.2, z);
  u.userData.noMerge = true;
  g.add(u);
}
function lampions(g, a, b, n) {
  const mats = [C.hibiscus, '#F4EBD8', C.lav].map((c) => { const m = glowMat(c); m.emissiveIntensity = 1.2; return m; });
  const geo = new THREE.IcosahedronGeometry(0.11, 0);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const m = new THREE.Mesh(geo, mats[i % 3]);
    m.position.set(a[0] + (b[0] - a[0]) * t, a[1] - Math.sin(Math.PI * t) * 0.2, a[2] + (b[2] - a[2]) * t);
    m.userData.noMerge = true;
    g.add(m);
  }
}

// ---------- La paillote ----------
function paillote(g, task, cell) {
  const R = shell(g, cell, { windows: [[-4.3, 1.6]], side: [[0.6, 1.8]] });
  const door = doorOf(cell);
  // Le comptoir des clients, de bambou, son plateau clair ; derrière, le comptoir du barman, ses étagères de bouteilles.
  place(plankBox(6.4, 0.8, 0.45, '#9C7B58', true), g, 0, 0.4, -0.78);
  place(block(6.7, 0.06, 0.72, '#D9C29A'), g, 0, 0.83, -0.72);
  for (const x of [-3.2, 3.2]) post(g, x, 0, 2.9, -0.7, 0.07, C.bamboo, 7);
  place(block(6.6, 0.07, 0.07, C.bamboo), g, 0, 2.9, -0.7);
  place(block(6.2, 0.9, 0.6, C.woodD), g, 0.2, 0.45, -3.15);
  place(block(6.3, 0.05, 0.66, '#D9C29A'), g, 0.2, 0.92, -3.15);
  for (const y of [1.5, 2.05]) {
    place(block(5.4, 0.05, 0.24, C.woodD), g, 0.6, y, -3.58);
    for (let i = 0; i < 12; i++) place(solid(new THREE.CylinderGeometry(0.045, 0.05, 0.28, 6), [C.glass, C.rose, C.lav, '#F4EBD8'][i % 4]), g, -1.8 + i * 0.44, y + 0.16, -3.58);
  }
  picture(g, paintMat('menu', menuTex), 1.0, 1.25, -2.8, 1.85, -3.72);
  // Le mixeur, la corbeille de fruits, les noix de coco.
  place(cyl(0.1, 0.12, 0.16, '#3C4A52', 10), g, 1.8, 1.02, -3.1);
  place(cyl(0.09, 0.07, 0.28, C.glass, 10), g, 1.8, 1.24, -3.1);
  for (let k = 0; k < 5; k++) place(solid(new THREE.SphereGeometry(0.09, 8, 6), k % 2 ? '#7A6040' : C.hibiscus), g, -0.6 + k * 0.16, 1.02, -3.0 + (k % 2) * 0.1);
  lampions(g, [-3.2, 2.85, -0.7], [3.2, 2.85, -0.7], 13);
  tableParasol(g, -3.6, 2.3);
  tableParasol(g, -0.8, 2.6);
  const desks = PLACES[cell].slots.map((s, i) => {
    const d = islandDesk(g, s, 'bar', i);
    return finishDesk(d, task, i, [R.doorOut, R.doorIn, new V3(door, 0, 1.3), new V3(d.seat.x, 0, 1.3), d.seat.clone()]);
  });
  // Le référent : le barman, derrière le comptoir, face aux tabourets ; on passe par le bout est du comptoir.
  const lead = leadSpot(g, 1.6, -1.9, 0);
  desks.push(finishDesk(lead, task, desks.length, [R.doorOut, R.doorIn, new V3(door, 0, 1.3), new V3(4.1, 0, 1.3), new V3(4.1, 0, -1.9), lead.seat.clone()]));
  return {
    desks, rug: { cx: 0, cz: 0.2, w: 6.9, d: 1.4 }, signAt: [-1.2, 0.4, 3.2],
    lights: lamps([[-2.4, 2.6, -0.9], [2.4, 2.6, -0.9], [-2.2, 2.4, 2.4, '#FFD9C2', 3], [1.0, 2.6, -3.0, '#FFF1D8', 3]]),
  };
}

// ---------- L'école de surf ----------
function surf(g, task, cell) {
  const R = shell(g, cell, { windows: [[3.6, 1.8]], side: [[1.4, 1.6]] });
  const door = doorOf(cell);
  // Le râtelier de planches contre le mur du fond, l'affiche de la vague.
  place(block(4.0, 0.08, 0.4, C.woodD), g, -3.4, 0.4, -3.65);
  [C.hibiscus, '#F4EBD8', C.lav, C.glass, C.rose, '#F4EBD8', C.slate].forEach((c, i) => {
    const b = place(solid(new THREE.CapsuleGeometry(0.24, 1.75, 3, 10), c), g, -5.1 + i * 0.55, 1.4, -3.6);
    b.scale.set(1, 1, 0.22);
    b.rotation.z = 0.06 * (i % 2 ? 1 : -1);
  });
  picture(g, paintMat('vague', vagueTex), 1.05, 1.4, 0.6, 1.8, -3.98 + 0.03);
  // Les combinaisons, pendues au mur ouest ; le tableau des marées, près du moniteur.
  for (let i = 0; i < 4; i++) {
    place(block(0.05, 0.08, 0.08, C.woodD), g, -5.95, 2.2, -3.0 + i * 0.6);
    place(block(0.06, 1.1, 0.42, i % 2 ? C.slateD : '#3F4B5E'), g, -5.92, 1.55, -3.0 + i * 0.6);
  }
  picture(g, paintMat('marees', mareesTex), 1.5, 0.95, -5.97, 1.7, 2.6, Math.PI / 2);
  // Le poste de façonnage : un pain de mousse sur deux tréteaux.
  for (const x of [3.6, 5.0]) { place(block(0.08, 0.8, 0.6, C.woodD), g, x, 0.4, -2.3); place(block(0.1, 0.06, 0.7, C.woodD), g, x, 0.82, -2.3); }
  const blank = place(solid(new THREE.CapsuleGeometry(0.26, 1.9, 3, 10), '#F6F1E7'), g, 4.3, 0.92, -2.3);
  blank.scale.set(1, 1, 0.24);
  blank.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  const desks = PLACES[cell].slots.map((s, i) => {
    const d = islandDesk(g, s, 'bench', i);
    const front = s.z > 0;
    const lane = d.seat.x + 0.9;
    const route = front ? [R.doorOut, R.doorIn, new V3(door, 0, 2.5), new V3(d.seat.x, 0, 2.5), d.seat.clone()]
      : [R.doorOut, R.doorIn, new V3(door, 0, 2.5), new V3(lane, 0, 2.5), new V3(lane, 0, d.seat.z), d.seat.clone()];
    return finishDesk(d, task, i, route);
  });
  // Le référent : le moniteur, debout près du tableau des marées, tourné vers les établis.
  const lead = leadSpot(g, -4.5, 1.6, Math.PI / 2);
  desks.push(finishDesk(lead, task, desks.length, [R.doorOut, R.doorIn, new V3(door, 0, 2.5), new V3(-4.5, 0, 2.5), lead.seat.clone()]));
  return {
    desks, rug: { cx: 0, cz: 0.2, w: 6.2, d: 3.4 }, signAt: [-1.8, 0.4, 3.4],
    lights: lamps([[-1.8, 2.7, -0.4], [1.8, 2.7, -0.4], [-4.4, 2.5, 1.6, '#FFF1D8', 3], [4.3, 2.5, -2.2, '#FFF1D8', 3]]),
  };
}

// ---------- La cabane de pêcheurs ----------
function peche(g, task, cell) {
  const R = shell(g, cell, { windows: [[3.4, 1.6]] });
  const door = doorOf(cell);
  // Les filets qui sèchent au mur du fond, leurs flotteurs ; les avirons.
  picture(g, once('net', () => new THREE.MeshStandardMaterial({ map: netTex().tex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 })), 5.4, 2.1, -1.8, 1.65, -3.6);
  place(block(5.6, 0.06, 0.06, C.woodD), g, -1.8, 2.72, -3.62);
  for (let i = 0; i < 9; i++) place(solid(new THREE.SphereGeometry(0.1, 8, 6), i % 2 ? C.lav : '#F4EBD8'), g, -4.3 + i * 0.62, 2.62, -3.56);
  for (const s of [-1, 1]) { const o = place(block(0.08, 2.6, 0.1, C.wood), g, 1.6 + s * 0.15, 1.5, -3.66); o.rotation.z = s * 0.35; }
  // La longue table, face aux filets.
  place(block(6.4, 0.06, 0.78, '#8F7255'), g, 0, 0.76, 0.18);
  for (const x of [-3.0, 0, 3.0]) for (const z of [-0.12, 0.48]) place(block(0.08, 0.74, 0.08, C.woodD), g, x, 0.37, z);
  // Le mur ouest : des étagères de bouées et de cordages.
  for (const y of [1.0, 1.7]) {
    place(block(0.3, 0.05, 2.6, C.woodD), g, -5.35, y, -1.2);
    for (let k = 0; k < 4; k++) place(solid(new THREE.TorusGeometry(0.16, 0.05, 5, 12), k % 2 ? '#C9B48C' : C.hibiscus), g, -5.35, y + 0.17, -2.2 + k * 0.65).rotation.y = Math.PI / 2;
  }
  // La glacière, les casiers, la balance.
  place(block(1.0, 0.6, 0.6, '#F3EEE3'), g, 4.4, 0.3, -2.4);
  place(block(1.02, 0.08, 0.62, '#46606A'), g, 4.4, 0.62, -2.4);
  for (let k = 0; k < 3; k++) place(block(0.75, 0.45, 0.6, '#8F7255'), g, 4.5, 0.225 + (k === 2 ? 0.45 : 0), -1.3 + (k % 2) * 0.7);
  place(cyl(0.18, 0.18, 0.04, '#C9CCD2', 12), g, 3.3, 1.6, -3.4);
  const desks = PLACES[cell].slots.map((s, i) => {
    const d = islandDesk(g, s, 'table', i);
    return finishDesk(d, task, i, [R.doorOut, R.doorIn, new V3(door, 0, 2.3), new V3(d.seat.x, 0, 2.3), d.seat.clone()]);
  });
  // Le référent : le vieux pêcheur, debout au bout de la table, près de la glacière, tourné vers son équipe.
  const lead = leadSpot(g, 4.1, 0.2, -Math.PI / 2);
  desks.push(finishDesk(lead, task, desks.length, [R.doorOut, R.doorIn, new V3(door, 0, 2.3), new V3(4.1, 0, 2.3), lead.seat.clone()]));
  return {
    desks, rug: { cx: 0, cz: 0.75, w: 6.6, d: 1.4 }, signAt: [0, 0.4, 3.1],
    lights: lamps([[-2.2, 2.6, 0.2], [2.2, 2.6, 0.2], [4.2, 2.4, -2.0, '#FFF1D8', 3], [-4.6, 2.4, -1.2, '#FFE3C2', 3]]),
  };
}

// ---------- Les bungalows ----------
function bungalows(g, task, cell) {
  const R = shell(g, cell, { windows: [[-3.6, 2.6], [0, 2.6], [3.6, 2.6]], side: [[0.2, 2.4]] });
  const door = doorOf(cell);
  // Le plancher de verre : le lagon, dessous.
  const glass = picture(g, paintMat('fond', () => vueTex(77), { emissive: '#729FA2', emissiveIntensity: 0.25 }), 1.8, 1.2, -4.0, 0.012, 2.6);
  glass.rotation.set(-Math.PI / 2, 0, 0);
  for (const [w, d, x, z] of [[1.95, 0.08, -4.0, 2.0], [1.95, 0.08, -4.0, 3.2], [0.08, 1.2, -4.95, 2.6], [0.08, 1.2, -3.05, 2.6]]) place(block(w, 0.03, d, C.woodD), g, x, 0.02, z);
  // Le lit de repos, ses coussins ; deux palmiers en pot.
  place(block(1.0, 0.4, 2.0, '#F1EADB'), g, -5.3, 0.2, -1.8);
  for (const k of [0, 1]) place(block(0.6, 0.18, 0.4, k ? C.lav : C.hibiscus), g, -5.35, 0.5, -2.5 + k * 0.5);
  for (const [x, z] of [[5.3, -3.3], [-5.3, 1.0]]) {
    place(cyl(0.25, 0.2, 0.45, '#C9A97A', 10), g, x, 0.22, z);
    for (let k = 0; k < 6; k++) {
      const leaf = place(solid(new THREE.ConeGeometry(0.12, 1.0, 4), '#6F7C50'), g, x + Math.cos(k) * 0.25, 0.9, z + Math.sin(k) * 0.25);
      leaf.rotation.set(Math.sin(k) * 0.7, 0, -Math.cos(k) * 0.7);
    }
  }
  const desks = PLACES[cell].slots.map((s, i) => {
    const d = islandDesk(g, s, 'low', i);
    return finishDesk(d, task, i, [R.doorOut, R.doorIn, new V3(door, 0, 2.6), new V3(d.seat.x, 0, 2.6), d.seat.clone()]);
  });
  // Le référent : le gérant, debout devant la grande baie, face à son équipe ; son pupitre à côté de lui.
  const lead = leadSpot(g, 0, -2.6, 0, { extra: (lg) => { place(block(0.5, 1.0, 0.4, C.woodD), lg, 0.8, 0.5, -0.2); place(block(0.55, 0.04, 0.45, '#D9C29A'), lg, 0.8, 1.02, -0.2); } });
  desks.push(finishDesk(lead, task, desks.length, [R.doorOut, R.doorIn, new V3(door, 0, 2.6), new V3(1.85, 0, 2.6), new V3(1.85, 0, -1.9), lead.seat.clone()]));
  return {
    desks, rug: { cx: 0, cz: 1.0, w: 10.0, d: 1.6 }, signAt: [-1.8, 0.4, 3.4],
    lights: lamps([[-3.0, 2.7, 0.6], [3.0, 2.7, 0.6], [0, 2.6, -3.0, '#FFF1D8', 3], [-4.6, 2.4, -1.8, '#FFE3C2', 3]]),
  };
}

const ROOMS = { paillote, surf, peche, bungalows };

// La natte à la couleur de la tâche, sous les postes.
let natte = null;
function rug(group, task, { cx, cz, w, d }) {
  natte ??= natteTex().tex;
  const material = new THREE.MeshStandardMaterial({ color: new THREE.Color(task.color).lerp(new THREE.Color('#F4EBD8'), 0.25), map: natte, alphaTest: 0.5, roughness: 1 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
  m.rotation.x = -Math.PI / 2;
  m.position.set(cx, 0.012, cz);
  m.receiveShadow = true;
  m.userData.noMerge = true;
  group.add(m);
  group.addEventListener('removed', () => material.dispose());
}

// La pièce ouverte, pour decor.js : ses lumières et ce qui bouge.
let current = null;
export const currentRoom = () => current;

// Une tâche s'installe dans le lieu de son emplacement : on y entre, sa pièce est construite (main.js libère le groupe
// en ressortant). L'île n'est alors plus dessinée : la pièce occupe le centre de la scène.
export function buildZone(scene, task) {
  const cell = task.cell;
  const group = new THREE.Group();
  scene.add(group);
  const room = ROOMS[PLACES[cell].id](group, task, cell);
  rug(group, task, room.rug);
  for (const d of room.desks) stateRing(group, d);
  const me = { cell, group, room };
  const door = { at: [doorOf(cell), 2.95, roomRect(cell).z1 + 0.2], hits: [group.userData.exitDoor] };
  current = me;
  group.addEventListener('removed', () => { if (current === me) current = null; });
  const r = room.rug;
  return { task, desks: room.desks, group, center: [r.cx, r.cz], signAt: room.signAt, door };
}

// Le trajet d'une recrue : elle entre par la porte de la pièce et rejoint son poste (le départ fait l'inverse).
export function arrival(desk) {
  const [from, next] = desk.route;
  return { from: from.clone(), facing: Math.atan2(next.x - from.x, next.z - from.z), path: desk.route.slice(1).map((p) => p.clone()) };
}
