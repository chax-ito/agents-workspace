// La pause dehors aux Alizés (pauses.js) : assez de places devant chaque lieu, sur le sable (ou les terrasses des
// bungalows) et pas dans un mur, et des trajets qui ne traversent ni bâtiment, ni l'eau, ni un rocher, un cocotier ou
// un buisson, ni ce qu'on a posé sur la plage (château, terrain de volley, transats, serviettes, hamacs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DESKS_PER_TASK, MAX_TASKS } from '../../../../core/office.js';
import { LIEUX, SERVICES, PALMS, ROCKS, BUSHES, PAUSES, NUIT, toWorld, onLand, shoreDistance } from './plan.js';
import {
  spots, door, route, tagRoute, standAt, admireAt, benches, benchRoute, EXTRAS, DEHORS, CASTLE, COURT, PARASOLS, WALL_FACING, BEACH,
} from './pauses.js';

// Un point dans un rectangle tourné (repère d'un bâtiment : rot, w le long de x, d le long de z), avec une marge.
function inRect([x, z], r, margin = 0) {
  const c = Math.cos(r.rot || 0), s = Math.sin(r.rot || 0);
  const dx = x - r.x, dz = z - r.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.abs(lx) < r.w / 2 + margin && Math.abs(lz) < r.d / 2 + margin;
}
// Un rectangle donné dans le repère d'un lieu (lx, lz : son centre).
const near = (L, lx, lz, w, d, what, rot = 0) => { const [x, z] = toWorld(L, lx, lz); return { x, z, w, d, rot: (L.rot || 0) + rot, what }; };
const [PA, SU, PE] = LIEUX;
const S = SERVICES.commissariat;
const RECTS = [
  { x: PA.x, z: PA.z, w: PA.w + 0.8, d: PA.d + 0.8, what: 'la paillote' }, near(PA, 2.1, 3.15, 1.8, 0.5, 'l’escalier de la paillote'),
  near(PA, PA.w / 2 + 0.55, PA.d / 2 + 1.4, 0.8, 0.15, 'le panneau de la paillote', -0.3),
  { x: SU.x, z: SU.z, w: SU.w + 0.3, d: SU.d + 0.3, what: 'l’école de surf' }, near(SU, -2.45, 3.05, 1.7, 0.6, 'le râtelier de planches'),
  near(SU, 4.5, 3.5, 1.0, 0.3, 'les planches plantées'), near(SU, 3.7, 0.5, 0.3, 2.4, 'les combinaisons'), near(SU, 3.3, 3.45, 0.8, 0.15, 'le panneau de l’école', -0.2),
  { x: PE.x, z: PE.z, w: PE.w + 0.4, d: PE.d + 0.4, rot: PE.rot, what: 'la cabane' }, near(PE, 2.1, 3.4, 0.8, 0.15, 'le panneau de la cabane', -0.15),
  near(PE, 5.2, 2.4, 3.0, 0.2, 'le séchoir à filets'), near(PE, -3.8, 0.7, 0.9, 2.2, 'les casiers'),
  ...LIEUX[3].huts.flatMap(([x, z], i) => [
    { x, z: z - 0.6, w: 3.2, d: 2.6, what: `la case ${i}` }, { x: x + 1.0, z: z + 1.95, w: 1.5, d: 0.62, what: `la chaise longue ${i}` },
    { x, z: z + 2.5, w: 3.7, d: 0.08, what: `la rambarde ${i}` },
  ]),
  { x: 23.1, z: 1.3, w: 1.8, d: 0.2, rot: Math.PI / 2 - 0.4, what: 'le panneau des bungalows' },
  ...[-1, 1].map((s) => ({ x: S.x + s * 1.8, z: S.z + 0.2, w: 0.3, d: 3.8, what: 'les pilotis du poste de secours' })),
  near(S, -3.7, 1.2, 3.0, 1.1, 'la rampe du poste de secours'),
  { x: 2, z: -2.9, w: 1.6, d: 18.6, what: 'ton ponton' }, { x: -21.5, z: 7.5, w: 3.9, d: 1.45, rot: 1.3, what: 'la barque' },
];
const CIRCLES = [
  ...PALMS.map(([x, z]) => ({ x, z, r: 0.35, what: `le cocotier ${x}, ${z}` })), ...ROCKS.map(([x, z, r], i) => ({ x, z, r, what: `le rocher ${i}`, rock: i })),
  ...BUSHES.map(([x, z, k = 1]) => ({ x, z, r: 0.9 * k, what: `le buisson ${x}, ${z}` })), { x: 23.0, z: 2.4, r: 0.15, what: 'une torche' }, { x: 23.0, z: 4.8, r: 0.15, what: 'une torche' },
  // La nuit (nuit.js) : le feu de camp et son cercle de pierres, les torches de bambou.
  { x: NUIT.feu[0], z: NUIT.feu[1], r: 0.75, what: 'le feu de camp' }, ...NUIT.torches.map(([x, z]) => ({ x, z, r: 0.15, what: `la torche ${x}, ${z}` })),
];
// Ce qu'on a posé sur la plage pour les pauses (on y va, mais on ne le traverse pas en chemin).
const COURT_RECT = { x: COURT.x, z: COURT.z, w: COURT.L + 0.2, d: COURT.W + 0.2, rot: COURT.rot, what: 'le terrain de volley' };
const TRANSATS = PAUSES.transats.xs.map((x, i) => ({ x, z: PAUSES.transats.z, w: 0.7, d: 1.95, what: `le transat ${i}` }));
// (La serviette est sous le corps allongé : un peu en arrière du bassin, vers la tête ; plage.js.)
const TOWELS = PAUSES.serviettes.map(([x, z, f], i) => ({ x: x - Math.sin(f) * 0.22, z: z - Math.cos(f) * 0.22, w: 0.78, d: 1.78, rot: f, what: `la serviette ${i}` }));
const HAMMOCKS = PAUSES.hamacs.map(([[ax, az], [bx, bz]], i) => ({ x: (ax + bx) / 2, z: (az + bz) / 2, w: 0.9, d: Math.hypot(bx - ax, bz - az) - 0.8, rot: Math.atan2(bx - ax, bz - az), what: `le hamac ${i}` }));
const PLAGE = [COURT_RECT, ...TRANSATS, ...TOWELS, ...HAMMOCKS, ...PARASOLS.map(([x, z]) => ({ x, z, w: 0.3, d: 0.3, what: 'un parasol' }))];

