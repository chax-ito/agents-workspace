// Le Quai 0, assemblé : la salle (quai, voie, quai d'en face, murs carrelés, bouches de tunnel), la rame restée à quai,
// l'escalier qui remonte au Secteur 9, ta cabine de chef de station, le décor fixe des quatre lieux (le comptoir et le
// mur des bouteilles du bar, le grand ventilateur et les armoires de la salle des machines, la cabine vitrée du guichet
// et ses serveurs), la lumière et ce qui vit à chaque image (ventilateur, diodes, tableau des départs, signal du
// tunnel, robot barman, vapeur, queue du chat).
//
// Un lieu sans tâche reste dans la pénombre, son enseigne éteinte ; il s'allume quand une tâche s'y installe
// (setPlaceLit, appelé par lieux.js). Le mode jour allume l'éclairage de service (les tubes), le mode nuit ne laisse
// que les néons. La salle est ouverte côté caméra (sud, est) et sans voûte : on la voit en coupe.
// Les lueurs (halos, flaques de lumière, vapeur) viennent de Mégapole (effets.js) : calculées par la carte graphique.
import * as THREE from 'three';
import { cyl, place, mat } from '../../kit.js';
import { block, neon, signPlane, cables, crates, trashBags, cardboard, bin, cat, vending, STEEL } from '../megapole/mobilier.js';
import { neonTex, posterTex, graffitiTex } from '../megapole/peintures.js';
import { newDesk, screen } from '../megapole/postes.js';
import { tick, halos, pools, puffs } from '../megapole/effets.js';
import { HALL, TRACK, CAR, STAIRS, BOOTH, CELLS } from './fiche.js';
import { RUBIS, UV, CREME, TUBE, ROSE_PALE, SANG, tileTex, platformTex, edgeTex, ballastTex, plateTex, noticeTex, boardTex, lineMapTex, grilleTex } from './peintures.js';

const V3 = THREE.Vector3;
const { x0, x1, zn, edge, zs, h: H } = HALL;
const W = x1 - x0, MX = (x0 + x1) / 2, FLOOR = TRACK.floor;
const SZ = (STAIRS.z0 + STAIRS.z1) / 2;

// Jour : l'éclairage de service est allumé. Nuit : il ne reste que les néons, les lampes des lieux et les veilleuses.
const DAY = { bg: '#17151D', hemi: ['#D8D2EC', '#3A3444', 1.7], ceil: ['#F2F2FF', 1.7], tubes: 1.9, lights: 0.8, glow: 0.55 };
const NIGHT = { bg: '#08070B', hemi: ['#7C6CA4', '#1A1522', 1.0], ceil: ['#B5A4FF', 0.6], tubes: 0.32, lights: 1, glow: 1 };

// Un plan texturé (mur, sol, affiche) : il garde sa texture, il n'est jamais fusionné.
function sheet(parent, tex, w, h, x, y, z, { rotY = 0, rotX = 0, rough = 0.85, transparent = false, emissive = 0 } = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({
    map: tex, roughness: rough, transparent, ...(emissive ? { emissive: '#FFFFFF', emissiveMap: tex, emissiveIntensity: emissive } : {}),
  }));
  m.position.set(x, y, z);
  m.rotation.set(rotX, rotY, 0, 'YXZ');
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
// Une copie de la texture, répétée rx × ry fois (même image, réglage propre).
function repeat(tex, rx, ry) {
  const c = tex.clone();
  c.wrapS = c.wrapT = THREE.RepeatWrapping;
  c.repeat.set(rx, ry);
  c.needsUpdate = true;
  return c;
}
// Un tube lumineux de l'éclairage de service : son matériau suit le jour et la nuit (jamais fusionné).
const tubeMats = [];
function tube(parent, w, d, x, y, z) {
  const m = new THREE.MeshStandardMaterial({ color: '#3A3844', emissive: TUBE, emissiveIntensity: NIGHT.tubes });
  m.userData.k = 0.8 + ((x * 7.3 + z * 3.1) % 1 + 1) % 1 * 0.4;
  tubeMats.push(m);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), m);
  mesh.position.set(x, y, z);
  mesh.userData.noMerge = true;
  parent.add(mesh);
  return mesh;
}
// Un matériau lumineux propre à un lieu, qui s'allume avec sa tâche (jamais fusionné).
function glowMat(color, on = 1.8) {
  const m = new THREE.MeshStandardMaterial({ color: '#1A1620', emissive: color, emissiveIntensity: on * 0.1 });
  m.userData.on = on;
  return m;
}
function glowing(parent, geo, material, x, y, z) {
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.userData.noMerge = true;
  parent.add(mesh);
  return mesh;
}

