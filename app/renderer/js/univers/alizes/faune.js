// La faune des Alizés (plan.js : FAUNE, où elle vit) : les mouettes qui tournent au-dessus de la baie, planent et
// battent des ailes par moments (elles dorment la nuit) ; les crabes qui courent de travers sur le sable mouillé, puis
// s'arrêtent ; la tortue de mer qui fait sa ronde dans le lagon, sa carapace à fleur d'eau, et sort la tête pour
// respirer ; les dauphins qui passent au large du récif, en bonds, de temps en temps. Rien ne porte d'ombre (de petits
// animaux qui bougent) ; on ne clique sur rien.
import * as THREE from 'three';
import { mat, place, rng, canvasTexture } from '../../kit.js';
import { FAUNE, SHORE } from './plan.js';

const V3 = THREE.Vector3;
const quiet = (o) => o.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.raycast = () => {}; } });
const ball = (r, color, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat(color, { flatShading: true })); m.scale.set(sx, sy, sz); return m; };
const slab = (w, h, d, color) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, { flatShading: true }));

// ---------- Les ronds dans l'eau (la tortue qui respire, les dauphins qui plongent) ----------
let ringTex = null;
function ripples(parent) {
  ringTex ??= canvasTexture(128, 128, (ctx, w) => {
    ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(w / 2, w / 2, w / 2 - 6, 0, Math.PI * 2); ctx.stroke();
  }).tex;
  const pool = Array.from({ length: 6 }, () => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, opacity: 0 }));
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    m.raycast = () => {};
    parent.add(m);
    return { m, t0: -99, size: 1 };
  });
  let next = 0;
  return {
    // Un rond qui s'élargit et s'efface, en (x, z).
    add(x, z, t, size = 1.4) { const r = pool[next++ % pool.length]; r.m.position.set(x, 0.06, z); r.t0 = t; r.size = size; },
    update(t) {
      for (const r of pool) {
        const k = (t - r.t0) / 1.6;
        r.m.visible = k >= 0 && k < 1;
        if (!r.m.visible) continue;
        r.m.scale.setScalar(r.size * (0.3 + k));
        r.m.material.opacity = 0.6 * (1 - k);
      }
    },
  };
}

// ---------- Les mouettes ----------
function gull() {
  const g = new THREE.Group();
  place(ball(0.12, '#F4F1E8', 1, 0.85, 2.4), g, 0, 0, 0);
  place(ball(0.075, '#F4F1E8'), g, 0, 0.05, 0.27);
  const beak = place(new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.09, 5), mat('#C9A15A')), g, 0, 0.04, 0.37);
  beak.rotation.x = Math.PI / 2;
  place(slab(0.16, 0.02, 0.12, '#C9CCD0'), g, 0, 0.02, -0.33);
  // Les ailes, articulées au corps : grises, le bout plus sombre.
  const wings = [-1, 1].map((s) => {
    const w = place(new THREE.Group(), g, s * 0.08, 0.04, 0.02);
    place(slab(0.46, 0.02, 0.2, '#D5D8DC'), w, s * 0.23, 0, 0);
    place(slab(0.14, 0.021, 0.16, '#5E6166'), w, s * 0.5, 0, -0.02);
    return { w, s };
  });
  g.scale.setScalar(1.4);
  quiet(g);
  return { g, wings };
}

// ---------- Les crabes ----------
function crab() {
  const g = new THREE.Group();
  place(ball(0.11, '#B4735A', 1, 0.45, 0.72), g, 0, 0.06, 0);
  for (const s of [-1, 1]) {
    // Les yeux sur leurs tiges, les pinces devant, trois pattes de chaque côté.
    place(slab(0.012, 0.05, 0.012, '#B4735A'), g, s * 0.035, 0.11, 0.06);
    place(ball(0.014, '#2A2430'), g, s * 0.035, 0.14, 0.06);
    place(slab(0.05, 0.035, 0.06, '#C98468'), g, s * 0.09, 0.05, 0.1);
  }
  const legs = [];
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const l = place(new THREE.Group(), g, s * 0.09, 0.05, -0.04 + i * 0.045);
    place(slab(0.1, 0.012, 0.014, '#A9674F'), l, s * 0.05, -0.02, 0).rotation.z = s * -0.5;
    legs.push({ l, s, i });
  }
  g.scale.setScalar(1.5);
  quiet(g);
  return { g, legs };
}
// La direction du rivage le plus proche de (x, z) : [dx, dz].
function shoreTangent(x, z) {
  let best = Infinity, dir = [1, 0];
  for (let i = 0; i < SHORE.length - 1; i++) {
    const [ax, az] = SHORE[i], [bx, bz] = SHORE[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), d = Math.hypot(x - ax - t * dx, z - az - t * dz);
    if (d < best) { best = d; const l = Math.sqrt(l2); dir = [dx / l, dz / l]; }
  }
  return dir;
}

