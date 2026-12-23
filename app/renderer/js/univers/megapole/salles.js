// Les salles du Bureau de contrôle et de la Bibliothèque (la place des services : services.js), construites au centre
// de la scène quand on y entre, comme celle du Commissariat. Ce qu'on y clique porte userData.item ({ kind, index }) ;
// describe(item) dit ce que c'est (au survol) et ce qu'un clic ouvre (act, que main.js traduit en panneau).
// - Le Bureau de contrôle : au mur, un dossier par tâche du monde (quatre au plus), son état de relecture ; dessous, le
//   bureau de l'inspecteur qui la relit, vide quand il est parti relire ; à l'est, le hangar et ses quatre drones (celui
//   d'une tâche en relecture est dehors). Le chef inspecteur, à son comptoir près de la porte, tient le registre de
//   toutes les relectures.
// - La Bibliothèque : des rayonnages lumineux le long des murs ; au milieu, celui des tâches closes, un volume par
//   archive (le nom de la tâche sur la tranche, plus brillant si elle a été livrée) ; la table de lecture et son
//   catalogue holographique ; la réserve (les serveurs où dorment les conversations, et la jauge de leur place) ;
//   l'archiviste à son comptoir, près de la porte.
// Néons violets, roses et lilas : jamais les couleurs d'état.
import * as THREE from 'three';
import { cyl, place, canvasTexture } from '../../kit.js';
import { VIOLET, ROSE, MAGENTA, LILAC, WHITE, PEACH, neonTex, rayonsTex } from './peintures.js';
import { block, neon, signPlane, DARK, STEEL } from './mobilier.js';
import { createCabin, monitor, paintScreen, leadSpot } from './postes.js';
import { serviceRoom, createDrone } from './services.js';
import { hex, dateOf, plural, size, fit, twoLines, stampOf, stampLabel, delivered } from '../salles-textes.js';

const V3 = THREE.Vector3;
const MONO = 'Consolas, "Cascadia Mono", monospace', SANS = '"Segoe UI", system-ui, sans-serif';
// Un écran ou une plaque qui luit (texture en émission) : jamais fusionné.
const screenMat = (tex, k = 0.95) => new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#FFFFFF', emissiveMap: tex, emissiveIntensity: k, roughness: 0.4 });
function plane(g, w, h, material, x, y, z, rotY = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  m.userData.noMerge = true;
  g.add(m);
  return m;
}
// Une zone cliquable invisible (w × h × d), qui désigne item.
const HIT_MAT = new THREE.MeshBasicMaterial();
function hitBox(g, w, h, d, x, y, z, item) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), HIT_MAT);
  m.visible = false;
  m.position.set(x, y, z);
  m.userData.noMerge = true;
  m.userData.item = item;
  g.add(m);
  return m;
}
// Une plante en pot, au feuillage facetté.
function plant(g, x, z, s = 1, color = '#6D5BAE') {
  place(cyl(0.22 * s, 0.17 * s, 0.4 * s, '#2A2638', 10), g, x, 0.2 * s, z);
  const leaves = new THREE.MeshStandardMaterial({ color, flatShading: true, emissive: color, emissiveIntensity: 0.15 });
  for (const [dx, dy, dz, r] of [[0, 0.62, 0, 0.26], [0.12, 0.8, 0.06, 0.18], [-0.1, 0.76, -0.08, 0.2]]) {
    place(new THREE.Mesh(new THREE.IcosahedronGeometry(r * s, 0), leaves), g, x + dx * s, dy * s, z + dz * s);
  }
}
// Libère les textures propres à une salle (les écrans peints à la demande).
const disposeAll = (list) => { for (const x of list) x?.dispose?.(); };

// ---------- Le Bureau de contrôle ----------
export const DOSSIERS = 4; // autant que de tâches (MAX_TASKS) : la i-ème a son dossier, son inspecteur et son drone

// L'état de relecture d'une tâche, tamponné sur son dossier.
const STAMPS = {
  running: ['CONTRÔLE EN COURS', ROSE], verifying: ['VÉRIFICATION', ROSE], conforme: ['✔ CONFORME', WHITE],
  reprendre: ['✖ À REPRENDRE', MAGENTA], jamais: ['JAMAIS RELUE', '#8F86C9'], arret: ['INTERROMPUE', '#8F86C9'],
};

