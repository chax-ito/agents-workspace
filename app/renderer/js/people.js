// Personnages en blocs arrondis (style « jouet voxel », original) et leurs postures par état.
import * as THREE from 'three';
import { box, cyl, place, bakeMerge, mat, canvasTexture } from './kit.js';

const SCALE = 0.9;
const SIT_HIPS = 0.5 / SCALE;
const STAND_HIPS = 0.78;

// dress (optionnel, fourni par l'univers) : ajoute des accessoires (chapeau, capuche, visière…) aux parties du
// corps, avant leur fusion en maillages : dress({ head, upper, arms, legs }, look). look.role : profil du membre
// (senior, poly, junior) ou 'boss' pour le chef.
export function createPerson(look, dress = null) {
  const root = new THREE.Group();
  root.scale.setScalar(SCALE);
  const hips = place(new THREE.Group(), root, 0, STAND_HIPS, 0);

  const legs = [-1, 1].map((s) => {
    const thigh = place(new THREE.Group(), hips, s * 0.11, 0, 0);
    const knee = place(new THREE.Group(), thigh, 0, -0.4, 0);
    place(box(0.2, 0.42, 0.22, look.pants, { r: 0.04 }), thigh, 0, -0.2, 0);
    place(box(0.19, 0.32, 0.21, look.pants, { r: 0.04 }), knee, 0, -0.16, 0);
    place(box(0.2, 0.08, 0.28, '#2A2E35', { r: 0.03 }), knee, 0, -0.34, 0.03);
    return { side: s, thigh, knee };
  });

  const upper = place(new THREE.Group(), hips, 0, 0, 0);
  const arms = [-1, 1].map((s) => ({ side: s, arm: place(new THREE.Group(), upper, s * 0.33, 0.6, 0) }));
  const head = place(new THREE.Group(), upper, 0, 0.66, 0);

  place(box(0.48, 0.64, 0.27, look.shirt, { r: 0.06 }), upper, 0, 0.33, 0);
  if (look.boss) {
    place(box(0.16, 0.2, 0.02, '#F4F3EF', { r: 0.01 }), upper, 0, 0.55, 0.137);
    place(box(0.06, 0.34, 0.02, '#8C2F39', { r: 0.01 }), upper, 0, 0.42, 0.15);
  }
  for (const { arm } of arms) {
    place(box(0.16, 0.48, 0.18, look.shirt, { r: 0.05 }), arm, 0, -0.22, 0);
    place(box(0.14, 0.13, 0.16, look.skin, { r: 0.04 }), arm, 0, -0.51, 0);
  }
  place(box(0.44, 0.44, 0.42, look.skin, { r: 0.07 }), head, 0, 0.22, 0);
  place(box(0.47, 0.13, 0.45, look.hair, { r: 0.05 }), head, 0, 0.42, -0.005);
  const backLen = look.hairStyle === 'long' ? 0.5 : 0.28;
  place(box(0.47, backLen, 0.1, look.hair, { r: 0.04 }), head, 0, 0.42 - backLen / 2, -0.19);
  if (look.hairStyle === 'bun') place(box(0.2, 0.18, 0.2, look.hair, { r: 0.07 }), head, 0, 0.52, -0.14);
  for (const s of [-1, 1]) place(box(0.065, 0.085, 0.02, '#1F2330', { r: 0.012 }), head, s * 0.1, 0.24, 0.215);
  place(box(0.12, 0.025, 0.02, '#9C5B4E', { r: 0.008 }), head, 0, 0.12, 0.215);
  if (look.lead) wear({ head, upper, hand: arms[1].arm }, look);
  dress?.({ head, upper, arms: arms.map((a) => a.arm), legs: legs.map((l) => ({ thigh: l.thigh, knee: l.knee })) }, look);

  // Chaque partie rigide (tête, torse, bras, cuisses, jambes) devient un seul maillage : environ 8 appels de dessin par personnage au lieu de 19.
  for (const g of [upper, head, ...arms.map((a) => a.arm), ...legs.flatMap((l) => [l.thigh, l.knee])]) {
    bakeMerge(g.children.filter((c) => c.isMesh), g);
  }

  const anchor = place(new THREE.Object3D(), root, 0, 2.2, 0);

  const person = {
    root, hips, upper, head, legs, arms, anchor,
    mode: 'sit', state: 'idle', stateSince: 0, path: null, speed: 2.4, phase: Math.random() * 6,
    j: { hipsY: SIT_HIPS, hipsX: 0, upperX: 0, headX: 0, headY: 0, thigh: [-Math.PI / 2, -Math.PI / 2], knee: [Math.PI / 2, Math.PI / 2], armX: [-0.4, -0.4], armZ: [0, 0] },
  };
  root.traverse((o) => { o.userData.person = person; });
  return person;
}