// ---------- La salle ----------
function hall(scene, fx) {
  const tiles = tileTex(1).tex;
  const pf = platformTex().tex, strip = edgeTex().tex;
  // Le quai, le quai d'en face, leurs bandes d'éveil et leurs nez de pierre.
  sheet(scene, repeat(pf, W / 2, (zs - edge) / 2), W, zs - edge, MX, 0, (edge + zs) / 2, { rotX: -Math.PI / 2, rough: 0.5 });
  sheet(scene, repeat(pf, W / 2, (TRACK.far - zn) / 2), W, TRACK.far - zn, MX, 0, (zn + TRACK.far) / 2, { rotX: -Math.PI / 2, rough: 0.5 });
  sheet(scene, repeat(strip, W / 1.2, 1), W, 0.4, MX, 0.006, edge + 0.42, { rotX: -Math.PI / 2 });
  sheet(scene, repeat(strip, W / 1.2, 1), W, 0.4, MX, 0.006, TRACK.far - 0.42, { rotX: -Math.PI / 2 });
  for (const z of [edge + 0.09, TRACK.far - 0.09]) place(block(W, 0.06, 0.18, '#B8AE9C'), scene, MX, -0.025, z);
  // La fosse : ses parois, le ballast, les traverses, deux files de rails, le rail d'alimentation sous son capot.
  const dz = edge - TRACK.far;
  place(block(W, -FLOOR, 0.3, '#24212A'), scene, MX, FLOOR / 2, edge + 0.15);
  place(block(W, -FLOOR, 0.3, '#3A3540'), scene, MX, FLOOR / 2, TRACK.far - 0.15);
  sheet(scene, repeat(ballastTex().tex, W / 2, dz / 2), W, dz, MX, FLOOR, (TRACK.far + edge) / 2, { rotX: -Math.PI / 2, rough: 0.95 });
  for (let x = x0 + 0.3; x < x1; x += 0.62) place(block(0.24, 0.1, 2.3, '#2B2622', { shadow: false }), scene, x, FLOOR + 0.05, TRACK.axis);
  const steel = { opts: { roughness: 0.3, metalness: 0.8 } };
  for (const s of [-0.72, 0.72]) place(block(W, 0.13, 0.07, '#9A96A2', steel), scene, MX, FLOOR + 0.165, TRACK.axis + s);
  place(block(W, 0.1, 0.1, '#6B6670'), scene, MX, FLOOR + 0.2, TRACK.axis - 1.3);
  place(block(W, 0.03, 0.24, '#5A2438'), scene, MX, FLOOR + 0.27, TRACK.axis - 1.3);
  // Des papiers, une canette, un sac dans la fosse.
  for (const [x, z, c] of [[-1.5, -5.0, '#C9C4D6'], [3.2, -6.9, '#6B5A6E'], [6.8, -5.3, '#BDB4A6'], [11.2, -6.4, '#C9C4D6']]) place(block(0.18, 0.01, 0.13, c, { shadow: false }), scene, x, FLOOR + 0.02, z).rotation.y = x;
  trashBags(scene, 8.6, -7.2, 0.4, 2, 5).position.y = FLOOR;

  // Le mur du fond (nord) : carrelé, avec son dos pour l'ombre, une corniche rubis en haut.
  place(block(W + 0.4, H, 0.3, '#2A2630'), scene, MX, H / 2, zn - 0.15);
  sheet(scene, repeat(tiles, W / 2, H), W, H, MX, H / 2, zn + 0.001, { rough: 0.32 });
  place(block(W, 0.05, 0.06, RUBIS, { shadow: false, ...neon(RUBIS, 1.4) }), scene, MX, H - 0.05, zn + 0.04);
  // Le mur ouest : carrelé, percé de la bouche du tunnel au-dessus de la voie.
  const west = (za, zb, y0 = 0, y1 = H) => {
    place(block(0.3, y1 - y0, zb - za, '#2A2630'), scene, x0 - 0.15, (y0 + y1) / 2, (za + zb) / 2);
    sheet(scene, repeat(tiles, (zb - za) / 2, (y1 - y0)), zb - za, y1 - y0, x0 + 0.001, (y0 + y1) / 2, (za + zb) / 2, { rotY: Math.PI / 2, rough: 0.32 });
  };
  west(zn, TRACK.far);
  west(edge, zs);
  west(TRACK.far, edge, 2.7);
  place(block(0.05, 0.05, zs - zn, RUBIS, { shadow: false, ...neon(RUBIS, 1.4) }), scene, x0 + 0.04, H - 0.05, (zn + zs) / 2);
  // La bouche du tunnel, à l'ouest : le noir, un cadre de béton, le signal rouge.
  place(block(4, 4.2, dz + 0.6, '#050407'), scene, x0 - 2.35, 0.8, (TRACK.far + edge) / 2);
  place(block(0.36, 0.3, dz + 0.3, '#3A3640'), scene, x0 - 0.05, 2.75, (TRACK.far + edge) / 2);
  const sig = new THREE.Group();
  sig.position.set(x0 + 0.35, 0, TRACK.far + 0.3);
  scene.add(sig);
  place(block(0.08, 1.9, 0.08, '#2A2830'), sig, 0, FLOOR + 0.95, 0);
  place(block(0.22, 0.5, 0.18, '#15131A'), sig, 0, FLOOR + 1.95, 0);
  const lamp = new THREE.MeshStandardMaterial({ color: '#200A12', emissive: RUBIS, emissiveIntensity: 2.4 });
  glowing(sig, new THREE.SphereGeometry(0.06, 10, 8), lamp, 0.1, FLOOR + 2.05, 0);
  fx.halos.push([x0 + 0.45, FLOOR + 2.05, TRACK.far + 0.3, RUBIS, 0.9, 0.05]);
  fx.signal = lamp;

  // Le mur du fond, habillé : plaques « QUAI 0 », affiches encadrées, tags, le tableau des départs, des appliques.
  const plate = plateTex('QUAI 0').tex;
  for (const x of [-12.4, -1.2, 9.6]) {
    place(block(2.5, 0.68, 0.06, '#1A1418'), scene, x, 2.55, zn + 0.03);
    sheet(scene, plate, 2.4, 0.6, x, 2.55, zn + 0.065, { rough: 0.25 });
  }
  [-9.0, -4.4, 3.4, 6.6, 12.6].forEach((x, i) => {
    place(block(1.32, 1.82, 0.05, '#D8CFBF'), scene, x, 1.55, zn + 0.03);
    sheet(scene, posterTex(i + 3).tex, 1.2, 1.7, x, 1.55, zn + 0.06, { rough: 0.6 });
  });
  for (const [x, y, w, k] of [[-7.0, 0.75, 2.6, 2], [0.8, 0.8, 3.0, 5], [11.0, 0.7, 2.4, 7]]) sheet(scene, graffitiTex(k).tex, w, w / 2, x, y, zn + 0.07, { transparent: true, rough: 0.7 });
  sheet(scene, noticeTex(['DÉFENSE DE TRAVERSER', 'LES VOIES']).tex, 1.2, 0.4, -14.4, 1.7, zn + 0.06);
  // Le tableau des départs, suspendu au-dessus du quai d'en face (il clignote : animate).
  const board = boardTex();
  place(block(2.7, 0.8, 0.14, '#121014'), scene, 1.8, 3.75, zn + 0.32);
  for (const sx of [-1, 1]) place(block(0.04, 0.5, 0.04, STEEL), scene, 1.8 + sx * 1.1, 4.4, zn + 0.32);
  const bm = new THREE.Mesh(new THREE.PlaneGeometry(2.56, 0.66), new THREE.MeshBasicMaterial({ map: board.tex, toneMapped: false }));
  bm.position.set(1.8, 3.75, zn + 0.395);
  scene.add(bm);
  fx.board = board;
  fx.halos.push([1.8, 3.75, zn + 0.6, RUBIS, 2.2, 0.06]);
  // Les appliques du mur du fond (éclairage de service) et la lumière qu'elles jettent sur le quai d'en face.
  for (let x = -13.6; x < x1 - 1; x += 5.2) {
    place(block(1.3, 0.12, 0.26, '#2A2830'), scene, x, 3.95, zn + 0.14);
    tube(scene, 1.15, 0.12, x, 3.88, zn + 0.16);
    fx.halos.push([x, 3.85, zn + 0.3, '#E8E6FF', 1.6]);
    fx.pools.push([x, zn + 1.3, 1.7, '#E0DCFF', 0.22, 1.4]);
  }
  // Le quai d'en face, condamné : sièges assis-debout, poubelle, un distributeur mort, un chat sur un siège, des cartons.
  for (const x of [-4.8, 5.4]) {
    for (let k = 0; k < 4; k++) place(block(0.42, 0.06, 0.34, k === 2 ? '#3A2A30' : '#7A2A44'), scene, x - 0.69 + k * 0.46, 0.62, zn + 0.32);
    place(block(1.9, 0.06, 0.06, STEEL), scene, x, 0.58, zn + 0.18);
    for (const sx of [-0.9, 0.9]) place(block(0.06, 0.6, 0.06, STEEL), scene, x + sx, 0.3, zn + 0.2);
  }
  fx.tail = cat(scene, 5.0, 0.65, zn + 0.32, 0.4, '#1E1B26');
  bin(scene, -2.6, zn + 0.35, { seed: 3 });
  vending(scene, 9.0, zn + 0.45, 0, SANG);
  cardboard(scene, 13.4, zn + 0.4, 0, 2);
  trashBags(scene, -10.6, zn + 0.45, 0, 3, 8);
}

