// Les services des Alizés vus de dehors, et ce qui les entoure : le poste de secours sur pilotis (le support : ses
// bouées, son fanion, sa rampe), le phare sur la pointe est et la maison de son gardien (la relecture), l'office du
// tourisme, une case créole rose à véranda et lambrequins (les archives : son présentoir de cartes postales). Aussi :
// ton transat au bout du ponton, l'embarcadère et sa navette, la barque des pêcheurs.
// On entre dans les trois (userData.svc) : leurs salles sont construites à part (decor.js).
import * as THREE from 'three';
import { place, mergeStatic, canvasTexture } from '../../kit.js';
import { C, lambrequinTex, stripesTex } from './peintures.js';
import { block, flat, solid, post, textured, plankBox, planksMat, gableRoof, hipRoof, sign, signOf, ponton } from './mobilier.js';
import { BOSS, NAVETTE } from './plan.js';
import { paintCard } from './salles.js';

function frame(parent, S) {
  const g = new THREE.Group();
  g.position.set(S.x, 0, S.z);
  g.rotation.y = S.rot || 0;
  parent.add(g);
  return g;
}
// Une bouée de sauvetage, accrochée à la rambarde : l'anneau rose, quatre bandes blanches.
function buoy(g, x, y, z, rotY = 0) {
  const b = new THREE.Group();
  b.position.set(x, y, z);
  b.rotation.y = rotY;
  g.add(b);
  place(solid(new THREE.TorusGeometry(0.3, 0.09, 6, 14), C.hibiscus), b, 0, 0, 0);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    place(block(0.2, 0.2, 0.2, '#F6F1E7'), b, Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0).rotation.z = a;
  }
}

// ---------- Le poste de secours ----------
function secours(g) {
  const y0 = 2.0;
  for (const [x, z] of [[-1.8, 1.9], [1.8, 1.9], [1.8, -1.5], [-1.8, -1.5]]) post(g, x, 0, y0, z, 0.11, '#9A9083');
  // Les croix de Saint-André entre les pilotis.
  for (const s of [-1, 1]) {
    const b = place(block(0.06, 2.4, 0.06, '#9A9083'), g, s * 1.8, y0 / 2, 0.2);
    b.rotation.x = s * 0.95;
  }
  place(textured(new THREE.BoxGeometry(4.4, 0.18, 4.2), planksMat('#B5AC9C', true)), g, 0, y0 + 0.09, 0.2);
  place(plankBox(3.4, 2.0, 2.4, C.chaux, true), g, 0, y0 + 1.18, -0.4);
  place(block(3.42, 0.32, 2.42, C.glass), g, 0, y0 + 1.5, -0.4);
  place(block(2.2, 0.55, 0.04, '#3E4A54'), g, -0.2, y0 + 1.0, 0.82);
  hipRoof(g, 4.3, 3.3, 0.9, y0 + 2.18, { color: C.slate });
  // La rambarde, la rampe qui descend sur le sable (vers l'ouest et le sentier : la plage, devant, reste libre), le
  // mât et son fanion, les bouées, l'enseigne.
  for (const x of [-2.1, -1.0, 1.0, 2.1]) post(g, x, y0 + 0.18, y0 + 1.1, 2.25, 0.035, C.chaux, 5);
  place(block(4.3, 0.06, 0.06, C.chaux), g, 0, y0 + 1.1, 2.25);
  const ramp = place(textured(new THREE.BoxGeometry(3.6, 0.1, 1.1), planksMat('#B5AC9C', true)), g, -3.7, y0 / 2, 1.2);
  ramp.rotation.z = 0.58;
  post(g, 2.3, 0, 6.6, 1.6, 0.05, '#CFC8BB', 6);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6), new THREE.MeshStandardMaterial({ color: C.lav, side: THREE.DoubleSide }));
  flag.position.set(2.9, 6.25, 1.6);
  flag.userData.noMerge = true;
  g.add(flag);
  buoy(g, 1.4, y0 + 0.75, 2.3);
  buoy(g, -2.15, y0 + 0.75, -0.6, Math.PI / 2);
  sign(g, signOf('POSTE DE SECOURS', { accent: C.slateD }), 2.4, 0.5, 0.2, y0 + 0.7, 2.3);
  return { flag };
}

