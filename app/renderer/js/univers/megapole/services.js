// La place des services de Mégapole (plan.js, SERVICES), vue de la ville, et leurs salles (on entre dans les trois) :
// - le Commissariat : le support. Ses tickets arrivent par un tube pneumatique (une capsule tombe à chaque nouveau
//   ticket) ; dedans, l'agent d'accueil derrière son comptoir, les bureaux des enquêteurs et le mur d'enquête ;
// - le Bureau de contrôle : les inspecteurs qui relisent le travail avant sa livraison. Son drone part de la piste du
//   toit, survole le bâtiment de la tâche relue en le balayant d'un faisceau, puis revient. Sa salle : salles.js ;
// - la Bibliothèque : les archives. Sa façade est le Mur des livraisons, une plaque lumineuse par tâche livrée (la plus
//   récente en haut à gauche) ; sur son toit tourne le cristal des archives. Sa salle : salles.js.
// serviceRoom bâtit la coque de leurs salles. Néons violets, roses et lilas, comme le reste de la ville : jamais les
// couleurs d'état.
import * as THREE from 'three';
import { cyl, place, canvasTexture, mergeStatic } from '../../kit.js';
import { SERVICES } from './plan.js';
import { VIOLET, ROSE, MAGENTA, LILAC, WHITE, neonTex, posterTex, rayonsTex } from './peintures.js';
import { block, neon, signPlane, acUnit, cctv, downpipe, DARK, STEEL } from './mobilier.js';
import { newDesk, monitor, createCabin, paintScreen, stateRing, leadSpot } from './postes.js';

const V3 = THREE.Vector3;
const WALL = '#2E2B42';

// Un bâtiment de service, dans son repère : sa façade côté +z (vers le square et la caméra).
function shellOf(scene, S, svc) {
  const g = new THREE.Group();
  g.position.set(S.x, 0, S.z);
  g.rotation.y = S.rot;
  g.userData.svc = svc;
  scene.add(g);
  const { w, h, d } = S;
  place(block(w, h, d, WALL), g, 0, h / 2, 0);
  place(block(w + 0.08, 0.25, d + 0.08, '#1E1C28'), g, 0, 0.125, 0);
  place(block(w + 0.2, 0.18, d + 0.2, '#2A2738'), g, 0, h - 0.09, 0);
  place(block(w + 0.3, 0.2, d + 0.3, '#2B2838'), g, 0, h + 0.1, 0);
  return g;
}

// Un panneau de verre sombre, qui reflète la ville (ou s'allume, comme une vitrine).
const glassMat = (emissive = '#000000', map = null) => new THREE.MeshStandardMaterial({ color: '#121018', roughness: 0.08, metalness: 0.75, emissive, emissiveMap: map, emissiveIntensity: map ? 0.9 : 0 });
function pane(g, w, h, x, y, z, material) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  m.position.set(x, y, z);
  m.userData.noMerge = true;
  g.add(m);
  return m;
}

// Ce qu'on devine derrière les vitres du Commissariat (ou la porte du Bureau de contrôle) : des écrans, des stores.
function bureauTex(a = '#C4B5FD', b = '#F9A8D4') {
  return canvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#1C1630'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(244,240,255,.10)';
    for (let y = 6; y < h; y += 9) ctx.fillRect(0, y, w, 4);
    ctx.fillStyle = a; ctx.fillRect(30, 60, 50, 30); ctx.fillRect(150, 58, 56, 32);
    ctx.fillStyle = b; ctx.fillRect(96, 70, 30, 20);
    ctx.fillStyle = 'rgba(0,0,0,.25)'; for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  }).tex;
}