// Ce que traverse le point (x, z) : un obstacle (avec une marge), ou rien. skip : ce qu'on a le droit de toucher.
function blocked([x, z], skip = new Set(), margin = 0.12) {
  for (const r of [...RECTS, ...PLAGE]) if (!skip.has(r.what) && inRect([x, z], r, margin)) return r.what;
  for (const c of CIRCLES) if (!skip.has(c.what) && Math.hypot(x - c.x, z - c.z) < c.r + margin) return c.what;
  if (!skip.has('château') && Math.hypot(x - CASTLE.x, z - CASTLE.z) < CASTLE.r + margin) return 'le château de sable';
  return null;
}
// Sur le sable (pas dans l'eau, à au moins 50 cm du bord), sauf en hauteur (terrasses, ponton et ses marches,
// rochers) ou à l'eau exprès (la baignade).
const dry = ([x, z, y = 0]) => y > 0.15 || y < -0.2 || (onLand(x, z) && shoreDistance(x, z) > 0.5);
// Les points d'un trajet, tous les 20 cm : [x, z, y].
function* along(pts) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az, ay = 0] = pts[i], [bx, bz, by = 0] = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2));
    for (let k = 0; k <= n; k++) yield [ax + (bx - ax) * k / n, az + (bz - az) * k / n, ay + (by - ay) * k / n];
  }
}
// Un trajet : du seuil de sa porte (r[1]) jusqu'à last points avant la fin, ni obstacle ni eau ; les derniers pas
// peuvent toucher ce qui est dans skip.
function check(r, label, { last = 1, skip = [] } = {}) {
  const sk = new Set(skip);
  for (const p of along(r.slice(1, r.length - last))) {
    assert.ok(dry(p), `${label} : le trajet passe dans l’eau en ${p.map((v) => v.toFixed(1))}`);
    const o = blocked(p);
    assert.ok(!o, `${label} : le trajet traverse ${o} en ${p.map((v) => v.toFixed(1))}`);
  }
  for (const p of along(r.slice(r.length - last - 1))) {
    const o = blocked(p, sk, 0.05);
    assert.ok(!o, `${label} : les derniers pas traversent ${o} en ${p.map((v) => v.toFixed(1))}`);
  }
}
const same = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
const xyz = (s) => (s.y ? [s.x, s.z, s.y] : [s.x, s.z]);

test('alizés, pause : le chemin de la plage reste sur le sable, sans rien traverser', () => {
  const pts = Object.values(BEACH);
  check([pts[0], ...pts], 'le chemin de la plage');
  for (const [x, z] of Object.values(BEACH)) assert.ok(onLand(x, z) && shoreDistance(x, z) > 0.8, `le point ${x}, ${z} est au bord de l’eau`);
});

test('alizés, pause : assez de places devant chaque lieu, écartées les unes des autres, et sans obstacle jusqu’à elles', () => {
  assert.equal(LIEUX.length, MAX_TASKS);
  for (let cell = 0; cell < LIEUX.length; cell++) {
    const id = LIEUX[cell].id, list = spots(cell), d = door(cell);
    assert.ok(list.length >= DESKS_PER_TASK, `${id} : ${list.length} places pour ${DESKS_PER_TASK} membres`);
    list.forEach((s, i) => {
      assert.ok([s.x, s.z, s.y, s.facing].every(Number.isFinite), `${id} : place ${i}`);
      assert.ok(dry([s.x, s.z, s.y]), `${id} : la place ${i} est dans l’eau`);
      assert.ok(!blocked([s.x, s.z]), `${id} : la place ${i} est dans ${blocked([s.x, s.z])}`);
      for (let j = i + 1; j < list.length; j++) assert.ok(Math.hypot(list[j].x - s.x, list[j].z - s.z) > 0.75, `${id} : places ${i} et ${j} trop proches`);
      const r = route(cell, i);
      assert.ok(same(r[0], d.in), `${id} : le trajet part de la porte`);
      assert.ok(same(r[r.length - 1], xyz(s)), `${id} : le trajet arrive à la place ${i}`);
      check(r, `${id} → place ${i}`);
    });
  }
});

