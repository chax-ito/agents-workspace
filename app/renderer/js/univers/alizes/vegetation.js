// Les cocotiers des Alizés : un tronc courbe en anneaux, penché vers la mer ou le soleil, une couronne de palmes qui
// retombent, des noix de coco. Chaque couronne est à part : le vent la fait doucement osciller (sway, à chaque image).
import * as THREE from 'three';
import { mat, mergeStatic, rng } from '../../kit.js';

// Une palme : une nervure qui monte puis retombe, ses folioles en V de chaque côté. Les deux faces sont dessinées
// (fusionnée avec les autres, la matière ne garde qu'une face).
function frondGeometry(L = 3.4, wMax = 0.62, steps = 7) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = 0.55 * t * L * 0.35 - 1.7 * t * t, z = t * L, w = wMax * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (1 - 0.25 * t);
    pts.push({ c: [0, y, z], l: [-w, y - 0.18 * w, z - 0.05], r: [w, y - 0.18 * w, z - 0.05] });
  }
  const tri = [];
  for (let i = 0; i < steps; i++) {
    const a = pts[i], b = pts[i + 1];
    tri.push(a.c, a.l, b.l, a.c, b.l, b.c, a.c, b.c, b.r, a.c, b.r, a.r);
  }
  const back = [];
  for (let i = 0; i < tri.length; i += 3) back.push(tri[i], tri[i + 2], tri[i + 1]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([...tri, ...back].flat(), 3));
  geo.computeVertexNormals();
  return geo;
}
const FROND = frondGeometry();
const NUT = new THREE.IcosahedronGeometry(0.17, 0);
const UP = new THREE.Vector3(0, 1, 0);

// Un cocotier au pied (x, z), haut de H, son sommet décalé de lean ([dx, dz]) ; renvoie sa couronne (à faire osciller).
export function palm(parent, x, z, H, lean, seed, y0 = 0) {
  const R = rng(seed * 97 + 13);
  const [lx, lz] = lean || [Math.cos(seed * 2.3) * 0.8, Math.sin(seed * 2.3) * 0.8];
  const p0 = new THREE.Vector3(x, y0, z), p2 = new THREE.Vector3(x + lx, y0 + H, z + lz);
  const p1 = new THREE.Vector3(x + lx * 0.12, y0 + H * 0.55, z + lz * 0.12);
  const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
  // Le tronc : des tronçons qui s'amincissent, en anneaux de deux tons.
  const N = 8;
  for (let i = 0; i < N; i++) {
    const a = curve.getPoint(i / N), b = curve.getPoint((i + 1) / N), len = a.distanceTo(b);
    const r0 = 0.27 - 0.1 * (i / N), r1 = 0.27 - 0.1 * ((i + 1) / N);
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len * 1.04, 7), mat(i % 2 ? '#8E7A5E' : '#7E6B52', { flatShading: true }));
    seg.position.copy(a).add(b).multiplyScalar(0.5);
    seg.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
    seg.castShadow = true;
    parent.add(seg);
  }
  // La couronne : neuf palmes, deux tons, des noix sous le cœur.
  const crown = new THREE.Group();
  crown.position.copy(p2);
  parent.add(crown);
  const n = 9;
  for (let i = 0; i < n; i++) {
    const f = new THREE.Mesh(FROND, mat(i % 3 === 0 ? '#5C6A43' : i % 2 ? '#6F7C50' : '#66754A', { flatShading: true }));
    f.rotation.order = 'YXZ';
    f.rotation.y = (i / n) * Math.PI * 2 + R() * 0.3;
    f.rotation.x = -0.15 + R() * 0.3;
    f.scale.setScalar(0.85 + R() * 0.3);
    f.castShadow = true;
    crown.add(f);
  }
  for (let k = 0; k < 4; k++) {
    const m = new THREE.Mesh(NUT, mat(k % 2 ? '#7A6A3E' : '#6B5C35', { flatShading: true }));
    m.position.set(Math.cos(k * 1.7) * 0.22, -0.25 - (k % 2) * 0.1, Math.sin(k * 1.7) * 0.22);
    crown.add(m);
  }
  mergeStatic(crown);
  crown.userData.noMerge = true;
  crown.userData.phase = R() * Math.PI * 2;
  return crown;
}

// Le vent dans les couronnes : une oscillation lente, à peine visible, différente pour chacune.
export function sway(crowns, t) {
  for (const c of crowns) {
    const ph = c.userData.phase;
    c.rotation.x = Math.sin(t * 0.8 + ph) * 0.035;
    c.rotation.z = Math.sin(t * 0.6 + ph * 1.3) * 0.045;
  }
}