// La tenue du référent (look.lead) : celle de responsable du lieu, donnée par l'univers (fiche, leads). Par-dessus
// le haut (shirt) et le bas (pants) de sa tenue : hat (toque, kepi, casque, casquette, micro), hatColor, apron
// (couleur du tablier), vest (gilet), coat (long manteau), stripes (bandes réfléchissantes), tie (cravate), bowtie
// (nœud papillon), et en main prop (louche, planchette, palette, cle, torchon, feutre), propColor.
const LIGHT = '#F4F3EF', DARKER = '#1F2330';
function wear({ head, upper, hand }, g) {
  const hat = g.hatColor || DARKER;
  switch (g.hat) {
    case 'toque':
      place(cyl(0.235, 0.235, 0.07, LIGHT, 18), head, 0, 0.5, 0);
      place(cyl(0.27, 0.22, 0.3, LIGHT, 18), head, 0, 0.68, 0);
      break;
    case 'kepi':
      place(cyl(0.22, 0.245, 0.16, hat, 18), head, 0, 0.53, 0);
      place(cyl(0.248, 0.248, 0.035, g.hatBand || '#E0A526', 18), head, 0, 0.49, 0);
      place(box(0.3, 0.025, 0.15, DARKER, { r: 0.01 }), head, 0, 0.47, 0.25);
      break;
    case 'casque':
      place(cyl(0.2, 0.26, 0.17, hat, 18), head, 0, 0.56, 0);
      place(cyl(0.31, 0.31, 0.03, hat, 18), head, 0, 0.48, 0.02);
      place(box(0.06, 0.04, 0.42, hat, { r: 0.015 }), head, 0, 0.65, 0);
      break;
    case 'casquette':
      place(cyl(0.235, 0.24, 0.1, hat, 18), head, 0, 0.51, 0);
      place(box(0.28, 0.025, 0.2, hat, { r: 0.01 }), head, 0, 0.47, 0.27);
      break;
    case 'micro':
      place(box(0.5, 0.04, 0.07, DARKER, { r: 0.015 }), head, 0, 0.5, 0);
      for (const s of [-1, 1]) place(box(0.06, 0.15, 0.13, DARKER, { r: 0.02 }), head, s * 0.25, 0.27, 0);
      place(box(0.025, 0.025, 0.2, DARKER, { r: 0.008 }), head, -0.22, 0.16, 0.13);
      place(box(0.04, 0.04, 0.04, hat, { r: 0.01 }), head, -0.17, 0.15, 0.23);
      break;
    default:
  }
  if (g.coat) {
    place(box(0.52, 0.98, 0.3, g.coat, { r: 0.05 }), upper, 0, 0.17, 0);
    place(box(0.54, 0.12, 0.32, g.coat, { r: 0.04 }), upper, 0, 0.62, -0.01);
  }
  if (g.vest) {
    place(box(0.5, 0.52, 0.29, g.vest, { r: 0.05 }), upper, 0, 0.36, 0);
    if (g.stripes) for (const y of [0.24, 0.42]) place(box(0.51, 0.035, 0.3, '#E8EAEE', { r: 0.01 }), upper, 0, y, 0);
  }
  if (g.apron) {
    place(box(0.42, 0.82, 0.02, g.apron, { r: 0.01 }), upper, 0, 0.08, 0.15);
    place(box(0.03, 0.2, 0.02, g.apron, { r: 0.008 }), upper, -0.13, 0.55, 0.14).rotation.z = -0.35;
    place(box(0.03, 0.2, 0.02, g.apron, { r: 0.008 }), upper, 0.13, 0.55, 0.14).rotation.z = 0.35;
  }
  if (g.tie) {
    place(box(0.16, 0.22, 0.02, LIGHT, { r: 0.01 }), upper, 0, 0.53, g.vest || g.coat ? 0.16 : 0.137);
    place(box(0.06, 0.34, 0.02, g.tie, { r: 0.01 }), upper, 0, 0.42, g.vest || g.coat ? 0.17 : 0.15);
  }
  if (g.bowtie) place(box(0.17, 0.06, 0.03, g.bowtie, { r: 0.012 }), upper, 0, 0.6, g.vest ? 0.165 : 0.15);
  // L'objet qu'il tient, dans la main droite (le long du bras : il suit ses gestes).
  const c = g.propColor || '#5A6170';
  switch (g.prop) {
    case 'louche':
      place(box(0.025, 0.4, 0.025, '#C9CDD4', { r: 0.008 }), hand, 0, -0.68, 0.06);
      place(cyl(0.07, 0.05, 0.06, '#C9CDD4', 12), hand, 0, -0.9, 0.06);
      break;
    case 'planchette':
      place(box(0.2, 0.27, 0.02, '#8A6A48', { r: 0.008 }), hand, 0, -0.66, 0.1);
      place(box(0.16, 0.2, 0.005, LIGHT, { r: 0 }), hand, 0, -0.67, 0.112);
      break;
    case 'palette':
      place(box(0.025, 0.3, 0.025, '#2A2E35', { r: 0.008 }), hand, 0, -0.66, 0.06);
      place(cyl(0.1, 0.1, 0.02, c, 16), hand, 0, -0.86, 0.06).rotation.x = Math.PI / 2;
      break;
    case 'cle':
      place(box(0.035, 0.3, 0.02, '#A9AFB9', { r: 0.008 }), hand, 0, -0.68, 0.06);
      place(box(0.1, 0.06, 0.02, '#A9AFB9', { r: 0.01 }), hand, 0, -0.84, 0.06);
      break;
    case 'torchon':
      place(box(0.13, 0.24, 0.015, c, { r: 0.006 }), hand, 0, -0.68, 0.08);
      break;
    case 'feutre':
      place(cyl(0.018, 0.018, 0.14, c, 8), hand, 0, -0.6, 0.09).rotation.x = Math.PI / 2;
      break;
    default:
  }
}

// smooth : la personne arrive en marchant et pivote doucement vers son bureau au lieu de tourner d'un coup.
// Un poste debout (desk.stand, celui du référent) : elle y reste debout et gesticule au lieu de taper.
// desk.pose (une place de pause) : 'lie', allongée sur le dos, les pieds vers facing (serviette, hamac) ; 'recline',
// adossée, les jambes allongées (transat).
export function seat(person, desk, smooth = false) {
  person.root.position.copy(desk.seat);
  if (smooth) person.faceTarget = desk.facing;
  else { person.root.rotation.y = desk.facing; person.faceTarget = null; }
  person.mode = desk.stand ? 'post' : 'sit';
  person.pose = desk.pose || null;
}

export function setState(person, state, t) {
  if (person.state !== state) { person.state = state; person.stateSince = t; }
}

export function walk(person, points, onArrive) {
  person.mode = 'walk';
  person.pose = null;
  person.path = points.map((p) => p.clone());
  person.onArrive = onArrive;
}

// Debout, hors de son poste (en pause dehors) : tourné vers facing, il y fait son activité (setActivity).
export function stand(person, facing, smooth = true) {
  person.mode = 'stand';
  if (smooth) person.faceTarget = facing;
  else { person.root.rotation.y = facing; person.faceTarget = null; }
}

