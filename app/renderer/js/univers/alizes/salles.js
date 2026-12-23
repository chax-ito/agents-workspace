// Les salles des trois services des Alizés, construites au centre de la scène quand on y entre (comme les pièces des
// lieux : interieurs.js), libérées à la sortie. Elles jouent le même rôle que celles de Mégapole et parlent la même
// langue à main.js : leurs habitants (npcs, readers), leurs postes, ce qu'on y clique (userData.item { kind, index }) et
// ce qu'un clic ouvre (describe(item).act).
// - Le poste de secours (le support) : le chef sauveteur à l'accueil, quatre bureaux de secouristes (les enquêteurs),
//   la carte du lagon punaisée, et la goulotte par où arrivent les bouteilles à la mer (une par nouveau ticket).
// - Le phare (la relecture) : le gardien et son registre près de la porte, au mur un dossier par tâche (son tampon de
//   relecture), dessous le bureau du garde-côte qui la relit (vide quand il est parti), et dans la baie, une longue-vue
//   par tâche, tournée vers l'île quand le faisceau du phare balaie son lieu.
// - L'office du tourisme (les archives) : l'hôtesse à son comptoir, le mur de cartes postales (une par tâche close, les
//   plus récentes en haut à gauche), la table des brochures et sa carte de l'île (le catalogue, où un vacancier est
//   plongé), et la réserve des malles (les conversations gardées, la jauge de leur place).
// Palette de l'île : jamais les couleurs d'état.
import * as THREE from 'three';
import { cyl, place, canvasTexture } from '../../kit.js';
import { C, signTex, vueTex } from './peintures.js';
import { block, solid, post, plankBox } from './mobilier.js';
import { roomShell, islandDesk } from './interieurs.js';
import { paintScreen, stateRing, leadSpot } from '../megapole/postes.js';
import { rattanChair } from './postes.js';
import { hex, dateOf, plural, size, fit, twoLines, stampOf, stampLabel, reviewing, delivered, merged } from '../salles-textes.js';

const V3 = THREE.Vector3;
const SANS = '"Segoe UI", system-ui, sans-serif', INK = '#2E2A26';
const disposeAll = (list) => { for (const x of list) x?.dispose?.(); };
// Une peinture qui se lit aussi dans la pénombre (un peu d'émission).
const paperMat = (tex, k = 0.18) => new THREE.MeshStandardMaterial({ map: tex, emissive: '#FFFFFF', emissiveMap: tex, emissiveIntensity: k, roughness: 0.9 });
function plane(g, w, h, material, x, y, z, rotY = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  m.userData.noMerge = true;
  g.add(m);
  return m;
}
// Une zone cliquable invisible, qui désigne item.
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
// Un palmier en pot.
function pottedPalm(g, x, z, s = 1) {
  place(cyl(0.24 * s, 0.19 * s, 0.42 * s, '#C9A97A', 10), g, x, 0.21 * s, z);
  for (let k = 0; k < 6; k++) {
    const leaf = place(solid(new THREE.ConeGeometry(0.12 * s, 1.0 * s, 4), k % 2 ? '#6F7C50' : '#66754A'), g, x + Math.cos(k) * 0.25 * s, 0.9 * s, z + Math.sin(k) * 0.25 * s);
    leaf.rotation.set(Math.sin(k) * 0.7, 0, -Math.cos(k) * 0.7);
  }
}
// Un panneau peint au mur (enseigne), dans son cadre.
function wallSign(g, text, opts, w, h, x, y, z, rotY = 0) {
  const f = new THREE.Group();
  f.position.set(x, y, z);
  f.rotation.y = rotY;
  g.add(f);
  place(block(w + 0.1, h + 0.1, 0.05, C.woodD), f, 0, 0, 0.02);
  plane(f, w, h, paperMat(signTex(text, opts), 0.12), 0, 0, 0.05);
}
const lamps = (list) => list.map(([x, y, z, color = '#FFE3C2', power = 6]) => [x, y, z, color, power]);