// ---------- Le Commissariat, vu de la place ----------
function commissariat(scene) {
  const S = SERVICES.commissariat, { w, h, d } = S, fz = d / 2;
  const g = shellOf(scene, S, 'commissariat');
  // Les portes vitrées (au centre), deux fenêtres à stores, l'enseigne, une marche.
  const lit = glassMat('#FFFFFF', bureauTex());
  for (const sx of [-1, 1]) {
    pane(g, 1.35, 1.25, sx * (w / 2 - 1.05), 1.55, fz + 0.02, lit);
    place(block(1.45, 0.08, 0.1, DARK), g, sx * (w / 2 - 1.05), 0.88, fz + 0.04);
    place(block(1.45, 0.08, 0.1, DARK), g, sx * (w / 2 - 1.05), 2.22, fz + 0.04);
  }
  pane(g, 1.3, 2.15, 0, 1.08, fz + 0.02, glassMat());
  for (const sx of [-1, 0, 1]) place(block(0.07, 2.25, 0.08, DARK), g, sx * 0.66, 1.12, fz + 0.04);
  place(block(1.45, 0.1, 0.1, DARK), g, 0, 2.22, fz + 0.04);
  place(block(1.9, 0.12, 0.45, '#3A3650'), g, 0, 0.06, fz + 0.25);
  place(block(w - 0.4, 0.6, 0.12, DARK), g, 0, h - 0.62, fz + 0.06);
  signPlane(g, neonTex('COMMISSARIAT', LILAC, { w: 512, h: 96 }).tex, Math.min(w - 0.7, 4.2), 0.5, 0, h - 0.62, fz + 0.13);
  // La rampe lumineuse du toit (rose et violet qui alternent : animate) et le gyrophare au-dessus de la porte.
  const bar = [ROSE, VIOLET].map((c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1, roughness: 0.4 }));
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.16), bar[i % 2]);
    m.position.set(-0.95 + i * 0.38, h + 0.28, fz - 0.25);
    m.userData.noMerge = true;
    g.add(m);
  }
  place(block(0.5, 0.06, 0.2, STEEL), g, 0, 2.38, fz + 0.12);
  // Le tube pneumatique : du toit jusqu'au guichet, contre la façade, avec sa capsule (elle tombe à chaque ticket).
  const tubeX = -w / 2 + 0.28, tubeZ = fz + 0.16;
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, h + 0.6, 14, 1, true), new THREE.MeshStandardMaterial({ color: '#C4B5FD', transparent: true, opacity: 0.28, roughness: 0.1, metalness: 0.2, side: THREE.DoubleSide }));
  glass.position.set(tubeX, (h + 0.6) / 2, tubeZ);
  glass.userData.noMerge = true;
  g.add(glass);
  for (const y of [0.4, h / 2, h + 0.5]) place(cyl(0.11, 0.11, 0.05, STEEL, 14), g, tubeX, y, tubeZ);
  const capsule = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.12, 4, 10), new THREE.MeshStandardMaterial({ color: '#F4F0FF', emissive: MAGENTA, emissiveIntensity: 1.6 }));
  capsule.userData.noMerge = true;
  capsule.visible = false;
  g.add(capsule);
  // Les côtés : avis de recherche, climatiseur, caméra.
  for (const [k, z] of [[2, -d * 0.2], [5, d * 0.18]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.7), new THREE.MeshStandardMaterial({ map: posterTex(k).tex, roughness: 0.9 }));
    p.position.set(-w / 2 - 0.012, 1.6, z);
    p.rotation.y = -Math.PI / 2;
    g.add(p);
  }
  acUnit(g, w / 2 + 0.2, h - 1.0, 0, Math.PI / 2);
  cctv(g, w / 2 - 0.2, h - 0.3, fz + 0.15, 0.6);
  // Toit : antenne et parabole.
  place(cyl(0.025, 0.035, 1.6, STEEL, 6), g, w / 2 - 0.5, h + 1.0, -d / 2 + 0.5);
  const dish = place(cyl(0.32, 0.05, 0.12, '#6B6680', 16), g, -w / 2 + 1.2, h + 0.45, -d / 2 + 0.7);
  dish.rotation.x = -0.6;
  let drop = null; // capsule en train de tomber : { t0 }
  return {
    group: g, S,
    badge: [S.x, h + 1.7, S.z],
    // Un nouveau ticket : une capsule tombe dans le tube.
    ping(t) { drop = { t0: t }; },
    animate(t) {
      const k = Math.floor(t * 2.2) % 2;
      bar[0].emissiveIntensity = k ? 2.6 : 0.3;
      bar[1].emissiveIntensity = k ? 0.3 : 2.6;
      if (drop) {
        const u = (t - drop.t0) / 1.4;
        capsule.visible = u < 1;
        capsule.position.set(tubeX, h + 0.5 - u * u * (h + 0.2), tubeZ);
        if (u >= 1) drop = null;
      }
    },
  };
}