// ---------- Les activités de pause et leurs accessoires ----------
// smoke : une cigarette dont le bout rougeoie quand il tire dessus, et la fumée qu'il souffle ; music : un casque, il
// bat la mesure ; phone : la tête penchée sur son téléphone, l'écran allumé ; tag : une bombe de peinture dans chaque
// main. Pour le tag, person.reach (un point de la scène) est là où il peint : son bras le suit ; sans reach, il se
// recule et regarde son œuvre, les bras croisés. opts.color : la couleur de la bombe.
// Aux Alizés : coco, une noix de coco à la paille (et sa petite ombrelle, opts.color), qu'il sirote ; sand, à genoux,
// une pelle à la main (opts.second : sa couleur), il bâtit un château de sable (reach : là où il tasse le sable ; sans reach,
// debout, il le regarde) ; swim, une bouée autour de la taille, il flotte ; fish, assis, sa canne à pêche, le fil et
// le bouchon sur l'eau ; volley, en garde, les bras prêts à renvoyer le ballon (person.hitAt : quand il le touche).
// L'objet tenu suit le bras ; il est réorienté à chaque image (le bras est rigide, pas de poignet) pour rester dans
// le bon sens : la cigarette vers l'avant, l'écran du téléphone vers son visage.
const PROP_HAND = 1; // la main qui tient l'objet (celle des objets du référent)
const Q = new THREE.Quaternion(), E = new THREE.Euler();
// Une bouffée (fumée de cigarette, vapeur du café) : un disque flou, partagé.
let puffTex = null;
const puffTexture = () => canvasTexture(64, 64, (ctx, w) => {
  const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(0.5, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, w);
}).tex;
export function setActivity(person, kind, t = 0, opts = {}) {
  clearProps(person);
  person.activity = kind || null;
  person.actSince = t;
  person.reach = null;
  if (!kind) return;
  const hand = person.arms[PROP_HAND].arm, other = person.arms[1 - PROP_HAND].arm;
  const own = (m) => { person.props.push(m); return m; };
  const props = (person.propParts = {});
  if (kind === 'smoke') {
    // La cigarette (le long de son axe y) et son bout, dont la lueur varie (matériau propre).
    const cig = own(new THREE.Group());
    place(cig, hand, 0, -0.56, 0.02);
    place(cyl(0.013, 0.013, 0.1, '#EDE8E0', 8), cig, 0, 0.05, 0);
    props.tip = new THREE.MeshStandardMaterial({ color: '#3A2A22', emissive: '#FF6A2A', emissiveIntensity: 0.6 });
    place(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.018, 8), props.tip), cig, 0, 0.105, 0);
    props.hold = { obj: cig, q: new THREE.Quaternion().setFromEuler(E.set(Math.PI / 2 + 0.25, 0, 0)) };
    // Trois bouffées de fumée, dans le repère du personnage.
    puffTex ??= puffTexture();
    props.puffs = [0, 1, 2].map(() => {
      const s = own(new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: '#D9D5E6', transparent: true, depthWrite: false, opacity: 0 })));
      s.visible = false;
      s.raycast = () => {};
      person.root.add(s);
      return s;
    });
  } else if (kind === 'music') {
    // Le casque, par-dessus le reste (un peu plus grand que celui des profils qui en portent déjà un).
    const hp = own(new THREE.Group());
    place(hp, person.head, 0, 0, 0);
    place(box(0.54, 0.05, 0.11, '#1A1826', { r: 0.02 }), hp, 0, 0.53, 0);
    for (const s of [-1, 1]) {
      place(box(0.09, 0.2, 0.18, '#1A1826', { r: 0.03 }), hp, s * 0.275, 0.27, 0);
      place(box(0.02, 0.1, 0.1, opts.color || '#7FE7FF', { r: 0.008, opts: { emissive: opts.color || '#7FE7FF', emissiveIntensity: 1.8 } }), hp, s * 0.325, 0.27, 0);
    }
  } else if (kind === 'phone') {
    const ph = own(new THREE.Group());
    place(ph, hand, 0, -0.58, 0.03);
    place(box(0.08, 0.15, 0.014, opts.color || '#E9E4F5', { r: 0.008 }), ph, 0, 0, 0);
    place(box(0.068, 0.128, 0.004, '#0E1420', { r: 0.002, opts: { emissive: '#9FD8FF', emissiveIntensity: 1.5 } }), ph, 0, 0, 0.008);
    // L'écran vers son visage : vers le haut et vers lui.
    props.hold = { obj: ph, q: new THREE.Quaternion().setFromEuler(E.set(-2.25, 0, 0)) };
  } else if (kind === 'coffee') {
    // La pause café (à son poste) : un mug fumant, qu'il porte à sa bouche à petites gorgées.
    const mug = own(new THREE.Group());
    place(mug, hand, 0, -0.6, 0.04);
    const color = opts.color || '#F4F3EF';
    place(cyl(0.045, 0.04, 0.11, color, 12), mug, 0, 0, 0);
    place(cyl(0.038, 0.038, 0.004, '#3B2618', 12), mug, 0, 0.054, 0);
    place(box(0.018, 0.06, 0.05, color, { r: 0.008 }), mug, 0.055, 0, 0);
    props.hold = { obj: mug, q: new THREE.Quaternion() };
    puffTex ??= puffTexture();
    props.steam = [0, 1].map(() => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: '#EDEBF5', transparent: true, depthWrite: false, opacity: 0 }));
      s.raycast = () => {};
      mug.add(s);
      return s;
    });
  } else if (kind === 'coco') {
    // La noix de coco, sa paille, sa petite ombrelle ; il la tient droite, un peu penchée vers lui.
    const nut = own(new THREE.Group());
    place(nut, hand, 0, -0.62, 0.05);
    // (Une noix verte, sa calotte coupée : on la lit mieux contre la main qu'une noix brune.)
    const shell = place(new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), mat('#8C9A55', { flatShading: true })), nut, 0, 0, 0);
    shell.scale.y = 0.9;
    place(cyl(0.062, 0.062, 0.008, '#EFE6D2', 12), nut, 0, 0.08, 0);
    const straw = place(cyl(0.008, 0.008, 0.19, '#E7A9B8', 6), nut, 0.025, 0.15, 0);
    straw.rotation.z = -0.25;
    const umb = place(new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.04, 8), mat(opts.color || '#B9A9DC')), nut, -0.035, 0.18, 0);
    umb.rotation.z = 0.3;
    props.hold = { obj: nut, q: new THREE.Quaternion().setFromEuler(E.set(-0.35, 0, 0)) };
  } else if (kind === 'sand') {
    // La pelle, au bout du bras (son seau est posé au pied du château : chateau.js).
    const shovel = own(new THREE.Group());
    place(shovel, hand, 0, -0.6, 0.03);
    place(box(0.025, 0.2, 0.025, '#8A6A4C', { r: 0.006 }), shovel, 0, -0.06, 0);
    place(box(0.09, 0.11, 0.015, opts.second || '#B9A9DC', { r: 0.008 }), shovel, 0, -0.2, 0);
  } else if (kind === 'swim') {
    // La bouée, en quatre quarts de deux couleurs, autour de la taille.
    const ring = own(new THREE.Group());
    place(ring, person.hips, 0, 0.12, 0);
    for (let k = 0; k < 4; k++) {
      const q = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.095, 8, 8, Math.PI / 2), mat(k % 2 ? '#F4F1E8' : (opts.color || '#E7A9B8')));
      q.rotation.set(Math.PI / 2, 0, (k * Math.PI) / 2);
      ring.add(q);
    }
  } else if (kind === 'fish') {
    // La canne (le long de son axe y, depuis la main), son moulinet ; le fil, du scion au bouchon, qui flotte devant lui.
    const rod = own(new THREE.Group());
    place(rod, hand, 0, -0.6, 0.04);
    place(cyl(0.006, 0.014, 2.0, '#3A3A3A', 6), rod, 0, 1.0, 0);
    place(cyl(0.035, 0.035, 0.04, '#9AA0A6', 10), rod, 0.03, 0.18, 0).rotation.z = Math.PI / 2;
    props.tipOf = place(new THREE.Object3D(), rod, 0, 2.0, 0);
    props.hold = { obj: rod, q: new THREE.Quaternion().setFromEuler(E.set(0.96, 0, 0)) };
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
    props.line = own(new THREE.Line(geo, new THREE.LineBasicMaterial({ color: '#F4F1E8', transparent: true, opacity: 0.75 })));
    props.line.frustumCulled = false;
    props.line.raycast = () => {};
    person.root.add(props.line);
    props.float = own(new THREE.Group());
    place(cyl(0.035, 0.035, 0.04, '#F4F1E8', 8), props.float, 0, 0.02, 0);
    place(cyl(0.035, 0.02, 0.04, opts.color || '#E7A9B8', 8), props.float, 0, 0.06, 0);
    person.root.add(props.float);
  } else if (kind === 'tag') {
    // Une bombe dans chaque main ; celle qui peint change de couleur avec les couches (setSprayColor).
    for (const [arm, color, key] of [[hand, opts.color || '#F472B6', 'can'], [other, opts.second || '#E9E4F5', 'spare']]) {
      const can = own(new THREE.Group());
      place(can, arm, 0, -0.6, 0.03);
      props[key] = place(cyl(0.04, 0.04, 0.17, color, 10), can, 0, 0, 0);
      place(cyl(0.03, 0.04, 0.04, '#D8D4E2', 10), can, 0, -0.1, 0);
      place(box(0.02, 0.02, 0.02, '#1A1826', { r: 0.004 }), can, 0, -0.13, 0.015);
    }
  }
}
// La couleur de la bombe qui peint (le tagueur change de bombe à chaque couche).
export function setSprayColor(person, color) {
  if (person.propParts?.can) person.propParts.can.material = mat(color);
}
function clearProps(person) {
  for (const m of person.props || []) {
    m.removeFromParent();
    // Seuls les matériaux propres à l'accessoire sont libérés (ceux de mat() sont partagés).
    m.traverse((o) => {
      if (o.isSprite || o.isLine) o.material.dispose();
      if (o.isLine) o.geometry.dispose();
      else if (o.isMesh && !(o.geometry instanceof THREE.BoxGeometry)) o.geometry.dispose();
    });
  }
  person.propParts?.tip?.dispose();
  person.props = [];
  person.propParts = null;
}