// ---------- Le poste de secours ----------
// La carte du lagon, punaisée au mur : l'île, la baie, le récif, des épingles et leurs fils (les tickets en cours).
const carteTex = () => canvasTexture(512, 220, (ctx, w, h) => {
  ctx.fillStyle = '#A2C2C0'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#729FA2'; ctx.fillRect(0, h * 0.62, w, h);
  ctx.fillStyle = '#EADFC6';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, 0); ctx.lineTo(w, h * 0.35); ctx.bezierCurveTo(w * 0.8, h * 0.6, w * 0.6, h * 0.45, w * 0.5, h * 0.42);
  ctx.bezierCurveTo(w * 0.38, h * 0.4, w * 0.3, h * 0.62, w * 0.18, h * 0.66); ctx.lineTo(0, h * 0.7); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#A3AE82'; ctx.fillRect(0, 0, w, h * 0.22);
  ctx.setLineDash([8, 6]); ctx.strokeStyle = '#F4F1E8'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(w * 0.1, h * 0.9); ctx.lineTo(w * 0.9, h * 0.8); ctx.stroke(); ctx.setLineDash([]);
  const pins = [[90, 120], [180, 70], [260, 140], [350, 90], [430, 150], [300, 190]];
  ctx.strokeStyle = '#8E3A63'; ctx.lineWidth = 2; ctx.beginPath();
  for (const [a, b] of [[0, 1], [1, 3], [2, 3], [3, 4], [2, 5]]) { ctx.moveTo(...pins[a]); ctx.lineTo(...pins[b]); }
  ctx.stroke();
  for (const [x, y] of pins) { ctx.fillStyle = '#F6F1E7'; ctx.fillRect(x - 18, y - 12, 36, 24); ctx.fillStyle = '#8E3A63'; ctx.beginPath(); ctx.arc(x, y - 12, 5, 0, Math.PI * 2); ctx.fill(); }
  ctx.strokeStyle = '#8A6A4C'; ctx.lineWidth = 10; ctx.strokeRect(0, 0, w, h);
});
// Une bouteille à la mer : du verre de mer, son bouchon, le message roulé dedans.
export function bottleMesh() {
  const g = new THREE.Group();
  const glass = new THREE.MeshStandardMaterial({ color: '#B9D5CF', roughness: 0.2, transparent: true, opacity: 0.85 });
  const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.2, 4, 10), glass);
  b.rotation.z = Math.PI / 2;
  g.add(b);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.1, 8), glass);
  neck.rotation.z = Math.PI / 2;
  neck.position.x = 0.19;
  g.add(neck);
  const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.03, 0.05, 8), new THREE.MeshStandardMaterial({ color: '#A0784E' }));
  cork.rotation.z = Math.PI / 2;
  cork.position.x = 0.25;
  g.add(cork);
  const note = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 8), new THREE.MeshStandardMaterial({ color: '#F1E7D0' }));
  note.rotation.z = Math.PI / 2;
  g.add(note);
  g.traverse((o) => { o.userData.noMerge = true; o.castShadow = false; });
  return g;
}