// ---------- La tortue ----------
function turtle() {
  const g = new THREE.Group();
  const shell = place(new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat('#7C8760', { flatShading: true })), g, 0, 0, 0);
  shell.scale.set(0.55, 0.32, 0.72);
  // Les écailles de la carapace : des plaques plus sombres, au sommet et tout autour.
  for (const [x, z, k] of [[0, 0, 1.1], [-0.13, 0.1, 0.9], [0.13, 0.1, 0.9], [-0.13, -0.12, 0.9], [0.13, -0.12, 0.9], [0, 0.22, 0.8], [0, -0.24, 0.8]]) {
    const y = 0.16 * Math.sqrt(Math.max(0, 1 - (x / 0.275) ** 2 - (z / 0.36) ** 2));
    place(ball(0.075 * k, '#4F5A3A', 1, 0.3, 1.15), g, x, y, z);
  }
  place(slab(0.5, 0.04, 0.66, '#8A9070'), g, 0, 0.0, 0);
  const head = place(ball(0.12, '#8A9070', 1, 0.9, 1.25), g, 0, -0.02, 0.42);
  const flippers = [[-1, 0.18, 0.36], [1, 0.18, 0.36], [-1, -0.2, 0.22], [1, -0.2, 0.22]].map(([s, z, len]) => {
    const f = place(new THREE.Group(), g, s * 0.24, -0.02, z);
    place(slab(len, 0.03, 0.12, '#8A9070'), f, s * len * 0.5, 0, 0);
    return { f, s };
  });
  g.scale.setScalar(1.6);
  quiet(g);
  return { g, head, flippers };
}

// ---------- Les dauphins ----------
function dolphin() {
  const g = new THREE.Group();
  place(ball(0.5, '#6E8590', 0.42, 0.4, 1.6), g, 0, 0, 0);
  place(ball(0.3, '#B9C4C6', 0.5, 0.3, 1.9), g, 0, -0.08, 0.05);
  const fin = place(new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 4), mat('#5E7480', { flatShading: true })), g, 0, 0.27, -0.05);
  fin.rotation.x = -0.5;
  place(slab(0.6, 0.04, 0.16, '#5E7480'), g, 0, 0, -0.82);
  place(new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.25, 6), mat('#6E8590')), g, 0, 0, 0.88).rotation.x = Math.PI / 2;
  quiet(g);
  return g;
}

