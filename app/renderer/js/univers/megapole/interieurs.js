// Les intérieurs des quatre lieux de Mégapole. Vus de la ville, les bâtiments sont fermés (lieux.js) ; quand on entre
// dans l'un d'eux, sa pièce est construite ici (buildZone), et libérée quand on en ressort. Comme la ville n'est plus
// dessinée à ce moment-là, la pièce peut être bien plus grande que le bâtiment vu de dehors : toutes sont bâties au
// centre de la scène, une seule à la fois. Chaque pièce a ses postes (six), son aménagement, ses lumières (les lampes
// des lieux, déplacées ici) et ce qui bouge (robot cuisinier, soudure, poissons…). Côté caméra (sud, est), il ne
// reste qu'un muret et la porte : la pièce se voit en coupe.
import * as THREE from 'three';
import { cyl, place, mat, canvasTexture } from '../../kit.js';
import { PLACES } from './fiche.js';
import {
  VIOLET, ROSE, MAGENTA, LILAC, WHITE, neonTex, tilesTex, concreteTex, pegboardTex, kitchenTex, menuTex, posterTex,
  graffitiTex, shutterTex,
} from './peintures.js';
import { block, neon, signPlane, lantern, cables, car, crates, vending, cat, DARK, STEEL, METAL } from './mobilier.js';
import { newDesk, screen, createCabin, monitor, paintScreen, stateRing, leadSpot } from './postes.js';

const V3 = THREE.Vector3;
const H = 3.2; // hauteur sous plafond
const SIZES = { netcafe: [11, 7.5], nouilles: [11, 7], atelier: [12, 8], marche: [12, 8.5] };
const ACCENTS = { netcafe: VIOLET, nouilles: ROSE, atelier: LILAC, marche: MAGENTA };
// La porte de chaque pièce, dans le mur sud (côté caméra) : abscisse de son milieu.
const DOORS = { netcafe: 3.2, nouilles: -3.8, atelier: 2.4, marche: -2.8 };
const doorOf = (cell) => DOORS[PLACES[cell].id];
const WALLS = { netcafe: '#2C2842', nouilles: '#3A2C3E', atelier: '#34323F', marche: '#302A40' };

// L'emprise d'une pièce (centrée sur l'origine) et sa hauteur.
export function roomRect(cell) {
  const [W, D] = SIZES[PLACES[cell].id];
  return { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2, top: H };
}

// Textures et matériaux des pièces : faits une fois, réutilisés à chaque entrée.
const cache = new Map();
const cached = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
const neonSign = (text, color, w = 512, h = 128) => cached(`neon|${text}|${color}|${w}`, () => neonTex(text, color, { w, h })).tex;

function floorPlane(g, key, make, W, D, rep) {
  const tex = cached(`floor|${key}`, () => {
    const t = make();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(W / rep, D / rep);
    return t;
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(W, D), cached(`floormat|${key}`, () => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.12 })));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.004;
  m.receiveShadow = true;
  g.add(m);
}
function decal(g, key, make, w, h, x, y, z, rotY, transparent = false) {
  const tex = cached(`decal|${key}`, make);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), cached(`decalmat|${key}|${transparent}`, () => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, transparent })));
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  g.add(m);
  return m;
}
function sill(g, ax, az, bx, bz, color) {
  const len = Math.hypot(bx - ax, bz - az), along = Math.abs(bx - ax) > Math.abs(bz - az);
  place(block(along ? len : 0.2, 0.3, along ? 0.2 : len, color), g, (ax + bx) / 2, 0.15, (az + bz) / 2);
  place(block(along ? len : 0.22, 0.02, along ? 0.22 : len, '#15131F'), g, (ax + bx) / 2, 0.31, (az + bz) / 2);
}
// Une plante en pot (feuillage facetté, légèrement lumineux sous les néons).
function plant(g, x, z, s = 1, color = '#6D5BAE') {
  place(cyl(0.22 * s, 0.17 * s, 0.4 * s, '#2A2638', 10), g, x, 0.2 * s, z);
  const leaves = mat(color, { flatShading: true, emissive: color, emissiveIntensity: 0.15 });
  for (const [dx, dy, dz, r] of [[0, 0.62, 0, 0.26], [0.12, 0.8, 0.06, 0.18], [-0.1, 0.76, -0.08, 0.2]]) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r * s, 0), leaves);
    m.castShadow = true;
    place(m, g, x + dx * s, dy * s, z + dz * s);
  }
}

// La coque d'une pièce : sol, murs du fond (nord, ouest) avec plinthes et corniches lumineuses, murets et porte côté
// caméra.
function shell(g, cell, { floorKey, floorMake, rep = 2, door }) {
  const id = PLACES[cell].id, r = roomRect(cell), { x0, x1, z0, z1 } = r, W = x1 - x0, D = z1 - z0;
  const accent = ACCENTS[id], wall = WALLS[id];
  floorPlane(g, floorKey, floorMake, W, D, rep);
  place(block(W + 0.4, H, 0.2, wall), g, 0, H / 2, z0 - 0.1);
  place(block(0.2, H, D + 0.4, wall), g, x0 - 0.1, H / 2, 0);
  const glow = (i) => ({ shadow: false, ...neon(accent, i) });
  place(block(W, 0.03, 0.04, accent, glow(1.4)), g, 0, 0.07, z0 + 0.02);
  place(block(0.04, 0.03, D, accent, glow(1.4)), g, x0 + 0.02, 0.07, 0);
  place(block(W, 0.04, 0.05, accent, glow(2.2)), g, 0, H - 0.14, z0 + 0.03);
  place(block(0.05, 0.04, D, accent, glow(2.2)), g, x0 + 0.03, H - 0.14, 0);
  const dw = 1.3, da = door - dw / 2, db = door + dw / 2;
  sill(g, x0 - 0.2, z1 + 0.1, da, z1 + 0.1, wall);
  sill(g, db, z1 + 0.1, x1 + 0.2, z1 + 0.1, wall);
  sill(g, x1 + 0.1, z0 - 0.2, x1 + 0.1, z1 + 0.2, wall);
  place(block(dw, 0.01, 0.6, accent, { shadow: false }), g, door, 0.006, z1 - 0.35);
  // La porte : cadre, battant, néon « SORTIE ». Un clic dessus fait ressortir
  // (main.js) ; elle n'est pas fusionnée avec le reste, pour rester cliquable.
  const exit = new THREE.Group();
  exit.userData.noMerge = true;
  exit.userData.exit = true;
  for (const sx of [-1, 1]) place(block(0.12, 2.4, 0.26, '#1C1A28'), exit, door + sx * (dw / 2 + 0.02), 1.2, z1 + 0.1);
  place(block(dw + 0.16, 0.12, 0.26, '#1C1A28'), exit, door, 2.38, z1 + 0.1);
  place(block(dw - 0.1, 2.28, 0.06, '#26233A'), exit, door, 1.14, z1 + 0.14);
  place(block(0.04, 0.3, 0.05, STEEL), exit, door - dw / 2 + 0.2, 1.1, z1 + 0.19);
  place(block(dw + 0.1, 0.05, 0.08, accent, glow(2.4)), exit, door, 2.47, z1 + 0.18);
  signPlane(exit, neonSign('SORTIE', WHITE, 256, 64), 0.8, 0.2, door, 2.66, z1 + 0.2);
  g.add(exit);
  // Pas userData.exit : main.js prend pour la porte tout objet qui l'a, lui ou un parent (et la pièce entière en est
  // le parent).
  g.userData.exitDoor = exit;
  return { ...r, W, D, accent, doorOut: new V3(door, 0, z1 + 0.9), doorIn: new V3(door, 0, z1 - 0.6) };
}