// Douce transition 0 → 1.
const ease = (k) => { const x = Math.min(1, Math.max(0, k)); return x * x * (3 - 2 * x); };
const lerp = (a, b, k) => a + (b - a) * k;
const V = new THREE.Vector3();
// La cigarette : un cycle (en secondes) — il la porte à sa bouche, tire, la redescend, souffle la fumée.
const SMOKE = { period: 7.5, up: 0.9, hold: 2.0, down: 2.8, puff: 2.75 };
function smokeCycle(p, t) {
  const c = (t + p.phase * 1.3) % SMOKE.period;
  const r = c < SMOKE.up ? ease(c / SMOKE.up) : c < SMOKE.hold ? 1 : c < SMOKE.down ? 1 - ease((c - SMOKE.hold) / (SMOKE.down - SMOKE.hold)) : 0;
  return { c, r };
}

// Le bras H tendu vers un point de la scène (target) : bras rigide, armZ puis armX (ordre des rotations d'Euler), dans
// le repère du buste penché de lean (upperX) ; la tête le suit des yeux.
function aim(p, T, H, target, lean = 0) {
  p.root.updateMatrixWorld();
  const l = p.root.worldToLocal(V.copy(target));
  const sx = H ? 0.33 : -0.33;
  const c = Math.cos(lean), s = Math.sin(lean);
  // L'épaule, au bout du buste penché ; la direction, dans le repère du buste.
  const shY = T.hipsY + 0.6 * c, shZ = 0.6 * s;
  const ox = l.x - sx, oy = l.y - shY, oz = l.z - shZ;
  const dx = ox, dy = oy * c + oz * s, dz = -oy * s + oz * c, n = Math.hypot(dx, dy, dz) || 1;
  const az = Math.asin(Math.max(-1, Math.min(1, dx / n))), cz = Math.cos(az) || 1;
  let ax = Math.atan2(-dz / n / cz, -dy / n / cz);
  if (ax > 0.5) ax -= Math.PI * 2;
  T.armX[H] = ax; T.armZ[H] = az;
  T.headY = Math.atan2(l.x, Math.max(0.2, l.z)) * 0.8;
  T.headX = -Math.atan2(l.y - (T.hipsY + 1.0 * c), Math.max(0.3, Math.hypot(l.x, l.z - 1.0 * s))) * 0.7 - lean * 0.6;
}

