// Les Alizés, assemblées : l'île (le sol peint, l'eau qui frissonne et l'écume, le relief, la jungle, les cocotiers au
// vent, les rochers, les hibiscus), ses quatre lieux et ses trois services vus de dehors, ton transat au bout du
// ponton, l'embarcadère et sa navette, et la lumière selon l'heure du monde (heure.js) : l'aube rose, le plein soleil,
// le couchant, la nuit bleue où s'allument les lampes des lieux et tourne le faisceau du phare. Et ce qui vit : la
// faune (faune.js : mouettes, crabes, tortue, dauphins), la nuit (nuit.js : torches, feu de camp, lucioles ; le lagon
// luit, eau.js) et la navette, à quai toutes les 20 minutes (navette.js : son horaire).
// Les pièces des lieux sont dans interieurs.js, les salles des services dans salles.js. Les pauses (pauses.js : où ;
// breaks.js : qui) : le château de sable (chateau.js) et ce qu'on a posé sur la plage (plage.js).
// Pendant une relecture, le faisceau du phare se tourne vers le lieu relu (services.js : createBeam) ; à chaque
// nouveau ticket de support, une bouteille à la mer s'échoue devant le poste de secours.
import * as THREE from 'three';
import { mergeStatic, canvasTexture } from '../../kit.js';
import { nightOf } from '../../heure.js';
import { newDesk } from '../megapole/postes.js';
import { GROUND, LIEUX, SERVICES, PONTON_CHEF, BOSS, EMBARCADERE, PALMS, BUSHES, toWorld } from './plan.js';
import { C, groundTexture } from './peintures.js';
import { createWater } from './eau.js';
import { buildTerrain, buildGrotte, buildRocks, buildJungle, buildBushes } from './relief.js';
import { palm, sway } from './vegetation.js';
import { buildLieux } from './lieux.js';
import { buildServices, buildTransat, buildNavette, buildBarque, createBeam } from './services.js';
import { buildSecoursRoom, buildPhareRoom, buildOfficeRoom, bottleMesh } from './salles.js';
import { ponton, post, sign, signOf } from './mobilier.js';
import { roomRect, currentRoom } from './interieurs.js';
import { createCastle } from './chateau.js';
import { buildPlage } from './plage.js';
import { createFaune } from './faune.js';
import { createNuit } from './nuit.js';
import { boatAt } from './navette.js';
import { spots, route, tagRoute, standAt, admireAt, benches, benchRoute, WALL_FACING, EXTRAS, DEHORS } from './pauses.js';

const V3 = THREE.Vector3;

// ---------- La lumière selon l'heure ----------
// [heure, ciel (hémisphère), sol (hémisphère), intensité de l'hémisphère, soleil (ou lune), son intensité]
const SKY = [
  [0, '#4E5F86', '#222C2A', 0.78, '#A9BBE6', 0.6],
  [5, '#5A6488', '#2A3634', 0.8, '#B4BCE4', 0.6],
  [6.5, '#EBC8C2', '#9A8A7A', 1.35, '#F8C6AE', 1.6],
  [8.5, '#EEF0E6', '#7A8A62', 1.45, '#FFF1DC', 2.3],
  [12.5, '#F4F6F0', '#8A9A6E', 1.6, '#FFFAF0', 2.7],
  [16.5, '#F3EBDC', '#8A9468', 1.55, '#FFE9CC', 2.4],
  [18.8, '#F1C4BC', '#A08676', 1.6, '#FFB89A', 2.1],
  [20.2, '#9A8CB4', '#4A4650', 0.95, '#C9B4E0', 0.7],
  [21.5, '#4E5F86', '#222C2A', 0.78, '#A9BBE6', 0.6],
  [24, '#4E5F86', '#222C2A', 0.78, '#A9BBE6', 0.6],
];
const ca = new THREE.Color(), cb = new THREE.Color();
const mixColor = (target, a, b, t) => target.copy(ca.set(a)).lerp(cb.set(b), t);

