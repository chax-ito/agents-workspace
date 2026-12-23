// Ce que partagent les postes des Alizés : l'ordinateur portable (son écran d'état est celui de Mégapole, postes.js),
// les sièges, les récipients vides qui s'empilent quand un membre fatigue (des noix de coco et des verres à ombrelle),
// et les tenues des habitants (dress).
import * as THREE from 'three';
import { box, cyl, place } from '../../kit.js';
import { screen } from '../megapole/postes.js';
import { C } from './peintures.js';

// L'ordinateur portable, posé sur le plan de travail à (x, y, z) du repère du poste, tourné vers la personne (+z).
export function laptop(g, desk, x, y, z, { rotY = 0 } = {}) {
  const l = new THREE.Group();
  l.position.set(x, y, z);
  l.rotation.y = rotY;
  g.add(l);
  place(box(0.36, 0.018, 0.25, '#C9CCD2', { r: 0.006 }), l, 0, 0.009, 0.02);
  place(box(0.3, 0.004, 0.13, '#9AA0A8', { r: 0.002 }), l, 0, 0.02, 0.04);
  const lid = new THREE.Group();
  lid.position.set(0, 0.018, -0.1);
  lid.rotation.x = -0.32;
  l.add(lid);
  place(box(0.36, 0.23, 0.012, '#B9BEC6', { r: 0.006 }), lid, 0, 0.115, 0);
  screen(lid, desk, 0.32, 0.19, 0, 0.115, 0.008);
  return l;
}
// Un tabouret de bambou (assise à 0,48 m), sous la personne assise en (x, z).
export function stool(g, x, z, color = C.bamboo) {
  place(cyl(0.035, 0.04, 0.46, C.woodD, 6), g, x, 0.23, z);
  place(cyl(0.2, 0.2, 0.06, color, 12), g, x, 0.48, z);
  place(cyl(0.16, 0.16, 0.015, C.woodD, 10), g, x, 0.18, z);
}
// Un fauteuil de rotin (assise à 0,46 m, dossier derrière), la personne regarde vers -z.
export function rattanChair(g, x, z, rotY = 0) {
  const ch = new THREE.Group();
  ch.position.set(x, 0, z);
  ch.rotation.y = rotY;
  g.add(ch);
  place(box(0.52, 0.1, 0.5, '#C9A97A', { r: 0.04 }), ch, 0, 0.42, 0);
  place(box(0.52, 0.6, 0.08, '#B8956A', { r: 0.04 }), ch, 0, 0.75, 0.26);
  for (const s of [-1, 1]) place(box(0.06, 0.25, 0.46, '#B8956A', { r: 0.02 }), ch, s * 0.26, 0.58, 0.02);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) place(cyl(0.025, 0.025, 0.38, C.woodD, 6), ch, sx * 0.22, 0.19, sz * 0.2);
  place(box(0.48, 0.06, 0.44, C.hibiscus, { r: 0.03 }), ch, 0, 0.5, 0);
  return ch;
}

// Les récipients vides d'un membre fatigué (people.js, setCups) : une noix de coco et sa paille, un verre à ombrelle,
// en alternance. Posés sur leur base.
const COCO = new THREE.SphereGeometry(0.055, 10, 8), STRAW = new THREE.CylinderGeometry(0.006, 0.006, 0.12, 5);
export function cup(i) {
  const g = new THREE.Group();
  const mesh = (geo, color, x, y, z) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.7 })); m.position.set(x, y, z); m.castShadow = false; m.userData.noMerge = true; g.add(m); return m; };
  if (i % 2 === 0) {
    mesh(COCO, '#7A6040', 0, 0.052, 0).scale.set(1, 0.9, 1);
    mesh(new THREE.CircleGeometry(0.035, 10), '#F1EADB', 0, 0.1, 0).rotation.x = -Math.PI / 2;
    mesh(STRAW, C.hibiscus, 0.012, 0.15, 0).rotation.z = 0.25;
  } else {
    mesh(new THREE.CylinderGeometry(0.03, 0.022, 0.11, 10), C.glass, 0, 0.055, 0);
    mesh(STRAW, '#F4EBD8', -0.01, 0.14, 0).rotation.z = -0.2;
    mesh(new THREE.ConeGeometry(0.05, 0.025, 8), i % 4 === 1 ? C.lav : C.hibiscus, 0.02, 0.15, 0.01);
  }
  return g;
}

// Tenues : les personnages en blocs du Bureau, habillés pour l'île. Selon le profil : un panama (Opus), un casque
// audio et des lunettes de soleil (Sonnet), un bob (Haiku). Le chef : un grand chapeau de paille et des lunettes
// miroir. Le référent porte la tenue de son lieu (people.js) : rien par-dessus.
const SHADES = '#2E3A40';
export function dress({ head }, look) {
  if (look.lead) return;
  if (look.role === 'boss') {
    place(cyl(0.42, 0.42, 0.03, '#D9C29A', 20), head, 0, 0.49, 0);
    place(cyl(0.21, 0.25, 0.18, '#D9C29A', 18), head, 0, 0.6, 0);
    place(cyl(0.252, 0.252, 0.04, C.boug, 18), head, 0, 0.53, 0);
    place(box(0.42, 0.07, 0.03, '#C9CCD8', { r: 0.01, opts: { roughness: 0.12, metalness: 0.9 } }), head, 0, 0.25, 0.225);
    return;
  }
  if (look.role === 'senior') {
    place(cyl(0.36, 0.36, 0.025, '#EDE3CC', 18), head, 0, 0.49, 0);
    place(cyl(0.2, 0.23, 0.15, '#EDE3CC', 16), head, 0, 0.57, 0);
    place(cyl(0.232, 0.232, 0.035, C.slateD, 16), head, 0, 0.52, 0);
    return;
  }
  if (look.role === 'junior') {
    const hat = look.trim || ['#9EC1BE', '#E9DFC9', '#B9A9DC'][Math.abs(hash(look.shirt)) % 3];
    place(cyl(0.22, 0.26, 0.17, hat, 14), head, 0, 0.55, 0);
    place(cyl(0.33, 0.35, 0.05, hat, 14), head, 0, 0.46, 0);
    return;
  }
  place(box(0.4, 0.07, 0.03, SHADES, { r: 0.012 }), head, 0, 0.25, 0.225);
  place(box(0.5, 0.045, 0.1, '#E9E2D4', { r: 0.015 }), head, 0, 0.51, 0);
  for (const s of [-1, 1]) {
    place(box(0.07, 0.17, 0.15, '#E9E2D4', { r: 0.02 }), head, s * 0.255, 0.26, 0);
    place(box(0.075, 0.1, 0.1, C.lav, { r: 0.02 }), head, s * 0.262, 0.26, 0);
  }
}
function hash(s = '') { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; }