// Siroter (noix de coco) : un cycle, comme la pause café.
const SIP_OUT = { period: 6.5, up: 0.8, hold: 2.2, down: 3.0 };
function sipCycle(p, t) {
  const c = (t + p.phase * 1.7) % SIP_OUT.period;
  return c < SIP_OUT.up ? ease(c / SIP_OUT.up) : c < SIP_OUT.hold ? 1 : c < SIP_OUT.down ? 1 - ease((c - SIP_OUT.hold) / (SIP_OUT.down - SIP_OUT.hold)) : 0;
}
// Le poisson qui mord, de temps en temps : le bouchon plonge, il relève sa canne.
const BITE = { period: 23, dur: 1.6 };
const biting = (p, t) => { const c = (t + p.phase * 4) % BITE.period; return c < BITE.dur ? Math.sin((c / BITE.dur) * Math.PI) : 0; };

// La posture debout, selon l'activité (le personnage est hors de son poste).
function standing(p, t, T) {
  const tt = t + p.phase;
  Object.assign(T, { hipsY: STAND_HIPS + Math.sin(tt * 1.4) * 0.004, thigh: [0, 0], knee: [0, 0], upperX: 0, headX: 0.02, headY: Math.sin(tt * 0.3) * 0.15, armX: [0.03, 0.03], armZ: [-0.07, 0.07] });
  const H = PROP_HAND, O = 1 - H;
  switch (p.activity) {
    case 'smoke': {
      // L'autre bras en travers du ventre, sous le coude ; la main qui fume va et vient de la bouche.
      const { c, r } = smokeCycle(p, t);
      T.armX[O] = -0.75; T.armZ[O] = H ? 0.55 : -0.55;
      T.armX[H] = lerp(-0.35, -2.19, r); T.armZ[H] = lerp(H ? 0.12 : -0.12, H ? -0.82 : 0.82, r);
      T.knee[O] = 0.14; T.thigh[O] = -0.05;
      const exhale = c > SMOKE.down - 0.1 && c < SMOKE.down + 1.0;
      T.headX = exhale ? -0.2 : 0.06 * r;
      T.headY = exhale ? 0.12 : T.headY;
      break;
    }
    case 'music': {
      // Les mains dans les poches ; la tête et un pied battent la mesure.
      const f = 1.75 + (p.phase % 1) * 0.4, b = Math.max(0, Math.sin(tt * Math.PI * 2 * f));
      T.armX = [0.14, 0.14]; T.armZ = [-0.03, 0.03];
      T.headX = 0.04 + b * 0.16; T.headY = Math.sin(tt * 0.45) * 0.25;
      T.thigh[H] = -0.1 * b; T.knee[H] = 0.22 * b;
      T.hipsY += b * 0.008;
      break;
    }
    case 'phone': {
      // Les deux mains devant lui, la tête penchée ; de temps en temps, il fait défiler, ou lève les yeux.
      const look = (tt % 11) > 9.6;
      T.armX = [-1.0, -1.08 + Math.max(0, Math.sin(tt * 7)) * 0.03 * ((tt % 4) < 1.5 ? 1 : 0)];
      T.armZ = H ? [0.34, -0.34] : [-0.34, 0.34];
      T.headX = look ? 0.0 : 0.45; T.headY = look ? Math.sin(tt * 0.7) * 0.3 : 0;
      T.knee[O] = 0.1;
      break;
    }
    case 'coco': {
      // Il sirote : la main qui tient la noix de coco va et vient de la bouche ; l'autre bras ballant, un peu écarté.
      const r = sipCycle(p, t);
      T.armX[H] = lerp(-0.55, -2.15, r); T.armZ[H] = lerp(H ? 0.05 : -0.05, H ? -0.78 : 0.78, r);
      T.armX[O] = -0.1; T.armZ[O] = O ? 0.22 : -0.22;
      T.headX = lerp(0.06, -0.14, r);
      T.knee[O] = 0.12; T.thigh[O] = -0.04;
      break;
    }
    case 'sand': {
      if (p.reach) {
        // À genoux dans le sable, penché sur son château : la pelle tasse le sable là où il bâtit ; l'autre main
        // appuyée sur sa cuisse.
        T.hipsY = 0.5; T.thigh = [-0.15, -0.15]; T.knee = [Math.PI / 2 + 0.15, Math.PI / 2 + 0.15];
        T.upperX = 0.38;
        aim(p, T, H, p.reach, T.upperX);
        T.armX[O] = -0.75; T.armZ[O] = O ? -0.18 : 0.18;
      } else {
        // Debout, il regarde son château, les bras croisés.
        T.armX = [-1.35, -1.35]; T.armZ = [0.95, -0.95];
        T.headY = Math.sin(tt * 0.25) * 0.18; T.headX = 0.25;
      }
      break;
    }
    case 'swim': {
      // Il flotte dans sa bouée : il se laisse bercer, les bras posés dessus, battant doucement des pieds.
      T.hipsY = STAND_HIPS + Math.sin(tt * 1.6) * 0.03;
      T.armX = [-0.62 + Math.sin(tt * 1.3) * 0.08, -0.62 + Math.sin(tt * 1.3 + 1) * 0.08]; T.armZ = [-0.28, 0.28];
      T.thigh = [Math.sin(tt * 2.2) * 0.25, -Math.sin(tt * 2.2) * 0.25]; T.knee = [0.3, 0.3];
      T.headX = -0.05; T.headY = Math.sin(tt * 0.3) * 0.45;
      break;
    }
    case 'fish': {
      // La canne à deux mains, les yeux sur le bouchon ; quand ça mord, il la relève d'un coup sec.
      const b = biting(p, t);
      T.armX = [-0.9 - b * 0.5, -0.9 - b * 0.5]; T.armZ = H ? [0.3, -0.3] : [-0.3, 0.3];
      T.headX = 0.22 - b * 0.15; T.headY = 0;
      break;
    }
    case 'volley': {
      // En garde, les genoux fléchis, les bras joints devant lui ; quand le ballon arrive, il le renvoie (manchette).
      const since = t - (p.hitAt ?? -9);
      const hit = since >= 0 && since < 0.45 ? Math.sin((since / 0.45) * Math.PI) : 0;
      const bob = Math.sin(tt * 3.2) * 0.012;
      T.hipsY = STAND_HIPS - 0.08 + hit * 0.07 + bob;
      T.thigh = [-0.42 + hit * 0.3, -0.42 + hit * 0.3]; T.knee = [0.78 - hit * 0.55, 0.78 - hit * 0.55];
      T.upperX = 0.22 - hit * 0.14;
      T.armX = [lerp(-0.72, -1.5, hit), lerp(-0.72, -1.5, hit)]; T.armZ = [0.3, -0.3];
      T.headX = -0.18; T.headY = 0;
      break;
    }
    case 'tag': {
      if (p.reach) {
        // Il peint : le bras tendu vers le point du mur, la tête qui suit ; l'autre bras le long du corps.
        aim(p, T, H, p.reach);
        T.armX[O] = -0.2; T.armZ[O] = H ? -0.12 : 0.12;
        T.upperX = 0.05;
        T.thigh = [-0.08, 0.06]; T.knee = [0.12, 0];
      } else {
        // Il regarde son œuvre, les bras croisés, la tête un peu penchée.
        T.armX = [-1.35, -1.35]; T.armZ = [0.95, -0.95];
        T.headY = Math.sin(tt * 0.25) * 0.18; T.headX = -0.04;
      }
      break;
    }
    default:
  }
  return T;
}
// Assis sur un banc, en pause : les jambes et le bassin d'un assis, les bras et la tête de son activité (téléphone,
// casque, cigarette : comme debout). bench : il se repose, adossé, les mains sur les cuisses, une jambe allongée, et
// regarde lentement autour de lui. Allongé (pose 'lie' : serviette, hamac), sur le dos, un genou levé ; au repos, les
// mains derrière la tête. Sur un transat (pose 'recline'), adossé, les jambes allongées.
function onBench(p, t, T) {
  const S = standing(p, t, { ...T, thigh: [...T.thigh], knee: [...T.knee], armX: [...T.armX], armZ: [...T.armZ] });
  Object.assign(T, { armX: S.armX, armZ: S.armZ, headX: S.headX, headY: S.headY, upperX: -0.06 });
  const tt = t + p.phase;
  const rest = p.activity === 'bench';
  if (rest) {
    T.upperX = -0.16;
    T.armX = [-0.42, -0.42]; T.armZ = [0.16, -0.16];
    T.headX = -0.04 + Math.sin(tt * 0.5) * 0.03;
    T.headY = Math.sin(tt * 0.21) * 0.55;
    T.knee = [Math.PI / 2 - 0.45, Math.PI / 2]; T.thigh = [-Math.PI / 2 + 0.08, -Math.PI / 2];
  }
  if (p.pose === 'lie') {
    T.hipsX = -Math.PI / 2; T.hipsY = 0.2; T.upperX = 0;
    T.thigh = [-0.04, -0.34]; T.knee = [0.02, 0.66];
    if (rest) { T.armX = [-2.75, -2.75]; T.armZ = [0.42, -0.42]; T.headX = -0.08; T.headY = Math.sin(tt * 0.17) * 0.3; }
  } else if (p.pose === 'recline') {
    T.upperX = -0.95;
    T.thigh = [-Math.PI / 2 + 0.12, -Math.PI / 2 + 0.22]; T.knee = [0.1, 0.32];
    T.headX += 0.55;
    if (rest) { T.armX = [-2.75, -2.75]; T.armZ = [0.42, -0.42]; T.headX = 0.42; }
  }
  return T;
}
// Ce qui bouge sur les accessoires : la cigarette et le téléphone gardent leur sens, le bout de la cigarette
// rougeoie quand il tire, la fumée monte et se dissipe.
function animateProps(p, t) {
  const parts = p.propParts;
  if (!parts) return;
  if (parts.hold) {
    const arm = p.arms[PROP_HAND].arm;
    parts.hold.obj.quaternion.copy(Q.copy(arm.quaternion).invert()).multiply(parts.hold.q);
  }
  if (parts.tip) {
    const { c, r } = smokeCycle(p, t);
    parts.tip.emissiveIntensity = r > 0.95 && c < SMOKE.hold ? 3.2 : 0.7 + Math.sin(t * 3 + p.phase) * 0.15;
  }
  if (parts.steam) {
    // La vapeur du café : deux volutes qui montent du mug, l'une après l'autre.
    parts.steam.forEach((s, i) => {
      const age = (t * 0.6 + p.phase + i * 0.5) % 1;
      s.position.set(Math.sin(age * 5 + i * 2) * 0.012, 0.07 + age * 0.2, 0);
      s.scale.setScalar(0.05 + age * 0.08);
      s.material.opacity = 0.32 * Math.sin(age * Math.PI);
    });
  }
  if (parts.line) {
    // Le fil, du bout de la canne au bouchon, qui flotte à quelques mètres devant lui (et plonge quand ça mord).
    const r = p.root, b = biting(p, t);
    r.updateMatrixWorld();
    parts.tipOf.getWorldPosition(V);
    r.worldToLocal(V);
    const fy = (0.05 - r.position.y) / SCALE + Math.sin(t * 2 + p.phase) * 0.012 - b * 0.08;
    parts.float.position.set(0.12, fy, 3.0 / SCALE);
    const a = parts.line.geometry.attributes.position;
    a.setXYZ(0, V.x, V.y, V.z);
    a.setXYZ(1, 0.12, fy + 0.08, 3.0 / SCALE);
    a.needsUpdate = true;
  }
  if (parts.puffs) {
    const { c } = smokeCycle(p, t);
    const mouthY = p.j.hipsY + 0.78;
    parts.puffs.forEach((s, i) => {
      const age = c - SMOKE.puff - i * 0.22, life = 2.4;
      s.visible = age >= 0 && age < life;
      if (!s.visible) return;
      const k = age / life;
      s.position.set(Math.sin(age * 1.7 + i) * 0.06, mouthY + 0.05 + age * 0.38, 0.28 + age * 0.22);
      s.scale.setScalar(0.12 + age * 0.3);
      s.material.opacity = 0.42 * (1 - k) * Math.min(1, age * 6);
    });
  }
}