export function build(scene, renderer) {
  if (renderer) {
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
  }
  const hemi = new THREE.HemisphereLight('#F4F6F0', '#8A9A6E', 1.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#FFFAF0', 2.4);
  const focus = new V3(6, 0, -2);
  sun.target.position.copy(focus);
  scene.add(sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 42, bottom: -42, near: 1, far: 160 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  const bg = new THREE.Color(C.ocean);
  scene.background = bg;
  scene.environment = null;

  // L'île : tout ce qu'on ne voit plus une fois entré dans un bâtiment.
  const island = new THREE.Group();
  scene.add(island);
  const { x0, x1, z0, z1 } = GROUND;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), new THREE.MeshStandardMaterial({ map: groundTexture().tex, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
  ground.receiveShadow = true;
  island.add(ground);
  const water = createWater();
  island.add(water.mesh);
  buildTerrain(island);
  const grotte = buildGrotte(island);
  buildRocks(island);
  const jungle = buildJungle(island);
  buildBushes(island, BUSHES);
  const crowns = [
    ...PALMS.map(([x, z, h, lean], i) => palm(island, x, z, h, lean, i + 1)),
    ...jungle.edgePalms.map(([x, z, y], i) => palm(island, x, z, 7 + (i % 4) * 0.7, null, 100 + i, y)),
  ];

  // Les lieux : un clic y fait entrer ; leurs lumières, leur porte, leur panneau ; leur lampe, la nuit.
  const shells = buildLieux(island, LIEUX).map((s) => {
    const L = LIEUX[s.cell];
    const [lx, lz] = L.id === 'bungalows' ? [L.ponton[0][0] - 1.5, L.ponton[0][1] + 1.5] : toWorld(L, 0, L.d / 2 + 1.6);
    const lamp = new THREE.PointLight('#FFE3C2', 0, 11, 1.6);
    lamp.position.set(lx, 2.3, lz);
    scene.add(lamp);
    return { ...s, lamp, home: [lx, 2.3, lz, '#FFE3C2', 6], open: false, occupied: false, k: 0 };
  });

  // Les services, le phare et son faisceau.
  const { groups: svcGroups, phare, flag, plaques, setPlaques } = buildServices(scene, island, SERVICES);

  // Ton transat au bout du ponton ; l'embarcadère, ses bittes d'amarrage, sa navette ; la barque des pêcheurs.
  ponton(island, ...PONTON_CHEF, 1.6, 0.62);
  const seatGroup = buildTransat(island);
  const desk = newDesk(seatGroup, BOSS.rot, '');
  desk.seat = new V3(BOSS.x, 0.42, BOSS.z);
  desk.facing = BOSS.rot;
  ponton(island, ...EMBARCADERE, 1.8, 0.7);
  for (const t of [0.35, 0.7, 0.98]) {
    const [ax, az] = EMBARCADERE[0], [bx, bz] = EMBARCADERE[1];
    post(island, ax + (bx - ax) * t + 0.8, 0.7, 1.1, az + (bz - az) * t - 0.6, 0.12, '#3C4A52', 8);
  }
  // Le panneau de la navette, au bord de l'embarcadère (pas devant l'office du tourisme, qu'il cacherait).
  const [pa, pb] = EMBARCADERE;
  sign(island, signOf('NAVETTE', { sub: 'DÉPART TOUTES LES 20 MIN', accent: '#46606A' }), 1.8, 0.55, (pa[0] + pb[0]) / 2 + 0.9, 1.4, (pa[1] + pb[1]) / 2 - 0.7, { rotY: Math.PI / 4 });
  const boat = buildNavette(island);
  boat.userData.noMerge = true;
  buildBarque(island, -21.5, 7.5, 1.3);
  // Les pauses : le château de sable, le terrain de volley, les hamacs, les transats, les serviettes, les bouées.
  const castle = createCastle(island);
  const plage = buildPlage(island);
  // Ce qui vit sur l'île, et la nuit.
  const faune = createFaune(island);
  const nuit = createNuit(island, scene);
  // Le sillage de la navette : un V d'écume derrière sa poupe, quand elle file.
  const wake = new THREE.Mesh(new THREE.PlaneGeometry(7, 3.6), new THREE.MeshBasicMaterial({
    map: canvasTexture(256, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = `rgba(255,255,255,${0.55 - i * 0.15})`; ctx.lineWidth = 9 - i * 2;
        for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(w - 4, h / 2 + s * (6 + i * 4)); ctx.quadraticCurveTo(w * 0.5, h / 2 + s * (h * 0.22 + i * 8), 6, h / 2 + s * (h * 0.46 - i * 6)); ctx.stroke(); }
      }
      const g = ctx.createLinearGradient(w, 0, w * 0.55, 0);
      g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(w * 0.55, h / 2 - 7, w * 0.45, 14);
    }).tex,
    transparent: true, depthWrite: false, opacity: 0,
  }));
  wake.rotation.x = -Math.PI / 2;
  wake.position.set(-7.6, 0.25, 0);
  wake.raycast = () => {};
  boat.add(wake);

  mergeStatic(island);

  // Les salles des services, construites à l'entrée, libérées à la sortie.
  const ROOMS = { commissariat: buildSecoursRoom, controle: buildPhareRoom, bibliotheque: buildOfficeRoom };
  let svcRoom = null, insideCell = null, night = 0, shadowEvery = 3, frame = 0, beamsOut = 0;
  // La lanterne du phare : d'où partent les faisceaux de relecture.
  const pad = phare.top.clone();
  // Les bouteilles à la mer : elles arrivent du lagon et s'échouent devant le poste de secours (trois au plus).
  const shore = new V3(-12.2, 0.12, -11.0);
  const bottles = [];
  function ping(t) {
    const b = bottleMesh();
    b.scale.setScalar(2.4);
    b.position.set(-9.5, 0.08, -4.0);
    island.add(b);
    bottles.push({ b, t0: t, from: b.position.clone(), to: shore.clone().add(new V3((bottles.length % 3) * 0.9 - 0.9, 0, (bottles.length % 2) * 0.4)) });
    while (bottles.length > 3) island.remove(bottles.shift().b);
  }
  const sunDir = new V3(), waterLight = new THREE.Color(), waterSun = new THREE.Color(), tmp = new THREE.Color();
  const skyTint = new THREE.Color(), ocean = new THREE.Color(C.ocean), oceanBg = new THREE.Color(C.ocean), roomBg = new THREE.Color('#2A2622');

  function setHour(h) {
    let i = 0;
    while (i < SKY.length - 2 && h >= SKY[i + 1][0]) i++;
    const a = SKY[i], b = SKY[i + 1], t = Math.min(1, Math.max(0, (h - a[0]) / (b[0] - a[0])));
    night = nightOf(h);
    mixColor(hemi.color, a[1], b[1], t);
    mixColor(hemi.groundColor, a[2], b[2], t);
    hemi.intensity = a[3] + (b[3] - a[3]) * t;
    mixColor(sun.color, a[4], b[4], t);
    sun.intensity = a[5] + (b[5] - a[5]) * t;
    // Le soleil se lève à l'est, passe au sud (derrière toi), se couche à l'ouest ; la nuit, la lune, au sud-ouest.
    const day = Math.min(1, Math.max(0, (h - 6) / 13.5));
    // (Toujours un peu du sud : il éclaire les façades, tournées vers la caméra.)
    if (night < 0.5) sunDir.set(Math.cos(Math.PI * day) * 0.8, 0.35 + 0.85 * Math.sin(Math.PI * day), 0.6 + 0.3 * Math.sin(Math.PI * day));
    else sunDir.set(-0.5, 1.0, 0.45);
    sunDir.normalize();
    sun.position.copy(focus).addScaledVector(sunDir, 80);
    // L'eau suit la même lumière (elle n'est pas éclairée par la scène : eau.js).
    waterLight.copy(hemi.color).multiplyScalar(hemi.intensity * 0.42).add(tmp.copy(sun.color).multiplyScalar(sun.intensity * 0.17 * Math.max(0.2, sunDir.y)));
    // (Sa clarté, et un tiers seulement de sa teinte : le lagon reste un lagon, au couchant comme à midi.)
    const lum = waterLight.r * 0.2126 + waterLight.g * 0.7152 + waterLight.b * 0.0722;
    waterLight.lerp(tmp.setRGB(lum, lum, lum), 0.65);
    waterSun.copy(sun.color).multiplyScalar(sun.intensity * 0.35);
    skyTint.copy(hemi.color).multiplyScalar(hemi.intensity * 0.5);
    water.setLight(waterLight, waterSun, sunDir, skyTint);
    water.setGlow(night);
    // Au-delà du décor, le large, sous la même lumière (dans une pièce, un fond sombre).
    oceanBg.copy(ocean).multiply(waterLight);
    bg.copy(insideCell != null ? roomBg : oceanBg);
    phare.lamp.emissiveIntensity = 0.3 + night * 2.6 + (beamsOut ? 1.2 : 0);
    phare.beam.visible = night > 0.2 && insideCell == null;
    phare.beam.material.opacity = 0.05 + night * 0.14;
    shadowEvery = night > 0.5 ? 6 : 3;
    lampsOutside();
    if (renderer) renderer.shadowMap.needsUpdate = true;
  }
  // Dehors : les lampes devant les lieux, la nuit, plus fortes là où l'on travaille ; les lumières des lieux qui ont
  // une tâche ; les portes éclairées et le panneau OUVERT là où l'on travaille.
  function lampsOutside() {
    if (insideCell != null) return;
    for (const s of shells) {
      s.lamp.position.set(s.home[0], s.home[1], s.home[2]);
      s.lamp.color.set(s.home[3]);
      s.lamp.intensity = s.home[4] * night * (0.25 + 0.75 * s.k);
      for (const m of s.lights) m.emissiveIntensity = s.occupied ? 0.5 + night * 2.2 : 0.04;
      for (const g of s.glows) g.emissiveIntensity = 0.05 + s.k * (0.5 + 0.9 * night);
      s.sign.open.visible = s.k > 0.5;
      s.sign.closed.visible = s.k <= 0.5;
    }
  }
  const setNight = (on) => setHour(on ? 23 : 13);

  function animate(t, dt) {
    if (renderer && ++frame % shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
    if (insideCell == null) {
      for (const s of shells) {
        const target = s.open ? 1 : 0;
        s.k += (target - s.k) * Math.min(1, dt * 2.2);
        if (Math.abs(target - s.k) < 0.002) s.k = target;
      }
      lampsOutside();
      water.update(t);
      sway(crowns, t);
      phare.beam.rotation.y = t * 0.6;
      if (flag) flag.rotation.y = Math.sin(t * 2.1) * 0.25;
      for (const x of bottles) {
        const u = Math.min(1, (t - x.t0) / 6);
        x.b.position.lerpVectors(x.from, x.to, 1 - (1 - u) * (1 - u));
        x.b.position.y = 0.08 + (u < 1 ? Math.sin(t * 3) * 0.05 : 0);
        x.b.rotation.y = u < 1 ? Math.sin(t * 1.4) * 0.4 : 0.5;
      }
      plage.animate(t);
      faune.update(t, dt, night);
      nuit.update(t, dt, night);
      // La navette suit l'horloge du PC : à quai, elle se berce ; en partance ou en approche, elle file, son sillage
      // derrière elle ; au large, on ne la voit pas.
      const now = new Date();
      const b = boatAt(now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + now.getMilliseconds() / 1000);
      boat.visible = b.visible;
      boat.position.set(b.x, Math.sin(t * 1.3) * 0.06, b.z);
      boat.rotation.set(0, b.yaw, Math.sin(t * 0.9) * 0.015);
      // (Le sillage ne se forme qu'une fois lancée : pas contre le quai.)
      const w = Math.min(1, Math.max(0, (b.speed - 0.15) / 0.45));
      wake.visible = w > 0.01;
      wake.material.opacity = w * 0.8;
    } else if (ROOMS[insideCell]) svcRoom?.animate?.(t, dt);
    else currentRoom()?.room.animate?.(t);
  }

  // Les lieux, pour main.js : l'île vue de loin, ou l'intérieur d'un bâtiment (sa pièce, construite à part, au centre
  // de la scène ; les lampes des lieux viennent l'éclairer).
  function show(cell) {
    insideCell = cell ?? null;
    const inside = insideCell != null;
    island.visible = !inside;
    const room = ROOMS[insideCell] ? (svcRoom ? { room: svcRoom } : null) : inside ? currentRoom() : null;
    shells.forEach((s, i) => {
      if (!room) return;
      const spec = room.room.lights?.[i] || s.home;
      s.lamp.position.set(spec[0], spec[1], spec[2]);
      s.lamp.color.set(spec[3]);
      s.lamp.intensity = spec[4] * (0.7 + 0.3 * night);
    });
    bg.copy(inside ? roomBg : oceanBg);
    phare.beam.visible = !inside && night > 0.2;
    if (!inside) lampsOutside();
    if (renderer) renderer.shadowMap.needsUpdate = true;
  }

  const places = {
    show,
    frame(cell) {
      if (ROOMS[cell]) return svcRoom?.frame || [];
      const { x0: a0, x1: a1, z0: b0, z1: b1, top } = roomRect(cell);
      return [[a0, 0, b0], [a1, 0, b0], [a1, 0, b1 + 0.3], [a0, 0, b1 + 0.3], [a0, top, b0], [a1, top, b0], [a0, top, b1]];
    },
    badgeAt(cell) {
      const L = LIEUX[cell];
      return [L.x, L.h + 1.5, L.z];
    },
    hits: shells.map((s) => s.group),
    occupied: (cells, working = cells) => { for (const s of shells) { s.occupied = cells.has(s.cell); s.open = working.has(s.cell); } },
    services: {
      hits: [...Object.values(svcGroups), phare.group],
      // Les cartes postales du présentoir : une par tâche livrée (userData.plaque : son archive).
      plaques,
      badgeAt: Object.fromEntries(Object.entries(SERVICES).map(([k, S]) => [k, [S.x, S.h + 1.4, S.z]])),
      setPlaques,
      // Une bouteille à la mer, à chaque nouveau ticket.
      ping,
      enter(key, sceneRef) { svcRoom = ROOMS[key](sceneRef || scene); return svcRoom; },
      leave() { if (svcRoom) { svcRoom.group.removeFromParent(); svcRoom.dispose?.(); svcRoom = null; } },
      room: () => svcRoom,
      // Pendant une relecture, un faisceau part de la lanterne vers le lieu relu (la lanterne brille plus fort).
      drone: () => createBeam(island),
      pad,
      set dronesOut(n) { beamsOut = n; phare.lamp.emissiveIntensity = 0.3 + night * 2.6 + (n ? 1.2 : 0); },
    },
  };

  // La grotte, au pied de la falaise, descend au Quai 0 (le monde caché) : un clic dessus. Rien ne la signale.
  const passage = { to: 'quai-zero', hits: grotte.hits };
  const [ex, ez] = PONTON_CHEF[0];
  const entrance = { door: new V3(ex, 0, ez - 1), out: new V3(ex, 0, ez + 1) };
  // La pause dehors (breaks.js) : devant les lieux, une noix de coco plutôt qu'une cigarette ; le château de sable au
  // lieu du mur à taguer ; les transats et les serviettes pour bancs ; et la baignade, les hamacs, la pêche, le volley
  // (le ballon vole entre ceux qui jouent).
  const pauses = {
    spots, route, tagRoute, standAt, admireAt, benches, benchRoute, wallFacing: WALL_FACING, wall: castle, dehors: DEHORS,
    extras: { ...EXTRAS, volley: { ...EXTRAS.volley, update: plage.volley } },
  };
  return { boss: { desk, center: new V3(BOSS.x, 0, BOSS.z) }, entrance, setNight, setHour, animate, places, passage, pauses };
}