// ---------- Le Bureau de contrôle, vu de la place ----------
function controle(scene) {
  const S = SERVICES.controle, { w, h, d } = S, fz = d / 2;
  const g = shellOf(scene, S, 'controle');
  // La baie du drone (rideau de fer à lamelles lumineuses), la porte vitrée (les écrans des dossiers luisent
  // derrière : on y entre) et sa marche, une fenêtre à stores sur le flanc est, l'enseigne.
  place(block(2.2, 2.1, 0.06, '#26233A'), g, -w / 2 + 1.45, 1.05, fz + 0.03);
  for (let i = 0; i < 9; i++) place(block(2.1, 0.02, 0.07, LILAC, { shadow: false, ...neon(LILAC, 0.6) }), g, -w / 2 + 1.45, 0.2 + i * 0.22, fz + 0.04);
  const lit = glassMat('#FFFFFF', bureauTex(MAGENTA, ROSE));
  pane(g, 0.95, 2.1, w / 2 - 0.85, 1.05, fz + 0.02, lit);
  place(block(1.05, 0.08, 0.08, DARK), g, w / 2 - 0.85, 2.14, fz + 0.04);
  place(block(1.2, 0.1, 0.4, '#3A3650'), g, w / 2 - 0.85, 0.05, fz + 0.2);
  pane(g, 1.6, 0.95, w / 2 + 0.02, 1.65, 0.35, lit).rotation.y = Math.PI / 2;
  for (const y of [1.15, 2.15]) place(block(0.08, 0.08, 1.7, DARK), g, w / 2 + 0.04, y, 0.35);
  place(block(w - 0.4, 0.55, 0.12, DARK), g, 0, h - 0.55, fz + 0.06);
  signPlane(g, neonTex('CONTRÔLE', MAGENTA, { w: 512, h: 96 }).tex, Math.min(w - 0.8, 3.2), 0.45, 0, h - 0.55, fz + 0.13);
  // La piste du drone sur le toit : un disque, son H et son anneau lumineux.
  const padX = 0.6, padZ = -0.2;
  place(cyl(0.95, 0.95, 0.05, '#3B3654', 28), g, padX, h + 0.23, padZ);
  const ringMat = new THREE.MeshStandardMaterial({ color: ROSE, emissive: ROSE, emissiveIntensity: 1.4 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.03, 6, 40), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(padX, h + 0.27, padZ);
  ring.userData.noMerge = true;
  g.add(ring);
  for (const sx of [-1, 1]) place(block(0.06, 0.012, 0.5, WHITE), g, padX + sx * 0.16, h + 0.26, padZ);
  place(block(0.32, 0.012, 0.06, WHITE), g, padX, h + 0.26, padZ);
  acUnit(g, -w / 2 - 0.2, h - 1.1, 0, -Math.PI / 2);
  g.updateMatrixWorld(true);
  const pad = g.localToWorld(new V3(padX, h + 0.5, padZ));
  return {
    group: g, S, pad,
    badge: [S.x, h + 1.6, S.z],
    // Un inspecteur est dehors : l'anneau de la piste palpite.
    animate(t, out) { ringMat.emissiveIntensity = out ? 0.6 + Math.abs(Math.sin(t * 3)) * 2.2 : 1.4; },
  };
}

// ---------- La Bibliothèque, vue de la place ----------
// Sa façade est le Mur des livraisons : à gauche de la porte, une plaque lumineuse par tâche livrée (la plus récente en
// haut à gauche) ; un clic sur une plaque ouvre son archive. Une plaque : le nom de la tâche, sa date, ses dépôts et ses
// pull requests (✓ fusionnée), à la couleur du projet.
const COLS = 4, ROWS = 3;
function plaqueTex(e) {
  return canvasTexture(256, 160, (ctx, w, h) => {
    const c = /^#[0-9a-f]{6}$/i.test(e?.color || '') ? e.color : '#5B4A7A';
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#1A1626'); bg.addColorStop(1, '#100D18');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = c; ctx.lineWidth = 6; ctx.strokeRect(4, 4, w - 8, h - 8);
    if (!e) return;
    const merged = (e.worktrees || []).some((x) => x.pr?.state === 'MERGED');
    ctx.fillStyle = merged ? '#F4F0FF' : '#D8D0F0';
    ctx.font = 'bold 24px "Segoe UI", system-ui, sans-serif';
    const words = String(e.name || '').split(/\s+/);
    const lines = [];
    let cur = '';
    for (const wd of words) { const t = cur ? `${cur} ${wd}` : wd; if (ctx.measureText(t).width > w - 30 && cur) { lines.push(cur); cur = wd; } else cur = t; }
    if (cur) lines.push(cur);
    lines.slice(0, 2).forEach((l, i) => ctx.fillText(lines.length > 2 && i === 1 ? `${l.slice(0, 14)}…` : l, 16, 42 + i * 28));
    ctx.font = '16px Consolas, monospace';
    ctx.fillStyle = '#B9A6FF';
    ctx.fillText(new Date(e.closedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }), 16, 112);
    const prs = (e.worktrees || []).filter((x) => x.pr?.number).map((x) => `#${x.pr.number}${x.pr.state === 'MERGED' ? '✓' : ''}`).join(' ');
    ctx.fillStyle = merged ? '#F9A8D4' : '#8F86C9';
    ctx.fillText(prs || (e.worktrees || []).map((x) => x.project).join(' · ').slice(0, 24), 16, 138);
    if (merged) { ctx.fillStyle = c; ctx.fillRect(w - 26, 14, 12, 12); }
  }).tex;
}