function targets(p, t) {
  const tt = t + p.phase;
  const T = { hipsY: SIT_HIPS, hipsX: 0, upperX: 0, headX: 0.05, headY: 0, thigh: [-Math.PI / 2, -Math.PI / 2], knee: [Math.PI / 2, Math.PI / 2], armX: [-0.4, -0.4], armZ: [0.06, -0.06] };
  if (p.mode === 'walk') {
    const s = Math.sin(tt * 9);
    T.hipsY = STAND_HIPS + Math.abs(Math.cos(tt * 9)) * 0.03;
    T.thigh = [s * 0.55, -s * 0.55];
    T.knee = [Math.max(0, -s) * 0.7, Math.max(0, s) * 0.7];
    T.armX = [-s * 0.5, s * 0.5];
    T.armZ = [0.05, -0.05];
    T.upperX = 0.04;
    return T;
  }
  if (p.mode === 'stand') return standing(p, t, T);
  if (p.mode === 'sit' && p.activity && p.activity !== 'coffee') return onBench(p, t, T);
  const since = t - p.stateSince;
  // Debout à son poste (le référent) : les jambes droites, les mêmes gestes d'état qu'assis, sauf au travail.
  const post = p.mode === 'post';
  if (post) Object.assign(T, { hipsY: STAND_HIPS, thigh: [0, 0], knee: [0, 0] });
  switch (p.state) {
    case 'working': {
      if (post) {
        // Il dirige : l'objet qu'il tient devant lui, l'autre main qui accompagne ses explications.
        T.armX = [-0.55 + Math.sin(tt * 1.6) * 0.25, -1.0 + Math.sin(tt * 2.3) * 0.12];
        T.armZ = [0.22, -0.12];
        T.headX = 0.02 + Math.sin(tt * 0.9) * 0.04;
        T.headY = Math.sin(tt * 0.4) * 0.35;
        break;
      }
      T.armX = [-1.2 + Math.sin(tt * 15) * 0.07, -1.2 + Math.sin(tt * 15 + 2) * 0.07];
      T.armZ = [0.18, -0.18];
      T.headX = 0.12 + Math.sin(tt * 1.3) * 0.04;
      break;
    }
    case 'waiting': {
      T.armX = [-1.15, -2.95];
      T.armZ = [0.18, 0.25 + Math.sin(t * Math.PI * 2) * 0.15];
      T.headX = -0.12;
      break;
    }
    case 'error': {
      T.armX = [-2.45, -2.45];
      T.armZ = [0.62, -0.62];
      T.headX = 0.32;
      T.headY = Math.sin(t * 34) * 0.18 * Math.max(0, 1 - since / 0.7);
      break;
    }
    case 'done': {
      // Bras levés en V, vers l'extérieur : bien distinct de « bloqué » (mains sur la tête).
      T.upperX = -0.08;
      T.armX = [-2.9, -2.9];
      T.armZ = [-0.45, 0.45];
      T.headX = -0.15;
      break;
    }
    case 'boss': {
      T.armX = [-1.05, -1.05];
      T.armZ = [0.2, -0.2];
      T.headX = 0.02;
      T.headY = Math.sin(tt * 0.35) * 0.35;
      break;
    }
    default: {
      T.upperX = -0.13;
      T.armX = [-0.3, -0.3];
      T.armZ = [0.1, -0.1];
      T.headX = -0.06 + Math.sin(tt * 0.8) * 0.03;
    }
  }
  tired(p, t, T, post);
  return T;
}