// Le dossier d'une tâche, à l'écran : son numéro, son nom, ses dépôts, le tampon de sa relecture et ses remarques.
function paintDossier(ctx, w, h, d, i) {
  ctx.fillStyle = '#0F0C18'; ctx.fillRect(0, 0, w, h);
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.font = `bold 17px ${MONO}`; ctx.fillStyle = '#8F86C9';
  ctx.fillText(`DOSSIER ${i + 1}`, 18, 32);
  if (!d) {
    ctx.textAlign = 'center'; ctx.font = `bold 26px ${MONO}`; ctx.fillStyle = '#4A4278';
    ctx.fillText('AUCUNE TÂCHE', w / 2, h / 2 + 14);
  } else {
    const c = hex(d.color);
    ctx.fillStyle = c; ctx.fillRect(0, 0, w, 7); ctx.fillRect(w - 34, 18, 16, 16);
    ctx.font = `bold 30px ${SANS}`; ctx.fillStyle = WHITE;
    twoLines(ctx, d.name, w - 36).forEach((l, k) => ctx.fillText(l, 18, 72 + k * 34));
    ctx.font = `17px ${SANS}`;
    let x = 18;
    for (const r of (d.repos || []).slice(0, 4)) {
      const label = fit(ctx, r.name, 110);
      if (x + 26 + ctx.measureText(label).width > w - 12) break;
      ctx.fillStyle = hex(r.color); ctx.fillRect(x, 130, 12, 12);
      ctx.fillStyle = '#D8D0F0'; ctx.fillText(label, x + 18, 142);
      x += 34 + ctx.measureText(label).width;
    }
    // Le tampon, un peu de travers.
    const k = stampOf(d.review), [text, col] = STAMPS[k];
    ctx.save();
    ctx.translate(w / 2, 196); ctx.rotate(-0.06);
    ctx.font = `bold 26px ${MONO}`;
    const tw = ctx.measureText(text).width + 30;
    ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.globalAlpha = 0.95;
    ctx.strokeRect(-tw / 2, -24, tw, 44);
    ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.fillText(text, 0, 8);
    ctx.restore();
    const c2 = d.review?.counts;
    if (c2 && k !== 'running' && k !== 'verifying') {
      ctx.font = `15px ${MONO}`; ctx.fillStyle = '#8F86C9'; ctx.textAlign = 'right';
      ctx.fillText(`${plural(c2.total || 0, 'remarque', 'remarques')}${c2.bloquant ? ` · ${c2.bloquant} bloquante${c2.bloquant > 1 ? 's' : ''}` : ''}`, w - 18, h - 14);
    }
  }
  ctx.fillStyle = 'rgba(0,0,0,.2)';
  for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
}

