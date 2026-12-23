// Mégapole, assemblée : la ville (ville.js), les quatre lieux (lieux.js), la lumière du jour gris ou de la nuit
// électrique, et ce qui vit à chaque image (vitrines, train, voitures, reflets qui tremblent sur le canal, vapeur des
// plaques d'égout, des marmites et de la carriole, étincelles de l'atelier, enseignes qui grésillent, hologramme,
// queue du chat). Les lueurs sont dessinées par la carte graphique (effets.js). Ni pluie ni passants : retirés pour la
// fluidité (la chaussée reste mouillée).
//
// Réalisme à petit prix : reflets de la ville sur les surfaces lisses (flaques, chrome, cuir, eau), lueurs et
// faisceaux dessinés plutôt qu'éclairés, peu de vraies lumières (onze : sept dans les rues, une par lieu), ombres
// recalculées deux à quatre fois moins souvent que l'image.
import * as THREE from 'three';
import { mergeStatic } from '../../kit.js';
import { nightOf } from '../../heure.js';
import { envTex, holoTex } from './peintures.js';
import { P } from './plan.js';
import { buildCity } from './ville.js';
import { buildShells, animateShells, setOccupied, setWorking, buildingOf } from './lieux.js';
import { currentRoom, roomRect } from './interieurs.js';
import { tick, halos, cones, pools, streaks, signs, puffs, holograms } from './effets.js';
import { spots, route, tagRoute, standAt, admireAt, benches, benchRoute, WALL_FACING } from './pauses.js';
import { createWall } from './mur.js';
import { buildServices, buildCommissariatRoom, createDrone } from './services.js';
import { buildControleRoom, buildBibliothequeRoom } from './salles.js';

const DAY = {
  bg: '#7E828E', sky: ['#E4E6EE', '#6A6880', 2.3], sun: ['#F2F0F6', 2.0], env: 0.6, lights: 0.35, facades: 0, signs: 0.75,
  glow: 0.3, train: 0.5, shadowEvery: 2, dim: 1, inside: '#2E2C3C',
};
const NIGHT = {
  bg: '#08060F', sky: ['#6B5E9A', '#1A1628', 1.3], sun: ['#8C8CFF', 0.3], env: 0.5, lights: 1, facades: 1, signs: 1,
  glow: 1, train: 1.2, shadowEvery: 4, dim: 0.45, inside: '#0D0B16',
};
// dim : de nuit, la ville autour (fenêtres des tours, enseignes, lueurs) s'atténue pour que l'œil aille aux lieux où
// l'on travaille.
// Le crépuscule (et l'aube), entre les deux : un soleil rose bas, les néons qui s'allument peu à peu. L'heure du monde
// (heure.js) passe du jour au crépuscule puis à la nuit (blend).
const DUSK = {
  bg: '#4A4258', sky: ['#E9B9B4', '#3E3550', 1.7], sun: ['#F3A98F', 1.0], env: 0.55, lights: 0.7, facades: 0.6, signs: 0.9,
  glow: 0.65, train: 0.85, dim: 0.7, inside: '#1E1B2A',
};
const ca = new THREE.Color(), cb = new THREE.Color();
const mixHex = (a, b, t) => `#${ca.set(a).lerp(cb.set(b), t).getHexString()}`;
const mixNum = (a, b, t) => a + (b - a) * t;
// L'éclairage pour une part de nuit k (0 : jour, 0,5 : crépuscule, 1 : nuit).
function blend(k) {
  const [a, b, t] = k <= 0.5 ? [DAY, DUSK, k / 0.5] : [DUSK, NIGHT, (k - 0.5) / 0.5];
  return {
    bg: mixHex(a.bg, b.bg, t), sky: [mixHex(a.sky[0], b.sky[0], t), mixHex(a.sky[1], b.sky[1], t), mixNum(a.sky[2], b.sky[2], t)],
    sun: [mixHex(a.sun[0], b.sun[0], t), mixNum(a.sun[1], b.sun[1], t)], inside: mixHex(a.inside, b.inside, t),
    ...Object.fromEntries(['env', 'lights', 'facades', 'signs', 'glow', 'train', 'dim'].map((key) => [key, mixNum(a[key], b[key], t)])),
    shadowEvery: k < 0.5 ? DAY.shadowEvery : NIGHT.shadowEvery,
  };
}