function finishDesk(desk, task, i, route) {
  desk.slot = i;
  desk.task = task.id;
  desk.cell = task.cell;
  desk.route = route;
  paintScreen(desk, 'off', 0);
  return desk;
}

// ---------- Le netcafé : deux rangées de cabines, salon de tournoi, distributeurs, accueil, serveurs ----------
let gameTex = null;
function netcafe(g, task, cell) {
  const R = shell(g, cell, { floorKey: 'netcafe', floorMake: () => tilesTex(250, 15).tex, door: DOORS.netcafe });
  const { x0, x1, z0, z1 } = R;
  // Les cabines : une rangée contre le mur du fond, l'autre dos à elle, tournée vers la salle.
  const xs = [-4.1, -2.5, -0.9], aisle = -1.1;
  const desks = [];
  xs.forEach((x, k) => desks.push({ desk: createCabin(g, x, z0 + 0.8, 0, { accent: task.color }), k }));
  xs.forEach((x, k) => desks.push({ desk: createCabin(g, x, 0.75, Math.PI, { accent: task.color }), k }));
  // Cloisons vitrées entre les cabines, surmontées d'un néon.
  const glass = mat('#1A1830', { transparent: true, opacity: 0.45, roughness: 0.2 });
  for (const z of [z0 + 0.8, 0.75]) for (const dx of [-4.9, -3.3, -1.7, -0.1]) {
    const p = place(new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.2, 0.9), glass), g, dx, 0.6, z);
    p.renderOrder = 2;
    place(block(0.05, 0.025, 0.9, ROSE, neon(ROSE, 1.6)), g, dx, 1.21, z);
  }
  // Affiches au-dessus des cabines, fresque et enseigne de tournoi sur le mur ouest.
  xs.forEach((x, i) => decal(g, `poster${i}`, () => posterTex(i).tex, 0.5, 0.7, x, 2.25, z0 + 0.01, 0));
  decal(g, 'graff1', () => graffitiTex(1).tex, 3.2, 1.6, x0 + 0.01, 1.7, 1.6, Math.PI / 2, true);
  signPlane(g, neonSign('TOURNOI', MAGENTA, 256, 64), 1.8, 0.45, x0 + 0.02, 2.55, -1.6, Math.PI / 2);
  // Le salon : grand écran du tournoi, canapé, table basse et canettes, manettes.
  gameTex ??= canvasTexture(384, 216, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#2A0E3E'); sky.addColorStop(1, '#0E0A1E');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#E879F9'; for (let i = 0; i < 14; i++) ctx.fillRect(i * 28, h - 40 - ((i * 37) % 60), 22, 200);
    ctx.fillStyle = '#F4F0FF'; ctx.font = 'bold 30px Consolas, monospace'; ctx.textAlign = 'center'; ctx.fillText('ROUND 3', w / 2, 46);
    ctx.fillStyle = '#C4B5FD'; ctx.fillRect(30, 70, 140, 10); ctx.fillStyle = '#F9A8D4'; ctx.fillRect(w - 170, 70, 140, 10);
    ctx.fillStyle = 'rgba(0,0,0,.2)'; for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  }).tex;
  place(block(2.6, 1.5, 0.08, DARK), g, 3.9, 1.75, z0 + 0.05);
  signPlane(g, gameTex, 2.45, 1.36, 3.9, 1.75, z0 + 0.1);
  const sofa = '#4C3E70';
  place(block(2.1, 0.42, 0.8, sofa), g, 3.9, 0.21, -1.25);
  place(block(2.1, 0.5, 0.2, sofa), g, 3.9, 0.62, -0.92);
  for (const s of [-1, 1]) place(block(0.2, 0.62, 0.8, sofa), g, 3.9 + s * 1.05, 0.31, -1.25);
  for (const dx of [-0.55, 0, 0.55]) place(block(0.5, 0.08, 0.6, '#5B4A7A'), g, 3.9 + dx, 0.46, -1.3);
  place(block(1.1, 0.36, 0.55, '#24213A'), g, 3.9, 0.18, -2.3);
  for (const [cx, cz, c] of [[3.6, -2.25, MAGENTA], [3.75, -2.38, LILAC], [4.25, -2.3, ROSE]]) place(cyl(0.035, 0.035, 0.12, c, 8), g, cx, 0.42, cz);
  place(block(0.18, 0.04, 0.1, '#1A1824'), g, 4.0, 0.38, -2.2);
  // Deux distributeurs contre le mur du fond.
  vending(g, 0.75, z0 + 0.42, 0, MAGENTA);
  vending(g, 1.7, z0 + 0.42, 0, LILAC);
  // L'accueil près de la porte : comptoir lumineux, écran de la salle, caisse. Derrière le
  // comptoir, la place du gérant (le référent, netcafeLead).
  const RX = 4.3;
  place(block(0.6, 1.0, 2.0, '#2A2740'), g, RX, 0.5, 1.9);
  place(block(0.66, 0.05, 2.06, '#3B3654'), g, RX, 1.02, 1.9);
  place(block(0.02, 0.03, 2.0, task.color, { shadow: false, ...neon(task.color, 1.8) }), g, RX - 0.31, 0.95, 1.9);
  monitor(g, null, RX + 0.05, 1.32, 1.5, -Math.PI / 2, { state: false, w: 0.5, h: 0.32 });
  place(block(0.3, 0.16, 0.26, '#1A1824'), g, RX, 1.13, 2.4);
  // La baie de serveurs (diodes qui clignotent : animate), un câble au sol, des plantes.
  place(block(0.7, 2.1, 0.62, '#15131F'), g, x0 + 0.45, 1.05, z1 - 0.5);
  // Les diodes : un seul maillage instancié (un seul appel de dessin), chaque diode allumée ou éteinte à son rythme.
  const leds = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.03, 0.01), new THREE.MeshBasicMaterial({ toneMapped: false }), 14);
  const m4 = new THREE.Matrix4(), on = [new THREE.Color(LILAC), new THREE.Color(ROSE)], off = new THREE.Color('#1A1626');
  for (let i = 0; i < 14; i++) {
    leds.setMatrixAt(i, m4.makeTranslation(x0 + 0.55 + (i % 2) * 0.12, 0.3 + Math.floor(i / 2) * 0.24, z1 - 0.81));
    leds.setColorAt(i, on[i % 3 ? 0 : 1]);
  }
  leds.userData.noMerge = true;
  g.add(leds);
  plant(g, x0 + 0.4, 1.9, 1.1, '#7C5CC4');
  plant(g, x1 - 0.4, z0 + 0.4, 1, '#9D74D9');
  const route = (d) => [R.doorOut, R.doorIn, new V3(1.8, 0, 1.8), new V3(1.8, 0, aisle), new V3(d.seat.x, 0, aisle), d.seat.clone()];
  return {
    desks: [...desks.map(({ desk }, i) => finishDesk(desk, task, i, route(desk))), netcafeLead(g, task, R, desks.length)],
    lights: [[-2.5, 2.6, aisle, '#A78BFA', 10], [3.9, 2.4, -1.3, '#E879F9', 8], [4.3, 2.5, 2.1, '#FFD9C2', 7], [-3.9, 2.5, 2.5, '#C4B5FD', 6]],
    rug: { cx: -2.5, cz: -0.55, w: 5.4, d: 4.9 },
    signAt: [-2.5, 0.5, z1 + 0.9],
    animate(t) {
      for (let i = 0; i < 14; i++) leds.setColorAt(i, Math.sin(t * (3 + (i % 5)) + i * 1.7) > 0.2 ? on[i % 3 ? 0 : 1] : off);
      leds.instanceColor.needsUpdate = true;
    },
  };
}