// ---------- La rame ----------
// À quai depuis l'arrêt du service, portes ouvertes. Elle est coupée à hauteur de fenêtre côté quai, sans toit : on
// voit la planque dedans.
function rame(scene, fx) {
  const { x: cx, z: cz, len: L, w: Wc, h: Hc, doors } = CAR;
  const hl = L / 2, hw = Wc / 2, t = 0.08;
  const g = new THREE.Group();
  g.position.set(cx, 0, cz);
  scene.add(g);
  const ALU = '#8E8C99', ALU2 = '#6C6A78', INNER = '#B5AFC0';
  // Le châssis : jupe, bogies et roues posées sur les rails.
  place(block(L - 0.3, 0.8, Wc - 0.3, '#24222A'), g, 0, -0.46, 0);
  for (const s of [-1, 1]) {
    place(block(2.4, 0.3, Wc - 0.6, '#18161C'), g, s * (hl - 2.1), -0.7, 0);
    for (const w of [-0.75, 0.75]) for (const side of [-0.72, 0.72]) {
      const wh = cyl(0.36, 0.36, 0.1, '#2A2830', 14);
      wh.rotation.x = Math.PI / 2;
      place(wh, g, s * (hl - 2.1) + w, FLOOR + 0.6, side + (TRACK.axis - cz));
    }
  }
  // Le plancher, de plain-pied avec le quai, et le seuil rubis de chaque porte.
  place(block(L, 0.1, Wc, '#3A3542'), g, 0, -0.05, 0);
  for (const d of doors) place(block(1.3, 0.012, 0.18, RUBIS, { shadow: false }), g, d, 0.006, hw - 0.12);
  // Côté tunnel (nord) : bas de caisse, bandeau de fenêtres sur le noir du tunnel, haut de caisse.
  place(block(L, 0.95, t, INNER), g, 0, 0.475, -hw + t / 2);
  place(block(L, Hc - 2.05, t, INNER), g, 0, 2.05 + (Hc - 2.05) / 2, -hw + t / 2);
  for (let x = -hl + 0.05; x <= hl - 0.05; x += 1.55) place(block(0.12, 1.1, t, INNER), g, x, 1.5, -hw + t / 2);
  place(block(L, 1.1, 0.03, '#130F19', { opts: { roughness: 0.12, metalness: 0.3, emissive: '#2A1C3A', emissiveIntensity: 0.5 } }), g, 0, 1.5, -hw + 0.02);
  // Côté quai (sud) : le bas de caisse entre les portes, en aluminium, bande rubis et tags.
  const cuts = [-hl, ...doors.flatMap((d) => [d - 0.65, d + 0.65]), hl];
  for (let i = 0; i < cuts.length; i += 2) {
    const a = cuts[i], b = cuts[i + 1], m = (a + b) / 2;
    place(block(b - a, 0.9, t, ALU), g, m, 0.45, hw - t / 2);
    place(block(b - a, 0.08, 0.012, RUBIS, { shadow: false, ...neon(RUBIS, 0.6) }), g, m, 0.72, hw + 0.003);
  }
  sheet(g, graffitiTex(9).tex, 2.4, 1.0, -hl + 1.5, 0.45, hw + 0.004, { transparent: true });
  sheet(g, graffitiTex(11).tex, 2.0, 0.9, hl - 1.3, 0.45, hw + 0.004, { transparent: true });
  // Les bouts : à l'ouest, la cabine de conduite (pleine) ; à l'est, un muret.
  place(block(t, Hc, Wc, ALU2), g, -hl + t / 2, Hc / 2, 0);
  place(block(0.02, 1.9, 0.7, '#3A3644'), g, -hl + t + 0.01, 0.95, 0);
  place(block(t, 0.95, Wc, ALU2), g, hl - t / 2, 0.475, 0);
  // À l'intérieur : strapontins aux deux bouts, affiches au-dessus des fenêtres.
  for (const s of [-1, 1]) for (const k of [-0.45, 0.45]) place(block(0.42, 0.06, 0.4, '#7A2A44'), g, s * (hl - 0.45), 0.46, k);
  for (const [x, i] of [[-hl + 1.2, 2], [hl - 1.2, 6]]) sheet(g, posterTex(i).tex, 0.5, 0.7, x, 2.4, -hw + t + 0.005, { rough: 0.6 });
  // Les phares, vers le tunnel.
  for (const z of [-0.8, 0.8]) place(block(0.03, 0.12, 0.22, CREME, { shadow: false, ...neon(CREME, 1.2) }), g, -hl - 0.01, 0.6, z);
  // La planque (le lieu 0) : un néon ultraviolet le long des fenêtres et la girouette, qui annonce « QUAI 0 » quand on
  // y travaille, « HORS SERVICE » sinon ; son éclairage, sous le toit.
  const strip = glowMat(UV, 1.8);
  glowing(g, new THREE.BoxGeometry(L - 0.4, 0.035, 0.03), strip, 0, 2.08, -hw + t + 0.02);
  glowing(g, new THREE.BoxGeometry(L - 0.4, 0.035, 0.03), strip, 0, 0.12, -hw + t + 0.02);
  const signs = [
    signPlane(g, neonTex('QUAI 0', RUBIS, { w: 256, h: 64 }).tex, 0.9, 0.22, -hl + t + 0.01, 2.45, 0, Math.PI / 2),
  ];
  fx.places[0] = { light: [cx, 2.3, cz, '#C9B5FF', 10], signs, glows: [strip] };
}