export function build(scene, renderer) {
  if (renderer) {
    // Les ombres ne sont recalculées qu'une image sur deux (jour) ou sur quatre (nuit, la lune les fait à peine voir).
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
  }
  const hemi = new THREE.HemisphereLight(...NIGHT.sky);
  scene.add(hemi);
  // Le soleil (ou la lune) vise le milieu de la ville, entre la place et le canal ; ses ombres couvrent les lieux, les
  // services et le viaduc.
  const sun = new THREE.DirectionalLight(...NIGHT.sun);
  const [ax, az] = P(11, 2);
  sun.target.position.set(ax, 0, az);
  scene.add(sun.target);
  sun.position.set(ax + 9 * 2.2, 18 * 2.2, az + 7 * 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 26, bottom: -26, near: 1, far: 110 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);

  // La ville (rues, tours, ton banc, métro, circulation, lueurs) dans son propre groupe : il disparaît quand on est
  // entré dans un bâtiment, et ne coûte alors plus rien. Les bâtiments ont leurs propres groupes (lieux.js).
  const town = new THREE.Group();
  scene.add(town);
  const city = buildCity(town);
  const shells = buildShells(scene);
  // Le mur à taguer, sous le pont du métro (dans la ville : il disparaît avec elle quand on entre quelque part).
  const wall = createWall(town);
  // La place des services : le Commissariat, le Bureau de contrôle (et son drone), la Bibliothèque (sa façade : le Mur
  // des livraisons). On entre dans les trois : leur salle est construite à l'entrée (ROOMS), libérée à la sortie.
  const services = buildServices(town);
  const ROOMS = { commissariat: buildCommissariatRoom, controle: buildControleRoom, bibliotheque: buildBibliothequeRoom };
  let svcRoom = null; // la salle du service où l'on est

  // (dist : jusqu'où porte la lumière, 10 m par défaut ; les lampadaires de la place et du quai portent plus loin.)
  const lights = city.lights.map(([x, y, z, color, power, dist = 10]) => {
    const l = new THREE.PointLight(color, power, dist, 1.5);
    l.position.set(x, y, z);
    l.userData.power = power;
    scene.add(l);
    return l;
  });

  // Les reflets : un panorama flou de la ville (nuit, jour) pour toutes les surfaces ; le sol mouillé en reçoit plus.
  const env = { day: null, night: null };
  if (renderer) {
    const pm = new THREE.PMREMGenerator(renderer);
    env.night = pm.fromEquirectangular(envTex(true)).texture;
    env.day = pm.fromEquirectangular(envTex(false)).texture;
    pm.dispose();
  }
  city.groundMat.envMapIntensity = 1.6;

  // Les lueurs : un appel de dessin par famille.
  const F = city.fx;
  town.add(halos(F.halos), cones(F.cones), pools(F.pools), streaks(F.streaks), signs(F.signs), holograms(F.holograms, holoTex().tex));
  mergeStatic(town);
  town.userData.noMerge = true;

  // Vapeur (plaques d'égout, marmite de la carriole, marmites du bar) et étincelles (soudure de l'atelier) : des halos qui montent ou tombent.
  const steam = puffs(20, '#D8D0F0', false), sparks = puffs(8, '#F4F0FF', true);
  scene.add(steam.points, sparks.points);
  let emit = { steam: [], sparks: [] };

  const bg = new THREE.Color();
  scene.background = bg;
  let mode = NIGHT, nightK = 1, signK = 1, insideCell = null, envNight = null;
  function applyView() {
    bg.set(insideCell == null ? mode.bg : mode.inside);
    signK = 0.45 + 0.55 * mode.dim;
    for (const m of city.facades) m.emissiveIntensity = mode.facades * mode.dim;
    for (const m of city.signs) m.opacity = mode.signs * signK;
  }
  // L'heure du monde (heure.js) : sa part de nuit règle la lumière, du jour gris à la nuit électrique.
  function setHour(h) { applyNight(nightOf(h)); }
  function setNight(on) { applyNight(on ? 1 : 0); }
  function applyNight(k) {
    nightK = k;
    mode = blend(k);
    const on = k >= 0.5;
    hemi.color.set(mode.sky[0]);
    hemi.groundColor.set(mode.sky[1]);
    hemi.intensity = mode.sky[2];
    sun.color.set(mode.sun[0]);
    sun.intensity = mode.sun[1];
    for (const l of lights) l.intensity = l.userData.power * mode.lights;
    city.train.material.emissiveIntensity = mode.train;
    // Le hall de la gare : éclairé la nuit, des vitres sombres le jour.
    for (const m of city.train.glow) m.emissiveIntensity = 0.3 + 0.7 * k;
    // Les reflets des néons sur le canal : à la tombée de la nuit, et pas atténués avec le reste de la ville (sinon
    // l'eau reste un trou noir).
    for (const m of city.water.glowMats) m.emissiveIntensity = 1.25 * Math.max(0, (k - 0.3) / 0.7);
    // Les reflets de la ville (le panorama du jour ou de la nuit) : changés seulement quand on passe de l'un à l'autre.
    const e = on ? env.night : env.day;
    if (e && envNight !== on) {
      envNight = on;
      scene.environment = e;
      city.groundMat.envMap = e;
      city.groundMat.needsUpdate = true;
    }
    if (e) scene.environmentIntensity = mode.env;
    if (renderer) renderer.shadowMap.needsUpdate = true;
    applyView();
  }

  let adNext = 0, frame = 0;
  function animate(t, dt) {
    if (renderer) {
      tick(t, renderer, mode.glow * (0.4 + 0.6 * mode.dim));
      if (++frame % mode.shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
    }
    if (insideCell == null) {
      animateShells(t, dt, 0.55 + 0.45 * nightK);
      services.commissariat.animate(t);
      services.controle.animate(t, services.dronesOut > 0);
      services.bibliotheque.animate(t);
    } else if (ROOMS[insideCell]) svcRoom?.animate(t, dt);
    else currentRoom()?.room.animate?.(t);
    city.traffic(t, dt);
    city.train.update(t);
    city.water.update(t);
    if (t >= adNext) { adNext = t + 0.12; city.ad.paint(t); }
    city.tails.forEach((tail, i) => { tail.rotation.y = Math.sin(t * 2.2 + i * 1.7) * 0.6; });
    city.blinkers.forEach((m, i) => { m.emissiveIntensity = Math.sin(t * 3 + i * 1.3) > 0.3 ? 3 : 0.25; });
    // L'enseigne en drapeau de l'hôtel grésille de temps en temps.
    const buzz = (t % 9.1) > 8.5 && Math.sin(t * 55) > 0 ? 0.25 : 1;
    for (const m of city.signs.slice(0, 2)) m.opacity = mode.signs * signK * buzz;

    const room = insideCell == null || ROOMS[insideCell] ? null : currentRoom()?.room;
    emit = { steam: room?.steam || [], sparks: room?.sparks ? [room.sparks] : [] };
    // Dans une pièce, sa vapeur (marmites, carriole) ; dans la ville, celle des plaques d'égout et de la carriole.
    const vents = room ? emit.steam : ROOMS[insideCell] ? [] : city.vents;
    for (let i = 0; i < 20; i++) {
      if (!vents.length) { steam.set(i, 0, -10, 0, 0, 0); continue; }
      const e = vents[i % vents.length], life = (t * 0.32 + i * 0.137) % 1;
      steam.set(i, e.x + Math.sin(i * 2.1) * 0.15 * life + life * 0.2, e.y + 0.1 + life * 1.7, e.z + Math.cos(i * 1.7) * 0.15 * life, 0.35 + life * 1.3, 0.22 * Math.sin(life * Math.PI));
    }
    steam.commit();
    for (let i = 0; i < 8; i++) {
      const e = emit.sparks[0], on = !!e && Math.sin(t * 9 + i) > -0.2 && Math.floor(t * 0.4) % 3 !== 0;
      const life = (t * 2.4 + i * 0.29) % 1;
      if (on) sparks.set(i, e.x + Math.sin(i * 3.7) * 0.4 * life, e.y - life * life * 0.9, e.z + Math.cos(i * 2.3) * 0.4 * life, 0.08 + (1 - life) * 0.1, 1 - life);
      else sparks.set(i, 0, -10, 0, 0, 0);
    }
    sparks.commit();
  }

  // Les lieux, pour main.js : la ville vue de loin (bâtiments fermés), ou l'intérieur d'un bâtiment en coupe.
  // show(cell) : cell null pour la ville. Dans un bâtiment, c'est sa pièce agrandie qui se voit (construite par
  // buildZone, ou la salle d'un service : cell est alors son nom) : la ville et tous les bâtiments vus de dehors
  // disparaissent, et les lampes des lieux viennent l'éclairer (on les déplace plutôt que d'en créer : changer le
  // nombre de lumières ferait recompiler tous les matériaux).
  function show(cell) {
    insideCell = cell ?? null;
    const inside = insideCell != null;
    const room = ROOMS[insideCell] ? (svcRoom ? { room: svcRoom } : null) : inside ? currentRoom() : null;
    town.visible = !inside;
    for (const sh of shells) sh.group.visible = !inside;
    const k = 0.7 + 0.3 * nightK;
    shells.forEach((sh, i) => {
      const spec = room?.room.lights[i] || sh.light;
      sh.lamp.position.set(spec[0], spec[1], spec[2]);
      sh.lamp.color.set(spec[3]);
      sh.lamp.userData.power = spec[4];
      if (room) sh.lamp.intensity = spec[4] * k;
    });
    applyView();
    if (renderer) renderer.shadowMap.needsUpdate = true;
  }
  const places = {
    show,
    // Ce que cadre la vue d'un intérieur : la pièce entière, du sol au plafond.
    frame(cell) {
      if (ROOMS[cell]) return svcRoom?.frame || [];
      const { x0, x1, z0, z1, top } = roomRect(cell);
      return [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1 + 0.3], [x0, 0, z1 + 0.3], [x0, top, z0], [x1, top, z0], [x0, top, z1]];
    },
    // L'enseigne flottante d'un bâtiment, au-dessus de son toit.
    badgeAt(cell) {
      const L = buildingOf(cell);
      return [L.x, L.h + 1.5, L.z];
    },
    // Ce qu'on peut cliquer pour entrer (les bâtiments, userData.cell).
    hits: shells.map((sh) => sh.group),
    // cells : les lieux qui ont une tâche (liseré du toit) ; working : ceux où quelqu'un travaille (vitrine ouverte).
    occupied: (cells, working = cells) => { setOccupied(cells); setWorking(working); },
    // Les services de la place (main.js) : leurs bâtiments à cliquer (userData.svc : on y entre), leurs enseignes, les
    // plaques du Mur des livraisons (userData.plaque), leurs salles, et les drones du Bureau de contrôle.
    services: {
      hits: [services.commissariat.group, services.controle.group, services.bibliotheque.group],
      plaques: services.bibliotheque.plaques,
      badgeAt: { commissariat: services.commissariat.badge, controle: services.controle.badge, bibliotheque: services.bibliotheque.badge },
      setPlaques: (list) => services.bibliotheque.set(list),
      ping: (t) => services.commissariat.ping(t),
      // La salle d'un service (key : commissariat, controle, bibliotheque), construite à l'entrée (show(key) ensuite),
      // libérée à la sortie.
      enter(key, sceneRef) { svcRoom = ROOMS[key](sceneRef || scene); return svcRoom; },
      leave() { if (svcRoom) { svcRoom.group.removeFromParent(); svcRoom.dispose?.(); svcRoom = null; } },
      room: () => svcRoom,
      // Un drone part de la piste du Bureau de contrôle (main.js le pilote) ; dronesOut : combien sont dehors.
      drone: () => createDrone(town, 2.6),
      pad: services.controle.pad,
      set dronesOut(n) { services.dronesOut = n; },
    },
  };

  // La bouche de métro de la place descend au Quai 0, le monde caché (choix.js, CACHES) : un clic dessus. Pas
  // d'étiquette : rien ne le signale.
  const passage = { to: 'quai-zero', hits: [city.metroHit] };

  // La pause dehors (pause.js) : les places devant chaque lieu, le mur à taguer, les bancs du square et les trajets
  // pour y aller.
  const pauses = { spots, route, tagRoute, standAt, admireAt, benches, benchRoute, wallFacing: WALL_FACING, wall };

  return { boss: city.boss, entrance: city.entrance, setNight, setHour, animate, places, passage, pauses };
}