function bibliotheque(scene) {
  const S = SERVICES.bibliotheque, { w, h, d } = S, fz = d / 2;
  const g = shellOf(scene, S, 'bibliotheque');
  // La porte vitrée, à droite : les rayonnages luisent derrière (on y entre). Sa marche, son auvent et son néon.
  const dx = w / 2 - 0.85, shelves = glassMat('#FFFFFF', rayonsTex(3, { w: 128, h: 256, rows: 5 }).tex);
  pane(g, 1.0, 2.05, dx, 1.05, fz + 0.02, shelves);
  for (const sx of [-1, 0, 1]) place(block(0.07, 2.15, 0.08, DARK), g, dx + sx * 0.52, 1.08, fz + 0.04);
  place(block(1.14, 0.08, 0.08, DARK), g, dx, 2.12, fz + 0.04);
  place(block(1.3, 0.1, 0.42, '#3A3650'), g, dx, 0.05, fz + 0.21);
  place(block(1.36, 0.05, 0.5, '#2B2838'), g, dx, 2.3, fz + 0.25);
  place(block(1.36, 0.02, 0.02, LILAC, { shadow: false, ...neon(LILAC, 2) }), g, dx, 2.28, fz + 0.5);
  // Le Mur des livraisons : son panneau sombre, ses plaques (4 × 3), un néon rose dessous, son nom dessus.
  const x0 = -w / 2 + 0.22, x1 = dx - 0.72, y0 = 0.42, y1 = 2.02, mx = (x0 + x1) / 2;
  place(block(x1 - x0 + 0.14, y1 - y0 + 0.44, 0.06, '#1A1726'), g, mx, (y0 + y1) / 2 + 0.12, fz + 0.03);
  place(block(x1 - x0, 0.03, 0.05, ROSE, { shadow: false, ...neon(ROSE, 2) }), g, mx, y0 - 0.07, fz + 0.07);
  signPlane(g, neonTex('MUR DES LIVRAISONS', WHITE, { w: 512, h: 64 }).tex, 2.2, 0.27, mx, y1 + 0.18, fz + 0.07);
  const plaques = [];
  const pw = (x1 - x0) / COLS, ph = (y1 - y0) / ROWS;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(pw - 0.07, ph - 0.07), new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#FFFFFF', emissiveMap: plaqueTex(null), emissiveIntensity: 0.25, roughness: 0.4 }));
    m.position.set(x0 + pw * (c + 0.5), y1 - ph * (r + 0.5), fz + 0.065);
    m.userData.noMerge = true;
    m.userData.plaque = null;
    g.add(m);
    plaques.push(m);
  }
  // Deux spots au pied du mur, tournés vers les plaques.
  for (const sx of [x0 + 0.3, x1 - 0.3]) place(block(0.18, 0.1, 0.14, STEEL), g, sx, 0.05, fz + 0.45);
  // L'enseigne.
  place(block(w - 0.4, 0.5, 0.12, DARK), g, 0, h - 0.5, fz + 0.06);
  signPlane(g, neonTex('BIBLIOTHÈQUE', LILAC, { w: 512, h: 96 }).tex, Math.min(w - 0.8, 3.6), 0.42, 0, h - 0.5, fz + 0.13);
  // Le flanc est : deux hautes fenêtres sur les rayonnages, une descente d'eau, une caméra.
  for (const z of [-0.75, 0.55]) {
    pane(g, 0.62, 1.9, w / 2 + 0.02, 1.35, z, shelves).rotation.y = Math.PI / 2;
    for (const y of [0.38, 2.32]) place(block(0.08, 0.08, 0.72, DARK), g, w / 2 + 0.04, y, z);
  }
  downpipe(g, w / 2 + 0.08, -d / 2 + 0.15, h);
  cctv(g, w / 2 - 0.2, h - 0.25, fz + 0.15, 0.6);
  // Le cristal des archives, sur le toit, dans le coin du fond (l'enseigne flottante ne le cache pas) : il tourne
  // lentement au-dessus de son socle, dans un anneau lumineux.
  const cx = -w / 2 + 0.95, cz = -d / 2 + 0.85;
  place(cyl(0.42, 0.5, 0.22, '#3B3654', 16), g, cx, h + 0.31, cz);
  const ringMat = new THREE.MeshStandardMaterial({ color: LILAC, emissive: LILAC, emissiveIntensity: 1.6 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.025, 6, 36), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(cx, h + 0.44, cz);
  ring.userData.noMerge = true;
  g.add(ring);
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), new THREE.MeshStandardMaterial({ color: '#E9E4FF', emissive: LILAC, emissiveIntensity: 1.2, roughness: 0.25, flatShading: true }));
  crystal.scale.y = 1.6;
  crystal.position.set(cx, h + 1.0, cz);
  crystal.userData.noMerge = true;
  g.add(crystal);
  return {
    group: g, S, plaques,
    badge: [S.x, h + 1.6, S.z],
    animate(t) {
      crystal.rotation.y = t * 0.6;
      crystal.position.y = h + 1.0 + Math.sin(t * 1.3) * 0.06;
      ringMat.emissiveIntensity = 1.3 + Math.sin(t * 2.1) * 0.4;
    },
    // Les archives livrées, les plus récentes d'abord : une plaque chacune (les plus anciennes ne tiennent pas).
    set(list) {
      plaques.forEach((m, i) => {
        const e = list[i] || null;
        const id = e?.id || null;
        if (m.userData.plaque === id) return;
        m.material.emissiveMap?.dispose();
        m.material.emissiveMap = plaqueTex(e);
        m.material.emissiveIntensity = e ? 0.95 : 0.25;
        m.material.needsUpdate = true;
        m.userData.plaque = id;
      });
    },
  };
}