// ---------- L'escalier ----------
// Il remonte vers la place du Secteur 9 : marches à nez lumineux, rampes, panneau « SORTIE », et en haut la lumière froide
// de la place. Un volume invisible le rend cliquable (le passage).
function stairs(scene, fx) {
  const { x0: sx0, x1: sx1, z0: sz0, z1: sz1, top } = STAIRS;
  const n = 17, run = (sx1 - sx0) / n, rise = top / n, wz = sz1 - sz0;
  for (let i = 0; i < n; i++) {
    const y = (i + 1) * rise;
    place(block(run + 0.01, y, wz, '#3A3640'), scene, sx0 + (i + 0.5) * run, y / 2, SZ);
    place(block(0.05, 0.012, wz - 0.1, UV, { shadow: false, ...neon(UV, 1.3) }), scene, sx0 + i * run + 0.03, y + 0.006, SZ);
  }
  const len = Math.hypot(sx1 - sx0, top), ang = Math.atan2(top, sx1 - sx0);
  for (const z of [sz0 - 0.06, sz1 + 0.06]) {
    const rail = place(block(len, 0.05, 0.05, STEEL), scene, (sx0 + sx1) / 2, top / 2 + 0.95, z);
    rail.rotation.z = ang;
    for (let k = 0; k <= 6; k++) {
      const x = sx0 + 0.15 + (k * (sx1 - sx0 - 0.3)) / 6;
      place(block(0.05, 0.95, 0.05, STEEL), scene, x, (top * (x - sx0)) / (sx1 - sx0) + 0.475, z);
    }
  }
  // En haut, l'ouverture vers la place : son cadre et la lumière du dehors.
  for (const z of [sz0 - 0.1, sz1 + 0.1]) place(block(0.2, 2.5, 0.2, '#2A2630'), scene, sx1 - 0.1, top + 1.25, z);
  place(block(0.2, 0.25, wz + 0.4, '#2A2630'), scene, sx1 - 0.1, top + 2.5, SZ);
  const light = new THREE.Mesh(new THREE.PlaneGeometry(wz, 2.4), new THREE.MeshBasicMaterial({ color: '#DCE2FF', toneMapped: false }));
  light.position.set(sx1 - 0.02, top + 1.2, SZ);
  light.rotation.y = -Math.PI / 2;
  scene.add(light);
  fx.halos.push([sx1 - 0.4, top + 1.2, SZ, '#E6EBFF', 3.4]);
  fx.pools.push([sx0 - 0.6, SZ, 1.5, '#DCE2FF', 0.2]);
  // Au pied, le panneau « SORTIE » suspendu, lisible des deux côtés.
  for (const sz of [sz0 + 0.3, sz1 - 0.3]) place(block(0.03, 0.9, 0.03, STEEL), scene, sx0 - 0.3, 3.05, sz);
  const exit = noticeTex(['↑ SORTIE', 'SECTEUR 9'], { bg: RUBIS, ink: '#FFF4F8' }).tex;
  place(block(0.06, 0.62, 1.9, '#1A1418'), scene, sx0 - 0.3, 2.45, SZ);
  for (const s of [-1, 1]) sheet(scene, exit, 1.8, 0.56, sx0 - 0.3 + s * 0.035, 2.45, SZ, { rotY: s * Math.PI / 2, emissive: 0.5 });
  // Le passage : tout l'escalier se clique.
  const hit = new THREE.Mesh(new THREE.BoxGeometry(sx1 - sx0 + 0.6, top + 1.6, wz + 0.4), new THREE.MeshBasicMaterial());
  hit.visible = false;
  hit.position.set((sx0 + sx1) / 2 - 0.3, (top + 1.6) / 2, SZ);
  scene.add(hit);
  fx.lights.push([sx1 - 1.2, top + 1.0, SZ, '#DCE2FF', 7]);
  return { hit };
}