export function buildSecoursRoom(scene) {
  const g = new THREE.Group();
  scene.add(g);
  const R = roomShell(g, { key: 'secours', W: 11, D: 7.5, door: 3.4, wall: C.chaux, floor: '#CFC6B4', windows: [[3.8, 1.6]], side: [[1.9, 1.5]] });
  const { x0, z0 } = R;
  // La carte du lagon, au-dessus des bureaux des secouristes.
  plane(g, 4.3, 1.85, paperMat(carteTex().tex, 0.15), -2.65, 1.85, z0 + 0.03);
  wallSign(g, 'POSTE DE SECOURS', { sub: 'LAGON · PLAGE · RÉCIF', accent: C.slateD }, 2.6, 0.55, x0 + 0.03, 2.4, -1.6, Math.PI / 2);
  // Les quatre bureaux des secouristes (deux rangées, tournées vers la carte).
  const desks = [[-3.7, -1.6], [-1.6, -1.6], [-3.7, 0.9], [-1.6, 0.9]].map(([x, z], i) => {
    const d = islandDesk(g, { x, z, rot: 0 }, 'desk', i);
    d.slot = i;
    d.offText = 'LIBRE';
    d.route = [R.doorOut.clone(), R.doorIn.clone(), new V3(0.2, 0, 2.6), new V3(0.2, 0, d.seat.z), new V3(d.seat.x, 0, d.seat.z + 0.05), d.seat.clone()];
    paintScreen(d, 'off', 0);
    stateRing(g, d);
    return d;
  });
  // L'accueil, face à l'entrée : le comptoir, la radio, les jumelles, le cahier des appels ; le chef sauveteur derrière.
  const CX = 2.3, CZ = 0.7;
  place(plankBox(2.8, 1.05, 0.6, '#B8936C', true), g, CX, 0.525, CZ);
  place(block(2.9, 0.05, 0.7, '#D9C29A'), g, CX, 1.075, CZ);
  place(block(0.36, 0.2, 0.22, C.slateD), g, CX - 0.8, 1.2, CZ - 0.1);
  place(cyl(0.01, 0.01, 0.4, '#3C4A52', 5), g, CX - 0.68, 1.5, CZ - 0.15);
  for (const s of [-1, 1]) place(cyl(0.04, 0.04, 0.14, '#3C4A52', 8), g, CX + 0.2 + s * 0.05, 1.15, CZ).rotation.x = Math.PI / 2;
  place(block(0.42, 0.03, 0.3, '#F4EBD8'), g, CX + 0.8, 1.115, CZ);
  const accueil = leadSpot(g, CX, CZ - 0.7, 0);
  // La goulotte des bouteilles à la mer : de la fenêtre, une gouttière de bois descend jusqu'au panier.
  const chuteA = new V3(3.6, 1.55, -3.55), chuteB = new V3(4.5, 0.62, -2.2);
  const chute = place(block(0.22, 0.05, chuteA.distanceTo(chuteB), C.woodD), g, (chuteA.x + chuteB.x) / 2, (chuteA.y + chuteB.y) / 2, (chuteA.z + chuteB.z) / 2);
  chute.lookAt(chuteB.clone().add(g.position));
  place(cyl(0.38, 0.32, 0.45, '#C9A97A', 14), g, 4.6, 0.225, -1.9);
  const tray = [0, 1, 2].map((k) => {
    const b = bottleMesh();
    b.position.set(4.5 + (k - 1) * 0.18, 0.5 + (k % 2) * 0.05, -1.9 + (k - 1) * 0.08);
    b.rotation.y = 0.6 * k;
    b.visible = false;
    g.add(b);
    return b;
  });
  const falling = bottleMesh();
  falling.visible = false;
  g.add(falling);
  // Au mur ouest, les planches de sauvetage et les bouées ; la trousse de secours ; des palmiers en pot.
  for (let k = 0; k < 2; k++) {
    const b = place(solid(new THREE.CapsuleGeometry(0.24, 2.0, 3, 10), k ? '#F4EBD8' : C.hibiscus), g, x0 + 0.2, 1.4, 0.4 + k * 0.6);
    b.scale.set(0.22, 1, 1);
  }
  for (const z of [-3.0, -2.2]) place(solid(new THREE.TorusGeometry(0.3, 0.09, 6, 14), C.hibiscus), g, x0 + 0.12, 1.7, z).rotation.y = Math.PI / 2;
  place(block(0.6, 0.5, 0.25, '#F6F1E7'), g, 1.0, 1.6, z0 + 0.15);
  place(block(0.24, 0.07, 0.02, C.lav), g, 1.0, 1.6, z0 + 0.28);
  place(block(0.07, 0.24, 0.02, C.lav), g, 1.0, 1.6, z0 + 0.28);
  pottedPalm(g, 5.0, 3.0);
  pottedPalm(g, x0 + 0.5, 3.0, 0.9);

  let drop = null, stock = 0;
  g.updateMatrixWorld(true);
  return {
    group: g, desks,
    // Ses habitants (main.js les habille et les place) : le chef sauveteur, derrière son comptoir.
    npcs: [{ role: 'accueil', spot: accueil }],
    door: R.exit, frame: R.frame,
    // Les quatre lampes des lieux, déplacées ici (decor.js) : accueil, bureaux, carte, panier.
    lights: lamps([[CX, 2.6, CZ, '#FFE3C2', 8], [-2.6, 2.6, -0.3, '#FFF1D8', 9], [-2.6, 2.4, -2.6, '#FFE3C2', 5], [4.4, 2.4, -2.4, '#FFF1D8', 5]]),
    // Les nouveaux tickets : une bouteille glisse dans la goulotte, puis rejoint le panier (trois au plus).
    ping(t, n = 1) { drop = { t0: t }; stock = Math.min(3, stock + n); },
    setStock(n) { stock = Math.max(0, Math.min(3, n)); tray.forEach((m, i) => { m.visible = i < stock && !drop; }); },
    animate(t) {
      if (!drop) return;
      const u = Math.min(1, (t - drop.t0) / 1.4);
      falling.visible = u < 1;
      falling.position.lerpVectors(chuteA, chuteB, u * u);
      falling.position.y += 0.08;
      falling.rotation.z = -0.6;
      if (u >= 1) { drop = null; tray.forEach((m, i) => { m.visible = i < stock; }); }
    },
  };
}

