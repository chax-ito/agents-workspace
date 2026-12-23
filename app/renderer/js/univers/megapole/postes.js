// Ce que partagent les postes de Mégapole : l'écran d'état (un canevas peint en néon, second canal d'état) et son
// anneau au sol (troisième canal, lisible de loin), la cabine à écrans (netcafé), le fauteuil, et
// les tenues des habitants (dress).
import * as THREE from 'three';
import { box, cyl, place, canvasTexture } from '../../kit.js';
import { STATES } from '../../data.js';
import { VIOLET, ROSE } from './peintures.js';

const DESK = '#2A2740', DARK = '#0B0A12';
const neon = (color, intensity = 2.2) => ({ opts: { emissive: color, emissiveIntensity: intensity } });
const HIT_GEO = new THREE.BoxGeometry(1, 1, 0.16);
const HIT_MAT = new THREE.MeshBasicMaterial();

// Un poste vide : ses écrans et leurs zones cliquables se remplissent ensuite (screen). L'univers peut y ajouter
// cupAt, une place libre sur le plan de travail (repère de group) pour les gobelets du membre fatigué (people.js).
export function newDesk(group, rot, offText = 'LIBRE') {
  return { group, rot, screens: [], hits: [], offText };
}

// Écran d'état de w × h mètres, posé dans parent ; double : une seconde face dos à dos (étal du marché, lisible des
// deux côtés). Toutes les faces d'un poste montrent la même chose.
export function screen(parent, desk, w, h, x, y, z, { rotY = 0, rotX = 0, double = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 154;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false });
  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.set(rotX, rotY, 0, 'YXZ');
  parent.add(holder);
  for (const back of double ? [0, 1] : [0]) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    if (back) { s.rotation.y = Math.PI; s.position.z = -0.004; }
    holder.add(s);
  }
  const hit = new THREE.Mesh(HIT_GEO, HIT_MAT);
  hit.visible = false;
  hit.scale.set(w + 0.04, h + 0.04, 1);
  hit.userData.screenOf = desk;
  holder.add(hit);
  desk.hits.push(hit);
  desk.screens.push({ ctx: canvas.getContext('2d'), tex, w: 256, h: 154 });
  return holder;
}

// Écran à cadre sur pied (netcafé) : le cadre, le pied, puis l'écran d'état ou un tableau de bord fixe.
let sideMat = null;
function sideMaterial() {
  if (sideMat) return sideMat;
  const t = canvasTexture(128, 80, (ctx, w, h) => {
    ctx.fillStyle = '#0E0C1A'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#B9A6FF'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 6) ctx.lineTo(x, 34 - Math.sin(x / 9) * 10 - Math.sin(x / 4) * 4);
    ctx.stroke();
    ctx.fillStyle = ROSE;
    for (let i = 0; i < 6; i++) ctx.fillRect(10 + i * 19, h - 8 - ((i * 13) % 26), 11, (i * 13) % 26 + 4);
    ctx.fillStyle = 'rgba(0, 0, 0, .25)';
    for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  });
  // Matériau partagé, jamais libéré à la clôture d'une tâche (ce n'est pas un MeshBasicMaterial) ni fusionné.
  sideMat = new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#FFFFFF', emissiveMap: t.tex, roughness: 1 });
  return sideMat;
}
export function monitor(g, desk, x, y, z, rotY, { state = true, w = 0.7, h = 0.42 } = {}) {
  const frame = place(box(w, h, 0.04, DARK, { r: 0.012 }), g, x, y, z);
  frame.rotation.y = rotY;
  place(box(0.05, y - 0.78, 0.05, DARK, { r: 0.01 }), g, x, (y + 0.78) / 2 - 0.02, z - 0.02);
  if (!state) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.06, h - 0.05), sideMaterial());
    s.position.set(0, 0, 0.021);
    s.userData.noMerge = true;
    frame.add(s);
    return;
  }
  screen(frame, desk, w - 0.06, h - 0.05, 0, 0, 0.021);
}