// ---------- Ta cabine ----------
// La cabine du chef de station : mur plein au nord (le plan de la ligne, la porte), vitrée ailleurs, à hauteur
// d'allège côté caméra. Ton bureau est contre la vitre ouest, tourné vers les lieux : deux vieux écrans, une lampe, un
// téléphone. Le pupitre de commande longe le mur sud, ses voyants clignotent.
function bossBooth(scene, fx) {
  const { x: bx, z: bz, w, d } = BOOTH;
  const X0 = bx - w / 2, X1 = bx + w / 2, Z0 = bz - d / 2, Z1 = bz + d / 2, WALL = '#2E2A36', T = 0.1;
  const glass = mat('#2A2440', { transparent: true, opacity: 0.22, roughness: 0.1 });
  place(block(w, 0.012, d, '#3A3040', { shadow: false }), scene, bx, 0.006, bz);
  // Le mur nord, plein, et sa porte ; le plan de la ligne et l'enseigne de la cabine.
  const door = [X1 - 1.25, X1 - 0.45];
  for (const [a, b] of [[X0, door[0]], [door[1], X1]]) {
    place(block(b - a, 2.5, T, WALL), scene, (a + b) / 2, 1.25, Z0);
  }
  place(block(door[1] - door[0], 0.3, T, WALL), scene, (door[0] + door[1]) / 2, 2.35, Z0);
  sheet(scene, lineMapTex().tex, 1.5, 0.75, X0 + 1.1, 1.6, Z0 + 0.06, { rough: 0.5 });
  sheet(scene, noticeTex(['CHEF DE STATION'], { w: 512 }).tex, 1.8, 0.45, bx - 0.4, 2.85, Z0 - 0.06, { rotY: Math.PI });
  sheet(scene, noticeTex(['CHEF DE STATION'], { w: 512 }).tex, 1.8, 0.45, bx - 0.4, 2.85, Z0 + 0.06);
  place(block(w + 0.1, 0.3, 0.12, '#1A1620'), scene, bx, 2.85, Z0);
  // Les trois autres côtés : allège, montants, vitres, et un néon rubis au sommet.
  const sides = [[X0, Z0, X0, Z1], [X0, Z1, X1, Z1], [X1, Z0, X1, Z1]];
  for (const [ax, az, cx2, cz2] of sides) {
    const along = Math.abs(cx2 - ax) > 0.01, L = along ? cx2 - ax : cz2 - az, mx = (ax + cx2) / 2, mz = (az + cz2) / 2;
    place(block(along ? L : T, 1.0, along ? T : L, WALL), scene, mx, 0.5, mz);
    place(block(along ? L : T + 0.04, 0.04, along ? T + 0.04 : L, '#4A4252'), scene, mx, 1.02, mz);
    const p = place(new THREE.Mesh(new THREE.BoxGeometry(along ? L : 0.03, 1.45, along ? 0.03 : L), glass), scene, mx, 1.75, mz);
    p.renderOrder = 2;
    place(block(along ? L : T, 0.08, along ? T : L, '#1A1620'), scene, mx, 2.5, mz);
    place(block(along ? L : 0.02, 0.025, along ? 0.02 : L, RUBIS, { shadow: false, ...neon(RUBIS, 1.2) }), scene, mx, 2.46, mz + (along ? 0.06 : 0));
  }
  for (const [x, z] of [[X0, Z0], [X0, Z1], [X1, Z1], [X1, Z0]]) place(block(0.08, 2.5, 0.08, '#1A1620'), scene, x, 1.25, z);
  // Ton bureau, contre la vitre ouest : tu regardes vers les lieux (vers l'ouest).
  const g = new THREE.Group();
  g.position.set(X0 + 0.7, 0, bz - 0.15);
  g.rotation.y = Math.PI / 2;
  scene.add(g);
  const desk = newDesk(g, Math.PI / 2, '');
  place(block(1.6, 0.05, 0.75, '#4A3A34'), g, 0, 0.74, 0);
  for (const sx of [-0.74, 0.74]) place(block(0.06, 0.72, 0.7, '#2E2428'), g, sx, 0.36, 0);
  for (const sx of [-0.36, 0.36]) {
    place(block(0.5, 0.42, 0.42, '#2A2630'), g, sx, 0.98, -0.12);
    screen(g, desk, 0.42, 0.3, sx, 0.99, 0.095);
  }
  place(block(0.42, 0.02, 0.14, '#24202A'), g, 0, 0.775, 0.18);
  const lampHead = place(block(0.16, 0.08, 0.12, '#1A1620'), g, -0.66, 1.18, 0.05);
  place(block(0.02, 0.4, 0.02, STEEL), g, -0.66, 0.96, 0.05);
  place(block(0.12, 0.01, 0.08, '#FFE7D6', { shadow: false, ...neon('#FFE7D6', 2) }), lampHead, 0, -0.045, 0);
  place(block(0.18, 0.08, 0.12, SANG), g, 0.66, 0.8, 0.15);
  for (let i = 0; i < 3; i++) place(block(0.21, 0.004, 0.3, '#E8E2D6', { shadow: false }), g, 0.4 + i * 0.03, 0.77 + i * 0.004, 0.16).rotation.y = i * 0.2;
  const chair = new THREE.Group();
  place(block(0.5, 0.08, 0.5, '#3A2A34'), chair, 0, 0.46, 0);
  place(block(0.5, 0.62, 0.08, '#3A2A34'), chair, 0, 0.82, 0.24);
  place(cyl(0.03, 0.03, 0.4, '#4A4252', 8), chair, 0, 0.23, 0);
  place(block(0.5, 0.03, 0.06, '#4A4252'), chair, 0, 0.03, 0);
  place(block(0.06, 0.03, 0.5, '#4A4252'), chair, 0, 0.03, 0);
  place(chair, g, 0, 0, 0.8);
  g.updateMatrixWorld(true);
  desk.seat = g.localToWorld(new V3(0, 0, 0.72));
  desk.facing = Math.PI / 2 + Math.PI;
  // Le pupitre de commande le long du mur sud : ses voyants (un seul maillage instancié, qui clignote : animate).
  place(block(2.0, 0.85, 0.5, '#2E2834'), scene, bx + 0.45, 0.425, Z1 - 0.32);
  const slope = place(block(2.0, 0.04, 0.4, '#3E3646'), scene, bx + 0.45, 0.9, Z1 - 0.36);
  slope.rotation.x = 0.35;
  const leds = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.02, 0.04), new THREE.MeshBasicMaterial({ toneMapped: false }), 18);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 18; i++) leds.setMatrixAt(i, m4.makeTranslation(bx - 0.4 + (i % 9) * 0.2, 0.94 + Math.floor(i / 9) * 0.05, Z1 - 0.42 + Math.floor(i / 9) * 0.12));
  leds.userData.noMerge = true;
  scene.add(leds);
  fx.consoleLeds = leds;
  // Une bouilloire et une plante.
  place(cyl(0.08, 0.09, 0.18, '#C9C4D6', 10), scene, X1 - 0.35, 0.99, Z1 - 0.35);
  place(cyl(0.16, 0.13, 0.3, '#2A2638', 10), scene, X1 - 0.3, 0.15, Z0 + 0.35);
  const leaves = mat('#5B4A86', { flatShading: true, emissive: '#5B4A86', emissiveIntensity: 0.15 });
  for (const [dx, dy, r] of [[0, 0.5, 0.2], [0.08, 0.66, 0.14]]) place(new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), leaves), scene, X1 - 0.3 + dx, dy, Z0 + 0.35);
  fx.lights.push([bx, 2.3, bz, '#FFD9E4', 5]);
  fx.pools.push([bx, bz, 1.6, '#FFD9E4', 0.18]);
  return { desk, center: new V3(bx, 0, bz) };
}