// ---------- Le phare ----------
export const DOSSIERS = 4; // autant que de tâches : la i-ème a son dossier, son garde-côte et sa longue-vue
const STAMPS = {
  running: ['EN VEILLE', C.boug], verifying: ['VÉRIFICATION', C.boug], conforme: ['✔ CONFORME', C.slateD],
  reprendre: ['✖ À REPRENDRE', '#A8457A'], jamais: ['JAMAIS RELUE', '#8A8174'], arret: ['INTERROMPUE', '#8A8174'],
};
// Le dossier d'une tâche, punaisé au mur : une chemise de papier, son numéro, son nom, ses dépôts, son tampon.
function paintDossier(ctx, w, h, d, i) {
  ctx.fillStyle = '#E9DFC9'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#D9CBAA'; ctx.fillRect(0, 0, w * 0.4, 26);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = `700 17px ${SANS}`; ctx.fillStyle = '#6B6358';
  ctx.fillText(`DOSSIER ${i + 1}`, 14, 20);
  if (!d) {
    ctx.textAlign = 'center'; ctx.font = `700 24px ${SANS}`; ctx.fillStyle = '#A99C8C';
    ctx.fillText('AUCUNE TÂCHE', w / 2, h / 2 + 12);
  } else {
    const c = hex(d.color);
    ctx.fillStyle = c; ctx.fillRect(w - 40, 10, 24, 24);
    ctx.font = `700 28px ${SANS}`; ctx.fillStyle = INK;
    twoLines(ctx, d.name, w - 36).forEach((l, k) => ctx.fillText(l, 16, 66 + k * 32));
    ctx.font = `16px ${SANS}`;
    let x = 16;
    for (const r of (d.repos || []).slice(0, 4)) {
      const label = fit(ctx, r.name, 110);
      if (x + 26 + ctx.measureText(label).width > w - 12) break;
      ctx.fillStyle = hex(r.color); ctx.fillRect(x, 122, 12, 12);
      ctx.fillStyle = '#4A4238'; ctx.fillText(label, x + 18, 134);
      x += 34 + ctx.measureText(label).width;
    }
    const k = stampOf(d.review), [text, col] = STAMPS[k];
    ctx.save();
    ctx.translate(w / 2, 192); ctx.rotate(-0.07);
    ctx.font = `800 26px ${SANS}`;
    const tw = ctx.measureText(text).width + 30;
    ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.globalAlpha = 0.9;
    ctx.strokeRect(-tw / 2, -24, tw, 44);
    ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.fillText(text, 0, 8);
    ctx.restore();
    const n = d.review?.counts;
    if (n && !reviewing(k)) {
      ctx.font = `15px ${SANS}`; ctx.fillStyle = '#6B6358'; ctx.textAlign = 'right';
      ctx.fillText(`${plural(n.total || 0, 'remarque', 'remarques')}${n.bloquant ? ` · ${n.bloquant} bloquante${n.bloquant > 1 ? 's' : ''}` : ''}`, w - 16, h - 12);
    }
  }
  ctx.fillStyle = '#8E3A63'; ctx.beginPath(); ctx.arc(w / 2, 8, 6, 0, Math.PI * 2); ctx.fill();
}
// Une longue-vue sur son trépied (dans son repère, elle vise +z ; tilt : sa hausse).
function lunette(g, x, z, rotY) {
  const t = new THREE.Group();
  t.position.set(x, 0, z);
  t.rotation.y = rotY;
  g.add(t);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2, leg = place(cyl(0.02, 0.02, 1.25, C.woodD, 5), t, Math.cos(a) * 0.22, 0.6, Math.sin(a) * 0.22);
    leg.rotation.set(Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3);
  }
  const tube = new THREE.Group();
  tube.position.y = 1.22;
  t.add(tube);
  place(cyl(0.06, 0.08, 0.9, '#B08A55', 10), tube, 0, 0, 0.15).rotation.x = Math.PI / 2;
  place(cyl(0.085, 0.085, 0.08, '#3C4A52', 10), tube, 0, 0, 0.6).rotation.x = Math.PI / 2;
  const lens = new THREE.MeshStandardMaterial({ color: '#C9DCE0', emissive: C.light, emissiveIntensity: 0, roughness: 0.2 });
  const l = new THREE.Mesh(new THREE.CircleGeometry(0.07, 12), lens);
  l.position.z = 0.645;
  l.userData.noMerge = true;
  tube.add(l);
  return { tube, lens };
}

