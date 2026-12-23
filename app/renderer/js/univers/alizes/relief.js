// Le relief des Alizés : un seul terrain, à facettes, pour les collines de la jungle, le volcan endormi, la falaise du
// cap ouest (et sa grotte, le passage vers le Quai 0) et la plate-forme rocheuse du phare ; la jungle qui le couvre ;
// les rochers au bord de l'eau ; les buissons d'hibiscus. Là où le terrain ne monte pas, il reste sous le sol peint.
import * as THREE from 'three';
import { mat, rng } from '../../kit.js';
import { VOLCANO, HILLS, CLIFF, ROCKS, LIEUX, SERVICES, PALMS, PAUSES, SHORE, NORTH, offsetShore } from './plan.js';
import { C } from './peintures.js';

// ---------- La hauteur du terrain ----------
// La distance signée d'un point à un polygone (positive dedans).
function signedDistance(x, z, poly) {
  let inside = false, best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    const dx = xj - xi, dz = zj - zi, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - xi) * dx + (z - zi) * dz) / l2));
    best = Math.min(best, Math.hypot(x - (xi + t * dx), z - (zi + t * dz)));
  }
  return inside ? best : -best;
}
export const insidePoly = (x, z, poly) => signedDistance(x, z, poly) > 0;
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const noise = (x, z) => Math.sin(x * 0.37 + Math.sin(z * 0.23) * 2) * Math.cos(z * 0.31 + Math.sin(x * 0.19) * 2);

// La falaise : un plateau à pic sur son emprise ; la plate-forme du phare, sur la pointe est.
const TOWER = SERVICES.controle.tower;
export function heightAt(x, z) {
  let h = 0;
  for (const [hx, zt, hy, zb] of HILLS) {
    const sx = 11, sz = (zb - zt) * 0.75;
    const d2 = ((x - hx) / sx) ** 2 + ((z - zt) / sz) ** 2;
    h = Math.max(h, hy * Math.exp(-d2 * 1.2) * (1 + 0.08 * noise(x, z)));
  }
  const dv = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
  let cone = VOLCANO.h * Math.max(0, 1 - dv / VOLCANO.r) ** 0.85;
  if (dv < 2.6) cone -= (2.6 - dv) * 0.9;
  h = Math.max(h, cone);
  const sd = signedDistance(x, z, CLIFF.foot);
  if (sd > -1.4) h = Math.max(h, CLIFF.h * smooth(-1.3, 0.5, sd) * (1 + 0.06 * noise(x * 2, z * 2)) + (sd > 2 ? 0.25 * noise(x * 3, z * 3) : 0));
  const dt = Math.hypot(x - TOWER.x, z - TOWER.z);
  if (dt < 4.2) h = Math.max(h, TOWER.y0 * smooth(4.2, 2.6, dt));
  return h;
}

// ---------- Le terrain ----------
export function buildTerrain(parent) {
  const W = 200, D = 130, cx = 0, cz = -15;
  const geo = new THREE.PlaneGeometry(W, D, 250, 162);
  geo.rotateX(-Math.PI / 2);
  geo.translate(cx, 0, cz);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)) - 0.06);
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  // Les couleurs : l'herbe en bas, la jungle sur les pentes, la roche sur les à-pic (falaise, plate-forme), le volcan
  // nu et voilé en haut.
  const p = flat.attributes.position, n = flat.attributes.normal, col = new Float32Array(p.count * 3);
  const c = new THREE.Color(), grass = new THREE.Color(C.grass2), jungle = new THREE.Color(C.jungle), jungleD = new THREE.Color(C.jungleD);
  const rock = new THREE.Color(C.rock), rockD = new THREE.Color(C.rockD), volcano = new THREE.Color(C.volcano), cliffTop = new THREE.Color('#9AAA74');
  for (let f = 0; f < p.count; f += 3) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 3; k++) { x += p.getX(f + k) / 3; y += p.getY(f + k) / 3; z += p.getZ(f + k) / 3; }
    const steep = 1 - n.getY(f);
    const onCliff = signedDistance(x, z, CLIFF.foot) > -1.6 || Math.hypot(x - TOWER.x, z - TOWER.z) < 4.3;
    const dv = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
    if (onCliff && steep > 0.25) c.copy(rock).lerp(rockD, 0.5 + 0.5 * Math.sin(y * 2.3));
    else if (onCliff && y > 1.0) c.copy(cliffTop).lerp(jungle, 0.25 * (1 + noise(x, z)));
    else if (dv < VOLCANO.r * 0.62 && y > 4) c.copy(volcano).lerp(rockD, 0.15 * (1 + noise(x * 2, z)));
    else if (y > 0.25) c.copy(jungle).lerp(jungleD, 0.5 + 0.5 * noise(x * 1.3, z * 1.3));
    else c.copy(grass);
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (f + k) * 3);
  }
  flat.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // Là où le terrain ne monte pas, il reste sous le sol peint et sous l'eau : ces facettes-là ne se voient pas et
  // n'ombrent rien. On ne garde que celles qui dépassent (plus de la moitié du terrain s'en va).
  const keep = [];
  for (let f = 0; f < p.count; f += 3) if (Math.max(p.getY(f), p.getY(f + 1), p.getY(f + 2)) > -0.055) keep.push(f);
  const trimmed = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const attr = flat.attributes[name], out = new Float32Array(keep.length * 9);
    keep.forEach((f, i) => out.set(attr.array.subarray(f * 3, f * 3 + 9), i * 9));
    trimmed.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  flat.dispose();
  geo.dispose();
  const mesh = new THREE.Mesh(trimmed, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 }));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.noMerge = true;
  mesh.raycast = () => {};
  parent.add(mesh);
  return mesh;
}

