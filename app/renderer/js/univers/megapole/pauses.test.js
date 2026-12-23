// La pause dehors à Mégapole (pauses.js) : assez de places devant chaque lieu, sur le trottoir et pas dans un mur, des
// trajets qui ne traversent ni bâtiment ni canal, et une pièce qui tient sur le mur sous le pont.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DESKS_PER_TASK, MAX_TASKS } from '../../../../core/office.js';
import { LIEUX, TOWERS, RAIL, RAIL_PIECES, SERVICES, HOARDINGS, METRO, PARK, inGround, inWater, P, UV, rotUV } from './plan.js';
import { spots, door, route, tagRoute, standAt, admireAt, wallPoint, benches, benchRoute, PIECE, FACE } from './pauses.js';

// Un point dans un rectangle tourné (bâtiment, tronçon de viaduc), avec une marge.
function inside([x, z], rect, margin = 0) {
  const c = Math.cos(rect.rot), s = Math.sin(rect.rot);
  const dx = x - rect.x, dz = z - rect.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.abs(lx) < rect.w / 2 + margin && Math.abs(lz) < rect.d / 2 + margin;
}
const OBSTACLES = [
  ...LIEUX.map((l) => ({ ...l, what: l.id })), ...TOWERS.map((t, i) => ({ ...t, what: `tour ${i}` })), ...RAIL_PIECES.map((p, i) => ({ ...p, what: `viaduc ${i}` })),
  ...Object.values(SERVICES).map((s) => ({ ...s, what: s.id })), ...HOARDINGS.map((h, i) => ({ ...h, what: `palissade ${i}` })), { ...METRO, what: 'bouche de métro' },
];
const blocked = (pt, margin = 0.15) => (inWater(...pt) ? { what: 'le canal' } : OBSTACLES.find((o) => inside(pt, o, margin)));
const onGround = ([x, z]) => inGround(x, z);
// Les points d'un trajet, tous les 20 cm.
function* along(pts) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2));
    for (let k = 0; k <= n; k++) yield [ax + (bx - ax) * k / n, az + (bz - az) * k / n];
  }
}

test('pause : assez de places devant chaque lieu, sur le trottoir, écartées les unes des autres', () => {
  assert.equal(LIEUX.length, MAX_TASKS);
  for (let cell = 0; cell < LIEUX.length; cell++) {
    const list = spots(cell);
    assert.ok(list.length >= DESKS_PER_TASK, `${LIEUX[cell].id} : ${list.length} places pour ${DESKS_PER_TASK} membres`);
    for (const s of list) {
      assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.facing));
      assert.ok(onGround([s.x, s.z]), `${LIEUX[cell].id} : place hors de la ville`);
      const o = blocked([s.x, s.z]);
      assert.ok(!o, `${LIEUX[cell].id} : place dans ${o?.what}`);
    }
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      assert.ok(Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z) > 0.75, `${LIEUX[cell].id} : places ${i} et ${j} trop proches`);
    }
  }
});

test('pause : de la porte à sa place, et de la porte au mur, sans traverser de bâtiment', () => {
  for (let cell = 0; cell < LIEUX.length; cell++) {
    const id = LIEUX[cell].id, d = door(cell);
    assert.ok(inside(d.in, LIEUX[cell], 0.1), `${id} : la silhouette apparaît à la porte`);
    for (let i = 0; i < spots(cell).length; i++) {
      const r = route(cell, i), s = spots(cell)[i];
      assert.deepEqual(r[0], d.in);
      assert.deepEqual(r[r.length - 1], [s.x, s.z]);
      // Passé le seuil de la porte, aucun obstacle.
      for (const pt of along(r.slice(1))) assert.ok(!blocked(pt, 0.1), `${id}, place ${i} : le trajet traverse ${blocked(pt, 0.1)?.what}`);
    }
    const t = tagRoute(cell);
    assert.deepEqual(t[0], d.in);
    assert.deepEqual(t[t.length - 1], standAt(PIECE.o));
    for (const pt of along(t.slice(1))) {
      assert.ok(onGround(pt), `${id} : le trajet vers le mur sort de la ville`);
      assert.ok(!blocked(pt, 0.1), `${id} : le trajet vers le mur traverse ${blocked(pt, 0.1)?.what}`);
    }
  }
});