export function buildPhareRoom(scene) {
  const g = new THREE.Group();
  scene.add(g);
  const R = roomShell(g, { key: 'phare', W: 11, D: 7.5, door: 3.6, wall: '#E6DED0', floor: '#B8A890', windows: [[3.9, 2.2]], side: [[1.4, 1.4]] });
  const { x0, z0 } = R;
  const items = [], textures = [];
  // Le panneau de liège des dossiers, au nord : une chemise par tâche, punaisée.
  const XS = [-4.4, -2.75, -1.1, 0.55];
  place(block(6.9, 1.4, 0.05, '#B58B5E'), g, -1.92, 1.82, z0 + 0.03);
  wallSign(g, 'EN VEILLE', { sub: 'RELIRE AVANT DE LIVRER', accent: C.boug }, 1.7, 0.3, -1.92, 2.6, z0 + 0.06);
  const dossiers = XS.map((x, i) => {
    const t = canvasTexture(384, 256, (ctx, w, h) => paintDossier(ctx, w, h, null, i));
    textures.push(t.tex);
    const m = plane(g, 1.42, 0.94, paperMat(t.tex, 0.2), x, 1.8, z0 + 0.07);
    m.rotation.z = (i % 2 ? 1 : -1) * 0.02;
    m.userData.item = { kind: 'dossier', index: i };
    items.push(m);
    return { m, t, key: null };
  });
  // Les bureaux des garde-côtes, sous leurs dossiers, tournés vers le mur. Un garde-côte parti relire laisse son bureau
  // vide (« EN MISSION ») ; main.js le fait sortir par la porte, puis rentrer.
  const posts = XS.map((x, i) => {
    const desk = islandDesk(g, { x, z: -1.75, rot: 0 }, 'desk', i);
    desk.offText = 'EN MISSION';
    desk.route = [R.doorOut.clone(), R.doorIn.clone(), new V3(R.door, 0, 0.25), new V3(desk.seat.x, 0, 0.25), new V3(desk.seat.x, 0, desk.seat.z + 0.05), desk.seat.clone()];
    for (const h of desk.hits) { h.userData.item = { kind: 'poste', index: i }; items.push(h); }
    paintScreen(desk, 'idle', 0);
    return { desk, away: false };
  });
  // La baie de veille, à l'est : une longue-vue par tâche, devant la fenêtre ; pointée vers l'île quand le faisceau du
  // phare balaie son lieu.
  const LX = [[3.0, -2.6], [4.4, -2.6], [3.0, -1.2], [4.4, -1.2]];
  const scopes = LX.map(([x, z], i) => {
    const s = lunette(g, x, z, Math.PI + 0.25);
    items.push(hitBox(g, 0.8, 1.6, 0.8, x, 0.8, z, { kind: 'lunette', index: i }));
    return { ...s, out: false };
  });
  // Le comptoir du gardien, près de la porte : son registre ouvert, la cloche du phare, la lampe-tempête.
  const CX = -1.0, CZ = 2.1;
  place(plankBox(3.2, 1.05, 0.6, '#9C7B58', true), g, CX, 0.525, CZ);
  place(block(3.26, 0.05, 0.66, '#D9C29A'), g, CX, 1.075, CZ);
  place(block(0.7, 0.04, 0.48, '#F4EBD8'), g, CX + 0.1, 1.12, CZ - 0.02).rotation.y = 0.08;
  place(block(0.02, 0.05, 0.46, '#8A6A4C'), g, CX + 0.1, 1.13, CZ - 0.02);
  place(cyl(0.1, 0.14, 0.18, '#B08A55', 12), g, CX + 1.1, 1.2, CZ);
  place(cyl(0.08, 0.08, 0.24, '#3C4A52', 8), g, CX - 1.1, 1.22, CZ);
  const chief = leadSpot(g, CX, CZ - 0.7, 0);
  // Le mur ouest : les étagères des journaux de bord, la barre à roue, la carte marine.
  for (const z of [0.2, 1.0]) {
    place(block(0.4, 1.6, 0.7, C.woodD), g, x0 + 0.22, 0.8, z);
    for (const y of [0.45, 0.95, 1.45]) for (let k = 0; k < 5; k++) place(block(0.26, 0.3, 0.09, [C.slateD, C.boug, '#8A6A4C', C.glass, '#F4EBD8'][k]), g, x0 + 0.24, y, z - 0.25 + k * 0.12);
  }
  const wheel = new THREE.Group();
  wheel.position.set(x0 + 0.08, 1.9, -2.2);
  wheel.rotation.y = Math.PI / 2;
  g.add(wheel);
  place(solid(new THREE.TorusGeometry(0.42, 0.04, 6, 20), '#8A6A4C'), wheel, 0, 0, 0);
  for (let k = 0; k < 8; k++) { const sp = place(block(0.04, 1.06, 0.04, '#8A6A4C'), wheel, 0, 0, 0); sp.rotation.z = (k / 8) * Math.PI; }
  plane(g, 1.4, 0.95, paperMat(vueTex(31).tex, 0.12), x0 + 0.03, 1.85, 3.0, Math.PI / 2);
  pottedPalm(g, 5.0, 3.0);

  let paintAt = 0;
  g.updateMatrixWorld(true);
  const room = {
    group: g, items, posts,
    npcs: [{ role: 'chefInspecteur', spot: chief }],
    door: R.exit, frame: R.frame,
    // Les quatre lampes des lieux, déplacées ici (decor.js) : comptoir, bureaux, panneau des dossiers, baie de veille.
    lights: lamps([[CX, 2.6, CZ, '#FFE3C2', 8], [-1.9, 2.6, -0.8, '#FFF1D8', 9], [-1.9, 2.4, -3.0, '#FFE3C2', 5], [3.7, 2.5, -1.9, '#FFF4CF', 6]]),
    list: [],
    // Les tâches du monde (DOSSIERS au plus) : { id, name, color, repos: [{ name, color }], review, away } (away : son
    // garde-côte est dehors, la relecture est en cours). Son dossier, son bureau et sa longue-vue suivent.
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
      scopes.forEach((s, i) => { s.out = !!room.list[i]?.away; });
    },
    describe(item) {
      const d = room.list[item.index] || null;
      const open = d ? ['relecture', d.id] : ['controle'];
      if (item.kind === 'dossier') return d ? { name: d.name, hint: `Dossier ${item.index + 1} · ${stampLabel(stampOf(d.review))} · clic : la relecture`, act: open } : { name: `Dossier ${item.index + 1}`, hint: 'Aucune tâche : rien à relire', act: open };
      if (item.kind === 'poste') return posts[item.index].away ? { name: 'Bureau vide', hint: `Le garde-côte est parti relire ${d?.name || ''}`, act: open } : { name: 'Garde-côte de veille', hint: d ? `Son dossier : ${d.name} · clic : la relecture` : 'Attend une tâche à relire', act: open };
      if (item.kind === 'lunette') return scopes[item.index].out ? { name: 'Longue-vue pointée', hint: `Le faisceau du phare balaie ${d?.name || ''}`, act: open } : { name: 'Longue-vue au repos', hint: d ? `Suivra la relecture de ${d.name}` : 'Prête à veiller', act: open };
      return null;
    },
    animate(t) {
      scopes.forEach((s) => {
        const target = s.out ? 0.35 : -0.05;
        s.tube.rotation.x += (target - s.tube.rotation.x) * 0.05;
        s.lens.emissiveIntensity = s.out ? 0.6 + Math.abs(Math.sin(t * 2.5)) * 1.2 : 0;
      });
      if (t < paintAt) return;
      paintAt = t + 0.2;
      for (const p of posts) paintScreen(p.desk, p.away ? 'off' : 'idle', t);
    },
    dispose() { disposeAll(textures); },
  };
  return room;
}