// La faune, dans parent (l'île). update(t, dt, night) l'anime (night : 0 le jour, 1 la nuit).
export function createFaune(parent) {
  const root = new THREE.Group();
  root.userData.noMerge = true;
  parent.add(root);
  const rings = ripples(root);

  const gulls = FAUNE.mouettes.map(([x, z, r, h], i) => { const b = gull(); root.add(b.g); return { ...b, x, z, r, h, w: (i % 2 ? -1 : 1) * (0.16 + i * 0.03), phase: i * 2.1 }; });

  const R = rng(11);
  const crabs = FAUNE.crabes.map(([x, z]) => {
    const c = crab(), [tx, tz] = shoreTangent(x, z);
    root.add(c.g);
    c.g.position.set(x, 0, z);
    // De travers : son flanc le long du rivage, ses pinces vers l'eau ou vers la terre.
    c.g.rotation.y = Math.atan2(tz, -tx);
    return { ...c, x, z, tx, tz, s: 0, target: 0, wait: R() * 3 };
  });

  const tortoise = turtle();
  root.add(tortoise.g);
  const T = FAUNE.tortue;
  let breathing = -99;

  const pod = [dolphin(), dolphin()];
  for (const d of pod) { d.visible = false; root.add(d); }
  const D = FAUNE.dauphins;
  const splashed = [new Set(), new Set()];

  const P = new V3();
  return {
    update(t, dt, night = 0) {
      // Les mouettes : de grands cercles, penchées vers l'intérieur ; elles planent, puis battent des ailes.
      for (const b of gulls) {
        b.g.visible = night < 0.6;
        if (!b.g.visible) continue;
        const a = t * b.w + b.phase;
        b.g.position.set(b.x + Math.cos(a) * b.r, b.h + Math.sin(t * 0.4 + b.phase) * 0.6, b.z + Math.sin(a) * b.r);
        // Le cap : la tangente du cercle (dans le sens de la ronde).
        b.g.rotation.set(0, Math.atan2(-Math.sin(a) * Math.sign(b.w), Math.cos(a) * Math.sign(b.w)), -0.28 * Math.sign(b.w), 'YXZ');
        const flapping = Math.sin(t * 0.5 + b.phase * 3) > 0.35;
        const beat = flapping ? Math.sin(t * 11 + b.phase) * 0.55 : 0.12;
        for (const { w, s } of b.wings) w.rotation.z = s * beat;
      }
      // Les crabes : quelques pas de travers vers un point du rivage, une pause, un autre point.
      for (const c of crabs) {
        if (c.wait > 0) { c.wait -= dt; for (const { l } of c.legs) l.rotation.x = 0; continue; }
        const d = c.target - c.s, step = Math.sign(d) * Math.min(Math.abs(d), dt * 0.55);
        c.s += step;
        c.g.position.set(c.x + c.tx * c.s, 0, c.z + c.tz * c.s);
        for (const { l, i, s } of c.legs) l.rotation.x = Math.sin(t * 24 + i * 2 + s) * 0.5;
        if (Math.abs(c.target - c.s) < 0.01) { c.wait = 1 + R() * 4; c.target = (R() - 0.5) * 2.4; }
      }
      // La tortue : sa ronde lente (2 min 40 s), ses nageoires ; toutes les 22 s, elle sort la tête pour respirer.
      const th = (t / 160) * Math.PI * 2;
      const tx = T.x + Math.cos(th) * T.rx, tz = T.z + Math.sin(th) * T.rz;
      const breath = (t % 22) < 3.2 ? Math.sin(((t % 22) / 3.2) * Math.PI) : 0;
      if (breath > 0 && t - breathing > 10) { breathing = t; rings.add(tx, tz, t, 1.8); }
      tortoise.g.position.set(tx, -0.07 + breath * 0.05, tz);
      tortoise.g.rotation.y = Math.atan2(-Math.sin(th) * T.rx, Math.cos(th) * T.rz);
      tortoise.head.position.y = -0.03 + breath * 0.12;
      for (const { f, s } of tortoise.flippers) f.rotation.z = s * Math.sin(t * 1.6) * 0.35;
      // Les dauphins : toutes les 45 s, trois bonds chacun le long du récif, le second un peu derrière.
      const n = Math.floor(t / 45), u = t - n * 45, J = 1.5, GAP = 2.3, LEN = 4.6;
      const r = rng(1000 + n), ox = (r() - 0.5) * 10;
      pod.forEach((d, j) => {
        const v = u - j * 0.7, i = Math.floor(v / GAP), k = (v - i * GAP) / J;
        d.visible = v >= 0 && i < 3 && k <= 1;
        if (!d.visible) { if (i >= 3) splashed[j].clear(); return; }
        const s0 = ox + i * (LEN + 1.2);
        const sx = D.x + D.dir[0] * (s0 + k * LEN) + j * 1.1 * -D.dir[1], sz = D.z + D.dir[1] * (s0 + k * LEN) + j * 1.1 * D.dir[0];
        P.set(sx, -0.5 + Math.sin(k * Math.PI) * 2.2, sz);
        d.position.copy(P);
        d.rotation.set(-Math.cos(k * Math.PI) * 0.9, Math.atan2(D.dir[0], D.dir[1]), 0, 'YXZ');
        // Un rond là où il sort de l'eau, un autre là où il y replonge.
        for (const [edge, at] of [['out', 0.08], ['in', 0.92]]) {
          const key = `${n}:${i}:${edge}`;
          if (k >= at && !splashed[j].has(key)) { splashed[j].add(key); rings.add(sx, sz, t, 1.6); }
        }
      });
      rings.update(t);
    },
  };
}
