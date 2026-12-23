// La pause dehors, en 3D (pause.js pour les règles), dans un univers à bâtiments qui la prévoit (pauses, renvoyé par
// build) : un membre qui a terminé depuis un moment sort par la porte de son lieu et va à sa place sur le trottoir
// (cigarette, casque, téléphone), au mur s'il est libre, pour le taguer, ou s'asseoir sur un banc (si l'univers en a).
// Celui qui est devant son bâtiment depuis un moment va parfois s'asseoir sur un banc libre ; certains (tirés à leur
// sortie) y restent toute leur pause. Il reste dehors jusqu'à
// ce qu'il se remette au travail, puis rentre par le même chemin. Ces silhouettes sont celles de la ville : elles
// vivent à part des membres assis dans un bâtiment (main.js les fait sortir de leur poste et y revenir, onOut /
// onBack).
// Le tagueur peint une pièce (le mur la dévoile, mur.js de l'univers), se recule pour la regarder, puis en commence
// une autre par-dessus. (Aux Alizés, le « mur » est un château de sable : même contrat, chateau.js.)
// Un univers peut aussi changer ce qu'on fait devant son bâtiment (kit.dehors) et ajouter ses propres activités
// (kit.extras : la baignade, les hamacs, la pêche, le volley…), chacune avec ses places.
import * as THREE from 'three';
import { createPerson, walk, stand, seat, setActivity, setSprayColor, updatePerson } from './people.js';
import { wantsBreak, pickActivity, freeSpot, benchActivity, staysPut, DEHORS, TAG, BANC, SIT_AFTER, SIT_CHANCE } from './pause.js';

const V3 = THREE.Vector3;
// Un point d'un trajet ou une place : [x, z], ou [x, z, y] quand il est en hauteur (un ponton, un rocher) ou dans l'eau.
const v3 = ([x, z, y = 0]) => new V3(x, y, z);
const ADMIRE = 25; // secondes à regarder sa pièce avant la suivante
const STEP = 0.55; // le tagueur se déplace le long du mur quand le bord peint s'éloigne de lui de plus que ça
const BACK_MAX = 60; // au-delà (chemin bloqué), il disparaît
// La couleur des diodes du casque et de la coque du téléphone, au hasard.
const GADGETS = ['#7FE7FF', '#F472B6', '#E879F9', '#F4F0FF', '#FFD9C2'];