// ---------- Le drone du Bureau de contrôle ----------
// Corps, quatre bras et leurs hélices qui tournent, une diode, et le faisceau qui balaie ce qu'il contrôle. size :
// son échelle (dans la ville, vue de loin, il est grossi pour rester lisible).
export function createDrone(scene, size = 1) {
  const root = new THREE.Group();
  root.scale.setScalar(size);
  const body = new THREE.Group();
  root.add(body);
  place(block(0.36, 0.1, 0.36, '#2B2840'), body, 0, 0, 0);
  place(block(0.2, 0.06, 0.2, '#3B3654'), body, 0, 0.07, 0);
  const rotors = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const arm = place(block(0.34, 0.03, 0.05, STEEL), body, sx * 0.17, 0.02, sz * 0.17);
    arm.rotation.y = sx * sz > 0 ? -Math.PI / 4 : Math.PI / 4;
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.01, 0.05), new THREE.MeshStandardMaterial({ color: '#C9C4D8', transparent: true, opacity: 0.7 }));
    r.position.set(sx * 0.3, 0.07, sz * 0.3);
    body.add(r);
    rotors.push(r);
  }
  const ledMat = new THREE.MeshStandardMaterial({ color: MAGENTA, emissive: MAGENTA, emissiveIntensity: 2 });
  place(new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), ledMat), body, 0, -0.06, 0.16);
  const beam = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 24, 1, true), new THREE.MeshBasicMaterial({ color: LILAC, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
  beam.visible = false;
  beam.raycast = () => {};
  root.add(beam);
  root.traverse((o) => { o.raycast = () => {}; o.castShadow = false; });
  scene.add(root);
  const drone = {
    root, target: null, onArrive: null, speed: 5, scanning: false, scanH: 2,
    // Vers pos (en survolant à cruise mètres au moins), puis then().
    flyTo(pos, then = null, cruise = null) {
      const from = root.position.clone();
      const top = cruise ?? Math.max(from.y, pos.y) + 1.5;
      drone.path = [new V3(from.x, top, from.z), new V3(pos.x, top, pos.z), pos.clone()];
      drone.onArrive = then;
    },
    // Le faisceau : vers le sol, sur h mètres (ce qu'il balaie).
    scan(on, h = 2) { drone.scanning = on; drone.scanH = h; beam.visible = on; },
    update(t, dt) {
      for (const r of rotors) r.rotation.y += dt * 40;
      ledMat.emissiveIntensity = Math.sin(t * 6) > 0 ? 2.4 : 0.6;
      body.position.y = Math.sin(t * 2.3) * 0.05;
      if (drone.path?.length) {
        const next = drone.path[0];
        const v = next.clone().sub(root.position);
        const step = drone.speed * dt;
        if (v.length() <= step) {
          root.position.copy(next);
          drone.path.shift();
          if (!drone.path.length) { drone.path = null; const f = drone.onArrive; drone.onArrive = null; f?.(); }
        } else {
          root.position.add(v.normalize().multiplyScalar(step));
          if (Math.abs(v.x) + Math.abs(v.z) > 0.01) body.rotation.y = Math.atan2(v.x, v.z);
        }
      }
      if (drone.scanning) {
        const h = drone.scanH / size, sweep = Math.sin(t * 1.6) * 0.25;
        beam.scale.set(0.45 * h, h, 0.45 * h);
        beam.position.set(Math.sin(t * 1.1) * 0.15, -h / 2 - 0.05, sweep);
        beam.material.opacity = 0.14 + Math.abs(Math.sin(t * 4)) * 0.1;
      }
    },
    dispose() { root.removeFromParent(); root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); },
  };
  return drone;
}