// ---------- La fatigue : son contexte se remplit (fatigue.js) ----------
// p.tiredness (0 → 1, suit p.fatigue en douceur) : il s'affaisse, tape plus mollement, bâille de temps en temps, puis
// pique du nez. Ses gestes d'état (main levée, mains sur la tête, bras en V) restent entiers : on doit toujours les
// lire. Pendant la pause café (activité coffee), il boit à petites gorgées, l'autre main posée sur le bureau.
const YAWN = { period: 19, dur: 2.4 };
const NOD = { period: 11, dur: 1.6 };
const SIP = { period: 5.5, up: 0.7, hold: 1.7, down: 2.4 };
const MOUTH_X = -2.19, MOUTH_Z = 0.82; // le bras qui porte la main à la bouche (MOUTH_Z vers l'intérieur)
const inward = (i, z) => (i ? -z : z);
function tired(p, t, T, post) {
  if (p.activity === 'coffee') {
    const c = (t + p.phase) % SIP.period;
    const r = c < SIP.up ? ease(c / SIP.up) : c < SIP.hold ? 1 : c < SIP.down ? 1 - ease((c - SIP.hold) / (SIP.down - SIP.hold)) : 0;
    const H = PROP_HAND, O = 1 - H;
    T.armX[H] = lerp(-1.0, MOUTH_X, r); T.armZ[H] = lerp(inward(H, 0.18), inward(H, MOUTH_Z), r);
    T.armX[O] = -1.1; T.armZ[O] = inward(O, 0.2);
    T.headX = lerp(0.04, -0.16, r); T.headY = 0;
    T.upperX = post ? 0 : -0.06;
    return;
  }
  const f = p.tiredness || 0;
  if (f < 0.01) return;
  // Affaissé : le dos rond, la tête qui tombe, enfoncé dans sa chaise.
  T.upperX += 0.2 * f;
  T.headX += 0.16 * f;
  if (!post) T.hipsY -= 0.03 * f;
  if (p.state !== 'working' && p.state !== 'idle') return;
  // Il tape plus mollement : les avant-bras plus bas.
  if (p.state === 'working' && !post) T.armX = T.armX.map((x) => x + 0.22 * f);
  const tt = t + p.phase * 3;
  // Il bâille (dès un quart de fatigue), la main devant la bouche, la tête en arrière.
  const y = tt % YAWN.period;
  if (f > 0.25 && y < YAWN.dur) {
    const k = Math.sin((y / YAWN.dur) * Math.PI);
    const O = 1 - PROP_HAND;
    T.armX[O] = lerp(T.armX[O], MOUTH_X, k); T.armZ[O] = lerp(T.armZ[O], inward(O, MOUTH_Z), k);
    T.headX = lerp(T.headX, -0.38, k);
    T.upperX = lerp(T.upperX, -0.08, k);
    return;
  }
  // À bout, il pique du nez : la tête tombe lentement, puis se relève d'un coup.
  const n = (tt * 1.3 + 4) % NOD.period;
  if (f > 0.7 && n < NOD.dur) {
    const drop = NOD.dur * 0.82;
    const k = n < drop ? ease(n / drop) : 1 - ease((n - drop) / (NOD.dur - drop));
    T.headX = lerp(T.headX, 0.62, k);
  }
}