// ---------- Le phare et la maison du gardien ----------
function maison(g, S) {
  place(block(S.w + 0.2, 0.25, S.d + 0.2, '#CFC3B2'), g, 0, 0.125, 0);
  place(plankBox(S.w, 2.6, S.d, C.chaux), g, 0, 0.25 + 1.3, 0);
  place(block(1.0, 1.9, 0.04, '#4A3A2E'), g, -0.6, 0.25 + 0.95, S.d / 2 + 0.03);
  place(block(0.8, 0.8, 0.04, '#5B6A72'), g, 1.1, 1.6, S.d / 2 + 0.03);
  for (const s of [-1, 1]) place(block(0.4, 0.8, 0.04, C.slateD), g, 1.1 + s * 0.62, 1.6, S.d / 2 + 0.04);
  gableRoof(g, S.w + 0.6, S.d + 0.6, 1.1, 2.85, flat(C.slate));
  place(block(0.5, 0.9, 0.5, '#CFC3B2'), g, S.w / 2 - 0.6, 3.6, -0.4);
  sign(g, signOf('LE PHARE', { sub: 'GARDIEN', accent: C.slateD }), 1.2, 0.42, -0.6, 2.45, S.d / 2 + 0.06);
  // La petite clôture blanche devant.
  for (let i = 0; i <= 6; i++) post(g, -S.w / 2 + i * (S.w / 6), 0, 0.75, S.d / 2 + 1.2, 0.03, C.chaux, 4);
  place(block(S.w, 0.06, 0.05, C.chaux), g, 0, 0.6, S.d / 2 + 1.2);
}
function tour(scene, parent, T) {
  const t = new THREE.Group();
  t.position.set(T.x, T.y0, T.z);
  parent.add(t);
  place(solid(new THREE.CylinderGeometry(0.95, 1.35, T.H, 20), C.chaux), t, 0, T.H / 2, 0);
  for (const [y, r] of [[T.H * 0.24, 1.25], [T.H * 0.58, 1.13]]) place(solid(new THREE.CylinderGeometry(r - 0.02, r + 0.03, T.H * 0.12, 20), C.slateD), t, 0, y, 0);
  place(block(0.6, 1.2, 0.1, '#4A3A2E'), t, 0.35, 0.6, 1.25).rotation.y = 0.3;
  for (const y of [T.H * 0.42, T.H * 0.75]) place(block(0.3, 0.45, 0.08, '#3E4A54'), t, 0.25, y, 1.12 - y * 0.03).rotation.y = 0.25;
  // La galerie, sa rambarde, la lanterne, le chapeau.
  place(solid(new THREE.CylinderGeometry(1.35, 1.2, 0.18, 20), '#3C4A52'), t, 0, T.H + 0.09, 0);
  place(solid(new THREE.TorusGeometry(1.25, 0.03, 4, 24), '#3C4A52'), t, 0, T.H + 0.7, 0).rotation.x = Math.PI / 2;
  for (let i = 0; i < 12; i++) post(t, Math.cos((i / 12) * Math.PI * 2) * 1.25, T.H + 0.18, T.H + 0.7, Math.sin((i / 12) * Math.PI * 2) * 1.25, 0.02, '#3C4A52', 4);
  const lamp = new THREE.MeshStandardMaterial({ color: '#2D3A40', emissive: C.light, emissiveIntensity: 0.3 });
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.1, 14), lamp);
  lantern.position.set(0, T.H + 0.75, 0);
  lantern.userData.noMerge = true;
  t.add(lantern);
  place(solid(new THREE.ConeGeometry(0.9, 0.9, 14), '#3C4A52'), t, 0, T.H + 1.75, 0);
  place(solid(new THREE.SphereGeometry(0.12, 8, 6), '#3C4A52'), t, 0, T.H + 2.25, 0);
  // Le faisceau : un long cône pâle, additif, qui tourne autour de la lanterne (la nuit).
  const beamGeo = new THREE.ConeGeometry(2.6, 26, 20, 1, true);
  beamGeo.translate(0, -13, 0);
  beamGeo.rotateZ(Math.PI / 2);
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: C.light, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
  beam.position.set(T.x, T.y0 + T.H + 0.75, T.z);
  beam.raycast = () => {};
  scene.add(beam);
  return { group: t, lamp, beam, top: new THREE.Vector3(T.x, T.y0 + T.H + 0.75, T.z) };
}