// Les services, vus de la ville : posés dans town (ils disparaissent quand on entre quelque part).
export function buildServices(town) {
  const c = commissariat(town), k = controle(town), b = bibliotheque(town);
  for (const x of [c, k, b]) { mergeStatic(x.group); x.group.userData.noMerge = true; }
  return { commissariat: c, controle: k, bibliotheque: b };
}

// ---------- Les salles des services ----------
// Chaque service se visite : sa salle est construite au centre de la scène quand on y entre (la ville n'est alors plus
// dessinée), comme les pièces des lieux, et libérée quand on en ressort. serviceRoom en bâtit la coque : le sol, les
// murs du fond (nord, ouest) et leurs corniches lumineuses, les murets côté caméra et la porte (un clic dessus fait
// ressortir). W × D mètres, H sous plafond ; door : l'abscisse du milieu de la porte, dans le mur sud ; accent : la
// couleur des corniches. Renvoie le groupe, l'emprise, la porte (exit, pour main.js : où poser « Sortir » et ce qu'on
// clique), ce que cadre la vue (frame) et les deux points de passage de la porte (doorOut devant, doorIn derrière).
export function serviceRoom(scene, { W = 11, D = 7.5, H = 3.2, door = 3.4, wall = '#2C2842', accent = LILAC, floor = '#2A2738' } = {}) {
  const g = new THREE.Group();
  scene.add(g);
  const x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2;
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: floor, roughness: 0.5, metalness: 0.1 }));
  fl.rotation.x = -Math.PI / 2;
  fl.position.y = 0.004;
  fl.receiveShadow = true;
  g.add(fl);
  place(block(W + 0.4, H, 0.2, wall), g, 0, H / 2, z0 - 0.1);
  place(block(0.2, H, D + 0.4, wall), g, x0 - 0.1, H / 2, 0);
  for (const [w, d, x, z] of [[W, 0.05, 0, z0 + 0.03], [0.05, D, x0 + 0.03, 0]]) place(block(w, 0.04, d, accent, { shadow: false, ...neon(accent, 2) }), g, x, H - 0.14, z);
  const dw = 1.3;
  place(block(door - dw / 2 - x0 + 0.2, 0.3, 0.2, wall), g, (x0 - 0.2 + door - dw / 2) / 2, 0.15, z1 + 0.1);
  place(block(x1 + 0.2 - (door + dw / 2), 0.3, 0.2, wall), g, (door + dw / 2 + x1 + 0.2) / 2, 0.15, z1 + 0.1);
  place(block(0.2, 0.3, D + 0.4, wall), g, x1 + 0.1, 0.15, 0);
  const exit = new THREE.Group();
  exit.userData.noMerge = true;
  exit.userData.exit = true;
  for (const sx of [-1, 1]) place(block(0.12, 2.4, 0.26, '#1C1A28'), exit, door + sx * (dw / 2 + 0.02), 1.2, z1 + 0.1);
  place(block(dw + 0.16, 0.12, 0.26, '#1C1A28'), exit, door, 2.38, z1 + 0.1);
  place(block(dw - 0.1, 2.28, 0.06, '#26233A'), exit, door, 1.14, z1 + 0.14);
  signPlane(exit, neonTex('SORTIE', WHITE, { w: 256, h: 64 }).tex, 0.8, 0.2, door, 2.66, z1 + 0.2);
  g.add(exit);
  return {
    g, x0, x1, z0, z1, H, door,
    exit: { at: [door, 3.05, z1 + 0.2], hits: [exit] },
    frame: [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1 + 0.3], [x0, 0, z1 + 0.3], [x0, H, z0], [x1, H, z0], [x0, H, z1]],
    doorOut: new V3(door, 0, z1 + 0.9), doorIn: new V3(door, 0, z1 - 0.6),
  };
}