// Sa fatigue (0 à 1) et sa pause café. Au premier appel, la posture prend sa fatigue d'emblée (pas de lent
// affaissement en entrant dans un lieu) ; ensuite, elle la suit en douceur.
export function setTired(person, fatigue, sipping, t = 0) {
  person.fatigue = Math.min(1, Math.max(0, fatigue || 0));
  person.tiredness ??= person.fatigue;
  if (!!sipping !== (person.activity === 'coffee')) setActivity(person, sipping ? 'coffee' : null, t);
}

// Les gobelets vides sur son bureau (fatigue.js) : un de plus à chaque palier, le quatrième renversé. desk.cupAt : une
// place libre sur le plan de travail, dans le repère de desk.group, donnée par l'univers (sans elle, pas de gobelets) ;
// desk.cup(i), s'il le donne aussi : le i-ème récipient vide (aux Alizés, des noix de coco et des verres à ombrelle),
// un groupe posé sur sa base en 0.
// Quelques petits cylindres, sans ombre portée, ajoutés seulement quand leur nombre change.
const CUP_SPOTS = [[0, 0], [0.08, 0.02], [0.015, 0.075], [0.1, 0.085]];
export function setCups(desk, n) {
  if (!desk?.cupAt || !desk.group) return;
  n = Math.max(0, Math.min(CUP_SPOTS.length, n | 0));
  desk.cups ??= [];
  while (desk.cups.length > n) {
    const c = desk.cups.pop();
    c.removeFromParent();
    c.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  }
  while (desk.cups.length < n) {
    const i = desk.cups.length;
    const cup = desk.cup ? desk.cup(i) : new THREE.Group();
    if (!desk.cup) {
      for (const [rt, rb, h, color, y] of [[0.034, 0.026, 0.095, '#EDE6DA', 0], [0.033, 0.03, 0.034, '#8A5A3C', -0.006], [0.037, 0.037, 0.012, '#2A2430', 0.052]]) {
        const m = place(cyl(rt, rb, h, color, 10), cup, 0, y, 0);
        m.castShadow = false;
        m.userData.noMerge = true;
      }
    }
    const [dx, dz] = CUP_SPOTS[i];
    const lying = i === CUP_SPOTS.length - 1;
    // (Le gobelet par défaut est centré sur son milieu ; ceux de l'univers sont posés sur leur base.)
    const lift = desk.cup ? (lying ? 0.04 : 0) : (lying ? 0.034 : 0.048);
    cup.position.set(desk.cupAt.x + dx, desk.cupAt.y + lift, desk.cupAt.z + dz);
    if (lying) cup.rotation.set(0, 0.7, Math.PI / 2);
    cup.traverse((o) => { o.raycast = () => {}; });
    desk.group.add(cup);
    desk.cups.push(cup);
  }
}

export function updatePerson(p, dt, t) {
  if (p.mode === 'walk' && p.path && p.path.length) {
    const target = p.path[0];
    const pos = p.root.position;
    const dx = target.x - pos.x, dz = target.z - pos.z;
    const dist = Math.hypot(dx, dz);
    const step = p.speed * dt;
    // Un point de passage en hauteur (marches d'un escalier) : il monte ou descend en avançant.
    if (dist <= step) {
      pos.set(target.x, target.y || 0, target.z);
      p.path.shift();
      if (!p.path.length) {
        p.mode = 'sit';
        if (p.onArrive) p.onArrive();
      }
    } else {
      pos.y += ((target.y || 0) - pos.y) * (step / dist);
      pos.x += (dx / dist) * step;
      pos.z += (dz / dist) * step;
      const want = Math.atan2(dx, dz);
      let diff = want - p.root.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      p.root.rotation.y += diff * Math.min(1, dt * 12);
    }
  }

  if (p.mode !== 'walk' && p.faceTarget != null) {
    let diff = p.faceTarget - p.root.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    p.root.rotation.y += diff * Math.min(1, dt * 8);
    if (Math.abs(diff) < 0.01) { p.root.rotation.y = p.faceTarget; p.faceTarget = null; }
  }

  if (p.fatigue != null) p.tiredness += (p.fatigue - p.tiredness) * Math.min(1, dt * 0.6);
  const T = targets(p, t);
  const k = 1 - Math.exp(-dt * 10);
  const j = p.j;
  j.hipsY += (T.hipsY - j.hipsY) * k;
  j.hipsX += ((T.hipsX || 0) - j.hipsX) * k;
  j.upperX += (T.upperX - j.upperX) * k;
  j.headX += (T.headX - j.headX) * k;
  j.headY += (T.headY - j.headY) * k;
  for (let i = 0; i < 2; i++) {
    j.thigh[i] += (T.thigh[i] - j.thigh[i]) * k;
    j.knee[i] += (T.knee[i] - j.knee[i]) * k;
    j.armX[i] += (T.armX[i] - j.armX[i]) * k;
    j.armZ[i] += (T.armZ[i] - j.armZ[i]) * k;
  }
  p.hips.position.y = j.hipsY;
  p.hips.rotation.x = j.hipsX;
  p.upper.rotation.x = j.upperX;
  p.head.rotation.set(j.headX, j.headY, 0);
  p.legs.forEach((l, i) => { l.thigh.rotation.x = j.thigh[i]; l.knee.rotation.x = j.knee[i]; });
  p.arms.forEach((a, i) => { a.arm.rotation.x = j.armX[i]; a.arm.rotation.z = j.armZ[i]; });
  p.anchor.position.y = j.hipsY + 1.42;
  if (p.propParts) animateProps(p, t);
}