// ---------- Le bar à nouilles : cuisine et son robot, comptoir et tabourets, tables, aquarium, bouteilles ----------
function nouilles(g, task, cell) {
  const R = shell(g, cell, { floorKey: 'nouilles', floorMake: () => tilesTex(320, 17).tex, door: DOORS.nouilles });
  const { x0, x1, z0, z1 } = R;
  // La cuisine contre le mur du fond : carrelage, plan en inox, feux et marmites, hotte, étagères de bols, frigo.
  decal(g, 'kitchen', () => { const t = kitchenTex().tex; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 1.8); return t; }, 9.4, 2.4, -0.8, 1.2, z0 + 0.005, 0);
  const kz = z0 + 0.42;
  place(block(7.6, 0.9, 0.7, '#4A4658'), g, -1.2, 0.45, kz);
  place(block(7.6, 0.04, 0.74, '#9A96AA', { opts: { roughness: 0.3, metalness: 0.6 } }), g, -1.2, 0.92, kz);
  const pots = [[-4.4, 0.22, 0.3], [-3.2, 0.2, 0.26], [-1.9, 0.3, 0.46], [-0.6, 0.22, 0.3], [0.8, 0.2, 0.26], [2.0, 0.26, 0.36]];
  for (const [px, r, h] of pots) {
    place(cyl(r + 0.04, r + 0.04, 0.02, MAGENTA, 16), g, px, 0.95, kz).material = mat(MAGENTA, { emissive: MAGENTA, emissiveIntensity: 1.2 });
    place(cyl(r, r * 0.92, h, '#B8B2C8', 16), g, px, 0.96 + h / 2, kz);
  }
  place(block(7.8, 0.35, 0.8, '#5A566A'), g, -1.2, 2.6, z0 + 0.42);
  place(block(7.6, 0.02, 0.6, WHITE, { shadow: false, ...neon('#FFE8DA', 1.6) }), g, -1.2, 2.42, z0 + 0.42);
  for (const y of [1.55, 1.95]) {
    place(block(7.2, 0.04, 0.26, '#5A566A'), g, -1.4, y, z0 + 0.15);
    for (let i = 0; i < 14; i++) place(cyl(0.1, 0.07, 0.08 + (i % 3) * 0.04, i % 2 ? WHITE : '#E9D5FF', 10), g, -4.8 + i * 0.5, y + 0.06 + (i % 3) * 0.02, z0 + 0.15);
  }
  place(block(0.85, 2.1, 0.72, '#9A96AA', { opts: { roughness: 0.3, metalness: 0.5 } }), g, 3.4, 1.05, kz);
  place(block(0.04, 0.6, 0.04, DARK), g, 3.66, 1.3, kz + 0.38);
  // Le robot cuisinier remue le bouillon (animate).
  const arm = new THREE.Group();
  arm.position.set(-1.35, 0.94, kz - 0.15);
  arm.userData.noMerge = true;
  place(cyl(0.12, 0.14, 0.2, '#6B6680', 12), arm, 0, 0.1, 0);
  const upper = place(new THREE.Group(), arm, 0, 0.2, 0);
  place(block(0.1, 0.6, 0.1, '#C9C4D8'), upper, 0, 0.3, 0);
  place(block(0.12, 0.06, 0.12, VIOLET, neon(VIOLET, 2)), upper, 0, 0.6, 0);
  const fore = place(new THREE.Group(), upper, 0, 0.6, 0);
  place(block(0.5, 0.08, 0.08, '#C9C4D8'), fore, -0.25, 0, 0);
  place(block(0.03, 0.45, 0.03, '#9A96AA'), fore, -0.5, -0.22, 0);
  g.add(arm);
  // Le comptoir des clients, ses lanternes et ses six tabourets (une tablette de commande sert d'écran d'état).
  const counterZ = -1.3, seatZ = -0.55;
  place(block(6.6, 0.72, 0.5, '#3A2A3E'), g, -1.3, 0.36, counterZ);
  place(block(6.7, 0.05, 0.64, '#6A5060'), g, -1.3, 0.745, counterZ);
  place(block(6.6, 0.02, 0.02, task.color, { shadow: false, ...neon(task.color, 1.6) }), g, -1.3, 0.7, counterZ + 0.26);
  for (let i = 0; i < 5; i++) lantern(g, -4.2 + i * 1.45, 2.3, counterZ + 0.1, task.color);
  const xs = [-4.0, -2.85, -1.7, -0.55, 0.6, 1.75];
  const desks = xs.map((x, i) => {
    const desk = newDesk(g, 0, 'MENU');
    place(block(0.1, 0.08, 0.08, DARK), g, x, 0.8, counterZ + 0.05);
    screen(g, desk, 0.34, 0.22, x, 0.9, counterZ + 0.08, { rotX: -0.55 });
    place(cyl(0.19, 0.19, 0.06, '#4C3E70', 14), g, x, 0.48, seatZ);
    place(cyl(0.03, 0.04, 0.46, METAL, 8), g, x, 0.23, seatZ);
    place(cyl(0.14, 0.14, 0.02, METAL, 12), g, x, 0.15, seatZ);
    if (i % 2 === 0) {
      place(cyl(0.11, 0.07, 0.07, '#E6E1FF', 12), g, x + 0.24, 0.8, counterZ + 0.12);
      for (const o of [-0.02, 0.02]) place(block(0.01, 0.01, 0.24, '#2A2030'), g, x + 0.24 + o, 0.85, counterZ + 0.1);
    } else place(cyl(0.04, 0.035, 0.07, WHITE, 10), g, x - 0.22, 0.8, counterZ + 0.14);
    desk.seat = new V3(x, 0, seatZ);
    desk.facing = Math.PI;
    // Les gobelets (fatigue), de l'autre côté de la tablette que le bol ou la tasse.
    desk.cupAt = new V3(i % 2 === 0 ? x - 0.34 : x + 0.2, 0.77, counterZ + 0.12);
    return finishDesk(desk, task, i, [R.doorOut, R.doorIn, new V3(x, 0, 0.35), desk.seat.clone()]);
  });
  // La salle : deux tables rondes et leurs chaises, bols fumants, lanternes au-dessus.
  for (const [tx, tz] of [[3.7, 1.7], [2.0, 2.7]]) {
    place(cyl(0.48, 0.48, 0.04, '#6A5060', 16), g, tx, 0.74, tz);
    place(cyl(0.06, 0.08, 0.72, DARK, 8), g, tx, 0.36, tz);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + 0.4;
      place(cyl(0.17, 0.17, 0.05, '#4C3E70', 12), g, tx + Math.cos(a) * 0.75, 0.46, tz + Math.sin(a) * 0.75);
      place(cyl(0.025, 0.03, 0.44, METAL, 6), g, tx + Math.cos(a) * 0.75, 0.22, tz + Math.sin(a) * 0.75);
    }
    place(cyl(0.11, 0.07, 0.07, '#E6E1FF', 12), g, tx + 0.1, 0.8, tz);
    lantern(g, tx, 2.2, tz, ROSE);
  }
  // L'aquarium sur le mur ouest (poissons : animate), le menu lumineux, l'étagère de bouteilles, le chat porte-bonheur.
  place(block(0.45, 0.85, 1.7, '#15131F'), g, x0 + 0.25, 0.42, 1.5);
  const water = place(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.75, 1.6), new THREE.MeshStandardMaterial({ color: '#2A2550', emissive: '#6B5BC4', emissiveIntensity: 0.9, transparent: true, opacity: 0.75 })), g, x0 + 0.25, 1.22, 1.5);
  water.userData.noMerge = true;
  const fish = [0, 1, 2, 3].map((i) => {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.06, 0.12), new THREE.MeshStandardMaterial({ color: '#000', emissive: [ROSE, MAGENTA, WHITE, LILAC][i], emissiveIntensity: 1.6 }));
    f.userData.noMerge = true;
    g.add(f);
    return f;
  });
  signPlane(g, cached('menu', () => menuTex()).tex, 1.7, 0.85, x0 + 0.01, 2.2, -1.3, Math.PI / 2);
  place(block(0.24, 0.04, 1.6, '#5A566A'), g, x0 + 0.13, 1.9, 3.15);
  for (let i = 0; i < 8; i++) place(cyl(0.04, 0.04, 0.26 + (i % 3) * 0.04, [ROSE, LILAC, '#3B1F6E', WHITE][i % 4], 8), g, x0 + 0.13, 2.05 + (i % 3) * 0.02, 2.5 + i * 0.18);
  const tail = cat(g, 2.15, 0.77, counterZ, -0.4, '#F4F0FF');
  plant(g, x1 - 0.4, z1 - 0.5, 1.1, '#B86FA8');
  desks.push(nouillesLead(g, task, R, desks.length));
  return {
    desks,
    lights: [[-1.2, 2.3, -2.6, '#FFD9C2', 11], [-1.3, 2.2, -0.8, '#F9A8D4', 8], [3.0, 2.3, 2.0, '#FFE4CC', 7], [-4.6, 2.1, 1.5, '#C4B5FD', 5]],
    rug: { cx: -1.15, cz: -0.75, w: 7.4, d: 2.0 },
    signAt: [-1.2, 0.5, z1 + 0.9],
    steam: pots.map(([px, , h]) => new V3(px, 0.96 + h, kz)),
    animate(t) {
      upper.rotation.y = Math.sin(t * 1.4) * 0.5;
      fore.rotation.z = -0.35 + Math.sin(t * 2.8) * 0.12;
      tail.rotation.y = Math.sin(t * 2.2) * 0.6;
      fish.forEach((f, i) => {
        const a = t * (0.4 + i * 0.13) + i * 1.6;
        f.position.set(x0 + 0.25, 1.0 + 0.18 * Math.sin(a * 1.7 + i), 1.5 + Math.sin(a) * 0.65);
        f.rotation.y = Math.cos(a) > 0 ? 0 : Math.PI;
      });
    },
  };
}