// kit : ce que l'univers prévoit (spots, route, tagRoute, standAt, admireAt, wallFacing, wall ; et s'il a des bancs :
// benches, benchRoute). Les places des bancs ({ x, z, facing }) peuvent avoir une hauteur y et une pose (pose : 'lie',
// allongé sur une serviette ; 'recline', adossé sur un transat). En option : dehors (les activités de devant son
// bâtiment, DEHORS sinon) ; wall.activity (l'activité au mur, TAG sinon) ; extras, les activités de l'univers :
// { [nom]: { places() → [{ x, z, y?, facing, sit?, pose? }], route(cell, i), acts? (ce qu'on y fait, au hasard ; le
// nom sinon), update?(joueurs, t, dt) } } — update reçoit, à chaque image, ceux qui y sont ([{ p, i }]).
// cellOf(a) : l'emplacement de sa tâche. onOut(a) : il quitte son poste ; onBack(a) : il y retourne. Dehors, pas
// d'étiquette.
export function createBreaks({ scene, kit, dress, cellOf, onOut, onBack, rand = Math.random }) {
  const group = new THREE.Group();
  scene.add(group);
  const out = new Map(); // membre → { id, cell, kind, spot, seat, place, act, route, p, phase: going | there | back, facing, paint, sitAt }
  const taken = new Map(); // emplacement → numéros des places prises devant son lieu
  const seats = new Set(); // les places assises prises sur les bancs
  const dehors = kit.dehors || DEHORS;
  const extras = kit.extras || {};
  const busy = new Map(Object.keys(extras).map((k) => [k, new Set()])); // activité de l'univers → places prises
  let tagger = null;
  let first = true;
  let T = 0;
  const reach = new V3();
  // Une place libre sur un banc, au hasard (-1 : aucune, ou pas de bancs dans cet univers).
  function freeSeat() {
    if (!kit.benches) return -1;
    const free = kit.benches().map((_, i) => i).filter((i) => !seats.has(i));
    return free.length ? free[Math.floor(rand() * free.length)] : -1;
  }
  // Une place libre pour une activité de l'univers, au hasard (-1 : aucune).
  function freePlace(kind) {
    const free = extras[kind].places().map((_, i) => i).filter((i) => !busy.get(kind).has(i));
    return free.length ? free[Math.floor(rand() * free.length)] : -1;
  }
  // Devant son bâtiment : quand il ira peut-être s'asseoir sur un banc.
  const nextSit = () => T + SIT_AFTER[0] + rand() * (SIT_AFTER[1] - SIT_AFTER[0]);

  // Il sort : une activité, une place (devant son lieu, au mur ou sur un banc), sa silhouette. instant : déjà sur
  // place (au lancement, ou quand la ville n'est pas sous les yeux).
  function start(a, cell, instant) {
    const here = kit.spots(cell);
    if (!taken.has(cell)) taken.set(cell, new Set());
    const used = taken.get(cell);
    const open = Object.keys(extras).filter((k) => freePlace(k) >= 0);
    const kind = pickActivity(rand(), !tagger, freeSeat() >= 0, { dehors, extras: open });
    const extra = extras[kind];
    let spot = -1, place = -1, at = -1;
    if (kind === TAG) tagger = a.id;
    else if (kind === BANC) { place = freeSeat(); seats.add(place); }
    else if (extra) { at = freePlace(kind); busy.get(kind).add(at); }
    else {
      spot = freeSpot(here.length, used);
      if (spot < 0) return false;
      used.add(spot);
    }
    const route = (kind === TAG ? kit.tagRoute(cell) : kind === BANC ? kit.benchRoute(cell, place) : extra ? extra.route(cell, at) : kit.route(cell, spot)).map((q) => v3(q));
    const p = createPerson(a.look, dress);
    p.id = a.id;
    group.add(p.root);
    const facing = kind === TAG ? kit.wallFacing : kind === BANC ? kit.benches()[place].facing : extra ? extra.places()[at].facing : here[spot].facing;
    // sitAt : quand il ira peut-être s'asseoir sur un banc ; jamais pour celui qui reste devant son bâtiment.
    const e = { id: a.id, cell, kind, spot, seat: place, place: at, route, p, phase: 'going', facing, gadget: GADGETS[Math.floor(rand() * GADGETS.length)], sitAt: staysPut(rand()) ? Infinity : nextSit() };
    if (kind === BANC) e.sitting = benchActivity(rand());
    if (extra) { const acts = extra.acts || [kind]; e.act = acts[Math.floor(rand() * acts.length)]; }
    out.set(a.id, e);
    if (instant) {
      p.root.position.copy(route[route.length - 1]);
      arrive(e, false);
    } else {
      p.root.position.copy(route[0]);
      p.root.rotation.y = Math.atan2(route[1].x - route[0].x, route[1].z - route[0].z);
      walk(p, route.slice(1), () => arrive(e));
    }
    return true;
  }
  function arrive(e, smooth = true) {
    e.phase = 'there';
    if (e.kind === BANC) {
      // Assis sur le banc, tourné comme lui (ou allongé, ou adossé : sa pose) : il s'y repose, regarde son téléphone
      // ou écoute de la musique.
      const s = kit.benches()[e.seat];
      seat(e.p, { seat: v3([s.x, s.z, s.y]), facing: s.facing, pose: s.pose }, smooth);
      setActivity(e.p, e.sitting, T, { color: e.gadget });
      return;
    }
    const extra = extras[e.kind];
    if (extra) {
      // Une activité de l'univers : assis (ou allongé) à sa place, ou debout.
      const pl = extra.places()[e.place];
      if (pl.sit) seat(e.p, { seat: v3([pl.x, pl.z, pl.y]), facing: pl.facing, pose: pl.pose }, smooth);
      else stand(e.p, pl.facing, smooth);
      setActivity(e.p, e.act, T, { color: e.gadget });
      return;
    }
    stand(e.p, e.facing, smooth);
    if (e.kind === TAG) beginPiece(e);
    else setActivity(e.p, e.kind, T, { color: e.gadget });
  }
  // Devant son bâtiment depuis un moment : il va parfois s'asseoir sur un banc libre (de sa place, par où il est venu
  // jusqu'à la porte, puis le trajet du banc). Sa route devient celle du banc : il en reviendra par là.
  function maybeSit(e) {
    e.sitAt = nextSit();
    if (rand() * SIT_CHANCE >= 1) return;
    const place = freeSeat();
    if (place < 0) return;
    taken.get(e.cell)?.delete(e.spot);
    seats.add(place);
    const bench = kit.benchRoute(e.cell, place).map((q) => v3(q)), fromSpot = kit.route(e.cell, e.spot).map((q) => v3(q));
    const was = e.kind;
    Object.assign(e, { kind: BANC, spot: -1, seat: place, route: bench, phase: 'going', facing: kit.benches()[place].facing, sitting: rand() < 0.5 ? benchActivity(rand()) : was });
    setActivity(e.p, null);
    walk(e.p, [...fromSpot.slice(1, -1).reverse(), ...bench.slice(2)], () => arrive(e));
  }
  // Une nouvelle pièce : les bombes de ses couleurs.
  function beginPiece(e) {
    const { cans } = kit.wall.begin(rand);
    setActivity(e.p, kit.wall.activity || TAG, T, { color: cans[0], second: cans[1] });
    e.paint = { start: T, mode: 'paint' };
  }
  // Quelques pas jusqu'à target, puis de nouveau face au mur.
  function stepTo(e, target, then) {
    walk(e.p, [target], () => { stand(e.p, e.facing, true); then?.(); });
  }
  // Le tagueur, à chaque image : il peint (le bras suit la bombe, il se déplace le long du mur), regarde sa pièce
  // finie, puis en recommence une.
  function paintStep(e, dt) {
    const pp = e.paint;
    if (!pp) return;
    if (pp.mode === 'paint') {
      // Pendant qu'il se déplace, la peinture attend.
      if (e.p.mode !== 'stand') { pp.start += dt; kit.wall.pause(); return; }
      const r = kit.wall.paint(T - pp.start, T);
      if (!r) return;
      if (r.done) {
        kit.wall.finish();
        e.p.reach = null;
        pp.mode = 'admire';
        pp.until = Infinity;
        stepTo(e, v3(kit.admireAt()), () => { pp.until = T + ADMIRE; });
        return;
      }
      e.p.reach = reach.set(r.point[0], r.point[1], r.point[2]);
      setSprayColor(e.p, r.color);
      const target = v3(kit.standAt(r.o));
      if (e.p.root.position.distanceTo(target) > STEP) stepTo(e, target);
    } else if (pp.mode === 'admire' && T > pp.until && e.p.mode === 'stand') {
      // Retour au mur, côté gauche : la pièce suivante commence là.
      pp.mode = 'walk';
      stepTo(e, v3(kit.standAt(-Infinity)), () => beginPiece(e));
    }
  }

  function release(e) {
    if (e.kind === TAG) { if (tagger === e.id) tagger = null; kit.wall.stop(); e.paint = null; e.p.reach = null; }
    else if (e.kind === BANC) seats.delete(e.seat);
    else if (extras[e.kind]) busy.get(e.kind).delete(e.place);
    else taken.get(e.cell)?.delete(e.spot);
  }
  function drop(e) {
    out.delete(e.id);
    setActivity(e.p, null);
    group.remove(e.p.root);
    // Sa silhouette fusionnée lui est propre ; les boîtes et les matériaux de kit.js sont partagés.
    e.p.root.traverse((o) => { if (o.isMesh && !(o.geometry instanceof THREE.BoxGeometry)) o.geometry.dispose(); });
  }
  // Il rentre : par où il est venu, jusqu'à la porte (walkBack), ou tout de suite.
  function stop(id, walkBack) {
    const e = out.get(id);
    if (!e || e.phase === 'back') return;
    release(e);
    if (!walkBack) { drop(e); return; }
    const remaining = e.phase === 'going' ? e.p.path?.length || 0 : 0;
    const back = e.route.slice(0, e.route.length - remaining).reverse();
    e.phase = 'back';
    e.until = T + BACK_MAX;
    setActivity(e.p, null);
    if (!back.length) { drop(e); return; }
    walk(e.p, back, () => drop(e));
  }

  return {
    group,
    // Qui sort, qui rentre (appelé chaque seconde et à chaque nouvelle d'un membre). visible : la ville est sous les
    // yeux (sinon, ils apparaissent directement à leur place et disparaissent d'un coup).
    sync(agents, now, { visible = true } = {}) {
      const ids = new Set();
      for (const a of agents) {
        ids.add(a.id);
        const cell = cellOf(a);
        const want = cell != null && wantsBreak(a, now);
        const e = out.get(a.id);
        if (want && !e) { if (start(a, cell, first || !visible)) onOut?.(a); }
        else if (!want && e && e.phase !== 'back') { stop(a.id, visible); onBack?.(a); }
      }
      // Membres partis (libérés, tâche close) : ils rentrent aussi.
      for (const id of [...out.keys()]) if (!ids.has(id)) stop(id, visible);
      first = false;
    },
    isOut: (id) => !!out.get(id) && out.get(id).phase !== 'back',
    kindOf: (id) => out.get(id)?.kind || null,
    figure: (id) => out.get(id)?.p || null,
    // Ce qu'on peut cliquer (survol, sélection) : ceux qui sont dehors.
    hits: () => [...out.values()].filter((e) => e.phase !== 'back').map((e) => e.p.root),
    stop,
    setVisible(v) { group.visible = v; },
    update(dt, t) {
      T = t;
      for (const e of [...out.values()]) {
        updatePerson(e.p, dt, t);
        if (e.kind === TAG && e.phase === 'there') paintStep(e, dt);
        else if (dehors.includes(e.kind) && e.phase === 'there' && kit.benches && t > e.sitAt && group.visible) maybeSit(e);
        if (e.phase === 'back' && t > e.until) drop(e);
      }
      // Les activités de l'univers qui s'animent ensemble (le ballon du volley) : ceux qui y sont, arrivés.
      if (!group.visible) return;
      for (const [kind, x] of Object.entries(extras)) {
        if (!x.update) continue;
        const list = [];
        for (const e of out.values()) if (e.kind === kind && e.phase === 'there' && e.p.mode !== 'walk') list.push({ p: e.p, i: e.place });
        x.update(list, t, dt);
      }
    },
  };
}