// ---------- L'office du tourisme ----------
let lambrequin = null;
function tourisme(g, S) {
  const d = S.d - 2.0, zc = -1.0;
  place(block(S.w + 0.4, 0.35, S.d, '#CFC3B2'), g, 0, 0.175, 0);
  place(plankBox(S.w - 0.4, 2.85, d, C.rose), g, 0, 0.35 + 1.425, zc);
  for (const x of [-1.9, 1.9]) {
    place(block(0.9, 1.3, 0.04, '#5B6A72'), g, x, 1.5, zc + d / 2 + 0.02);
    for (const s of [-1, 1]) place(block(0.42, 1.3, 0.04, C.glass), g, x + s * 0.72, 1.5, zc + d / 2 + 0.03);
  }
  place(block(1.1, 2.2, 0.04, '#4A3A2E'), g, 0, 1.45, zc + d / 2 + 0.02);
  hipRoof(g, S.w + 0.4, d + 0.8, 1.5, 3.2, { color: C.slate });
  // La véranda : ses poteaux, sa rambarde, son toit, le lambrequin découpé sous l'avant-toit.
  const vz = S.d / 2 - 0.2;
  for (const x of [-S.w / 2 + 0.3, -S.w / 6, S.w / 6, S.w / 2 - 0.3]) post(g, x, 0.35, 2.6, vz, 0.07, '#EFE9DD', 6);
  for (const [a, b] of [[-S.w / 2 + 0.3, -0.7], [0.7, S.w / 2 - 0.3]]) place(block(b - a, 0.06, 0.06, '#EFE9DD'), g, (a + b) / 2, 1.2, vz);
  place(block(S.w + 0.3, 0.14, 2.0, '#E5DCCB'), g, 0, 2.62, vz - 0.8);
  lambrequin ??= new THREE.MeshStandardMaterial({ map: lambrequinTex().tex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.8 });
  const lb = new THREE.Mesh(new THREE.PlaneGeometry(S.w + 0.3, 0.38), lambrequin);
  lb.position.set(0, 2.38, vz + 0.2);
  lb.userData.noMerge = true;
  g.add(lb);
  sign(g, signOf('OFFICE DU TOURISME', { sub: 'LES ALIZÉS', accent: C.boug }), 2.6, 0.55, 0, 3.0, vz + 0.22);
  // Le présentoir de cartes postales, à droite de l'entrée : une carte par tâche livrée (la plus récente en haut à
  // gauche) ; un clic sur une carte ouvre son archive (userData.plaque).
  const PX = S.w / 2 + 1.25, PZ = S.d / 2 + 0.5, COLS = 4, ROWS = 3, CW = 0.4, CH = 0.29;
  for (const sx of [-1, 1]) post(g, PX + sx * (COLS * CW) / 2, 0, 1.75, PZ - 0.05, 0.035, '#7E7468', 5);
  place(block(COLS * CW + 0.1, ROWS * (CH + 0.05) + 0.1, 0.04, '#C9A97A'), g, PX, 1.0, PZ - 0.06);
  sign(g, signOf('CARTES POSTALES', { accent: C.boug, w: 384, h: 96 }), 1.2, 0.26, PX, 1.78, PZ - 0.03);
  const plaques = [];
  for (let k = 0; k < COLS * ROWS; k++) {
    const t = canvasTexture(192, 128, (ctx, w, h) => paintCard(ctx, w, h, null));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(CW - 0.05, CH), new THREE.MeshStandardMaterial({ map: t.tex, emissive: '#FFFFFF', emissiveMap: t.tex, emissiveIntensity: 0.12, roughness: 0.9 }));
    m.position.set(PX - (COLS * CW) / 2 + CW / 2 + (k % COLS) * CW, 1.0 + (ROWS - 1) * (CH + 0.05) / 2 - Math.floor(k / COLS) * (CH + 0.05), PZ - 0.03);
    m.userData.noMerge = true;
    m.userData.plaque = null;
    m.userData.tex = t;
    g.add(m);
    plaques.push(m);
  }
  return { plaques };
}