// ---------- L'office du tourisme ----------
export const CARTES = 30; // les cartes postales du mur des tâches closes (les plus récentes)
// Une carte postale : la couleur de la tâche en bandeau, son nom, sa date ; un tampon « LIVRÉE » si elle l'a été, un
// timbre coché si sa pull request est fusionnée.
export function paintCard(ctx, w, h, e) {
  ctx.fillStyle = e ? '#F6F1E7' : '#D9CFBE'; ctx.fillRect(0, 0, w, h);
  if (!e) return;
  const c = hex(e.color);
  ctx.fillStyle = c; ctx.fillRect(0, 0, w, h * 0.2);
  ctx.strokeStyle = '#D9CBAA'; ctx.lineWidth = 2; ctx.strokeRect(w - 40, h * 0.27, 30, 34);
  ctx.fillStyle = merged(e) ? c : '#E9DFC9'; ctx.fillRect(w - 37, h * 0.27 + 3, 24, 28);
  if (merged(e)) { ctx.fillStyle = '#F6F1E7'; ctx.font = `800 20px ${SANS}`; ctx.textAlign = 'center'; ctx.fillText('✓', w - 25, h * 0.27 + 25); }
  ctx.textAlign = 'left'; ctx.fillStyle = INK; ctx.font = `700 19px ${SANS}`;
  twoLines(ctx, e.name, w - 56).forEach((l, k) => ctx.fillText(l, 10, h * 0.42 + k * 21));
  ctx.font = `14px ${SANS}`; ctx.fillStyle = '#6B6358';
  ctx.fillText(dateOf(e.closedAt), 10, h - 10);
  if (delivered(e)) {
    ctx.save(); ctx.translate(w - 44, h - 24); ctx.rotate(-0.25);
    ctx.strokeStyle = C.boug; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = C.boug; ctx.font = `800 10px ${SANS}`; ctx.textAlign = 'center'; ctx.fillText('LIVRÉE', 0, 4);
    ctx.restore();
  }
}
// La jauge de la réserve, peinte sur une planche : la place des conversations gardées sur son plafond.
function paintReserve(ctx, w, h, info) {
  ctx.fillStyle = '#E9DFC9'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#8A6A4C'; ctx.lineWidth = 8; ctx.strokeRect(0, 0, w, h);
  ctx.textAlign = 'left'; ctx.font = `800 22px ${SANS}`; ctx.fillStyle = INK; ctx.fillText('LA RÉSERVE', 16, 34);
  const st = info?.stats, s = info?.settings;
  if (!st || !s) { ctx.font = `18px ${SANS}`; ctx.fillStyle = '#6B6358'; ctx.fillText('…', 16, 80); return; }
  const max = Math.max(1, (s.maxMB || 50) * 1048576), k = Math.min(1, (st.convBytes || 0) / max);
  ctx.strokeStyle = '#6B6358'; ctx.lineWidth = 2; ctx.strokeRect(16, 50, w - 32, 22);
  ctx.fillStyle = k > 0.85 ? C.boug : '#729FA2'; ctx.fillRect(19, 53, Math.max(2, (w - 38) * k), 16);
  ctx.font = `17px ${SANS}`; ctx.fillStyle = INK; ctx.fillText(`${size(st.convBytes || 0)} / ${s.maxMB} Mo`, 16, 98);
  ctx.font = `14px ${SANS}`; ctx.fillStyle = '#6B6358';
  ctx.fillText(`${plural(st.count || 0, 'fiche', 'fiches')} · conversations ${s.keepConversations ? 'gardées' : 'non gardées'}`, 16, 120);
}
// La carte de l'île, sur la table des brochures (le catalogue).
const ileTex = () => canvasTexture(256, 180, (ctx, w, h) => {
  ctx.fillStyle = '#A2C2C0'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#EADFC6'; ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.45, w * 0.36, h * 0.3, 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#A3AE82'; ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.38, w * 0.26, h * 0.2, 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#729FA2'; ctx.beginPath(); ctx.ellipse(w * 0.52, h * 0.62, w * 0.12, h * 0.1, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = C.boug; for (const [x, y] of [[0.4, 0.5], [0.55, 0.52], [0.66, 0.6], [0.35, 0.36]]) { ctx.beginPath(); ctx.arc(w * x, h * y, 5, 0, Math.PI * 2); ctx.fill(); }
  ctx.strokeStyle = '#8A6A4C'; ctx.lineWidth = 6; ctx.strokeRect(0, 0, w, h);
});