// ---------- L'atelier : établis, voiture volante sur son pont, soudure, drone, porte de garage, diagnostic ----------
let diagTex = null;
function bench(parent, task, x, z, rot, i) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  parent.add(g);
  const desk = newDesk(g, rot);
  place(block(1.0, 0.05, 0.6, '#5A5068'), g, 0, 0.76, 0);
  for (const sx of [-0.46, 0.46]) place(block(0.05, 0.74, 0.5, '#3A3448'), g, sx, 0.37, 0);
  place(block(0.36, 0.55, 0.5, '#4A4058'), g, -0.27, 0.38, 0);
  for (const y of [0.25, 0.45, 0.62]) place(block(0.3, 0.01, 0.01, STEEL), g, -0.27, y, 0.255);
  place(block(1.0, 0.7, 0.03, '#2A2535'), g, 0, 1.15, -0.29);
  place(block(0.04, 0.4, 0.04, DARK), g, 0.12, 0.98, -0.22);
  screen(g, desk, 0.46, 0.3, 0.12, 1.2, -0.18, { rotX: -0.1 });
  place(block(0.03, 0.5, 0.03, STEEL), g, 0.42, 1.03, -0.15).rotation.z = 0.3;
  place(block(0.12, 0.06, 0.1, WHITE, neon('#FFF1E6', 1.8)), g, 0.34, 1.26, -0.05);
  if (i % 3 === 0) {
    place(block(0.22, 0.2, 0.2, '#8A8598'), g, -0.25, 0.9, -0.02);
    for (const ex of [-0.05, 0.05]) place(block(0.04, 0.03, 0.01, ROSE, neon(ROSE, 2)), g, -0.25 + ex, 0.93, 0.085);
  } else {
    place(block(0.3, 0.01, 0.2, '#3B2A5A'), g, -0.25, 0.79, 0);
    for (let k = 0; k < 4; k++) place(block(0.04, 0.02, 0.03, k % 2 ? LILAC : '#1A1824'), g, -0.33 + k * 0.05, 0.8, -0.03 + (k % 2) * 0.05);
  }
  place(block(0.08, 0.05, 0.12, '#24213A'), g, 0.05, 0.8, 0.1);
  place(block(0.38, 0.22, 0.2, task.color), g, 0.3, 0.11, -0.12);
  const st = new THREE.Group();
  place(cyl(0.2, 0.2, 0.06, '#2B2840', 12), st, 0, 0.47, 0);
  place(block(0.34, 0.3, 0.04, '#2B2840'), st, 0, 0.75, 0.18);
  place(cyl(0.03, 0.03, 0.44, '#3A3650', 8), st, 0, 0.23, 0);
  place(cyl(0.18, 0.18, 0.02, '#3A3650', 10), st, 0, 0.02, 0);
  place(st, g, 0, 0, 0.8);
  desk.cupAt = new V3(0.24, 0.785, 0.06);
  g.updateMatrixWorld(true);
  desk.seat = g.localToWorld(new V3(0, 0, 0.72));
  desk.facing = rot + Math.PI;
  return desk;
}
function atelier(g, task, cell) {
  const R = shell(g, cell, { floorKey: 'atelier', floorMake: () => concreteTex().tex, rep: 3, door: DOORS.atelier });
  const { x0, x1, z0, z1 } = R;
  const xs = [-5.0, -3.7, -2.4], aisle = -1.6;
  const desks = [
    ...xs.map((x, i) => ({ desk: bench(g, task, x, z0 + 0.6, 0, i) })),
    ...xs.map((x, i) => ({ desk: bench(g, task, x, 0.2, Math.PI, i + 3) })),
  ];
  // Marquage au sol de la zone des établis.
  for (const [a, b, c, d] of [[x0 + 0.15, -2.9, -1.6, -2.9], [x0 + 0.15, 0.9, -1.6, 0.9], [-1.6, -2.9, -1.6, 0.9]]) {
    const along = Math.abs(c - a) > Math.abs(d - b);
    place(block(along ? c - a : 0.06, 0.01, along ? 0.06 : d - b, task.color, { shadow: false }), g, (a + c) / 2, 0.008, (b + d) / 2);
  }
  // Panneau à outils et étagères (têtes de robot aux yeux lumineux) sur le mur ouest.
  decal(g, 'pegboard', () => pegboardTex().tex, 3.6, 1.1, x0 + 0.01, 1.85, 2.1, Math.PI / 2);
  for (const y of [1.0, 1.5]) place(block(0.36, 0.04, 2.6, '#5A566A'), g, x0 + 0.2, y, 2.3);
  for (let i = 0; i < 5; i++) {
    const hz = 1.3 + i * 0.5, y = i % 2 ? 1.04 : 1.54;
    place(block(0.24, 0.22, 0.22, i % 2 ? '#8A8598' : '#6B6680'), g, x0 + 0.2, y + 0.11, hz);
    for (const ex of [-0.05, 0.05]) place(block(0.01, 0.03, 0.04, i % 2 ? ROSE : LILAC, neon(i % 2 ? ROSE : LILAC, 2)), g, x0 + 0.33, y + 0.14, hz + ex);
  }
  // La porte de garage (fermée) et l'enseigne au mur du fond ; l'écran de diagnostic.
  decal(g, 'garage', () => shutterTex(3).tex, 3.4, 2.7, 3.7, 1.35, z0 + 0.01, 0);
  place(block(3.6, 0.2, 0.12, DARK), g, 3.7, 2.8, z0 + 0.06);
  signPlane(g, neonSign('ATELIER', LILAC), 2.4, 0.6, 3.7, 2.95, z0 + 0.14);
  diagTex ??= canvasTexture(320, 200, (ctx, w, h) => {
    ctx.fillStyle = '#0E0C1A'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#C4B5FD'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(40, 130); ctx.lineTo(90, 90); ctx.lineTo(220, 86); ctx.lineTo(280, 120); ctx.lineTo(260, 140); ctx.lineTo(60, 142); ctx.closePath(); ctx.stroke();
    ctx.fillStyle = '#F9A8D4'; for (const x of [80, 240]) { ctx.beginPath(); ctx.arc(x, 146, 14, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#E879F9'; ctx.font = 'bold 18px Consolas, monospace'; ctx.fillText('PROPULSEUR 2 · 63 %', 20, 34);
    ctx.fillStyle = 'rgba(0,0,0,.2)'; for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  }).tex;
  place(block(1.7, 1.08, 0.06, DARK), g, 0.2, 1.75, z0 + 0.04);
  signPlane(g, diagTex, 1.6, 1.0, 0.2, 1.75, z0 + 0.08);
  // Le pont élévateur, la voiture volante, le bras de soudure (étincelles : decor.js).
  const carX = 3.7, carZ = -1.4;
  for (const sx of [-0.7, 0.7]) for (const sz of [-1.35, 1.35]) place(block(0.12, 1.5, 0.12, '#5A566A'), g, carX + sx, 0.75, carZ + sz);
  for (const sx of [-0.55, 0.55]) place(block(0.2, 0.1, 3.0, '#6B6680'), g, carX + sx, 0.88, carZ);
  car(g, carX, 0.93, carZ, 0, '#5E3A7A');
  for (const sz of [-1.75, 1.75]) for (let k = 0; k < 7; k++) place(block(0.28, 0.01, 0.12, k % 2 ? '#15131F' : '#E9E4F5', { shadow: false }), g, carX - 0.9 + k * 0.3, 0.009, carZ + sz);
  const weld = new THREE.Group();
  weld.position.set(carX - 1.0, 0, carZ + 1.75);
  weld.userData.noMerge = true;
  place(cyl(0.16, 0.2, 0.3, '#6B6680', 12), weld, 0, 0.15, 0);
  place(block(0.1, 1.0, 0.1, '#C9C4D8'), weld, 0, 0.75, 0);
  const tip = place(new THREE.Group(), weld, 0, 1.25, 0);
  place(block(0.08, 0.08, 0.55, '#C9C4D8'), tip, 0, 0, -0.27);
  place(block(0.05, 0.05, 0.05, WHITE, neon(WHITE, 3)), tip, 0, -0.02, -0.56);
  g.add(weld);
  // Un drone sur son support (rotors : animate), un chariot à outils, des fûts, des caisses.
  const drone = new THREE.Group();
  drone.position.set(-0.2, 1.05, 2.6);
  drone.userData.noMerge = true;
  place(block(0.42, 0.12, 0.42, '#3B3654'), drone, 0, 0, 0);
  place(block(0.12, 0.04, 0.12, MAGENTA, neon(MAGENTA, 2)), drone, 0, 0.08, 0);
  const rotors = [];
  for (const [dx, dz] of [[-0.32, -0.32], [0.32, -0.32], [-0.32, 0.32], [0.32, 0.32]]) {
    place(block(0.3, 0.03, 0.04, '#6B6680'), drone, dx / 2, 0, dz / 2).rotation.y = Math.atan2(dx, dz);
    const r = place(new THREE.Group(), drone, dx, 0.05, dz);
    place(block(0.36, 0.01, 0.04, '#C9C4D8'), r, 0, 0, 0);
    rotors.push(r);
  }
  g.add(drone);
  place(cyl(0.05, 0.08, 1.0, STEEL, 8), g, -0.2, 0.5, 2.6);
  place(cyl(0.35, 0.35, 0.04, '#3A3650', 12), g, -0.2, 0.02, 2.6);
  place(block(0.55, 0.8, 0.4, '#5B4A7A'), g, 1.1, 0.42, -2.9);
  for (let k = 0; k < 3; k++) place(block(0.5, 0.02, 0.01, STEEL), g, 1.1, 0.25 + k * 0.22, -2.69);
  for (const [dx, dz] of [[0, 0], [0.5, 0.1], [0.25, 0.5]]) place(cyl(0.24, 0.24, 0.85, '#4C3E70', 12), g, x1 - 0.5 - dx, 0.43, z1 - 0.9 + dz);
  crates(g, x0 + 0.8, z1 - 0.6, 4, '#5B4A7A');
  const route = (d) => [R.doorOut, R.doorIn, new V3(0.6, 0, 1.6), new V3(0.6, 0, aisle), new V3(d.seat.x + 0.55, 0, aisle), new V3(d.seat.x + 0.55, 0, d.seat.z), d.seat.clone()];
  return {
    desks: [...desks.map(({ desk }, i) => finishDesk(desk, task, i, route(desk))), atelierLead(g, task, R, desks.length)],
    lights: [[-3.7, 2.7, aisle, '#E6E1FF', 11], [carX, 2.8, carZ, '#FFF1E6', 10], [-4.2, 2.4, 2.6, '#C4B5FD', 5], [3.6, 2.3, 2.6, '#F9A8D4', 6]],
    rug: { cx: -3.7, cz: -1.0, w: 4.6, d: 4.4 },
    signAt: [-3.7, 0.5, z1 + 0.9],
    sparks: new V3(carX - 1.0, 1.2, carZ + 1.2),
    animate(t) {
      tip.rotation.x = Math.sin(t * 0.7) * 0.25;
      rotors.forEach((r, i) => { r.rotation.y = t * (14 + i); });
    },
  };
}

// ---------- Le marché de nuit : six étals autour d'une allée, guirlandes, carriole fumante, coin pour s'asseoir ----------
// Les marchandises d'un étal, selon son numéro : fruits, électronique, fleurs, poisson sur glace, thés, cuisine.
function goods(g, k) {
  const ico = (r, color, x, y, z, e = 0) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), mat(color, { flatShading: true, ...(e ? { emissive: color, emissiveIntensity: e } : {}) }));
    m.castShadow = true;
    return place(m, g, x, y, z);
  };
  if (k === 0) {
    for (const bx of [-0.5, 0, 0.5]) place(block(0.42, 0.12, 0.34, '#6B5A3E'), g, bx, 0.84, -0.05);
    for (let i = 0; i < 6; i++) ico(0.07, '#F472B6', -0.62 + (i % 3) * 0.1, 0.94, -0.12 + Math.floor(i / 3) * 0.12);
    for (let i = 0; i < 9; i++) ico(0.035, '#6D28D9', -0.08 + (i % 3) * 0.06, 0.93 + (i % 2) * 0.03, -0.12 + Math.floor(i / 3) * 0.08);
    for (let i = 0; i < 5; i++) ico(0.06, '#E9D5FF', 0.4 + (i % 3) * 0.1, 0.94, -0.1 + Math.floor(i / 3) * 0.12);
  } else if (k === 1) {
    for (let i = 0; i < 5; i++) place(block(0.18, 0.06 + (i % 2) * 0.05, 0.12, '#1A1824'), g, -0.6 + i * 0.3, 0.82, -0.05);
    for (let i = 0; i < 5; i++) place(block(0.03, 0.02, 0.01, i % 2 ? LILAC : ROSE, neon(i % 2 ? LILAC : ROSE, 2.4)), g, -0.6 + i * 0.3, 0.88, 0.02);
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.02, 6, 14), mat('#2A2030'));
    coil.rotation.x = Math.PI / 2;
    place(coil, g, 0.45, 0.8, -0.15);
  } else if (k === 2) {
    for (let i = 0; i < 4; i++) {
      const bx = -0.55 + i * 0.37;
      place(cyl(0.12, 0.1, 0.24, '#5A566A', 10), g, bx, 0.9, -0.05);
      for (let f = 0; f < 5; f++) ico(0.05, [ROSE, WHITE, LILAC, MAGENTA][(i + f) % 4], bx + Math.sin(f * 1.3) * 0.07, 1.08 + (f % 2) * 0.05, -0.05 + Math.cos(f * 1.3) * 0.07, 0.25);
    }
  } else if (k === 3) {
    place(block(1.3, 0.05, 0.42, '#E6E1FF'), g, 0, 0.81, -0.05);
    for (let i = 0; i < 6; i++) {
      const f = place(block(0.26, 0.04, 0.07, '#B8B2C8', { opts: { roughness: 0.3, metalness: 0.5 } }), g, -0.5 + i * 0.2, 0.855, -0.1 + (i % 2) * 0.1);
      f.rotation.y = 0.5 - (i % 3) * 0.4;
    }
  } else if (k === 4) {
    for (let i = 0; i < 7; i++) {
      const jx = -0.6 + i * 0.2;
      place(cyl(0.06, 0.06, 0.16, [LILAC, WHITE, '#6B5A3E', ROSE][i % 4], 10), g, jx, 0.87, -0.08);
      place(cyl(0.065, 0.065, 0.03, DARK, 10), g, jx, 0.96, -0.08);
    }
  } else {
    const wok = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2.4), mat('#2A2638', { side: THREE.DoubleSide }));
    place(wok, g, -0.3, 1.0, -0.05);
    place(cyl(0.16, 0.16, 0.12, '#3A3648', 10), g, -0.3, 0.84, -0.05);
    for (let i = 0; i < 5; i++) place(block(0.02, 0.02, 0.28, '#6B5A3E'), g, 0.25 + i * 0.06, 0.82, -0.05);
  }
}
function stall(parent, task, x, z, rot, i) {
  const canvasCol = '#' + new THREE.Color(task.color).lerp(new THREE.Color('#0E0C1A'), 0.15).getHexString();
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  parent.add(g);
  const desk = newDesk(g, rot, 'À LOUER');
  place(block(1.6, 0.74, 0.55, '#3E3048'), g, 0, 0.37, 0);
  place(block(1.7, 0.05, 0.62, '#5A4A5E'), g, 0, 0.765, 0);
  place(block(1.6, 0.24, 0.02, task.color), g, 0, 0.55, -0.285);
  goods(g, i);
  for (const sx of [-0.82, 0.82]) place(block(0.06, 2.3, 0.06, STEEL), g, sx, 1.15, 0.3);
  for (let k = 0; k < 6; k++) place(block(0.3, 0.03, 0.95, k % 2 ? WHITE : canvasCol), g, -0.75 + k * 0.3, 2.28, 0.76).rotation.x = -0.24;
  for (let k = 0; k < 6; k++) place(block(0.3, 0.16, 0.02, k % 2 ? WHITE : task.color), g, -0.75 + k * 0.3, 2.18, 0.31);
  for (const sx of [-0.88, 0.88]) lantern(g, sx, 1.98, 0.9, task.color);
  place(block(0.03, 0.4, 0.03, DARK), g, 0, 0.98, 0.0);
  screen(g, desk, 0.52, 0.31, 0, 1.33, 0.0, { double: true });
  place(cyl(0.18, 0.18, 0.05, '#4C3E70', 12), g, 0, 0.47, 0.72);
  place(cyl(0.03, 0.03, 0.45, METAL, 8), g, 0, 0.23, 0.72);
  desk.cupAt = new V3(0.45, 0.79, 0.17);
  g.updateMatrixWorld(true);
  desk.seat = g.localToWorld(new V3(0, 0, 0.72));
  desk.facing = rot + Math.PI;
  return desk;
}
function marche(g, task, cell) {
  const R = shell(g, cell, { floorKey: 'marche', floorMake: () => tilesTex(300, 21).tex, rep: 1.5, door: DOORS.marche });
  const { x0, x1, z0, z1 } = R;
  const xs = [-4.2, -1.4, 1.4], lane = -0.4, gap = -2.8;
  const north = xs.map((x, i) => stall(g, task, x, -2.6, Math.PI, i));
  const south = xs.map((x, i) => stall(g, task, x, 1.8, 0, i + 3));
  // Guirlandes d'ampoules d'un mur à l'autre, au-dessus de l'allée (un seul maillage instancié).
  const lines = [[[x0 + 0.1, 3.0, -1.6], [x1 - 0.1, 3.0, -1.6]], [[x0 + 0.1, 3.0, 0.8], [x1 - 0.1, 3.0, 0.8]], [[x0 + 0.1, 3.0, -2.8], [x1 - 0.1, 3.0, 1.8]], [[x0 + 0.1, 3.0, 1.8], [x1 - 0.1, 3.0, -2.8]]];
  cables(g, lines.map(([a, b]) => [a, b, 0.5]), '#1A1824');
  const lit = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 6, 4), mat('#FFF1E6', { emissive: '#FFE8DA', emissiveIntensity: 2.2 }), lines.length * 15);
  const m4 = new THREE.Matrix4();
  let n = 0;
  for (const [a, b] of lines) for (let i = 1; i < 16; i++) {
    const k = i / 16;
    lit.setMatrixAt(n++, m4.makeTranslation(a[0] + (b[0] - a[0]) * k, 3.0 - Math.sin(Math.PI * k) * 0.5 - 0.06, a[2] + (b[2] - a[2]) * k));
  }
  lit.userData.noMerge = true;
  g.add(lit);
  // Bannières de tissu suspendues, enseigne du marché sur le mur ouest.
  for (const [bx, c] of [[-4.6, ROSE], [-2.0, VIOLET], [0.6, MAGENTA], [3.4, LILAC]]) place(block(0.5, 1.0, 0.02, c), g, bx, 2.3, z0 + 0.03);
  signPlane(g, neonSign('MARCHÉ DE NUIT', ROSE, 768, 128), 3.4, 0.56, x0 + 0.02, 2.5, -0.4, Math.PI / 2);
  decal(g, 'graff4', () => graffitiTex(4).tex, 2.8, 1.4, x0 + 0.01, 1.2, 2.6, Math.PI / 2, true);
  // La carriole de cuisine (vapeur : decor.js), le coin pour s'asseoir, des caisses de fruits.
  const cx = 4.3, cz = lane;
  place(block(1.3, 0.8, 0.7, '#5B2A55'), g, cx, 0.55, cz);
  place(block(1.36, 0.05, 0.76, '#7A4A70'), g, cx, 0.97, cz);
  for (const s of [-1, 1]) {
    const w = place(cyl(0.22, 0.22, 0.06, DARK, 14), g, cx + s * 0.45, 0.22, cz + 0.38);
    w.rotation.x = Math.PI / 2;
  }
  place(cyl(0.2, 0.18, 0.28, '#B8B2C8', 12), g, cx - 0.3, 1.13, cz);
  place(cyl(0.2, 0.18, 0.2, '#B8B2C8', 12), g, cx + 0.25, 1.09, cz);
  for (const s of [-1, 1]) place(block(0.04, 1.2, 0.04, STEEL), g, cx + s * 0.62, 1.6, cz - 0.3);
  for (let k = 0; k < 5; k++) place(block(0.28, 0.03, 0.8, k % 2 ? WHITE : MAGENTA), g, cx - 0.56 + k * 0.28, 2.22, cz).rotation.x = 0.15;
  lantern(g, cx, 1.85, cz + 0.3, ROSE);
  place(cyl(0.32, 0.32, 0.7, '#4C3E70', 12), g, 4.4, 0.35, 2.9);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    place(block(0.42, 0.34, 0.36, '#6B5A3E'), g, 4.4 + Math.cos(a) * 0.75, 0.17, 2.9 + Math.sin(a) * 0.75).rotation.y = a;
  }
  crates(g, x0 + 0.8, z0 + 0.5, 4, '#5B4A7A');
  crates(g, x1 - 0.8, z0 + 0.5, 3, '#6B5A3E');
  plant(g, x0 + 0.4, z1 - 0.5, 1.1, '#9D74D9');
  const routeN = (d, x) => [R.doorOut, R.doorIn, new V3(gap, 0, 3.0), new V3(gap, 0, lane), new V3(x + 1.15, 0, lane), new V3(x + 1.15, 0, d.seat.z), d.seat.clone()];
  const routeS = (d, x) => [R.doorOut, R.doorIn, new V3(x + 1.15, 0, 3.35), new V3(x + 1.15, 0, d.seat.z), d.seat.clone()];
  return {
    desks: [...north.map((d, i) => finishDesk(d, task, i, routeN(d, xs[i]))), ...south.map((d, i) => finishDesk(d, task, i + 3, routeS(d, xs[i]))), marcheLead(g, task, R, 6)],
    lights: [[-1.4, 2.8, lane, '#F9A8D4', 12], [cx, 2.5, cz, '#FFD9C2', 8], [-4.6, 2.5, 2.8, '#C4B5FD', 6], [2.2, 2.6, 3.0, '#E879F9', 6]],
    rug: { cx: -1.4, cz: -0.4, w: 8.6, d: 7.0 },
    signAt: [-1.4, 0.5, z1 + 0.9],
    steam: [new V3(cx - 0.3, 1.3, cz), new V3(cx + 0.25, 1.2, cz)],
  };
}