// ---------- La grotte ----------
// Dans la face est de la falaise : une bouche sombre en arc, des blocs éboulés au pied. Un clic dessus descend au Quai 0.
export function buildGrotte(parent) {
  const { edge, t, w, h } = CLIFF.grotte;
  const a = CLIFF.foot[edge], b = CLIFF.foot[(edge + 1) % CLIFF.foot.length];
  const nx = b[1] - a[1], nz = -(b[0] - a[0]), nl = Math.hypot(nx, nz);
  const ox = nx / nl, oz = nz / nl;
  const gx = a[0] + (b[0] - a[0]) * t + ox * 1.35, gz = a[1] + (b[1] - a[1]) * t + oz * 1.35;
  const g = new THREE.Group();
  g.position.set(gx, 0, gz);
  g.rotation.y = Math.atan2(ox, oz);
  const dark = new THREE.MeshBasicMaterial({ color: '#1B1A18' });
  const arch = new THREE.Shape();
  arch.moveTo(-w / 2, 0); arch.lineTo(-w / 2, h - w / 2); arch.absarc(0, h - w / 2, w / 2, Math.PI, 0, true); arch.lineTo(w / 2, 0); arch.closePath();
  const mouth = new THREE.Mesh(new THREE.ShapeGeometry(arch, 12), dark);
  mouth.position.z = 0.02;
  g.add(mouth);
  // Le cadre de roche, en blocs.
  const R = rng(17);
  const blockGeo = new THREE.DodecahedronGeometry(1, 0);
  for (let i = 0; i <= 8; i++) {
    const ang = Math.PI * (i / 8);
    const m = new THREE.Mesh(blockGeo, mat(i % 2 ? C.rock : C.rockD, { flatShading: true }));
    const r = w / 2 + 0.25;
    m.position.set(Math.cos(ang) * r, h - w / 2 + Math.sin(ang) * r * 1.05, 0.05);
    m.scale.setScalar(0.35 + R() * 0.2);
    m.castShadow = true;
    g.add(m);
  }
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(blockGeo, mat(C.rockD, { flatShading: true }));
    m.position.set(-w * 0.75 + i * w * 0.5 + (R() - 0.5) * 0.3, 0.2, 0.5 + R() * 0.6);
    m.scale.set(0.35 + R() * 0.25, 0.25 + R() * 0.15, 0.3 + R() * 0.2);
    m.castShadow = true;
    g.add(m);
  }
  parent.add(g);
  return { group: g, hits: [mouth] };
}

// ---------- Les rochers ----------
export function buildRocks(parent) {
  const R = rng(23);
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = 0.82 + 0.3 * Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
  geo.computeVertexNormals();
  ROCKS.forEach(([x, z, r], i) => {
    for (let k = 0; k < 2; k++) {
      const m = new THREE.Mesh(geo, mat(k ? C.rock : C.rockD, { flatShading: true }));
      m.scale.set(r * (1 - k * 0.35), r * (0.55 - k * 0.15), r * (0.85 - k * 0.3));
      m.rotation.set(R(), i * 1.7, R() * 0.4);
      m.position.set(x + (k ? (R() - 0.5) * r : 0), r * 0.15, z + (k ? (R() - 0.5) * r : 0));
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
    }
  });
}