// Fauteuil de joueur : assise, haut dossier à bande lumineuse, pied étoile. Dans son repère, on s'y assied face à -z.
export function gamingChair(parent, x, z, rot = 0, band = VIOLET) {
  const ch = new THREE.Group();
  place(box(0.5, 0.08, 0.5, '#2B2840'), ch, 0, 0.46, 0);
  place(box(0.52, 0.82, 0.08, '#2B2840'), ch, 0, 0.92, 0.25);
  place(box(0.14, 0.7, 0.01, band, neon(band, 0.8)), ch, 0, 0.94, 0.295);
  place(cyl(0.03, 0.03, 0.4, '#3A3650', 8), ch, 0, 0.23, 0);
  place(box(0.55, 0.03, 0.06, '#3A3650', { r: 0.01 }), ch, 0, 0.03, 0);
  place(box(0.06, 0.03, 0.55, '#3A3650', { r: 0.01 }), ch, 0, 0.03, 0);
  ch.position.set(x, 0, z);
  ch.rotation.y = rot;
  parent.add(ch);
  return ch;
}

// Une cabine à écrans. Dans son repère, le bureau est centré en 0, la personne s'assied en z = +0.72 et regarde
// vers -z : un écran d'état et deux tableaux de bord.
export function createCabin(parent, x, z, rot, { accent = VIOLET, width = 1.42 } = {}) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  parent.add(g);
  const desk = newDesk(g, rot);
  desk.width = width;
  // La place des gobelets (fatigue) : sur le plateau, entre la souris et l'écran de droite.
  desk.cupAt = new THREE.Vector3(Math.min(0.43, width / 2 - 0.25), 0.74, 0.1);

  place(box(width, 0.04, 0.6, DESK, { r: 0.01 }), g, 0, 0.72, 0);
  place(box(width, 0.012, 0.012, VIOLET, neon(VIOLET, 1.6)), g, 0, 0.7, 0.3);
  place(box(width - 0.1, 0.6, 0.03, '#15131F', { r: 0.008 }), g, 0, 0.4, -0.27);
  for (const s of [-1, 1]) place(box(0.04, 0.7, 0.55, '#15131F', { r: 0.008 }), g, s * (width / 2 - 0.04), 0.35, 0);
  monitor(g, desk, 0, 1.14, -0.18, 0);
  monitor(g, desk, -0.6, 1.1, -0.08, 0.55, { state: false, w: 0.5, h: 0.32 });
  monitor(g, desk, 0.6, 1.1, -0.08, -0.55, { state: false, w: 0.5, h: 0.32 });
  place(box(0.44, 0.02, 0.14, '#24213A', { r: 0.006 }), g, 0, 0.75, 0.1);
  place(box(0.42, 0.004, 0.012, VIOLET, neon(VIOLET, 1.2)), g, 0, 0.762, 0.165);
  place(box(0.06, 0.02, 0.1, '#24213A', { r: 0.01 }), g, 0.32, 0.75, 0.12);
  // La canette, à la couleur de la tâche.
  place(cyl(0.035, 0.035, 0.12, accent, 10), g, -width / 2 + 0.2, 0.8, 0.12);
  gamingChair(g, 0, 0.8);

  g.updateMatrixWorld(true);
  desk.seat = g.localToWorld(new THREE.Vector3(0, 0, 0.72));
  desk.facing = rot + Math.PI;
  return desk;
}

// Le poste du référent : pas d'ordinateur. C'est le responsable du lieu, debout à sa place (derrière le comptoir, à
// l'accueil, près de la voiture sur son pont…), tourné vers facing (0 : vers +z). Pour le Bureau, un poste comme un
// autre (seat, facing, anneau d'état au sol) mais sans écran : son état se lit à son anneau, à son étiquette et à ses
// gestes. extra(g, desk) : le décor qui va avec, dans un repère centré sur sa place et tourné comme lui (devant : +z).
export function leadSpot(parent, x, z, facing, { extra } = {}) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = facing;
  parent.add(g);
  const desk = newDesk(g, facing, 'RÉFÉRENT');
  Object.assign(desk, { lead: true, stand: true, seat: new THREE.Vector3(x, 0, z), facing });
  extra?.(g, desk);
  return desk;
}

