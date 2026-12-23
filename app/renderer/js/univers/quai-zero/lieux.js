// Les postes des quatre lieux du Quai 0, installés avec leur tâche (buildZone) et retirés à sa clôture : les cabines de
// la planque dans la rame, les tablettes et les tabourets du bar, les établis de la salle des machines, les écrans des
// guichets et leurs tabourets. Le décor fixe de chaque lieu est dans station.js ; il s'allume quand une tâche s'y
// installe (setPlaceLit). Sous les postes, un tapis à la couleur de la tâche, bordé de néon ; sous chaque membre, un
// anneau à la couleur de son état.
// Les recrues descendent l'escalier de la place, longent l'allée du quai puis gagnent leur poste par l'arrière ; elles
// repartent par le même chemin.
import * as THREE from 'three';
import { cyl, place, canvasTexture } from '../../kit.js';
import { block, neon, STEEL } from '../megapole/mobilier.js';
import { newDesk, screen, createCabin, paintScreen, stateRing, leadSpot } from '../megapole/postes.js';
import { CELLS, PLACES, CAR, STAIRS, AISLE } from './fiche.js';
import { setPlaceLit } from './station.js';

const V3 = THREE.Vector3;
const SZ = (STAIRS.z0 + STAIRS.z1) / 2;
// Le haut de l'escalier (la hauteur suit la pente des marches) et son pied.
const TOP = new V3(STAIRS.x1 - 0.25, STAIRS.top * (1 - 0.25 / (STAIRS.x1 - STAIRS.x0)), SZ);
const FOOT = new V3(STAIRS.x0, 0, SZ);
const way = (...pts) => [TOP, FOOT, ...pts.map(([x, z]) => new V3(x, 0, z))];

function finishDesk(desk, task, i, route) {
  desk.slot = i;
  desk.task = task.id;
  desk.cell = task.cell;
  desk.route = route;
  paintScreen(desk, 'off', 0);
  return desk;
}

// Un poste posé à (x, z), tourné de rot : la personne s'assied à 0,72 m devant, dans son repère (vers +z).
function frame(parent, x, z, rot) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  parent.add(g);
  return g;
}
function seatOf(desk, g, rot) {
  g.updateMatrixWorld(true);
  desk.seat = g.localToWorld(new V3(0, 0, 0.72));
  desk.facing = rot + Math.PI;
}
function stool(g, z = 0.72, color = '#4C3E5A') {
  place(cyl(0.19, 0.19, 0.06, color, 14), g, 0, 0.48, z);
  place(cyl(0.03, 0.04, 0.46, STEEL, 8), g, 0, 0.23, z);
  place(cyl(0.15, 0.15, 0.02, STEEL, 12), g, 0, 0.02, z);
}

// ---------- La rame : six cabines contre les fenêtres côté tunnel ----------
function rame(group, task) {
  const [cx, cz] = CELLS[0];
  const doorX = (x) => CAR.x + CAR.doors.reduce((a, b) => (Math.abs(CAR.x + b - x) < Math.abs(CAR.x + a - x) ? b : a));
  const inside = CAR.z + CAR.w / 2 - 0.7;
  const desks = PLACES[0].slots.map((s, i) => {
    const desk = createCabin(group, cx + s.x, cz + s.z, s.rot, { accent: task.color });
    const dx = doorX(desk.seat.x);
    return finishDesk(desk, task, i, way([dx, AISLE], [dx, -3.85], [dx, inside], [desk.seat.x, inside], [desk.seat.x, desk.seat.z]));
  });
  // Le référent : le chef de train, debout sur le quai devant la rame, entre deux portes, tourné vers l'escalier.
  const lead = leadSpot(group, -9.55, -3.5, Math.PI / 2);
  desks.push(finishDesk(lead, task, desks.length, way([lead.seat.x, AISLE], [lead.seat.x, lead.seat.z])));
  return { desks, rug: { cx: CAR.x, cz: CAR.z, w: CAR.len - 0.6, d: CAR.w - 0.4 }, signAt: [CAR.x, 0.4, -3.5] };
}