// Les trois services : leurs groupes (cliquables : userData.svc), chacun fusionné à part ; le phare et son faisceau.
export function buildServices(scene, parent, SERVICES) {
  const groups = {};
  let flag = null, plaques = [];
  for (const [key, S] of Object.entries(SERVICES)) {
    const g = frame(parent, S);
    g.userData.svc = key;
    if (key === 'commissariat') ({ flag } = secours(g, S));
    else if (key === 'controle') maison(g, S);
    else ({ plaques } = tourisme(g, S));
    groups[key] = g;
  }
  const phare = tour(scene, parent, SERVICES.controle.tower);
  phare.group.userData.svc = 'controle';
  for (const g of [...Object.values(groups), phare.group]) { mergeStatic(g); g.userData.noMerge = true; }
  // Les cartes du présentoir : les archives livrées, les plus récentes d'abord (les plus anciennes ne tiennent pas).
  const setPlaques = (list) => plaques.forEach((m, i) => {
    const e = list[i] || null, id = e?.id || null;
    if (m.userData.plaque === id) return;
    m.userData.plaque = id;
    m.userData.tex.redraw((ctx, w, h) => paintCard(ctx, w, h, e));
  });
  return { groups, phare, flag, plaques, setPlaques };
}

// ---------- Le faisceau du phare, pendant une relecture ----------
// Le pendant du drone de Mégapole, sous la même forme pour main.js (root, flyTo, scan, update, dispose) : un pinceau de
// lumière part de la lanterne (root, posée sur pad), se tourne vers le lieu de la tâche relue (flyTo), le balaie
// (scan), puis revient vers la lanterne et s'éteint (flyTo(pad)). Une tache de lumière glisse sur le toit visé.
export function createBeam(parent) {
  const root = new THREE.Object3D();
  parent.add(root);
  const mat = new THREE.MeshBasicMaterial({ color: C.light, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false });
  const geo = new THREE.ConeGeometry(1, 1, 20, 1, true);
  geo.translate(0, -0.5, 0);
  const cone = new THREE.Mesh(geo, mat);
  cone.raycast = () => {};
  parent.add(cone);
  const spotMat = mat.clone();
  const spot = new THREE.Mesh(new THREE.CircleGeometry(1, 28), spotMat);
  spot.rotation.x = -Math.PI / 2;
  spot.raycast = () => {};
  parent.add(spot);
  const DOWN = new THREE.Vector3(0, -1, 0), aim = new THREE.Vector3(), dir = new THREE.Vector3();
  let goal = null, cur = null, back = false, k = 0;
  const beam = {
    root, speed: 5, onArrive: null, scanning: false, scanH: 2,
    flyTo(pos, then = null) {
      goal = pos.clone();
      back = pos.distanceTo(root.position) < 0.5;
      beam.onArrive = then;
    },
    scan(on, h = 2) { beam.scanning = on; beam.scanH = h; },
    update(t, dt) {
      cur ??= root.position.clone().add(new THREE.Vector3(0, -2, 1));
      const target = back ? root.position.clone().add(new THREE.Vector3(0, -1.5, 0)) : goal;
      if (target) cur.lerp(target, 1 - Math.exp(-dt * 1.8));
      k += ((back || !goal ? 0 : 1) - k) * Math.min(1, dt * 1.8);
      if (beam.onArrive && target && cur.distanceTo(target) < 0.35 && (!back || k < 0.05)) { const f = beam.onArrive; beam.onArrive = null; f(); }
      aim.copy(cur);
      if (beam.scanning) { aim.x += Math.sin(t * 1.7) * 1.4; aim.z += Math.cos(t * 1.3) * 0.9; }
      aim.y -= beam.scanH;
      dir.subVectors(aim, root.position);
      const len = Math.max(0.1, dir.length());
      cone.position.copy(root.position);
      cone.quaternion.setFromUnitVectors(DOWN, dir.normalize());
      cone.scale.set(len * 0.05, len, len * 0.05);
      mat.opacity = k * (0.14 + 0.04 * Math.sin(t * 6));
      spot.position.set(aim.x, aim.y + 0.05, aim.z);
      spot.scale.setScalar(1.1 + 0.15 * Math.sin(t * 3));
      spotMat.opacity = k * (beam.scanning ? 0.35 : 0.15);
    },
    dispose() {
      for (const m of [cone, spot, root]) m.removeFromParent();
      geo.dispose(); spot.geometry.dispose(); mat.dispose(); spotMat.dispose();
    },
  };
  return beam;
}