// L'écran d'un poste, en néon : code qui défile (au travail), alerte (attend), croix (bloqué), coche (terminé),
// économiseur (inactif), et le mot du lieu sur un poste libre (desk.offText). accent : couleur du dépôt (bandeau).
export function paintScreen(desk, state, t, accent = null) {
  // Économie : un écran fixe (attente, blocage, terminé, libre) n'est redessiné et renvoyé à la carte graphique que
  // quand il change ; seuls le code qui défile et l'économiseur s'animent.
  const key = `${state}|${accent}|${desk.offText}`;
  if (state !== 'working' && state !== 'idle' && desk.painted === key) return;
  desk.painted = key;
  // L'anneau au sol prend la couleur de l'état du membre ; il s'éteint quand le poste est libre.
  if (desk.ring) {
    desk.ring.visible = state !== 'off' && !!STATES[state];
    if (desk.ring.visible) desk.ring.material.color.set(STATES[state].color);
  }
  for (const s of desk.screens) {
    const { ctx, w, h } = s;
    ctx.fillStyle = { working: '#120F22', waiting: '#120F22', error: '#22101A', done: '#0E1A1A', idle: '#14121F', off: '#09080F' }[state] || '#09080F';
    ctx.fillRect(0, 0, w, h);
    if (accent && state !== 'off') { ctx.fillStyle = accent; ctx.fillRect(0, 0, w, 10); }
    if (state === 'working') {
      const scroll = Math.floor(t * 22) % 16;
      for (let i = 0; i < 11; i++) {
        const y = 10 + i * 14 - scroll;
        const seed = (i + Math.floor(t * 22 / 16)) * 7919;
        ctx.fillStyle = ['#B9A6FF', '#E6E1FF', '#8F86C9', ROSE][seed % 4];
        ctx.fillRect(14 + (seed % 3) * 14, y, 50 + (seed % 120), 6);
      }
      if (Math.floor(t * 2) % 2) { ctx.fillStyle = '#E6E1FF'; ctx.fillRect(14, h - 22, 10, 14); }
    } else if (state === 'waiting') {
      ctx.fillStyle = '#FFD23F';
      ctx.beginPath(); ctx.moveTo(w / 2, 30); ctx.lineTo(w / 2 + 44, 116); ctx.lineTo(w / 2 - 44, 116); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#120F22';
      ctx.fillRect(w / 2 - 5, 58, 10, 30); ctx.fillRect(w / 2 - 5, 96, 10, 10);
    } else if (state === 'error') {
      ctx.fillStyle = '#F2622E';
      for (let i = 0; i < 4; i++) ctx.fillRect(18, 22 + i * 18, 60 + i * 30, 7);
      ctx.lineWidth = 12; ctx.strokeStyle = '#F2622E'; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(176, 66); ctx.lineTo(224, 114); ctx.moveTo(224, 66); ctx.lineTo(176, 114); ctx.stroke();
    } else if (state === 'done') {
      ctx.lineWidth = 16; ctx.strokeStyle = '#12B886'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(86, 80); ctx.lineTo(116, 108); ctx.lineTo(172, 48); ctx.stroke();
    } else if (state === 'idle') {
      const x = 70 + Math.sin(t * 0.6) * 50, y = 75 + Math.cos(t * 0.45) * 30;
      ctx.strokeStyle = '#6D5BAE'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(x, y, 18, 0, Math.PI * 2); ctx.stroke();
    } else if (state === 'off') {
      ctx.fillStyle = '#4A4278';
      ctx.font = `bold ${desk.offText.length > 6 ? 26 : 32}px Consolas, "Cascadia Mono", monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(desk.offText, w / 2, h / 2);
    }
    ctx.fillStyle = 'rgba(0, 0, 0, .18)';
    for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
    s.tex.needsUpdate = true;
  }
}

// Anneau au sol d'un poste (voir paintScreen) : une texture blanche partagée, teintée par la couleur du matériau.
let ringTex = null;
const RING_GEO = new THREE.PlaneGeometry(1.15, 1.15);
export function stateRing(parent, desk) {
  ringTex ??= canvasTexture(128, 128, (ctx, w) => {
    const c = w / 2, g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, 'rgba(255,255,255,.30)');
    g.addColorStop(0.6, 'rgba(255,255,255,.14)');
    g.addColorStop(0.7, 'rgba(255,255,255,1)');
    g.addColorStop(0.84, 'rgba(255,255,255,1)');
    g.addColorStop(0.93, 'rgba(255,255,255,.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, w);
  }).tex;
  const m = new THREE.Mesh(RING_GEO, new THREE.MeshBasicMaterial({
    map: ringTex, color: '#000000', transparent: true, depthWrite: false, toneMapped: false, fog: false,
  }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(desk.seat.x, 0.03, desk.seat.z);
  m.renderOrder = 1;
  m.visible = false;
  m.castShadow = m.receiveShadow = false;
  m.userData.noMerge = true;
  parent.add(m);
  desk.ring = m;
  desk.painted = null;
  return m;
}

// Tenues : les personnages en blocs du Bureau, avec un ou deux détails cyberpunk. Pour tous, un liseré lumineux sur
// la veste (couleur look.led). Selon le profil : visière lumineuse (Opus), casque audio à diodes (Sonnet), capuche
// relevée et masque filtrant (Haiku). Le chef : long manteau, col montant, lunettes miroir.
const led = (look) => look.led || '#F9A8D4';
export function dress({ head, upper }, look) {
  const trim = look.trim || '#2B2840';
  place(box(0.03, 0.42, 0.012, led(look), { r: 0.006, ...neon(led(look), 1.8) }), upper, 0.13, 0.36, 0.14);
  // Le référent porte la tenue de son lieu (people.js) : pas d'accessoire de profil par-dessus.
  if (look.lead) return;
  if (look.role === 'boss') {
    place(box(0.52, 1.0, 0.05, '#15131F', { r: 0.02 }), upper, 0, 0.14, -0.165);
    place(box(0.58, 0.18, 0.33, '#15131F', { r: 0.03 }), upper, 0, 0.66, -0.01);
    place(box(0.42, 0.07, 0.03, '#C9CCD8', { r: 0.01, opts: { roughness: 0.12, metalness: 0.9 } }), head, 0, 0.25, 0.225);
    return;
  }
  if (look.role === 'junior') {
    place(box(0.53, 0.08, 0.5, trim, { r: 0.03 }), head, 0, 0.5, -0.02);
    place(box(0.53, 0.46, 0.08, trim, { r: 0.03 }), head, 0, 0.28, -0.25);
    for (const s of [-1, 1]) place(box(0.05, 0.42, 0.44, trim, { r: 0.02 }), head, s * 0.265, 0.3, -0.03);
    place(box(0.26, 0.09, 0.04, '#1A1826', { r: 0.02 }), head, 0, 0.11, 0.225);
    for (const s of [-1, 0, 1]) place(box(0.025, 0.025, 0.01, led(look), neon(led(look), 2.2)), head, s * 0.07, 0.11, 0.247);
    return;
  }
  place(box(0.44, 0.14, 0.12, trim, { r: 0.03 }), upper, 0, 0.62, -0.17);
  if (look.role === 'senior') {
    place(box(0.47, 0.085, 0.05, led(look), { r: 0.015, ...neon(led(look), 1.6) }), head, 0, 0.25, 0.215);
    for (const s of [-1, 1]) place(box(0.04, 0.07, 0.2, '#15131F', { r: 0.01 }), head, s * 0.235, 0.25, 0.11);
  } else {
    place(box(0.5, 0.045, 0.1, '#15131F', { r: 0.015 }), head, 0, 0.51, 0);
    for (const s of [-1, 1]) {
      place(box(0.07, 0.17, 0.15, '#15131F', { r: 0.02 }), head, s * 0.255, 0.26, 0);
      place(box(0.075, 0.04, 0.05, led(look), { r: 0.01, ...neon(led(look), 2) }), head, s * 0.26, 0.3, 0);
    }
  }
}