const ROOMS = { netcafe, nouilles, atelier, marche };

// ---------- Le référent : le responsable de chaque pièce, debout à sa place, sans ordinateur (leadSpot : postes.js) ----------
// Sa tenue vient de la fiche (leads) : gérant, cuisinier, chef d'atelier, placier.
// Au netcafé, le gérant, derrière le comptoir de l'accueil, tourné vers la salle.
function netcafeLead(g, task, R, slot) {
  const desk = leadSpot(g, 4.95, 1.9, -Math.PI / 2);
  return finishDesk(desk, task, slot, [R.doorOut, R.doorIn, new V3(4.95, 0, 3.2), desk.seat.clone()]);
}
// Au bar à nouilles, le cuisinier, derrière le comptoir entre les marmites, face aux clients : on passe par le bout
// est du comptoir pour le rejoindre.
function nouillesLead(g, task, R, slot) {
  const desk = leadSpot(g, 0.1, -2.2, 0);
  return finishDesk(desk, task, slot, [R.doorOut, R.doorIn, new V3(2.45, 0, 0.35), new V3(2.45, 0, -2.2), desk.seat.clone()]);
}
// À l'atelier, le chef d'atelier, au pied de la voiture sur son pont (côté porte), tourné vers les établis ; sa
// servante à outils à côté de lui, à la couleur de la tâche.
function atelierLead(g, task, R, slot) {
  const desk = leadSpot(g, 2.4, 0.9, -Math.PI / 2, {
    extra: (lg, d) => {
      place(block(0.5, 0.86, 0.4, task.color), lg, -0.75, 0.45, 0);
      for (let k = 0; k < 3; k++) place(block(0.44, 0.015, 0.01, STEEL), lg, -0.75, 0.3 + k * 0.22, 0.21);
      place(block(0.52, 0.03, 0.42, '#3A3650'), lg, -0.75, 0.89, 0);
      for (const s of [-1, 1]) place(cyl(0.04, 0.04, 0.03, DARK, 10), lg, -0.75 + s * 0.2, 0.02, 0).rotation.z = Math.PI / 2;
    },
  });
  return finishDesk(desk, task, slot, [R.doorOut, R.doorIn, desk.seat.clone()]);
}
// Au marché, le placier, à l'est des étals (devant la carriole) et tourné vers eux, près de sa caisse de pesée.
function marcheLead(g, task, R, slot) {
  const desk = leadSpot(g, 4.0, 1.2, -Math.PI / 2, {
    extra: (lg, d) => {
      place(block(0.5, 0.42, 0.36, '#6B5A3E'), lg, -0.75, 0.21, -0.2);
      place(block(0.22, 0.05, 0.18, STEEL), lg, -0.75, 0.45, -0.2);
      place(cyl(0.12, 0.1, 0.02, '#C9C4D8', 14), lg, -0.75, 0.5, -0.2);
    },
  });
  return finishDesk(desk, task, slot, [R.doorOut, R.doorIn, new V3(3.1, 0, 3.35), new V3(3.1, 0, 1.2), desk.seat.clone()]);
}