// ---------- Le bar du quai ----------
// Un comptoir bas face au mur des bouteilles, un robot barman qui secoue un shaker, l'enseigne BAR au-dessus, une
// guirlande d'ampoules, un juke-box et deux tonneaux pour les habitués. Les tabourets et leurs tablettes viennent avec
// la tâche (lieux.js).
function bar(scene, fx) {
  const [cx, cz] = CELLS[1];
  const cZ = cz - 0.6, bZ = cz - 1.75;
  place(block(6.0, 0.7, 0.5, '#2A2030'), scene, cx, 0.35, cZ);
  place(block(6.1, 0.05, 0.62, '#4A3846'), scene, cx, 0.725, cZ);
  const strip = glowMat(RUBIS, 1.6);
  glowing(scene, new THREE.BoxGeometry(6.0, 0.03, 0.02), strip, cx, 0.66, cZ + 0.26);
  // Le mur des bouteilles : trois étagères, des bouteilles qui accrochent la lumière.
  place(block(6.0, 1.95, 0.36, '#1E1A24'), scene, cx, 0.975, bZ);
  const bottles = [RUBIS, UV, CREME, '#3B1F4E', ROSE_PALE, '#6B5A3E'];
  for (const [k, y] of [0.85, 1.3, 1.75].entries()) {
    place(block(5.8, 0.04, 0.28, '#3A3040'), scene, cx, y, bZ + 0.17);
    for (let i = 0; i < 16; i++) {
      const c = bottles[(i * 7 + k * 3) % bottles.length];
      const b = place(cyl(0.045, 0.045, 0.24 + (i % 3) * 0.04, c, 8), scene, cx - 2.7 + i * 0.36, y + 0.15, bZ + 0.2);
      b.material = mat(c, { roughness: 0.2, emissive: c, emissiveIntensity: 0.25 });
    }
  }
  const sign = signPlane(scene, neonTex('BAR', RUBIS, { w: 256, h: 96 }).tex, 1.5, 0.56, cx, 2.3, bZ + 0.2);
  const open = signPlane(scene, neonTex('OUVERT', UV, { w: 256, h: 64 }).tex, 0.9, 0.22, cx + 2.2, 2.2, bZ + 0.2);
  // Le robot barman, entre le comptoir et les bouteilles (son bras secoue le shaker : animate).
  const arm = new THREE.Group();
  arm.position.set(cx + 1.6, 0, cz - 1.18);
  arm.userData.noMerge = true;
  place(cyl(0.14, 0.18, 0.9, '#4A4456', 12), arm, 0, 0.45, 0);
  place(block(0.24, 0.2, 0.22, '#6B6680'), arm, 0, 1.0, 0);
  place(block(0.16, 0.04, 0.02, RUBIS, neon(RUBIS, 2.2)), arm, 0, 1.02, 0.115);
  const upper = place(new THREE.Group(), arm, 0.14, 0.95, 0);
  place(block(0.08, 0.36, 0.08, '#C9C4D8'), upper, 0, -0.16, 0.05);
  place(cyl(0.05, 0.04, 0.16, '#E8E2D6', 8), upper, 0, -0.38, 0.05);
  scene.add(arm);
  fx.shaker = upper;
  // La guirlande au-dessus du comptoir (un seul maillage instancié) et ses deux mâts.
  for (const sx of [-3.3, 3.3]) { place(block(0.07, 2.9, 0.07, '#2A2630'), scene, cx + sx, 1.45, cz + 0.2); }
  const a = [cx - 3.3, 2.85, cz + 0.2], b = [cx + 3.3, 2.85, cz + 0.2];
  cables(scene, [[a, b, 0.45]], '#1A1620');
  const bulbMat = new THREE.MeshStandardMaterial({ color: '#2A2028', emissive: '#FFE0EA', emissiveIntensity: 0.2 });
  bulbMat.userData.on = 2.2;
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 6, 4), bulbMat, 15);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 15; i++) { const k = (i + 1) / 16; bulbs.setMatrixAt(i, m4.makeTranslation(a[0] + (b[0] - a[0]) * k, 2.85 - Math.sin(Math.PI * k) * 0.45 - 0.05, cz + 0.2)); }
  bulbs.userData.noMerge = true;
  scene.add(bulbs);
  // Le juke-box, au bout du comptoir, et deux tonneaux au fond du quai.
  const jb = new THREE.Group();
  jb.position.set(cx - 3.55, 0, cZ + 0.15);
  scene.add(jb);
  place(block(0.7, 1.3, 0.5, '#3A2034'), jb, 0, 0.65, 0);
  const jbGlow = glowMat(UV, 1.6);
  glowing(jb, new THREE.BoxGeometry(0.6, 0.3, 0.02), jbGlow, 0, 1.05, 0.26);
  glowing(jb, new THREE.BoxGeometry(0.04, 1.1, 0.02), jbGlow, -0.3, 0.65, 0.26);
  glowing(jb, new THREE.BoxGeometry(0.04, 1.1, 0.02), jbGlow, 0.3, 0.65, 0.26);
  for (const tx of [cx - 1.9, cx + 1.4]) {
    place(cyl(0.34, 0.3, 0.95, '#4A3428', 12), scene, tx, 0.475, 4.15);
    for (const y of [0.2, 0.75]) place(cyl(0.355, 0.355, 0.04, '#2A2024', 12), scene, tx, y, 4.15);
    place(block(0.4, 0.42, 0.34, '#3E3654'), scene, tx + 0.65, 0.21, 4.15);
    place(cyl(0.05, 0.04, 0.12, RUBIS, 8), scene, tx + 0.1, 1.01, 4.1);
  }
  fx.places[1] = { light: [cx, 2.4, cz - 0.6, '#FF8FB1', 10], signs: [sign, open], glows: [strip, bulbMat, jbGlow] };
}

// ---------- La salle des machines ----------
// Au pied du mur ouest : le grand ventilateur dans sa virole (pales qui tournent, lueur ultraviolette derrière), les
// armoires électriques et leurs voyants, deux conduites qui courent le long du mur (une vanne fuit), le transformateur.
// Les établis viennent avec la tâche.
function machines(scene, fx) {
  const [, cz] = CELLS[2];
  const wx = x0, fy = 2.2, R = 1.3;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(R, 0.16, 8, 36), mat('#4A4452', { roughness: 0.5, metalness: 0.4 }));
  ring.rotation.y = Math.PI / 2;
  ring.castShadow = true;
  place(ring, scene, wx + 0.18, fy, cz);
  const back = glowMat(UV, 1.4);
  const disc = glowing(scene, new THREE.CircleGeometry(R - 0.05, 36), back, wx + 0.03, fy, cz);
  disc.rotation.y = Math.PI / 2;
  const blades = new THREE.Group();
  blades.position.set(wx + 0.22, fy, cz);
  blades.userData.noMerge = true;
  for (let k = 0; k < 5; k++) {
    const arm = new THREE.Group();
    arm.rotation.x = (k / 5) * Math.PI * 2;
    place(block(0.03, R * 0.86, 0.36, '#24202A'), arm, 0, R * 0.47, 0).rotation.y = 0.35;
    blades.add(arm);
  }
  place(cyl(0.2, 0.2, 0.14, '#2A2630', 14), blades, 0.02, 0, 0).rotation.z = Math.PI / 2;
  scene.add(blades);
  fx.blades = blades;
  sheet(scene, grilleTex().tex, R * 2, R * 2, wx + 0.33, fy, cz, { rotY: Math.PI / 2, transparent: true, rough: 0.5 });
  const sign = signPlane(scene, neonTex('MACHINES', UV, { w: 512, h: 96 }).tex, 1.7, 0.32, wx + 0.04, 2.55, cz + 2.45, Math.PI / 2);
  // Les armoires électriques, de part et d'autre du ventilateur, et leurs voyants (animate).
  const leds = new THREE.InstancedMesh(new THREE.BoxGeometry(0.01, 0.035, 0.05), new THREE.MeshBasicMaterial({ toneMapped: false }), 16);
  const m4 = new THREE.Matrix4();
  let n = 0;
  for (const z of [cz - 2.45, cz + 2.45]) {
    place(block(0.6, 2.1, 1.3, '#3A3644'), scene, wx + 0.32, 1.05, z);
    for (const dz of [-0.33, 0.33]) place(block(0.012, 1.9, 0.6, '#45404F'), scene, wx + 0.625, 1.0, z + dz);
    sheet(scene, noticeTex(['DANGER', 'HAUTE TENSION'], { bg: CREME, ink: SANG, w: 256, h: 160 }).tex, 0.42, 0.26, wx + 0.635, 1.5, z - 0.3, { rotY: Math.PI / 2 });
    for (let i = 0; i < 8; i++) leds.setMatrixAt(n++, m4.makeTranslation(wx + 0.635, 1.9 - Math.floor(i / 4) * 0.08, z + 0.1 + (i % 4) * 0.1));
  }
  leds.userData.noMerge = true;
  scene.add(leds);
  fx.machineLeds = leds;
  // Les conduites le long du mur, leurs colliers, une vanne qui fuit.
  for (const [y, r, c] of [[3.95, 0.12, '#5A4E5E'], [4.28, 0.09, '#6B3448']]) {
    const p = cyl(r, r, zs - zn - 0.2, c, 12);
    p.rotation.x = Math.PI / 2;
    place(p, scene, wx + 0.3, y, (zn + zs) / 2);
    for (let z = zn + 0.8; z < zs; z += 2.2) place(block(0.1, 0.06, 0.06, STEEL), scene, wx + 0.18, y, z);
  }
  const drop = cyl(0.09, 0.09, 3.9, '#5A4E5E', 10);
  place(drop, scene, wx + 0.3, 1.95, cz + 3.4);
  place(cyl(0.16, 0.16, 0.06, SANG, 12), scene, wx + 0.42, 1.5, cz + 3.4).rotation.z = Math.PI / 2;
  fx.steam.push(new V3(wx + 0.5, 1.5, cz + 3.4));
  // Le transformateur et ses ailettes, au nord du mur ouest, près de la voie ; des caisses à côté.
  const tz = edge + 0.95;
  place(block(1.0, 1.5, 1.3, '#3E3A46'), scene, wx + 0.55, 0.75, tz);
  for (let i = 0; i < 6; i++) place(block(0.14, 1.2, 0.035, '#2E2A36'), scene, wx + 1.11, 0.75, tz - 0.5 + i * 0.2);
  sheet(scene, noticeTex(['DANGER'], { bg: CREME, ink: SANG, w: 256, h: 96 }).tex, 0.34, 0.13, wx + 1.19, 1.25, tz, { rotY: Math.PI / 2 });
  crates(scene, wx + 2.0, tz - 0.1, 3, '#4A3A5A');
  fx.places[2] = { light: [wx + 2.4, 2.8, cz, '#B9A0FF', 10], signs: [sign], glows: [back] };
}