export function buildOfficeRoom(scene) {
  const g = new THREE.Group();
  scene.add(g);
  // La porte s'ouvre face au comptoir de l'hôtesse.
  const R = roomShell(g, { key: 'office', W: 11, D: 7.5, door: 1.0, wall: C.rose, floor: '#D8CDB8', side: [[1.8, 1.6]] });
  const { x0, z0 } = R;
  const items = [], textures = [];
  // Le mur de cartes postales, au nord : dix colonnes, trois rangées, les plus récentes en haut à gauche.
  const WX0 = -4.95, CW = 0.62, CH = 0.42;
  place(block(10 * CW + 0.3, 3 * (CH + 0.08) + 0.3, 0.05, '#C9A97A'), g, WX0 + 4.5 * CW, 1.62, z0 + 0.03);
  wallSign(g, 'CARTES POSTALES', { sub: 'LES TÂCHES CLOSES', accent: C.boug }, 1.8, 0.3, WX0 + 4.5 * CW, 2.6, z0 + 0.06);
  const cards = [];
  for (let k = 0; k < CARTES; k++) {
    const col = k % 10, row = Math.floor(k / 10);
    const t = canvasTexture(192, 128, (ctx, w, h) => paintCard(ctx, w, h, null));
    textures.push(t.tex);
    const m = plane(g, CW - 0.06, CH, paperMat(t.tex, 0.2), WX0 + col * CW, 2.12 - row * (CH + 0.08), z0 + 0.07);
    m.rotation.z = ((k * 37) % 7 - 3) * 0.012;
    m.userData.item = { kind: 'volume', index: k };
    items.push(m);
    cards.push({ m, t, id: undefined });
  }
  // La table des brochures et sa carte de l'île (le catalogue) ; un vacancier y est plongé (main.js l'assied à
  // readers[0]).
  const TX = -2.2, TZ = 1.4;
  place(block(1.9, 0.05, 1.1, '#B8936C'), g, TX, 0.75, TZ);
  for (const sx of [-0.85, 0.85]) for (const sz of [-0.45, 0.45]) place(block(0.06, 0.73, 0.06, C.woodD), g, TX + sx, 0.365, TZ + sz);
  const map = plane(g, 0.9, 0.62, paperMat(ileTex().tex, 0.15), TX + 0.2, 0.78, TZ);
  map.rotation.set(-Math.PI / 2, 0, 0.1);
  for (let k = 0; k < 5; k++) place(block(0.22, 0.03, 0.3, [C.hibiscus, C.glass, C.lav, '#F4EBD8', '#E9C9A8'][k]), g, TX - 0.6 + (k % 2) * 0.12, 0.79 + k * 0.03, TZ + 0.25 - k * 0.02).rotation.y = k * 0.3;
  items.push(hitBox(g, 2.0, 0.6, 1.2, TX, 0.9, TZ, { kind: 'catalogue' }));
  rattanChair(g, TX, TZ - 0.95, Math.PI);
  const readers = [{ seat: new V3(TX, 0, TZ - 0.95), facing: 0 }];
  // La réserve, au nord-est : des malles empilées (les conversations y dorment) et la planche de sa jauge.
  const SX = 3.6, SZ = -3.0;
  for (const [dx, dy, c] of [[-0.7, 0, '#8A6A4C'], [0.1, 0, '#46606A'], [0.9, 0, '#8A6A4C'], [-0.3, 0.6, '#9C7B58'], [0.5, 0.6, '#8A6A4C']]) {
    place(block(0.75, 0.55, 0.55, c), g, SX + dx, 0.275 + dy, SZ);
    place(block(0.77, 0.06, 0.57, '#D9C29A'), g, SX + dx, 0.5 + dy, SZ);
  }
  const gauge = canvasTexture(320, 140, (ctx, w, h) => paintReserve(ctx, w, h, null));
  textures.push(gauge.tex);
  plane(g, 1.3, 0.57, paperMat(gauge.tex, 0.2), SX + 0.1, 1.9, z0 + 0.06);
  items.push(hitBox(g, 2.4, 2.2, 1.0, SX, 1.0, SZ, { kind: 'reserve' }));
  // Le comptoir de l'hôtesse, face à la porte ; un présentoir de brochures, des palmiers en pot.
  const CX = 1.6, CZ = 0.5;
  place(plankBox(2.6, 1.05, 0.6, '#9C7B58', true), g, CX, 0.525, CZ);
  place(block(2.7, 0.05, 0.7, '#D9C29A'), g, CX, 1.075, CZ);
  place(block(0.3, 0.2, 0.22, '#F4EBD8'), g, CX - 0.8, 1.2, CZ);
  place(cyl(0.1, 0.12, 0.08, C.hibiscus, 10), g, CX + 0.8, 1.14, CZ);
  const hostess = leadSpot(g, CX, CZ - 0.7, 0);
  post(g, x0 + 0.6, 0, 1.7, 2.6, 0.04, '#7E7468', 6);
  ['#E7A9B8', '#9EC1BE', '#B9A9DC', '#F4EBD8'].forEach((c, k) => place(block(0.36, 0.26, 0.03, c), g, x0 + 0.6 + (k % 2 ? 0.2 : -0.2), 0.8 + Math.floor(k / 2) * 0.32, 2.64));
  pottedPalm(g, 5.0, 3.0);
  pottedPalm(g, x0 + 0.5, -0.6, 0.9);

  let reserve = null;
  g.updateMatrixWorld(true);
  const room = {
    group: g, items, readers,
    npcs: [{ role: 'archiviste', spot: hostess }],
    door: R.exit, frame: R.frame,
    // Les quatre lampes des lieux, déplacées ici (decor.js) : comptoir, mur de cartes, table, réserve.
    lights: lamps([[CX, 2.5, CZ, '#FFE3C2', 8], [-1.9, 2.6, -1.2, '#FFF1D8', 9], [TX, 2.3, TZ, '#FFE3C2', 5], [SX, 2.4, -2.4, '#FFF1D8', 5]]),
    slots: CARTES,
    entries: [],
    // Les archives de ce monde, les plus récentes d'abord : une carte postale chacune.
    setVolumes(list) {
      room.entries = list.slice(0, CARTES);
      cards.forEach((x, k) => {
        const e = room.entries[k] || null;
        if (x.id === (e?.id ?? null)) return;
        x.id = e?.id ?? null;
        x.t.redraw((ctx, w, h) => paintCard(ctx, w, h, e));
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
      if (item.kind === 'catalogue') return { name: 'Les brochures', hint: 'Chercher une tâche close : son nom, sa branche, un fichier, un membre, ses conversations', act: ['archives'] };
      if (item.kind === 'reserve') {
        const st = reserve?.stats, s = reserve?.settings;
        return { name: 'La réserve', hint: `${st && s ? `Conversations : ${size(st.convBytes || 0)} sur ${s.maxMB} Mo · ` : ''}clic : réglages des archives`, act: ['reglages'] };
      }
      return null;
    },
    animate() {},
    dispose() { disposeAll(textures); },
  };
  return room;
}