// ---------- Le Commissariat, de l'intérieur ----------
// L'accueil près de la porte (le comptoir, l'agent d'accueil debout derrière, le tube et son panier), quatre bureaux
// d'enquêteurs, le mur d'enquête (fiches punaisées et fils rouges), une cellule, des avis de recherche.
const RH = 3.2, DOOR = 3.4;
export const ENQUETEURS = 4;

let boardTex = null;
function enqueteTex() {
  boardTex ??= canvasTexture(512, 220, (ctx, w, h) => {
    ctx.fillStyle = '#5A4434'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(0,0,0,.18)'; for (let i = 0; i < 400; i++) ctx.fillRect((i * 97) % w, (i * 53) % h, 2, 2);
    const cards = [[40, 30], [150, 60], [270, 26], [390, 70], [80, 130], [210, 140], [330, 150], [440, 140]];
    ctx.strokeStyle = '#E11D48'; ctx.lineWidth = 3;
    ctx.beginPath();
    for (const [a, b] of [[0, 1], [1, 2], [1, 5], [2, 3], [4, 5], [5, 6], [6, 7], [3, 7]]) { ctx.moveTo(cards[a][0] + 30, cards[a][1] + 20); ctx.lineTo(cards[b][0] + 30, cards[b][1] + 20); }
    ctx.stroke();
    cards.forEach(([x, y], i) => {
      ctx.fillStyle = i % 3 ? '#F4F0FF' : '#FDE68A'; ctx.fillRect(x, y, 60, 42);
      ctx.fillStyle = '#4A4278'; for (let k = 0; k < 3; k++) ctx.fillRect(x + 6, y + 8 + k * 10, 40 - k * 8, 4);
      ctx.fillStyle = '#E11D48'; ctx.beginPath(); ctx.arc(x + 30, y + 3, 4, 0, Math.PI * 2); ctx.fill();
    });
  }).tex;
  return boardTex;
}