test('alizés, pause : le château de sable, au fond de la plage, et le chemin de chaque lieu jusqu’à lui', () => {
  assert.ok(onLand(CASTLE.x, CASTLE.z) && shoreDistance(CASTLE.x, CASTLE.z) > CASTLE.r + 0.6, 'le château est sur le sable sec');
  assert.ok(!blocked([CASTLE.x, CASTLE.z], new Set(['château'])), 'rien sous le château');
  for (const o of [-Infinity, -0.3, 0, 0.3, Infinity]) {
    const p = standAt(o);
    assert.ok(!blocked(p) && dry(p), `le bâtisseur en ${o}`);
    // Tourné vers le château.
    const toward = Math.atan2(CASTLE.x - p[0], CASTLE.z - p[1]);
    assert.ok(Math.abs(Math.atan2(Math.sin(toward - WALL_FACING), Math.cos(toward - WALL_FACING))) < 0.6, `le bâtisseur regarde son château (${o})`);
  }
  assert.ok(!blocked(admireAt()) && dry(admireAt()));
  for (let cell = 0; cell < LIEUX.length; cell++) {
    const r = tagRoute(cell);
    assert.ok(same(r[0], door(cell).in));
    assert.ok(same(r[r.length - 1], standAt(0)));
    check(r, `${LIEUX[cell].id} → château`);
  }
});

test('alizés, pause : les transats et les serviettes, et le chemin jusqu’à chacun', () => {
  const list = benches();
  assert.equal(list.length, PAUSES.transats.xs.length + PAUSES.serviettes.length);
  list.forEach((b, i) => {
    assert.ok([b.x, b.z, b.y, b.facing].every(Number.isFinite), `place ${i}`);
    assert.ok(['recline', 'lie'].includes(b.pose), `place ${i} : sa pose`);
    const own = (b.pose === 'recline' ? TRANSATS[i] : TOWELS[i - TRANSATS.length]);
    assert.ok(inRect([b.x, b.z], own), `place ${i} : sur son transat, sa serviette`);
    for (let cell = 0; cell < LIEUX.length; cell++) {
      const r = benchRoute(cell, i);
      assert.ok(same(r[0], door(cell).in));
      assert.ok(same(r[r.length - 1], xyz(b)));
      check(r, `${LIEUX[cell].id} → ${own.what}`, { skip: [own.what] });
    }
  });
});

test('alizés, pause : la baignade, les hamacs, la pêche, le volley, et le chemin jusqu’à chaque place', () => {
  assert.deepEqual(DEHORS, ['coco', 'music', 'phone']);
  const lastLegs = { swim: 3, hamac: 1, peche: 0, volley: 1 };
  for (const [kind, x] of Object.entries(EXTRAS)) {
    const list = x.places();
    assert.ok(list.length >= 2, `${kind} : au moins deux places`);
    list.forEach((p, i) => {
      assert.ok([p.x, p.z, p.y, p.facing].every(Number.isFinite), `${kind} ${i}`);
      for (let cell = 0; cell < LIEUX.length; cell++) {
        const r = x.route(cell, i), label = `${LIEUX[cell].id} → ${kind} ${i}`;
        assert.ok(same(r[0], door(cell).in), label);
        assert.ok(same(r[r.length - 1], xyz(p)), `${label} : arrive à sa place`);
        // Les pêcheurs grimpent sur leurs rochers ; dans le hamac, on s'allonge dans le hamac.
        const climb = kind === 'peche' ? r.length - r.findIndex((q) => q[2] > 0.1) : lastLegs[kind];
        check(r, label, { last: Math.max(1, climb), skip: ['le rocher 0', 'le rocher 1', 'le hamac 0', 'le hamac 1', 'le terrain de volley'] });
      }
    });
  }
  // Les baigneurs, dans l'eau ; les pêcheurs, au bord de leur rocher (au-dessus de l'eau) ; les joueurs, sur le terrain.
  for (const p of EXTRAS.swim.places()) assert.ok(!onLand(p.x, p.z) && shoreDistance(p.x, p.z) > 2, 'un baigneur dans le lagon');
  EXTRAS.peche.places().forEach((p, i) => assert.ok(Math.hypot(p.x - ROCKS[i][0], p.z - ROCKS[i][1]) < ROCKS[i][2], `pêcheur ${i} sur son rocher`));
  for (const p of EXTRAS.volley.places()) assert.ok(inRect([p.x, p.z], COURT_RECT), 'un joueur sur le terrain');
  const v = EXTRAS.volley.places();
  assert.ok(Math.abs(Math.atan2(Math.sin(v[0].facing - v[1].facing), Math.cos(v[0].facing - v[1].facing))) > 3, 'les deux premiers joueurs face à face');
});