// ---------- Ton transat, la navette, la barque ----------
let stripes = null;
export function buildTransat(parent) {
  const t = new THREE.Group();
  t.position.set(BOSS.x, 0.62, BOSS.z);
  t.rotation.y = BOSS.rot;
  parent.add(t);
  stripes ??= new THREE.MeshStandardMaterial({ map: stripesTex(C.hibiscus, '#F4EBD8').tex, roughness: 0.9, side: THREE.DoubleSide });
  for (const [x, z] of [[-0.33, -0.75], [0.33, -0.75], [-0.33, 0.75], [0.33, 0.75]]) post(t, x, 0, 0.3, z, 0.025, C.woodD, 4);
  place(block(0.75, 0.06, 1.6, C.woodD), t, 0, 0.3, 0);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 1.0), stripes);
  seat.position.set(0, 0.35, 0.25);
  seat.userData.noMerge = true;
  t.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.9), stripes);
  back.position.set(0, 0.62, -0.6);
  back.rotation.x = 0.75;
  back.userData.noMerge = true;
  t.add(back);
  // La petite table et le cocktail (un verre, sa paille, son ombrelle).
  post(t, 0.75, 0, 0.5, 0.1, 0.03, C.woodD, 5);
  place(solid(new THREE.CylinderGeometry(0.25, 0.25, 0.04, 10), C.wood), t, 0.75, 0.5, 0.1);
  place(solid(new THREE.CylinderGeometry(0.06, 0.04, 0.16, 8), C.glass), t, 0.75, 0.6, 0.1);
  place(solid(new THREE.ConeGeometry(0.12, 0.06, 8), C.hibiscus), t, 0.82, 0.74, 0.1);
  // Le parasol à rayures.
  post(t, -0.6, 0, 2.4, -0.3, 0.03, '#E9E2D4', 5);
  const umbrella = new THREE.Mesh(new THREE.ConeGeometry(1.4, 0.45, 12, 1, true), stripes);
  umbrella.position.set(-0.6, 2.35, -0.3);
  umbrella.castShadow = true;
  umbrella.userData.noMerge = true;
  t.add(umbrella);
  return t;
}
export function buildNavette(parent) {
  const n = new THREE.Group();
  n.position.set(NAVETTE.x, 0, NAVETTE.z);
  n.rotation.y = NAVETTE.rot;
  parent.add(n);
  // La coque, en proue pointue : un contour extrudé.
  const hull = new THREE.Shape();
  hull.moveTo(-4.2, -1.15); hull.lineTo(2.6, -1.25); hull.quadraticCurveTo(4.3, -0.6, 4.7, 0); hull.quadraticCurveTo(4.3, 0.6, 2.6, 1.25); hull.lineTo(-4.2, 1.15); hull.closePath();
  const geo = new THREE.ExtrudeGeometry(hull, { depth: 1.0, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  place(solid(geo, C.chaux), n, 0, -0.2, 0);
  place(block(8.0, 0.22, 2.42, C.slateD), n, -0.4, 0.0, 0);
  place(block(3.6, 1.3, 1.9, C.chaux), n, -0.6, 1.45, 0);
  place(block(3.62, 0.34, 1.92, C.slateD), n, -0.6, 1.62, 0);
  place(block(3.9, 0.1, 2.1, '#3C4A52'), n, -0.6, 2.15, 0);
  for (const s of [-1, 1]) place(block(8.0, 0.08, 0.06, '#E9E2D4'), n, -0.3, 1.1, s * 1.18);
  mergeStatic(n);
  return n;
}
export function buildBarque(parent, x, z, rot) {
  const b = new THREE.Group();
  b.position.set(x, 0, z);
  b.rotation.y = rot;
  parent.add(b);
  const s = new THREE.Shape();
  s.moveTo(-1.9, 0); s.quadraticCurveTo(-1.6, -0.7, 0, -0.72); s.quadraticCurveTo(1.6, -0.7, 2.0, 0); s.quadraticCurveTo(1.6, 0.7, 0, 0.72); s.quadraticCurveTo(-1.6, 0.7, -1.9, 0);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  place(solid(geo, C.slateD), b, 0, 0, 0);
  place(block(3.2, 0.06, 1.1, '#8C7458'), b, 0, 0.42, 0);
  for (const x of [-0.6, 0.6]) place(block(0.25, 0.08, 1.2, C.wood), b, x, 0.5, 0);
  const oar = place(block(2.6, 0.05, 0.12, C.wood), b, 0.2, 0.55, 0.3);
  oar.rotation.y = 0.2;
}
export { ponton };
