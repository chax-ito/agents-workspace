// La plage des Alizés, pour les pauses (pauses.js : où tout se trouve) : le terrain de beach-volley (ses lignes, son
// filet, son ballon), les deux hamacs entre les cocotiers, les transats et leurs parasols, les serviettes, et la
// ligne de bouées de la baignade. Le ballon vole d'un joueur à l'autre par-dessus le filet (volley, appelé par
// breaks.js à chaque image avec ceux qui jouent) ; seul, on jongle en attendant quelqu'un ; personne : il attend au
// pied du filet. Les bouées se bercent (animate).
import * as THREE from 'three';
import { place } from '../../kit.js';
import { PAUSES } from './plan.js';
import { C, stripesTex, netTex } from './peintures.js';
import { block, solid, post } from './mobilier.js';
import { COURT, PARASOLS } from './pauses.js';

const V3 = THREE.Vector3;
const cloth = new Map();
// Une toile rayée (deux couleurs), faite une fois.
const striped = (a, b, n = 6) => {
  const key = `${a}|${b}|${n}`;
  if (!cloth.has(key)) cloth.set(key, new THREE.MeshStandardMaterial({ map: stripesTex(a, b, n).tex, roughness: 0.9, side: THREE.DoubleSide }));
  return cloth.get(key);
};
const own = (m, parent) => { m.castShadow = true; m.receiveShadow = true; m.userData.noMerge = true; parent.add(m); return m; };

// ---------- Le beach-volley ----------
function court(parent) {
  const g = new THREE.Group();
  g.position.set(COURT.x, 0, COURT.z);
  g.rotation.y = COURT.rot;
  parent.add(g);
  const { L, W } = COURT;
  // Les lignes (des cordes tendues sur le sable).
  for (const s of [-1, 1]) {
    place(block(L, 0.02, 0.05, '#F4F1E8'), g, 0, 0.01, (s * W) / 2);
    place(block(0.05, 0.02, W, '#F4F1E8'), g, (s * L) / 2, 0.01, 0);
  }
  // Les poteaux, le filet, sa bande du haut.
  for (const s of [-1, 1]) post(g, 0, 0, 1.95, s * (W / 2 + 0.25), 0.045, '#E9E2D4', 6);
  const net = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.5, 0.6), new THREE.MeshStandardMaterial({ map: netTex().tex, color: '#5E564C', transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 }));
  net.position.set(0, 1.5, 0);
  net.rotation.y = Math.PI / 2;
  net.userData.noMerge = true;
  g.add(net);
  place(block(0.03, 0.07, W + 0.5, '#F4F1E8'), g, 0, 1.82, 0);
  place(block(0.02, 0.02, W + 0.5, '#E9E2D4'), g, 0, 1.2, 0);
  // Le ballon, au pied du filet ; il vole, tourne, retombe.
  const ball = own(new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), striped(C.lav, '#F4F1E8', 6)), parent);
  g.updateMatrixWorld();
  const rest = new V3(-0.35, 0.14, W / 2 + 0.3).applyMatrix4(g.matrixWorld);
  ball.position.copy(rest);
  return { ball, rest };
}
// Le côté du filet de chaque place (pauses.js : les places 0 et 2 à l'ouest, 1 et 3 à l'est).
const sideOf = (i) => i % 2;
function createVolley(ball, rest) {
  let flight = null; // { from, to, target, t0, dur, h }
  const hit = (p) => {
    const f = p.root.rotation.y;
    return new V3(p.root.position.x + Math.sin(f) * 0.38, p.root.position.y + 0.72, p.root.position.z + Math.cos(f) * 0.38);
  };
  // Le prochain : quelqu'un d'en face, sinon un coéquipier ; seul, soi-même (on jongle).
  function next(list, from, t, pos) {
    const fromSide = from ? sideOf(from.i) : -1;
    const across = list.filter((x) => sideOf(x.i) !== fromSide && x !== from), mates = list.filter((x) => x !== from);
    const pool = across.length ? across : mates.length ? mates : list;
    const target = pool[Math.floor(Math.random() * pool.length)];
    const solo = target === from;
    const to = hit(target.p);
    const over = !solo && sideOf(target.i) !== fromSide;
    flight = { from: pos.clone(), to, target, t0: t, dur: solo ? 1.05 : over ? 1.55 : 1.15, h: solo ? 1.1 : over ? 2.1 : 1.3 };
  }
  return function update(list, t) {
    if (!list.length) {
      // Personne : le ballon retombe au pied du filet et y attend.
      flight = null;
      ball.position.lerp(rest, 0.08);
      return;
    }
    if (!flight || !list.includes(flight.target) && !list.some((x) => x.p === flight.target.p)) next(list, null, t, ball.position);
    let k = (t - flight.t0) / flight.dur;
    if (k >= 1) {
      // Il le touche (sa manchette) et le renvoie.
      const from = list.find((x) => x.p === flight.target.p) || flight.target;
      from.p.hitAt = t - 0.12;
      next(list, from, t, flight.to);
      k = 0;
    }
    const { from, to, h } = flight;
    ball.position.lerpVectors(from, to, k);
    ball.position.y += 4 * h * k * (1 - k);
    ball.rotation.x += 0.12;
    ball.rotation.z += 0.05;
  };
}

