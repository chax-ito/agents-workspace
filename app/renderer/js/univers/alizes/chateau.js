// Le château de sable des Alizés (pauses.js : où il est), en 3D : le « mur » de l'île, avec le même contrat que le
// mur à taguer de Mégapole (mur.js) pour breaks.js. Le bâtisseur l'élève en trois passes : la butte et ses douves
// (l'eau y monte), puis les tours, les remparts et le donjon, puis les détails (créneaux, toits pointus, coquillages,
// le fanion du donjon). Chaque morceau sort du sable à son tour, de sa droite vers sa gauche ; sa pelle tasse le sable
// de celui qui monte. Le dernier château fini reste sur la plage, même après un rechargement (stockage du
// navigateur) ; un château abandonné en route (le bâtisseur est retourné travailler) reste inachevé jusqu'au suivant,
// qui commence par aplanir l'ancien. Sans château gardé, la plage en a déjà un.
import * as THREE from 'three';
import { mat, rng } from '../../kit.js';
import { CASTLE, offsetOf } from './pauses.js';

// La durée de chaque passe (secondes) : la butte, les tours et les remparts, les détails.
const PASSES = [40, 34, 22];
export const BUILD_TIME = PASSES.reduce((a, b) => a + b, 0);
const FLATTEN = 5; // le temps d'aplanir l'ancien château
const KEY = 'bureau.alizes.chateau';
const SAND = '#D9C292', SAND2 = '#CFB584', DARK = '#BCA273', WATER = '#93B9B5';
const FLAGS = ['#E7A9B8', '#B9A9DC', '#F4F1E8', '#8E3A63'];
// Les seaux et les pelles (les « bombes » du bâtisseur).
const PAILS = [['#E7A9B8', '#B9A9DC'], ['#B9A9DC', '#F4F1E8'], ['#9EC1BE', '#E7A9B8'], ['#F4F1E8', '#8E3A63']];