// ---------- Le bar : six tablettes sur le comptoir, six tabourets ----------
function bar(group, task) {
  const [cx, cz] = CELLS[1];
  const desks = PLACES[1].slots.map((s, i) => {
    const g = frame(group, cx + s.x, cz + s.z, s.rot);
    const desk = newDesk(g, s.rot, 'HAPPY');
    place(block(0.1, 0.07, 0.08, '#15131F'), g, 0, 0.78, 0.12);
    screen(g, desk, 0.34, 0.22, 0, 0.88, 0.16, { rotX: -0.5 });
    // Un verre, une bouteille ou un bol de nouilles, selon le tabouret.
    if (i % 3 === 0) place(cyl(0.035, 0.03, 0.1, task.color, 10), g, 0.28, 0.8, 0.18);
    else if (i % 3 === 1) place(cyl(0.03, 0.03, 0.22, '#3B1F4E', 8), g, -0.27, 0.86, 0.1);
    else place(cyl(0.1, 0.07, 0.07, '#E6E1FF', 12), g, 0.26, 0.79, 0.16);
    stool(g, 0.72, '#5A2A44');
    desk.cupAt = new V3(i % 3 === 1 ? 0.23 : -0.36, 0.75, 0.05);
    seatOf(desk, g, s.rot);
    return finishDesk(desk, task, i, way([0.8, AISLE], [0.8, 2.45], [desk.seat.x, 2.45], [desk.seat.x, desk.seat.z]));
  });
  // Le référent : le barman, derrière le comptoir entre le robot et le bout est, face aux tabourets ; on passe
  // derrière le comptoir par son bout est.
  const lead = leadSpot(group, cx + 2.4, cz - 1.2, 0);
  desks.push(finishDesk(lead, task, desks.length, way([0.8, AISLE], [0.8, lead.seat.z], [lead.seat.x, lead.seat.z])));
  return { desks, rug: { cx, cz: cz + 0.15, w: 6.4, d: 2.5 }, signAt: [cx, 0.4, cz + 2.5] };
}

// ---------- La salle des machines : six établis tournés vers le ventilateur ----------
function workbench(parent, task, x, z, rot, i) {
  const g = frame(parent, x, z, rot);
  const desk = newDesk(g, rot);
  place(block(1.0, 0.05, 0.6, '#4A4252'), g, 0, 0.76, 0);
  for (const sx of [-0.46, 0.46]) place(block(0.05, 0.74, 0.5, '#2E2A36'), g, sx, 0.37, 0);
  place(block(0.34, 0.5, 0.5, '#3A3444'), g, -0.28, 0.38, 0);
  place(block(1.0, 0.62, 0.03, '#24202C'), g, 0, 1.12, -0.29);
  place(block(0.04, 0.38, 0.04, '#15131F'), g, 0.1, 0.96, -0.22);
  screen(g, desk, 0.46, 0.3, 0.1, 1.2, -0.18, { rotX: -0.1 });
  // Une lampe sur bras, une pièce démontée ou un fer à souder, la caisse à outils à la couleur de la tâche.
  place(block(0.03, 0.46, 0.03, STEEL), g, 0.42, 1.0, -0.15).rotation.z = 0.3;
  place(block(0.12, 0.06, 0.1, '#FFE7D6', neon('#FFE7D6', 1.6)), g, 0.34, 1.22, -0.05);
  if (i % 2) place(block(0.24, 0.16, 0.18, '#6B6680'), g, -0.26, 0.86, -0.02);
  else for (let k = 0; k < 4; k++) place(block(0.05, 0.02, 0.03, k % 2 ? '#C4B5FD' : '#1A1824'), g, -0.33 + k * 0.06, 0.795, -0.02 + (k % 2) * 0.05);
  place(block(0.38, 0.2, 0.2, task.color), g, 0.3, 0.1, -0.12);
  stool(g, 0.78, '#3A2E48');
  desk.cupAt = new V3(0.22, 0.785, 0.06);
  seatOf(desk, g, rot);
  return desk;
}
function machines(group, task) {
  const [cx, cz] = CELLS[2];
  const desks = PLACES[2].slots.map((s, i) => {
    const desk = workbench(group, task, cx + s.x, cz + s.z, s.rot, i);
    const lane = desk.seat.x + 0.55;
    return finishDesk(desk, task, i, way([lane, AISLE], [lane, desk.seat.z], [desk.seat.x, desk.seat.z]));
  });
  // Le référent : le chef mécanicien, debout entre le grand ventilateur et les établis, face à son équipe.
  const lead = leadSpot(group, cx - 3.0, cz, Math.PI / 2);
  desks.push(finishDesk(lead, task, desks.length, way([cx - 2.6, AISLE], [cx - 2.6, cz], [lead.seat.x, lead.seat.z])));
  return { desks, rug: { cx: cx + 0.25, cz, w: 5.2, d: 4.0 }, signAt: [cx + 0.3, 0.4, cz + 2.7] };
}