// ---------- Les hamacs ----------
// Une toile qui pend entre deux cocotiers : basse au milieu (là où l'on s'allonge), nouée aux troncs par des cordes.
function hammock(parent, [[ax, az], [bx, bz]], colors) {
  const n = Math.hypot(bx - ax, bz - az), len = n - 1.5, W = 0.95, low = 0.52, high = 1.05;
  const geo = new THREE.PlaneGeometry(len, W, 18, 4);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) / len) * 2, v = (p.getZ(i) / W) * 2;
    p.setY(i, low + (high - low) * u * u + 0.12 * v * v);
  }
  geo.computeVertexNormals();
  const g = new THREE.Group();
  g.position.set((ax + bx) / 2, 0, (az + bz) / 2);
  g.rotation.y = Math.atan2(-(bz - az), bx - ax);
  parent.add(g);
  own(new THREE.Mesh(geo, striped(...colors, 8)), g);
  // Les cordes, des bouts de la toile jusqu'aux troncs.
  for (const s of [-1, 1]) {
    const a = new V3((s * len) / 2, high, 0), b = new V3((s * n) / 2 - s * 0.22, 1.55, 0), d = b.clone().sub(a);
    const rope = place(solid(new THREE.CylinderGeometry(0.015, 0.015, d.length(), 4), '#D8CBB0'), g, (a.x + b.x) / 2, (a.y + b.y) / 2, 0);
    rope.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize());
  }
}

// ---------- Les transats, les parasols, les serviettes ----------
// Un transat tourné vers +z : le cadre, la toile du siège, le dossier incliné.
function lounger(parent, x, z, colors) {
  const t = new THREE.Group();
  t.position.set(x, 0, z);
  parent.add(t);
  for (const [px, pz] of [[-0.32, -0.75], [0.32, -0.75], [-0.32, 0.78], [0.32, 0.78]]) post(t, px, 0, 0.3, pz, 0.025, C.woodD, 4);
  place(block(0.72, 0.06, 1.62, C.woodD), t, 0, 0.3, 0.02);
  const seat = own(new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.05, 1.0), striped(...colors)), t);
  seat.position.set(0, 0.35, 0.3);
  const back = own(new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.05, 0.9), striped(...colors)), t);
  back.position.set(0, 0.62, -0.55);
  back.rotation.x = 0.75;
  // Les montants du dossier.
  for (const s of [-1, 1]) place(block(0.04, 0.04, 0.85, C.woodD), t, s * 0.33, 0.6, -0.55).rotation.x = 0.75;
}
function parasol(parent, x, z, colors) {
  post(parent, x, 0, 2.3, z, 0.03, '#E9E2D4', 5);
  const u = own(new THREE.Mesh(new THREE.ConeGeometry(1.35, 0.42, 12, 1, true), striped(...colors, 12)), parent);
  u.position.set(x, 2.2, z);
  u.rotation.z = 0.06;
}
function towel(parent, x, z, f, colors) {
  const m = own(new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.012, 1.78), striped(...colors, 5)), parent);
  // Sous le corps allongé : le bassin à x, z, la tête vers l'arrière.
  m.position.set(x - Math.sin(f) * 0.22, 0.008, z - Math.cos(f) * 0.22);
  m.rotation.y = f;
  m.castShadow = false;
}

// ---------- Les bouées de la baignade ----------
function buoys(parent) {
  const line = [[-13.6, -7.2], [-11.6, -6.2], [-9.2, -5.7], [-6.8, -5.7], [-4.6, -6.3], [-3.0, -7.4]];
  const list = [];
  for (const [i, [x, z]] of line.entries()) {
    const b = own(new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), striped(i % 2 ? '#F4F1E8' : C.lav, i % 2 ? C.lav : '#F4F1E8', 2)), parent);
    b.position.set(x, 0.05, z);
    list.push(b);
  }
  return list;
}

// La plage des pauses, dans parent (l'île). Renvoie volley(joueurs, t) pour breaks.js, et animate(t) pour les bouées.
export function buildPlage(parent) {
  const { ball, rest } = court(parent);
  PAUSES.hamacs.forEach((pair, i) => hammock(parent, pair, i ? [C.lav, '#F4EBD8'] : [C.hibiscus, '#F4EBD8']));
  const T = PAUSES.transats;
  T.xs.forEach((x, i) => lounger(parent, x, T.z, i % 2 ? [C.lav, '#F4EBD8'] : [C.hibiscus, '#F4EBD8']));
  PARASOLS.forEach(([x, z], i) => parasol(parent, x, z, i ? [C.lav, '#F4EBD8'] : [C.hibiscus, '#F4EBD8']));
  PAUSES.serviettes.forEach(([x, z, f], i) => towel(parent, x, z, f, i ? ['#9EC1BE', '#F4EBD8'] : [C.rose, C.boug]));
  const floats = buoys(parent);
  return {
    volley: createVolley(ball, rest),
    animate(t) {
      floats.forEach((b, i) => { b.position.y = 0.05 + Math.sin(t * 1.3 + i * 0.9) * 0.03; });
    },
  };
}