// Un château, tiré de seed : ses morceaux, dans l'ordre où on les bâtit. Chacun : { geo, color, x, y, z, stage, grow
// ('y' : il monte du sable ; 'all' : il apparaît), top (le point que tasse la pelle, en haut du morceau fini) }.
function design(seed) {
  const R = rng(seed), parts = [];
  const add = (stage, geo, color, x, y, z, grow, top, rot = 0) => parts.push({ stage, geo, color, x, y, z, grow, top, rot });
  // La butte, les douves et leur eau.
  const B = 0.1;
  add(0, new THREE.CylinderGeometry(0.58, 0.66, B, 22).translate(0, B / 2, 0), SAND, 0, 0, 0, 'y', [0, B, 0]);
  // (La pelle creuse les douves de son côté : au nord-ouest.)
  add(0, new THREE.RingGeometry(0.67, 0.84, 30).rotateX(-Math.PI / 2), DARK, 0, 0.012, 0, 'all', [-0.5, 0.02, -0.58]);
  add(0, new THREE.RingGeometry(0.71, 0.8, 30).rotateX(-Math.PI / 2), WATER, 0, 0.02, 0, 'all', [-0.6, 0.02, -0.48]);
  // Les tours, sur un cercle ; les remparts entre elles (sauf un : la porte) ; le donjon au milieu.
  const n = 3 + Math.floor(R() * 3), a0 = R() * Math.PI * 2, ring = 0.38 + R() * 0.06, gate = Math.floor(R() * n);
  const towers = Array.from({ length: n }, (_, i) => {
    const a = a0 + (i / n) * Math.PI * 2 + (R() - 0.5) * 0.25;
    return { x: Math.cos(a) * ring, z: Math.sin(a) * ring, r: 0.09 + R() * 0.04, h: 0.22 + R() * 0.14, roof: R() < 0.5 };
  });
  // De la droite du bâtisseur vers sa gauche : il bâtit en se déplaçant de ce côté.
  const order = (p) => offsetOf(CASTLE.x + p.x, CASTLE.z + p.z);
  const sorted = [...towers].sort((a, b) => order(a) - order(b));
  const stage1 = [];
  for (const t of sorted) stage1.push({ geo: new THREE.CylinderGeometry(t.r, t.r * 1.12, t.h, 12).translate(0, t.h / 2, 0), color: SAND2, x: t.x, z: t.z, top: [t.x, B + t.h, t.z], k: order(t) });
  towers.forEach((t, i) => {
    if (i === gate) return;
    const u = towers[(i + 1) % n], len = Math.hypot(u.x - t.x, u.z - t.z) - (t.r + u.r) * 0.6, h = Math.min(t.h, u.h) * 0.62;
    const mx = (t.x + u.x) / 2, mz = (t.z + u.z) / 2;
    stage1.push({ geo: new THREE.BoxGeometry(len, h, 0.07).translate(0, h / 2, 0), color: SAND, x: mx, z: mz, rot: -Math.atan2(u.z - t.z, u.x - t.x), top: [mx, B + h, mz], k: order({ x: mx, z: mz }) });
  });
  stage1.sort((a, b) => a.k - b.k);
  const keep = { r: 0.15 + R() * 0.03, h: 0.4 + R() * 0.16 };
  stage1.push({ geo: new THREE.CylinderGeometry(keep.r, keep.r * 1.1, keep.h, 14).translate(0, keep.h / 2, 0), color: SAND2, x: 0, z: 0, top: [0, B + keep.h, 0] });
  for (const p of stage1) add(1, p.geo, p.color, p.x, B, p.z, 'y', p.top, p.rot || 0);
  // Les détails : les créneaux des tours et du donjon, les toits pointus, les coquillages, le fanion.
  const crenels = (x, z, r, y) => {
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4;
      add(2, new THREE.BoxGeometry(0.045, 0.045, 0.045).translate(0, 0.0225, 0), SAND, x + Math.cos(a) * r * 0.8, y, z + Math.sin(a) * r * 0.8, 'all', [x, y + 0.05, z]);
    }
  };
  for (const t of sorted) {
    if (t.roof) add(2, new THREE.ConeGeometry(t.r * 1.15, t.r * 2.2, 12).translate(0, t.r * 1.1, 0), SAND2, t.x, B + t.h, t.z, 'all', [t.x, B + t.h + 0.2, t.z]);
    else crenels(t.x, t.z, t.r, B + t.h);
  }
  crenels(0, 0, keep.r, B + keep.h);
  const flag = FLAGS[Math.floor(R() * FLAGS.length)];
  add(2, new THREE.CylinderGeometry(0.006, 0.006, 0.26, 5).translate(0, 0.13, 0), '#8A6A4C', 0, B + keep.h + 0.04, 0, 'y', [0, B + keep.h + 0.3, 0]);
  const pennant = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0.26, 0, 0, 0.17, 0, 0.14, 0.215, 0], 3));
  pennant.computeVertexNormals();
  add(2, pennant, flag, 0, B + keep.h + 0.04, 0, 'all', [0, B + keep.h + 0.3, 0]);
  const shells = 5 + Math.floor(R() * 4);
  for (let i = 0; i < shells; i++) {
    const a = R() * Math.PI * 2, d = 0.5 + R() * 0.08;
    const g = new THREE.SphereGeometry(0.03, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 0.8);
    add(2, g, R() < 0.5 ? '#F4F1E8' : '#E7C2BC', Math.cos(a) * d, B, Math.sin(a) * d, 'all', [Math.cos(a) * d, B + 0.02, Math.sin(a) * d], R() * 3);
  }
  return { parts, pail: PAILS[Math.floor(R() * PAILS.length)] };
}

const ease = (k) => { const x = Math.min(1, Math.max(0, k)); return x * x * (3 - 2 * x); };