export function buildControleRoom(scene) {
  const R = serviceRoom(scene, { door: 3.6, wall: '#2E2740', accent: MAGENTA, floor: '#272434' });
  const { g, x0, z0 } = R;
  const items = [], textures = [];

  // Le mur des dossiers, au nord : un écran par tâche, sous son néon.
  const XS = [-4.4, -2.75, -1.1, 0.55];
  signPlane(g, neonTex('DOSSIERS EN CONTRÔLE', ROSE, { w: 512, h: 64 }).tex, 3.0, 0.3, -1.92, 2.72, z0 + 0.03);
  const dossiers = XS.map((x, i) => {
    place(block(1.58, 1.08, 0.06, DARK), g, x, 1.95, z0 + 0.03);
    const t = canvasTexture(384, 256, (ctx, w, h) => paintDossier(ctx, w, h, null, i));
    textures.push(t.tex);
    const m = plane(g, 1.46, 0.96, screenMat(t.tex, 0.9), x, 1.95, z0 + 0.07);
    m.userData.item = { kind: 'dossier', index: i };
    items.push(m);
    return { m, t, key: null };
  });

  // Les bureaux des inspecteurs, sous leurs dossiers, tournés vers le mur. Un inspecteur parti relire laisse son
  // bureau vide (« EN MISSION ») ; main.js le fait sortir par la porte, puis rentrer.
  const posts = XS.map((x, i) => {
    const desk = createCabin(g, x, -1.7, 0, { accent: MAGENTA, width: 1.3 });
    desk.offText = 'EN MISSION';
    desk.route = [R.doorOut.clone(), R.doorIn.clone(), new V3(R.door, 0, 0.25), new V3(desk.seat.x, 0, 0.25), new V3(desk.seat.x, 0, desk.seat.z + 0.05), desk.seat.clone()];
    for (const h of desk.hits) { h.userData.item = { kind: 'poste', index: i }; items.push(h); }
    paintScreen(desk, 'idle', 0);
    return { desk, away: false };
  });

  // Le hangar, à l'est : une plateforme bordée de bandes lumineuses, quatre pistes de recharge et leurs drones ; au
  // mur, la baie par où ils sortent (son rideau à lamelles) et son néon.
  const HX = 3.75, HZ = -2.0;
  place(block(3.0, 0.1, 3.2, '#2B2838'), g, HX, 0.05, HZ);
  for (let k = 0; k < 10; k++) place(block(0.3, 0.012, 0.08, k % 2 ? DARK : MAGENTA, k % 2 ? {} : { shadow: false, ...neon(MAGENTA, 0.9) }), g, HX - 1.35 + k * 0.3, 0.106, HZ + 1.56);
  for (let k = 0; k < 10; k++) place(block(0.08, 0.012, 0.3, k % 2 ? DARK : MAGENTA, k % 2 ? {} : { shadow: false, ...neon(MAGENTA, 0.9) }), g, HX - 1.46, 0.106, HZ - 1.45 + k * 0.32);
  place(block(2.8, 2.2, 0.06, '#26233A'), g, HX, 1.2, z0 + 0.03);
  for (let k = 0; k < 9; k++) place(block(2.7, 0.02, 0.05, LILAC, { shadow: false, ...neon(LILAC, 0.6) }), g, HX, 0.3 + k * 0.24, z0 + 0.07);
  signPlane(g, neonTex('HANGAR', MAGENTA, { w: 256, h: 64 }).tex, 1.1, 0.28, HX, 2.62, z0 + 0.04);
  const PADS = [[HX - 0.75, HZ - 0.8], [HX + 0.75, HZ - 0.8], [HX - 0.75, HZ + 0.8], [HX + 0.75, HZ + 0.8]];
  const pads = PADS.map(([x, z], i) => {
    place(cyl(0.55, 0.55, 0.04, '#3B3654', 24), g, x, 0.12, z);
    for (const sx of [-1, 1]) place(block(0.05, 0.01, 0.36, WHITE), g, x + sx * 0.12, 0.145, z);
    place(block(0.22, 0.01, 0.05, WHITE), g, x, 0.145, z);
    const ringMat = new THREE.MeshStandardMaterial({ color: ROSE, emissive: ROSE, emissiveIntensity: 1.2 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.022, 6, 32), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, 0.15, z);
    ring.userData.noMerge = true;
    g.add(ring);
    // La borne de recharge, derrière la piste, sa diode.
    place(block(0.14, 0.5, 0.1, '#1C1A28'), g, x + 0.45, 0.35, z - 0.45);
    const drone = createDrone(g, 1.25);
    drone.root.userData.noMerge = true;
    drone.root.position.set(x, 0.27, z);
    drone.root.rotation.y = 0.4 + i;
    items.push(hitBox(g, 1.15, 0.7, 1.15, x, 0.45, z, { kind: 'drone', index: i }));
    return { ringMat, drone, out: false };
  });

  // Le comptoir du chef inspecteur, près de la porte : le chef debout derrière, tourné vers l'entrée ; sur le
  // comptoir, son écran, une pile de dossiers, le tampon et son encreur.
  const CX = -1.0, CZ = 2.1;
  place(block(3.2, 1.05, 0.6, '#2E2740'), g, CX, 0.52, CZ);
  place(block(3.26, 0.05, 0.66, '#3B3654'), g, CX, 1.07, CZ);
  place(block(3.2, 0.03, 0.02, MAGENTA, { shadow: false, ...neon(MAGENTA, 1.8) }), g, CX, 0.98, CZ + 0.31);
  monitor(g, null, CX - 1.0, 1.4, CZ - 0.05, Math.PI, { state: false, w: 0.5, h: 0.32 });
  for (let k = 0; k < 4; k++) place(block(0.34, 0.03, 0.26, [LILAC, '#F4F0FF', ROSE, '#C9C4D8'][k], k === 0 ? { shadow: false, ...neon(LILAC, 0.4) } : {}), g, CX + 0.15, 1.11 + k * 0.032, CZ + 0.02).rotation.y = k * 0.12 - 0.1;
  place(block(0.2, 0.06, 0.14, '#1C1A28'), g, CX + 0.85, 1.12, CZ + 0.08);
  place(cyl(0.035, 0.045, 0.16, '#5B4A7A', 10), g, CX + 0.85, 1.23, CZ + 0.08);
  place(new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshStandardMaterial({ color: '#3B2F5C' })), g, CX + 0.85, 1.33, CZ + 0.08);
  place(block(0.2, 0.02, 0.12, MAGENTA, { shadow: false, ...neon(MAGENTA, 0.8) }), g, CX + 1.2, 1.1, CZ + 0.1);
  const chief = leadSpot(g, CX, CZ - 0.7, 0);

  // Le mur ouest : les classeurs des rapports, le néon du Bureau et sa devise.
  for (const z of [0.2, 0.95, 1.7, 2.45]) {
    place(block(0.55, 1.3, 0.7, '#2A2740'), g, x0 + 0.32, 0.65, z);
    for (const y of [0.35, 0.75, 1.15]) {
      place(block(0.02, 0.02, 0.62, '#15131F'), g, x0 + 0.6, y + 0.18, z);
      place(block(0.03, 0.04, 0.14, STEEL), g, x0 + 0.61, y, z);
    }
  }
  signPlane(g, neonTex('BUREAU DE CONTRÔLE', MAGENTA, { w: 512, h: 64 }).tex, 3.0, 0.36, x0 + 0.02, 2.55, 1.3, Math.PI / 2);
  signPlane(g, neonTex('RELIRE AVANT DE LIVRER', LILAC, { w: 512, h: 64 }).tex, 2.4, 0.26, x0 + 0.02, 1.85, 1.3, Math.PI / 2);
  // Près de la porte : une fontaine à eau et une plante.
  place(block(0.36, 1.1, 0.36, '#C9C4D8'), g, 5.0, 0.55, 2.4);
  place(cyl(0.14, 0.14, 0.4, '#C4B5FD', 12), g, 5.0, 1.3, 2.4);
  plant(g, 5.0, 3.15, 1, '#7C5CC4');

  let paintAt = 0;
  g.updateMatrixWorld(true);
  const room = {
    group: g, items, posts,
    npcs: [{ role: 'chefInspecteur', spot: chief }],
    door: R.exit, frame: R.frame,
    // Les quatre lampes des lieux, déplacées ici (decor.js) : comptoir, bureaux, mur des dossiers, hangar.
    lights: [[CX, 2.6, CZ, PEACH, 9], [-1.9, 2.6, -0.8, '#F0ABFC', 10], [-1.9, 2.4, -3.0, MAGENTA, 6], [HX, 2.5, HZ, LILAC, 7]],
    list: [],
    // Les tâches du monde (DOSSIERS au plus) : { id, name, color, repos: [{ name, color }], review, away } (away : son
    // inspecteur est dehors, la relecture est en cours). Son dossier, son bureau et son drone suivent.
    setDossiers(list) {
      room.list = list.slice(0, DOSSIERS);
      dossiers.forEach((x, i) => {
        const d = room.list[i] || null;
        const key = d ? JSON.stringify([d.name, d.color, d.repos, stampOf(d.review), d.review?.counts]) : '';
        if (x.key === key) return;
        x.key = key;
        x.t.redraw((ctx, w, h) => paintDossier(ctx, w, h, d, i));
      });
      posts.forEach((p, i) => { p.away = !!room.list[i]?.away; });
      pads.forEach((p, i) => { p.out = !!room.list[i]?.away; p.drone.root.visible = !p.out; });
    },
    describe(item) {
      const d = room.list[item.index] || null;
      const open = d ? ['relecture', d.id] : ['controle'];
      if (item.kind === 'dossier') return d ? { name: d.name, hint: `Dossier ${item.index + 1} · ${stampLabel(stampOf(d.review))} · clic : la relecture`, act: open } : { name: `Dossier ${item.index + 1}`, hint: 'Aucune tâche : rien à relire', act: open };
      if (item.kind === 'poste') return posts[item.index].away ? { name: 'Bureau vide', hint: `L’inspecteur est parti relire ${d?.name || ''}`, act: open } : { name: 'Inspecteur de garde', hint: d ? `Son dossier : ${d.name} · clic : la relecture` : 'Attend une tâche à relire', act: open };
      if (item.kind === 'drone') return pads[item.index].out ? { name: 'Piste vide', hint: `Le drone survole ${d?.name || ''}`, act: open } : { name: 'Drone à quai', hint: d ? `Partira avec l’inspecteur de ${d.name}` : 'Prêt à partir', act: open };
      return null;
    },
    animate(t) {
      pads.forEach((p) => { p.ringMat.emissiveIntensity = p.out ? 0.5 + Math.abs(Math.sin(t * 3)) * 2.2 : 1.2; });
      dossiers.forEach((x, i) => { const k = stampOf(room.list[i]?.review); x.m.material.emissiveIntensity = k === 'running' || k === 'verifying' ? 0.75 + Math.abs(Math.sin(t * 2.4)) * 0.3 : 0.9; });
      // Les écrans des bureaux : l'économiseur de l'inspecteur de garde, « EN MISSION » quand il est dehors.
      if (t < paintAt) return;
      paintAt = t + 0.2;
      for (const p of posts) paintScreen(p.desk, p.away ? 'off' : 'idle', t);
    },
    dispose() { disposeAll(textures); },
  };
  return room;
}