// ---------- La jungle ----------
// Des bouquets d'arbres sur la terre, derrière la plage, qui suivent le terrain ; jamais sur un lieu, un service, un
// sentier ou une place de pause.
export function buildJungle(parent) {
  const R = rng(31);
  const veg = [...offsetShore(SHORE, -9, true).map(([x, z]) => [x, z - 2]), ...NORTH];
  const keepOut = [
    ...LIEUX.map((L) => [L.x, L.z, Math.max(L.w, L.d) / 2 + 3.5]),
    ...Object.values(SERVICES).map((S) => [S.x, S.z, Math.max(S.w, S.d) / 2 + 3.5]),
    [SERVICES.controle.tower.x, SERVICES.controle.tower.z, 5], ...PALMS.map(([x, z]) => [x, z, 2.2]),
    [PAUSES.volley.x, PAUSES.volley.z, 5.5], [-29.5, 8.5, 6],
    // Les sentiers (peintures.js) : de la plage à l'office du tourisme et au phare.
    [27, -1.5, 3], [33, 1.5, 3], [40, 4.2, 3], [41.5, 10, 3], [38, 16.5, 3],
  ];
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const tones = ['#5E6F45', '#677A4B', '#718554', '#5A6A42', '#7A8C5A'];
  const clumps = new THREE.Group();
  let placed = 0;
  for (let i = 0; i < 2600 && placed < 520; i++) {
    const x = -98 + R() * 196, z = -78 + R() * 120;
    if (!insidePoly(x, z, veg)) continue;
    if (signedDistance(x, z, CLIFF.foot) > -2) continue;
    if (keepOut.some(([kx, kz, r]) => Math.hypot(x - kx, z - kz) < r)) continue;
    const dv = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
    if (dv < VOLCANO.r * 0.55) continue;
    const y = heightAt(x, z);
    const s = 0.9 + R() * 1.2;
    for (let k = 0; k < 2; k++) {
      const m = new THREE.Mesh(geo, mat(tones[Math.floor(R() * tones.length)], { flatShading: true }));
      m.scale.set(s * (1 - k * 0.3), s * (0.85 - k * 0.2), s * (1 - k * 0.3));
      m.position.set(x + (k ? (R() - 0.5) * s : 0), y + s * (0.7 + k * 0.6), z + (k ? (R() - 0.5) * s : 0));
      m.castShadow = true;
      m.receiveShadow = true;
      clumps.add(m);
    }
    // Un tronc sous les plus gros.
    if (s > 1.6) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, s, 5), mat('#7A6A52', { flatShading: true }));
      t.position.set(x, y + s * 0.3, z);
      clumps.add(t);
    }
    placed++;
  }
  parent.add(clumps);
  // Des cocotiers en lisière de la jungle, pour qu'on la sache tropicale.
  const edge = [];
  for (let i = 0; i < 900 && edge.length < 16; i++) {
    const x = -60 + R() * 120, z = -40 + R() * 60;
    if (!insidePoly(x, z, veg) || insidePoly(x, z, offsetShore(SHORE, -16, false).concat(NORTH))) continue;
    if (keepOut.some(([kx, kz, r]) => Math.hypot(x - kx, z - kz) < r + 1)) continue;
    if (signedDistance(x, z, CLIFF.foot) > -2) continue;
    edge.push([x, z, heightAt(x, z)]);
  }
  return { clumps, edgePalms: edge };
}

// ---------- Les buissons d'hibiscus ----------
export function buildBushes(parent, spots) {
  const R = rng(51);
  const leaf = new THREE.IcosahedronGeometry(1, 1), flower = new THREE.IcosahedronGeometry(0.11, 0);
  for (const [x, z, s = 1] of spots) {
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Mesh(leaf, mat(k % 2 ? '#62744A' : '#6E8152', { flatShading: true }));
      m.scale.set(0.55 * s, 0.45 * s, 0.5 * s);
      m.position.set(x + (k - 1) * 0.45 * s, 0.35 * s, z + (R() - 0.5) * 0.4 * s);
      m.castShadow = true;
      parent.add(m);
    }
    for (let k = 0; k < 7; k++) {
      const m = new THREE.Mesh(flower, mat(k % 3 ? C.hibiscus : '#F4EBD8'));
      m.position.set(x + (R() - 0.5) * 1.3 * s, 0.35 * s + R() * 0.4 * s, z + 0.25 * s + R() * 0.25 * s);
      parent.add(m);
    }
  }
}