export function createCastle(parent) {
  const group = new THREE.Group();
  group.position.set(CASTLE.x, 0, CASTLE.z);
  group.userData.noMerge = true;
  parent.add(group);
  const twoSided = new Map();
  const material = (color, geo) => (geo.type === 'BufferGeometry'
    ? (twoSided.get(color) || twoSided.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.9, side: THREE.DoubleSide })).get(color))
    : mat(color, { flatShading: true }));
  // Les morceaux d'un château, posés (tous cachés : ils sortiront du sable).
  function build(seed) {
    const d = design(seed);
    const pieces = d.parts.map((p) => {
      const m = new THREE.Mesh(p.geo, material(p.color, p.geo));
      m.position.set(p.x, p.y, p.z);
      m.rotation.y = p.rot;
      m.castShadow = p.stage > 0;
      m.receiveShadow = true;
      m.visible = false;
      m.raycast = () => {};
      group.add(m);
      return { ...p, m };
    });
    return { pieces, pail: d.pail };
  }
  // Un morceau à g de sa hauteur (0 : pas encore sorti du sable ; 1 : fini).
  const grow = (p, g) => {
    p.m.visible = g > 0.002;
    if (p.grow === 'y') p.m.scale.set(1, Math.max(0.002, g), 1);
    else p.m.scale.setScalar(Math.max(0.002, 0.3 + 0.7 * g));
  };
  const remove = (pieces) => { for (const p of pieces) { group.remove(p.m); p.m.geometry.dispose(); } };

  let current = null; // le château sur la plage : { seed, pieces }
  let job = null; // le château en cours : { seed, pieces, old, pail }
  const show = (seed) => { const c = build(seed); for (const p of c.pieces) grow(p, 1); return { seed, pieces: c.pieces }; };
  // Le dernier château fini, ou celui qui attend sur la plage.
  let saved = null;
  try { saved = JSON.parse(globalThis.localStorage?.getItem(KEY) || 'null'); } catch { /* stockage indisponible : celui par défaut */ }
  current = show(Number.isInteger(saved?.seed) ? saved.seed : 7);
  const P = new THREE.Vector3();
  // Le seau du bâtisseur, posé à sa gauche, au pied du château, tant qu'il est là.
  const pail = new THREE.Group();
  // (Au nord du château : à la gauche de celui qui s'agenouille au nord-ouest, tourné vers toi.)
  pail.position.set(-0.07, 0, -1.27);
  pail.visible = false;
  group.add(pail);
  const pailMat = new THREE.MeshStandardMaterial({ color: PAILS[0][0], roughness: 0.6 });
  for (const [rt, rb, h, y, m] of [[0.1, 0.075, 0.17, 0.085, pailMat], [0.085, 0.085, 0.01, 0.165, mat('#D9C49A')]]) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 12), m);
    c.position.y = y;
    c.castShadow = true;
    c.raycast = () => {};
    pail.add(c);
  }

  return {
    group,
    activity: 'sand',
    // Un nouveau château, au hasard (rand : nombres entre 0 et 1). Renvoie les couleurs du seau et de la pelle.
    begin(rand = Math.random) {
      if (job?.old) remove(job.old);
      const seed = Math.floor(rand() * 1e6), c = build(seed);
      job = { seed, pieces: c.pieces, old: current?.pieces || null, pail: c.pail };
      current = { seed, pieces: c.pieces };
      pailMat.color.set(c.pail[0]);
      pail.visible = true;
      return { cans: c.pail };
    },
    // Où en est le château, elapsed secondes après son début : chaque morceau à sa hauteur ; renvoie le point que tasse
    // la pelle ([x, y, z]), le décalage o de ce point le long du côté du bâtisseur, et done.
    paint(elapsed, t) {
      if (!job) return null;
      if (job.old) {
        const k = Math.min(1, elapsed / FLATTEN);
        for (const p of job.old) if (p.m.visible) grow(p, 1 - k);
        if (k >= 1) { remove(job.old); job.old = null; }
      }
      if (elapsed >= BUILD_TIME) return { done: true, point: null, color: null, o: 0 };
      let stage = 0, e = elapsed;
      while (stage < PASSES.length - 1 && e >= PASSES[stage]) { e -= PASSES[stage]; stage++; }
      const k = Math.min(1, e / PASSES[stage]);
      const mine = job.pieces.filter((p) => p.stage === stage), at = Math.min(mine.length - 1, Math.floor(k * mine.length));
      for (const p of job.pieces) {
        if (p.stage < stage) grow(p, 1);
        else if (p.stage > stage) grow(p, 0);
      }
      mine.forEach((p, i) => grow(p, ease(k * mine.length - i)));
      // La pelle tasse le sable sur le morceau qui monte (petits coups, de haut en bas).
      const p = mine[at], g = ease(k * mine.length - at);
      const [tx, ty, tz] = p.top;
      P.set(tx, p.y + (ty - p.y) * g + Math.abs(Math.sin(t * 5)) * 0.06, tz);
      group.localToWorld(P);
      return { done: false, point: [P.x, P.y, P.z], color: null, o: offsetOf(P.x, P.z) };
    },
    // Le château est fini : il reste sur la plage, et y sera encore après un rechargement.
    finish() {
      if (!job) return;
      if (job.old) remove(job.old);
      for (const p of job.pieces) grow(p, 1);
      try { globalThis.localStorage?.setItem(KEY, JSON.stringify({ seed: job.seed })); } catch { /* tant pis */ }
      job = null;
    },
    // Le bâtisseur s'en va avant la fin : le château reste inachevé (l'ancien, s'il restait, est aplani d'un coup).
    stop() {
      if (job?.old) remove(job.old);
      job = null;
      pail.visible = false;
    },
    // Pendant qu'il se déplace : rien à faire.
    pause() {},
  };
}