// ---------- La Bibliothèque ----------
export const VOLUMES = 30; // les volumes du rayonnage des tâches closes (les plus récentes)

// La tranche d'un volume : la couleur de la tâche en haut et en bas, son nom à la verticale.
function paintVolume(ctx, w, h, e) {
  ctx.fillStyle = '#1A1626'; ctx.fillRect(0, 0, w, h);
  if (!e) return;
  const c = hex(e.color), lit = delivered(e);
  ctx.fillStyle = c; ctx.fillRect(0, 0, w, 16); ctx.fillRect(0, h - 12, w, 12);
  ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(0, 18, w, 2); ctx.fillRect(0, h - 15, w, 2);
  ctx.save();
  ctx.translate(w / 2 + 7, h / 2 + 2); ctx.rotate(-Math.PI / 2);
  ctx.font = `bold 20px ${SANS}`; ctx.fillStyle = lit ? WHITE : '#B9A6FF'; ctx.textAlign = 'center';
  ctx.fillText(fit(ctx, e.name, h - 44), 0, 0);
  ctx.restore();
  if ((e.worktrees || []).some((x) => x.pr?.state === 'MERGED')) { ctx.fillStyle = WHITE; ctx.beginPath(); ctx.arc(w / 2, h - 26, 4, 0, Math.PI * 2); ctx.fill(); }
}