// ---------- Le guichet ----------
// L'ancienne cabine des billets, au milieu du quai : allège, montants, vitres, bandeau « GUICHET » ; trois guichets
// de chaque côté (un écran viendra dans chaque vitre avec la tâche), leurs tablettes. Dedans, deux baies de serveurs
// et leurs diodes : la ferme de serveurs.
function guichet(scene, fx) {
  const [cx, cz] = CELLS[3];
  const hw = 2.3, hd = 0.7, WALL = '#3A2E3E', T = 0.1;
  const glass = mat('#2A2440', { transparent: true, opacity: 0.2, roughness: 0.1 });
  place(block(2 * hw, 0.012, 2 * hd, '#2A2430', { shadow: false }), scene, cx, 0.006, cz);
  for (const s of [-1, 1]) {
    place(block(2 * hw, 1.0, T, WALL), scene, cx, 0.5, cz + s * (hd - T / 2));
    place(block(T, 1.0, 2 * hd, WALL), scene, cx + s * (hw - T / 2), 0.5, cz);
    // Les tablettes des guichets et les montants entre les vitres.
    for (const gx of [-1.5, 0, 1.5]) place(block(1.15, 0.04, 0.26, '#5A4A5C'), scene, cx + gx, 1.0, cz + s * (hd + 0.12));
    for (const px of [-hw, -0.75, 0.75, hw]) place(block(0.08, 1.45, 0.08, '#1E1A24'), scene, cx + px, 1.72, cz + s * (hd - T / 2));
    for (const pz of [-hd, hd]) place(block(0.08, 1.45, 0.08, '#1E1A24'), scene, cx + s * (hw - T / 2), 1.72, cz + pz);
    const pl = place(new THREE.Mesh(new THREE.BoxGeometry(2 * hw, 1.42, 0.02), glass), scene, cx, 1.72, cz + s * (hd - T / 2));
    pl.renderOrder = 2;
    const ps = place(new THREE.Mesh(new THREE.BoxGeometry(0.02, 1.42, 2 * hd), glass), scene, cx + s * (hw - T / 2), 1.72, cz);
    ps.renderOrder = 2;
  }
  // Le bandeau, ses enseignes (rubis côté quai, lisibles des deux côtés) et un néon dessous.
  place(block(2 * hw + 0.1, 0.36, 2 * hd + 0.1, '#1E1A24'), scene, cx, 2.62, cz);
  const tex = neonTex('GUICHET', ROSE_PALE, { w: 512, h: 96 }).tex;
  const signs = [-1, 1].map((s) => signPlane(scene, tex, 2.2, 0.36, cx, 2.62, cz + s * (hd + 0.06), s > 0 ? 0 : Math.PI));
  const line = glowMat(RUBIS, 1.5);
  for (const s of [-1, 1]) glowing(scene, new THREE.BoxGeometry(2 * hw, 0.025, 0.02), line, cx, 2.42, cz + s * (hd + 0.05));
  // Les baies de serveurs, entre les guichets, et leurs diodes (animate) ; des câbles au sol.
  const leds = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.025, 0.01), new THREE.MeshBasicMaterial({ toneMapped: false }), 48);
  const m4 = new THREE.Matrix4();
  let n = 0;
  for (const rx of [-0.75, 0.75]) {
    place(block(0.56, 1.95, 0.9, '#15131A'), scene, cx + rx, 0.975, cz);
    for (const s of [-1, 1]) for (let i = 0; i < 12; i++) leds.setMatrixAt(n++, m4.makeTranslation(cx + rx - 0.18 + (i % 3) * 0.18, 0.5 + Math.floor(i / 3) * 0.36, cz + s * 0.456));
  }
  leds.userData.noMerge = true;
  scene.add(leds);
  fx.serverLeds = leds;
  for (const [a, b] of [[-0.75, 0.75], [-2.0, -0.75], [0.75, 2.0]]) place(block(b - a, 0.04, 0.05, '#0E0C12', { shadow: false }), scene, cx + (a + b) / 2, 0.03, cz + 0.2);
  fx.places[3] = { light: [cx, 2.2, cz, '#FFC2D6', 8], signs, glows: [line] };
}