test('pause : la pièce tient sur le bout du viaduc, sous le pont, et le tagueur se tient devant', () => {
  // Le bout du tronçon de viaduc tourné vers le canal.
  assert.ok(RAIL_PIECES.some((p) => Math.abs(p.s1 - FACE) < 1e-6), 'le mur est le bout d’un tronçon de viaduc');
  assert.ok(PIECE.o - PIECE.w / 2 >= RAIL.off - RAIL.half && PIECE.o + PIECE.w / 2 <= RAIL.off + RAIL.half, 'la pièce tient dans la largeur du viaduc');
  assert.ok(PIECE.y - PIECE.h / 2 > 0.2, 'la pièce commence au-dessus du sol');
  assert.ok(PIECE.y + PIECE.h / 2 < RAIL.y - 1.9, 'la pièce reste sous le pont d’acier');
  const [x0, y0, z0] = wallPoint(0, 0), [x1, y1, z1] = wallPoint(1, 1);
  assert.ok(y0 > y1, 'le haut de la toile est en haut');
  assert.ok(Math.abs(Math.hypot(x1 - x0, z1 - z0) - PIECE.w) < 0.01);
  // Le tagueur, où qu'il soit le long du mur, et quand il se recule : ni dans le viaduc ni dans un bâtiment.
  for (const o of [-Infinity, PIECE.o - 1, PIECE.o, PIECE.o + 1, Infinity]) assert.ok(!blocked(standAt(o), 0.1), `tagueur en ${o}`);
  assert.ok(!blocked(admireAt(), 0.1));
});

// Le square : les bancs (1,72 × 0,56 m) et la margelle de la fontaine.
const BENCHES = PARK.benches.map((b, i) => { const [x, z] = P(b.u, b.v); return { x, z, w: 1.72, d: 0.56, rot: rotUV(...b.facing), what: `banc ${i}` }; });
const inBasin = ([x, z]) => { const [u, v] = UV(x, z); return Math.hypot(u - PARK.fountain.u, v - PARK.fountain.v) < PARK.fountain.rim + 0.1; };

test('pause : des places sur les bancs du square, et de chaque lieu à chacune sans traverser de bâtiment, l’eau, la fontaine ni un autre banc', () => {
  const list = benches();
  assert.equal(list.length, PARK.benches.length * 2, 'deux places par banc');
  list.forEach((s, i) => {
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.facing));
    assert.ok(onGround([s.x, s.z]) && !blocked([s.x, s.z]) && !inBasin([s.x, s.z]), `place ${i}`);
    assert.ok(inside([s.x, s.z], BENCHES[PARK.seats[i].bench]), `place ${i} : sur son banc`);
    for (let a = i + 1; a < list.length; a++) assert.ok(Math.hypot(list[a].x - s.x, list[a].z - s.z) > 0.6, `places ${i} et ${a} trop proches`);
  });
  for (let cell = 0; cell < LIEUX.length; cell++) {
    const id = LIEUX[cell].id, d = door(cell);
    for (let i = 0; i < list.length; i++) {
      const r = benchRoute(cell, i), own = BENCHES[PARK.seats[i].bench];
      assert.deepEqual(r[0], d.in);
      assert.deepEqual(r[r.length - 1], [list[i].x, list[i].z]);
      // Jusqu'au pied de son banc : ni bâtiment, ni eau, ni fontaine, ni banc ; le dernier pas, sur le sien.
      for (const pt of along(r.slice(1, -1))) {
        assert.ok(onGround(pt), `${id} → place ${i} : hors de la ville`);
        const o = blocked(pt, 0.1) || (inBasin(pt) && { what: 'la fontaine' }) || BENCHES.find((b) => inside(pt, b, 0.05));
        assert.ok(!o, `${id} → place ${i} : le trajet traverse ${o?.what}`);
      }
      for (const pt of along(r.slice(-2))) assert.ok(!inBasin(pt) && !BENCHES.find((b) => b !== own && inside(pt, b, 0.05)), `${id} → place ${i} : le dernier pas`);
    }
  }
});