// L'écran de la réserve : la place des conversations gardées, sur son plafond, et le nombre de fiches.
function paintReserve(ctx, w, h, info) {
  ctx.fillStyle = '#0E0B17'; ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'left'; ctx.font = `bold 22px ${MONO}`; ctx.fillStyle = LILAC;
  ctx.fillText('RÉSERVE', 16, 32);
  const st = info?.stats, s = info?.settings;
  if (!st || !s) { ctx.font = `18px ${MONO}`; ctx.fillStyle = '#8F86C9'; ctx.fillText('…', 16, 80); return; }
  const max = Math.max(1, (s.maxMB || 50) * 1048576), k = Math.min(1, (st.convBytes || 0) / max);
  ctx.strokeStyle = LILAC; ctx.lineWidth = 2; ctx.strokeRect(16, 48, w - 32, 24);
  ctx.fillStyle = k > 0.85 ? MAGENTA : ROSE; ctx.fillRect(19, 51, Math.max(2, (w - 38) * k), 18);
  ctx.font = `17px ${MONO}`; ctx.fillStyle = WHITE;
  ctx.fillText(`${size(st.convBytes || 0)} / ${s.maxMB} Mo`, 16, 98);
  ctx.font = `14px ${SANS}`; ctx.fillStyle = '#8F86C9';
  ctx.fillText(`${plural(st.count || 0, 'fiche', 'fiches')} · conversations ${s.keepConversations ? 'gardées' : 'non gardées'}`, 16, 120);
}

// Le catalogue holographique : des lignes de fiches qui défilent, en lilas sur le vide.
function catalogueTex() {
  return canvasTexture(256, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = i % 3 ? 'rgba(196,181,253,.8)' : 'rgba(249,168,212,.9)';
      ctx.fillRect(8 + (i * 37) % 40, 8 + i * 13, 60 + (i * 53) % 150, 5);
    }
    ctx.strokeStyle = 'rgba(244,240,255,.6)'; ctx.lineWidth = 2; ctx.strokeRect(2, 2, w - 4, h - 4);
  }, { repeat: [3, 1] }).tex;
}