// Les lieux qui ont une tâche : leur lampe, leurs enseignes et leurs néons s'allument (count : tâches installées).
const PLACE_FX = [];
let mode = NIGHT;
function applyPlace(p) {
  const lit = p.count > 0;
  p.lamp.intensity = p.power * mode.lights * (lit ? 1 : 0.3);
  for (const m of p.signs) m.opacity = lit ? 1 : 0.14;
  for (const m of p.glows) m.emissiveIntensity = (m.userData.on ?? 1.6) * (lit ? 1 : 0.12);
}
export function setPlaceLit(cell, on) {
  const p = PLACE_FX[cell];
  if (!p) return;
  p.count = Math.max(0, p.count + (on ? 1 : -1));
  applyPlace(p);
}

export function build(scene, renderer) {
  if (renderer) {
    // Les ombres ne sont recalculées qu'une image sur deux.
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
  }
  tubeMats.length = 0;
  PLACE_FX.length = 0;
  const fx = { halos: [], pools: [], lights: [], places: [], steam: [] };

  const hemi = new THREE.HemisphereLight(...NIGHT.hemi);
  scene.add(hemi);
  const ceil = new THREE.DirectionalLight(...NIGHT.ceil);
  ceil.position.set(3, 18, 5);
  ceil.target.position.set(0, 0, -2);
  ceil.castShadow = true;
  ceil.shadow.mapSize.set(2048, 2048);
  Object.assign(ceil.shadow.camera, { left: -19, right: 19, top: 12, bottom: -12, near: 1, far: 50 });
  ceil.shadow.bias = -0.0004;
  ceil.shadow.normalBias = 0.02;
  scene.add(ceil, ceil.target);

  hall(scene, fx);
  rame(scene, fx);
  const st = stairs(scene, fx);
  const boss = bossBooth(scene, fx);
  bar(scene, fx);
  machines(scene, fx);
  guichet(scene, fx);

  // Les lampes : celles des lieux (allumées avec leur tâche), puis la cabine et l'escalier. Leur nombre ne change
  // jamais (en changer ferait recompiler tous les matériaux).
  const pointLight = ([x, y, z, color, power]) => {
    const l = new THREE.PointLight(color, power, 11, 1.5);
    l.position.set(x, y, z);
    l.userData.power = power;
    scene.add(l);
    return l;
  };
  fx.places.forEach((p, cell) => {
    PLACE_FX[cell] = { lamp: pointLight(p.light), power: p.light[4], signs: p.signs, glows: p.glows, count: 0 };
    applyPlace(PLACE_FX[cell]);
  });
  const lamps = fx.lights.map(pointLight);

  // Les lueurs : halos, flaques de lumière (dont celles de l'éclairage de service sur le quai), vapeur de la vanne.
  for (let x = x0 + 2.5; x < x1 - 4; x += 4.6) fx.pools.push([x, -2.6, 2.4, '#DCD6FF', 0.13, 1.3]);
  for (const [cx, cz] of CELLS.slice(1)) fx.pools.push([cx, cz + 0.4, 2.6, '#E6DEFF', 0.1, 1.4]);
  scene.add(halos(fx.halos), pools(fx.pools));
  const steam = puffs(10, '#D8D0F0', false);
  scene.add(steam.points);

  const bg = new THREE.Color(NIGHT.bg);
  scene.background = bg;
  function setNight(on) {
    mode = on ? NIGHT : DAY;
    hemi.color.set(mode.hemi[0]);
    hemi.groundColor.set(mode.hemi[1]);
    hemi.intensity = mode.hemi[2];
    ceil.color.set(mode.ceil[0]);
    ceil.intensity = mode.ceil[1];
    for (const m of tubeMats) m.emissiveIntensity = mode.tubes * m.userData.k;
    for (const l of lamps) l.intensity = l.userData.power * mode.lights;
    for (const p of PLACE_FX) applyPlace(p);
    if (renderer) renderer.shadowMap.needsUpdate = true;
    bg.set(mode.bg);
  }

  const ON = [new THREE.Color(RUBIS), new THREE.Color(UV), new THREE.Color(CREME)], OFF = new THREE.Color('#1A1424');
  const blink = (leds, n, t, speed, palette = ON) => {
    for (let i = 0; i < n; i++) leds.setColorAt(i, Math.sin(t * (speed + (i % 5) * 0.7) + i * 1.9) > 0.15 ? palette[i % palette.length] : OFF);
    leds.instanceColor.needsUpdate = true;
  };
  let frame = 0, ledsAt = 0, boardAt = 0, boardOn = true;
  function animate(t) {
    if (renderer) {
      tick(t, renderer, mode.glow);
      if (++frame % 2 === 0) renderer.shadowMap.needsUpdate = true;
    }
    fx.blades.rotation.x = t * (PLACE_FX[2].count > 0 ? 3.4 : 0.6);
    fx.tail.rotation.y = Math.sin(t * 1.6) * 0.6;
    fx.shaker.rotation.z = PLACE_FX[1].count > 0 ? Math.sin(t * 14) * 0.5 : 0;
    fx.signal.emissiveIntensity = Math.sin(t * 2.2) > 0 ? 2.6 : 0.3;
    // Une applique du mur du fond grésille, la nuit.
    if (tubeMats.length && mode === NIGHT) tubeMats[tubeMats.length - 3].emissiveIntensity = (t % 6.3) > 5.8 && Math.sin(t * 60) > 0 ? 0.05 : mode.tubes;
    if (t >= ledsAt) {
      ledsAt = t + 0.12;
      blink(fx.serverLeds, 48, t, PLACE_FX[3].count > 0 ? 6 : 1.2);
      blink(fx.machineLeds, 16, t, 2.5);
      blink(fx.consoleLeds, 18, t, 1.8, [ON[0], ON[2]]);
    }
    if (t >= boardAt) { boardAt = t + 0.7; boardOn = !boardOn; fx.board.paint(boardOn); }
    for (let i = 0; i < 10; i++) {
      const e = fx.steam[0], life = (t * 0.4 + i * 0.1) % 1;
      if (e) steam.set(i, e.x + life * 0.5, e.y + Math.sin(i) * 0.05 + life * 0.6, e.z + Math.cos(i * 1.7) * 0.12 * life, 0.25 + life * 0.9, 0.2 * Math.sin(life * Math.PI));
    }
    steam.commit();
  }

  // Le passage : l'escalier remonte au Secteur 9 (son étiquette, ou un clic dessus).
  const passage = { to: null, hits: [st.hit], label: '↑ Remonter', at: [(STAIRS.x0 + STAIRS.x1) / 2 + 0.6, STAIRS.top + 1.9, SZ] };
  const top = new V3(STAIRS.x1 - 0.25, STAIRS.top * (1 - 0.25 / (STAIRS.x1 - STAIRS.x0)), SZ);
  return { boss, entrance: { door: top, out: new V3(STAIRS.x0, 0, SZ) }, setNight, animate, passage };
}