// Le tapis à la couleur de la tâche, bordé d'un néon, sous les postes (opaque : la passe des transparents le masquait).
let rugShape = null, rugEdge = null;
function rug(group, task, { cx, cz, w, d }) {
  const round = (ctx, cw, ch) => { ctx.beginPath(); ctx.roundRect(9, 9, cw - 18, ch - 18, 18); };
  rugShape ??= canvasTexture(310, 220, (ctx, cw, ch) => { ctx.fillStyle = '#FFFFFF'; round(ctx, cw, ch); ctx.fill(); ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 16; ctx.stroke(); }).tex;
  rugEdge ??= canvasTexture(310, 220, (ctx, cw, ch) => {
    ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = '#6E6E6E'; round(ctx, cw, ch); ctx.fill();
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 16; round(ctx, cw, ch); ctx.stroke();
  }).tex;
  const fill = new THREE.Color(task.color).lerp(new THREE.Color('#15131F'), 0.45);
  const edge = new THREE.Color(task.color).lerp(new THREE.Color('#FFFFFF'), 0.25);
  const material = new THREE.MeshStandardMaterial({ color: fill, map: rugShape, alphaTest: 0.5, emissive: edge, emissiveMap: rugEdge, emissiveIntensity: 1.3, roughness: 0.9 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
  m.rotation.x = -Math.PI / 2;
  m.position.set(cx, 0.012, cz);
  m.receiveShadow = true;
  m.userData.noMerge = true;
  group.add(m);
  group.addEventListener('removed', () => material.dispose());
}

// La pièce ouverte, pour decor.js : ses lumières et ce qui bouge.
let current = null;
export const currentRoom = () => current;

// Une tâche s'installe dans le lieu de son emplacement : on y entre, sa pièce est construite (main.js libère le groupe
// en ressortant). La ville n'est alors plus dessinée : la pièce occupe le centre de la scène.
export function buildZone(scene, task) {
  const cell = task.cell;
  const group = new THREE.Group();
  scene.add(group);
  const room = ROOMS[PLACES[cell].id](group, task, cell);
  rug(group, task, room.rug);
  for (const d of room.desks) stateRing(group, d);
  const me = { cell, group, room };
  const door = { at: [doorOf(cell), 3.05, roomRect(cell).z1 + 0.2], hits: [group.userData.exitDoor] };
  current = me;
  group.addEventListener('removed', () => { if (current === me) current = null; });
  const r = room.rug;
  return { task, desks: room.desks, group, center: [r.cx, r.cz], signAt: room.signAt, door };
}

// Le trajet d'une recrue : elle entre par la porte de la pièce et rejoint son poste (le départ fait l'inverse).
export function arrival(desk) {
  const [from, next] = desk.route;
  return { from: from.clone(), facing: Math.atan2(next.x - from.x, next.z - from.z), path: desk.route.slice(1).map((p) => p.clone()) };
}