export function buildCommissariatRoom(scene) {
  const R = serviceRoom(scene, { door: DOOR });
  const { g, x0, z0, z1 } = R;

  // L'accueil : le comptoir face à la porte, son néon, l'agent d'accueil debout derrière (tourné vers l'entrée), le
  // panier du tube pneumatique et le tube qui descend du plafond.
  const CX = 2.3, CZ = 1.5;
  place(block(3.4, 1.05, 0.6, '#2A2740'), g, CX, 0.52, CZ);
  place(block(3.46, 0.05, 0.66, '#3B3654'), g, CX, 1.07, CZ);
  place(block(3.4, 0.03, 0.02, MAGENTA, { shadow: false, ...neon(MAGENTA, 1.8) }), g, CX, 0.98, CZ + 0.31);
  signPlane(g, neonTex('ACCUEIL', ROSE, { w: 256, h: 64 }).tex, 1.2, 0.3, CX, 2.55, z0 + 0.02);
  monitor(g, null, CX - 0.9, 1.4, CZ - 0.05, Math.PI, { state: false, w: 0.5, h: 0.32 });
  const accueil = leadSpot(g, CX, CZ - 0.75, 0);
  const tubeX = CX + 1.4;
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, RH - 1.1, 14, 1, true), new THREE.MeshStandardMaterial({ color: '#C4B5FD', transparent: true, opacity: 0.3, roughness: 0.1, side: THREE.DoubleSide }));
  tube.position.set(tubeX, 1.1 + (RH - 1.1) / 2, CZ);
  tube.userData.noMerge = true;
  g.add(tube);
  place(block(0.4, 0.12, 0.3, STEEL), g, tubeX, 1.14, CZ);
  const capsule = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.14, 4, 10), new THREE.MeshStandardMaterial({ color: '#F4F0FF', emissive: MAGENTA, emissiveIntensity: 1.6 }));
  capsule.userData.noMerge = true;
  capsule.visible = false;
  g.add(capsule);
  const tray = [0, 1, 2].map((i) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.12, 4, 8), new THREE.MeshStandardMaterial({ color: '#F4F0FF', emissive: ROSE, emissiveIntensity: 0.8 }));
    m.rotation.z = Math.PI / 2;
    m.position.set(tubeX - 0.12 + i * 0.12, 1.22, CZ + 0.02 * i);
    m.userData.noMerge = true;
    m.visible = false;
    g.add(m);
    return m;
  });

  // Les quatre bureaux des enquêteurs (deux rangées, tournées vers le mur d'enquête).
  const desks = [];
  for (const [x, z] of [[-3.7, -1.6], [-1.6, -1.6], [-3.7, 0.9], [-1.6, 0.9]]) desks.push(createCabin(g, x, z, 0, { accent: LILAC, width: 1.3 }));
  desks.forEach((d, i) => {
    d.slot = i;
    d.offText = 'LIBRE';
    d.route = [R.doorOut.clone(), R.doorIn.clone(), new V3(0.2, 0, 2.6), new V3(0.2, 0, d.seat.z), new V3(d.seat.x, 0, d.seat.z + 0.05), d.seat.clone()];
    paintScreen(d, 'off', 0);
    stateRing(g, d);
  });
  // Le mur d'enquête, au nord, au-dessus des bureaux ; avis de recherche et horloge.
  signPlane(g, enqueteTex(), 4.2, 1.8, -2.65, 1.85, z0 + 0.02);
  for (const [k, x] of [[1, 0.6], [4, 1.3]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.7), new THREE.MeshStandardMaterial({ map: posterTex(k).tex, roughness: 0.9 }));
    p.position.set(x, 1.8, z0 + 0.01);
    g.add(p);
  }
  // La cellule, dans le coin nord-est : un banc et des barreaux.
  const cellX0 = 3.3;
  for (let i = 0; i < 9; i++) place(cyl(0.025, 0.025, 2.4, STEEL, 6), g, cellX0 + i * 0.27, 1.2, -1.4);
  for (let i = 0; i < 6; i++) place(cyl(0.025, 0.025, 2.4, STEEL, 6), g, cellX0, 1.2, -1.4 - (i + 1) * 0.34);
  place(block(2.2, 0.06, 2.3, '#2C2842'), g, cellX0 + 1.1, 2.42, -2.55);
  place(block(1.6, 0.4, 0.5, '#3B3654'), g, cellX0 + 1.2, 0.2, z0 + 0.4);
  // Le néon du Commissariat sur le mur ouest, une plante, un distributeur d'eau.
  signPlane(g, neonTex('SECTEUR 9 · POLICE DU CODE', LILAC, { w: 512, h: 64 }).tex, 3.0, 0.36, x0 + 0.02, 2.5, 1.2, Math.PI / 2);
  place(cyl(0.2, 0.16, 0.4, '#2A2638', 10), g, x0 + 0.4, 0.2, z1 - 0.5);
  place(new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 0), new THREE.MeshStandardMaterial({ color: '#7C5CC4', flatShading: true, emissive: '#7C5CC4', emissiveIntensity: 0.15 })), g, x0 + 0.4, 0.65, z1 - 0.5);
  place(block(0.36, 1.1, 0.36, '#C9C4D8'), g, 0.4, 0.55, z0 + 0.3);
  place(cyl(0.14, 0.14, 0.4, '#9FD8FF', 12), g, 0.4, 1.3, z0 + 0.3);

  let drop = null, stock = 0;
  g.updateMatrixWorld(true);
  return {
    group: g, desks,
    // Ses habitants (main.js les habille et les place) : l'agent d'accueil, derrière son comptoir.
    npcs: [{ role: 'accueil', spot: accueil }],
    door: R.exit, frame: R.frame,
    // Les quatre lampes des lieux, déplacées ici (decor.js) : accueil, bureaux, mur d'enquête, cellule.
    lights: [[CX, 2.6, CZ, '#FFD9C2', 9], [-2.6, 2.6, -0.3, '#C4B5FD', 10], [-2.6, 2.4, -2.6, '#F9A8D4', 6], [4.4, 2.4, -2.6, '#A78BFA', 5]],
    // Les nouveaux tickets : une capsule tombe dans le tube, puis rejoint le panier (trois au plus).
    ping(t, n = 1) { drop = { t0: t }; stock = Math.min(3, stock + n); },
    setStock(n) { stock = Math.max(0, Math.min(3, n)); tray.forEach((m, i) => { m.visible = i < stock && !drop; }); },
    animate(t) {
      if (drop) {
        const u = (t - drop.t0) / 1.2;
        capsule.visible = u < 1;
        capsule.position.set(tubeX, RH - 0.1 - u * u * (RH - 1.3), CZ);
        if (u >= 1) { drop = null; tray.forEach((m, i) => { m.visible = i < stock; }); }
      }
    },
  };
}