// ---------- Le guichet : un écran dans chaque vitre, un tabouret devant ----------
// Le passage à l'est du guichet, au-delà du bureau du chef de gare, vers les guichets côté mur.
const EAST_LANE = 8.8;
function guichet(group, task) {
  const [cx, cz] = CELLS[3];
  const desks = PLACES[3].slots.map((s, i) => {
    const g = frame(group, cx + s.x, cz + s.z, s.rot);
    const desk = newDesk(g, s.rot, 'FERMÉ');
    place(block(0.56, 0.38, 0.05, '#15131F'), g, 0, 1.34, -0.13);
    screen(g, desk, 0.5, 0.32, 0, 1.34, -0.1);
    place(block(0.36, 0.015, 0.12, task.color, { shadow: false, ...neon(task.color, 0.8) }), g, 0, 1.03, 0.0);
    stool(g, 0.72, '#4A3048');
    desk.cupAt = new V3(0.3, 1.02, -0.08);
    seatOf(desk, g, s.rot);
    // Côté allée, on s'assied directement ; côté mur, on fait le tour de la cabine par l'est.
    const route = s.z < 0 ? way([desk.seat.x, AISLE], [desk.seat.x, desk.seat.z])
      : way([EAST_LANE, AISLE], [EAST_LANE, 3.7], [desk.seat.x, 3.7], [desk.seat.x, desk.seat.z]);
    return finishDesk(desk, task, i, route);
  });
  // Le référent : le chef de gare, debout au bout est du guichet, tourné vers lui (on le rejoint par l'est).
  const lead = leadSpot(group, cx + 2.9, cz, -Math.PI / 2);
  desks.push(finishDesk(lead, task, desks.length, way([EAST_LANE, AISLE], [EAST_LANE, lead.seat.z], [lead.seat.x, lead.seat.z])));
  return { desks, rug: { cx, cz, w: 6.0, d: 4.3 }, signAt: [cx, 0.4, cz + 2.75] };
}

const PLACE_BUILDERS = [rame, bar, machines, guichet];

// Le tapis à la couleur de la tâche, bordé d'un néon (opaque : la passe des transparents le masquait).
let rugShape = null, rugEdge = null;
function rug(group, task, { cx, cz, w, d }) {
  const round = (ctx, cw, ch) => { ctx.beginPath(); ctx.roundRect(9, 9, cw - 18, ch - 18, 18); };
  rugShape ??= canvasTexture(310, 220, (ctx, cw, ch) => { ctx.fillStyle = '#FFFFFF'; round(ctx, cw, ch); ctx.fill(); ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 16; ctx.stroke(); }).tex;
  rugEdge ??= canvasTexture(310, 220, (ctx, cw, ch) => {
    ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = '#6E6E6E'; round(ctx, cw, ch); ctx.fill();
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 16; round(ctx, cw, ch); ctx.stroke();
  }).tex;
  const fill = new THREE.Color(task.color).lerp(new THREE.Color('#15131F'), 0.5);
  const edge = new THREE.Color(task.color).lerp(new THREE.Color('#FFFFFF'), 0.25);
  const material = new THREE.MeshStandardMaterial({ color: fill, map: rugShape, alphaTest: 0.5, emissive: edge, emissiveMap: rugEdge, emissiveIntensity: 1.2, roughness: 0.9 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
  m.rotation.x = -Math.PI / 2;
  m.position.set(cx, 0.012, cz);
  m.receiveShadow = true;
  m.userData.noMerge = true;
  group.add(m);
  group.addEventListener('removed', () => material.dispose());
}

// Une tâche s'installe dans le lieu de son emplacement : ses postes, son tapis, les anneaux d'état, et le lieu s'allume.
// Tout est dans group, que le Bureau retire d'un coup à la clôture (le lieu s'éteint alors).
export function buildZone(scene, task) {
  const cell = task.cell;
  const group = new THREE.Group();
  scene.add(group);
  const place0 = PLACE_BUILDERS[cell](group, task);
  rug(group, task, place0.rug);
  for (const d of place0.desks) stateRing(group, d);
  setPlaceLit(cell, true);
  group.addEventListener('removed', () => setPlaceLit(cell, false));
  const r = place0.rug;
  return { task, desks: place0.desks, group, center: [r.cx, r.cz], signAt: place0.signAt };
}

// Le trajet d'une recrue : elle descend l'escalier et rejoint son poste (le départ fait l'inverse, jusqu'en haut).
export function arrival(desk) {
  const [from, next] = desk.route;
  return { from: from.clone(), facing: Math.atan2(next.x - from.x, next.z - from.z), path: desk.route.slice(1).map((p) => p.clone()) };
}