export function buildBibliothequeRoom(scene) {
  // La porte s'ouvre face au comptoir de l'archiviste (plus à l'est, son étiquette la cacherait à la caméra).
  const R = serviceRoom(scene, { door: 1.0, wall: '#29253D', accent: LILAC, floor: '#26232F' });
  const { g, x0, z0 } = R;
  const items = [], textures = [];
  const glowShelves = (seed, w, h, rows) => { const t = rayonsTex(seed, { rows, repeat: [Math.max(1, Math.round(w / 1.6)), 1] }).tex; textures.push(t); return screenMat(t, 0.85); };

  // Les rayonnages du mur nord (jusqu'à la réserve), leur rail et leur échelle ; ceux du mur ouest, sous le néon.
  const NW = 7.3, NX = x0 + 0.1 + NW / 2, NH = 2.7;
  place(block(NW, NH, 0.42, '#1C1A28'), g, NX, NH / 2, z0 + 0.21);
  plane(g, NW - 0.1, NH - 0.12, glowShelves(11, NW, NH, 5), NX, NH / 2, z0 + 0.425);
  place(block(NW, 0.03, 0.03, LILAC, { shadow: false, ...neon(LILAC, 1.8) }), g, NX, NH + 0.02, z0 + 0.43);
  place(block(NW, 0.03, 0.03, STEEL), g, NX, 2.5, z0 + 0.5);
  const ladder = new THREE.Group();
  ladder.position.set(-2.6, 0, z0 + 0.97);
  ladder.rotation.x = -0.2;
  for (const sx of [-0.22, 0.22]) place(block(0.05, 2.65, 0.05, '#5B4A7A'), ladder, sx, 1.32, 0);
  for (let y = 0.3; y < 2.6; y += 0.32) place(block(0.44, 0.03, 0.04, '#5B4A7A'), ladder, 0, y, 0);
  g.add(ladder);
  const WD = 4.3, WZ = z0 + 0.45 + WD / 2, WH = 2.2;
  place(block(0.42, WH, WD, '#1C1A28'), g, x0 + 0.21, WH / 2, WZ);
  plane(g, WD - 0.1, WH - 0.1, glowShelves(12, WD, WH, 4), x0 + 0.425, WH / 2, WZ, Math.PI / 2);
  signPlane(g, neonTex('BIBLIOTHÈQUE · SECTEUR 9', LILAC, { w: 512, h: 64 }).tex, 3.2, 0.34, x0 + 0.02, 2.62, WZ, Math.PI / 2);

  // Le rayonnage des tâches closes, au milieu : trois étagères de dix volumes, un par archive, la plus récente en
  // haut à gauche ; son néon par-dessus.
  const RX = -1.7, RZ = -1.1, RW = 2.9, RH = 1.95;
  for (const sx of [-1, 1]) place(block(0.06, RH, 0.5, '#2A2740'), g, RX + sx * (RW / 2 + 0.03), RH / 2, RZ);
  place(block(RW, RH, 0.04, '#1C1A28'), g, RX, RH / 2, RZ - 0.23);
  const BOARDS = [0.1, 0.7, 1.3, 1.9];
  for (const y of BOARDS) {
    place(block(RW, 0.04, 0.5, '#2E2944'), g, RX, y, RZ);
    if (y < 1.9) place(block(RW, 0.015, 0.015, LILAC, { shadow: false, ...neon(LILAC, 1.4) }), g, RX, y - 0.03, RZ + 0.25);
  }
  signPlane(g, neonTex('TÂCHES CLOSES', ROSE, { w: 512, h: 64 }).tex, 2.0, 0.3, RX, RH + 0.3, RZ);
  const VOL = new THREE.BoxGeometry(0.2, 0.46, 0.3), SPINE = new THREE.PlaneGeometry(0.19, 0.45);
  const volumes = [];
  for (let k = 0; k < VOLUMES; k++) {
    const row = Math.floor(k / 10), col = k % 10;
    const v = new THREE.Group();
    v.position.set(RX - 1.215 + col * 0.27, BOARDS[2 - row] + 0.02 + 0.23, RZ + 0.06);
    v.userData.noMerge = true;
    v.userData.item = { kind: 'volume', index: k };
    const box = new THREE.Mesh(VOL, new THREE.MeshStandardMaterial({ color: '#1E1A2C', roughness: 0.6 }));
    box.castShadow = true;
    v.add(box);
    const t = canvasTexture(64, 160, (ctx, w, h) => paintVolume(ctx, w, h, null));
    textures.push(t.tex);
    const spine = new THREE.Mesh(SPINE, new THREE.MeshStandardMaterial({ color: '#FFFFFF', map: t.tex, emissive: '#FFFFFF', emissiveMap: t.tex, emissiveIntensity: 0.4, roughness: 0.5 }));
    spine.position.z = 0.152;
    v.add(spine);
    v.visible = false;
    g.add(v);
    items.push(v);
    volumes.push({ v, spine, t, id: undefined });
  }

  // La table de lecture, au sud-ouest, sur son tapis : son catalogue holographique tourne au-dessus du projecteur. Un
  // lecteur y est plongé (main.js l'assied à readers[0]).
  const TX = -3.6, TZ = 1.9;
  place(block(2.8, 0.012, 2.3, '#33284A', { shadow: false }), g, TX, 0.006, TZ);
  place(block(2.4, 0.014, 1.9, '#2A2140', { shadow: false }), g, TX, 0.008, TZ);
  place(cyl(0.75, 0.75, 0.05, '#2E2944', 28), g, TX, 0.74, TZ);
  place(cyl(0.08, 0.12, 0.72, '#1C1A28', 10), g, TX, 0.36, TZ);
  place(cyl(0.3, 0.36, 0.04, '#1C1A28', 16), g, TX, 0.02, TZ);
  place(cyl(0.1, 0.13, 0.08, '#3B3654', 14), g, TX, 0.8, TZ);
  place(cyl(0.06, 0.06, 0.012, LILAC, 14), g, TX, 0.846, TZ).material = new THREE.MeshStandardMaterial({ color: LILAC, emissive: LILAC, emissiveIntensity: 2 });
  const holoTex = catalogueTex();
  textures.push(holoTex);
  const holoMat = new THREE.MeshBasicMaterial({ map: holoTex, color: LILAC, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const holo = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.42, 28, 1, true), holoMat);
  holo.position.set(TX, 1.3, TZ);
  holo.userData.noMerge = true;
  holo.raycast = () => {};
  g.add(holo);
  const beam = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.44, 24, 1, true), new THREE.MeshBasicMaterial({ color: LILAC, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
  beam.position.set(TX, 1.06, TZ);
  beam.rotation.x = Math.PI;
  beam.userData.noMerge = true;
  beam.raycast = () => {};
  g.add(beam);
  items.push(hitBox(g, 1.0, 0.75, 1.0, TX, 1.28, TZ, { kind: 'catalogue' }));
  for (const [x, z] of [[TX, TZ - 0.95], [TX - 0.85, TZ + 0.6], [TX + 0.85, TZ + 0.6]]) {
    place(cyl(0.2, 0.2, 0.06, '#3B3654', 14), g, x, 0.47, z);
    place(cyl(0.04, 0.04, 0.44, '#1C1A28', 8), g, x, 0.22, z);
  }
  const readers = [{ seat: new V3(TX, 0, TZ - 0.95), facing: 0 }];

  // La réserve, au nord-est : trois baies de serveurs (les conversations y dorment, compressées), leurs diodes, et le
  // pupitre de sa jauge.
  const SX = 3.7, SZ = -3.3;
  const leds = [new THREE.MeshStandardMaterial({ color: ROSE, emissive: ROSE, emissiveIntensity: 2 }), new THREE.MeshStandardMaterial({ color: LILAC, emissive: LILAC, emissiveIntensity: 2 })];
  for (const dx of [-0.95, 0, 0.95]) {
    place(block(0.85, 2.3, 0.8, '#1C1A28'), g, SX + dx, 1.15, SZ);
    for (let k = 0; k < 8; k++) {
      place(block(0.72, 0.16, 0.02, '#2A2740'), g, SX + dx, 0.35 + k * 0.25, SZ + 0.41);
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.02), leds[(k + Math.round(dx * 3)) % 2]);
      led.position.set(SX + dx + 0.28, 0.35 + k * 0.25, SZ + 0.425);
      led.userData.noMerge = true;
      g.add(led);
    }
  }
  signPlane(g, neonTex('RÉSERVE', ROSE, { w: 256, h: 64 }).tex, 1.1, 0.28, SX, 2.62, z0 + 0.03);
  place(block(1.2, 1.0, 0.35, '#1C1A28'), g, SX, 0.5, -2.2);
  const gauge = canvasTexture(256, 136, (ctx, w, h) => paintReserve(ctx, w, h, null));
  textures.push(gauge.tex);
  const gm = plane(g, 1.1, 0.58, screenMat(gauge.tex, 0.95), SX, 1.12, -2.08);
  gm.rotation.x = -0.6;
  items.push(hitBox(g, 3.0, 2.4, 1.9, SX, 1.2, -2.85, { kind: 'reserve' }));

  // Le comptoir de l'archiviste, face à la porte : elle se tient derrière, tournée vers l'entrée ; son écran, une pile
  // de cartes de données, une sonnette, une lampe ; au-dessus, le néon des archives. Un chariot de retours, à côté.
  const CX = 1.2, CZ = 2.0;
  place(block(2.6, 1.0, 0.6, '#2A2540'), g, CX, 0.5, CZ);
  place(block(2.66, 0.05, 0.66, '#3B3654'), g, CX, 1.02, CZ);
  place(block(2.6, 0.03, 0.02, LILAC, { shadow: false, ...neon(LILAC, 1.8) }), g, CX, 0.93, CZ + 0.31);
  monitor(g, null, CX - 0.8, 1.38, CZ - 0.05, Math.PI, { state: false, w: 0.5, h: 0.32 });
  for (let k = 0; k < 5; k++) place(block(0.16, 0.02, 0.1, [LILAC, ROSE, WHITE, VIOLET, LILAC][k], { shadow: false, ...neon([LILAC, ROSE, WHITE, VIOLET, LILAC][k], 0.7) }), g, CX + 0.5, 1.06 + k * 0.022, CZ + 0.02).rotation.y = k * 0.2;
  place(cyl(0.05, 0.06, 0.05, '#C9C4D8', 12), g, CX + 0.95, 1.07, CZ + 0.12);
  place(cyl(0.02, 0.02, 0.36, STEEL, 6), g, CX - 0.2, 1.22, CZ - 0.12);
  place(block(0.2, 0.05, 0.12, PEACH, { shadow: false, ...neon(PEACH, 1.4) }), g, CX - 0.2, 1.4, CZ - 0.06);
  signPlane(g, neonTex('ARCHIVES', ROSE, { w: 256, h: 64 }).tex, 1.2, 0.3, CX, 2.55, CZ, 0, { double: true });
  for (const sx of [-0.5, 0.5]) place(block(0.02, 0.6, 0.02, STEEL), g, CX + sx, 2.95, CZ);
  const archiviste = leadSpot(g, CX, CZ - 0.7, 0);
  const cart = new THREE.Group();
  cart.position.set(0.1, 0, 0.55);
  cart.rotation.y = 0.35;
  for (const y of [0.25, 0.65]) place(block(0.9, 0.04, 0.42, '#3B3654'), cart, 0, y, 0);
  for (const sx of [-1, 1]) place(block(0.04, 0.85, 0.04, STEEL), cart, sx * 0.43, 0.45, -0.19);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) place(cyl(0.05, 0.05, 0.04, '#15131F', 10), cart, sx * 0.38, 0.05, sz * 0.16).rotation.x = Math.PI / 2;
  for (let k = 0; k < 6; k++) place(block(0.09, 0.3, 0.24, [VIOLET, ROSE, LILAC, '#4C3E70', MAGENTA, WHITE][k]), cart, -0.32 + k * 0.12, 0.42, 0).rotation.z = k === 5 ? 0.35 : 0;
  g.add(cart);
  plant(g, 5.0, 3.1, 1.1, '#7C5CC4');
  plant(g, -1.0, 3.2, 0.9, '#6D5BAE');

  let reserve = null;
  g.updateMatrixWorld(true);
  const room = {
    group: g, items, readers,
    npcs: [{ role: 'archiviste', spot: archiviste }],
    door: R.exit, frame: R.frame,
    // Les quatre lampes des lieux, déplacées ici (decor.js) : comptoir, rayonnage, table de lecture, réserve.
    lights: [[CX, 2.5, CZ, PEACH, 8], [RX, 2.6, -0.2, LILAC, 10], [TX, 2.3, TZ, '#A78BFA', 6], [SX, 2.4, -2.4, ROSE, 6]],
    slots: VOLUMES,
    entries: [],
    // Les archives de ce monde, les plus récentes d'abord : un volume chacune.
    setVolumes(list) {
      room.entries = list.slice(0, VOLUMES);
      volumes.forEach((x, k) => {
        const e = room.entries[k] || null;
        x.v.visible = !!e;
        if (x.id === (e?.id ?? null)) return;
        x.id = e?.id ?? null;
        x.t.redraw((ctx, w, h) => paintVolume(ctx, w, h, e));
        x.spine.material.emissiveIntensity = delivered(e) ? 0.85 : 0.35;
      });
    },
    // La place des archives : stats ({ count, convBytes… }) et settings ({ keepConversations, maxMB }).
    setReserve(stats, settings) { reserve = { stats, settings }; gauge.redraw((ctx, w, h) => paintReserve(ctx, w, h, reserve)); },
    describe(item) {
      if (item.kind === 'volume') {
        const e = room.entries[item.index];
        if (!e) return null;
        const projects = [...new Set((e.worktrees || []).map((w) => w.project).filter(Boolean))].join(', ');
        return { name: e.name, hint: `Close le ${dateOf(e.closedAt)}${projects ? ` · ${projects}` : ''} · ${delivered(e) ? 'livrée' : 'close sans livraison'} · clic : sa fiche`, act: ['archive', e.id] };
      }
      if (item.kind === 'catalogue') return { name: 'Le catalogue', hint: 'Chercher une tâche close : son nom, sa branche, un fichier, un membre, ses conversations', act: ['archives'] };
      if (item.kind === 'reserve') {
        const st = reserve?.stats, s = reserve?.settings;
        return { name: 'La réserve', hint: `${st && s ? `Conversations : ${size(st.convBytes || 0)} sur ${s.maxMB} Mo · ` : ''}clic : réglages des archives`, act: ['reglages'] };
      }
      return null;
    },
    animate(t) {
      holo.rotation.y = t * 0.5;
      holoMat.opacity = 0.6 + Math.sin(t * 7) * 0.05 + (Math.sin(t * 23) > 0.97 ? -0.3 : 0);
      holoTex.offset.y = (t * 0.08) % 1;
      leds[0].emissiveIntensity = Math.sin(t * 5) > 0 ? 2.4 : 0.4;
      leds[1].emissiveIntensity = Math.sin(t * 3.3 + 1) > 0 ? 2.2 : 0.5;
    },
    dispose() { disposeAll(textures); },
  };
  return room;
}
