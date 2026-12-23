// Tests de la pause dehors (logique sans 3D).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BREAK_AFTER, DEHORS, TAG, BANC, ON_BENCH, STAY_CHANCE, wantsBreak, pickActivity, freeSpot, benchActivity, staysPut } from './pause.js';

const now = 10_000_000;
const done = (extra = {}) => ({ state: 'done', report: 'C’est fait.', stoppedAt: now - BREAK_AFTER, ...extra });

test('pause : un membre qui a terminé depuis cinq minutes sort', () => {
  assert.equal(BREAK_AFTER, 5 * 60 * 1000);
  assert.equal(wantsBreak(done(), now), true);
  assert.equal(wantsBreak(done({ stoppedAt: now - BREAK_AFTER + 1000 }), now), false, 'terminé depuis moins de cinq minutes');
});

test('pause : ceux qui t’attendent, les autres états et les référents restent à leur poste', () => {
  const long = now - 3 * BREAK_AFTER;
  for (const state of ['working', 'waiting', 'error', 'idle']) assert.equal(wantsBreak(done({ state, stoppedAt: long }), now), false, state);
  // Son dernier message se termine sur une question : il attend ta réponse.
  assert.equal(wantsBreak(done({ report: 'Je pars sur quelle option ?', stoppedAt: long }), now), false);
  assert.equal(wantsBreak(done({ question: true, stoppedAt: long }), now), false);
  assert.equal(wantsBreak(done({ referent: true, stoppedAt: long }), now), false, 'le référent reste à sa place');
  assert.equal(wantsBreak(done({ compacting: true, stoppedAt: long }), now), false, 'la pause café se prend à son bureau');
  // Sans repère (ancien cœur) : on ne sait pas depuis quand, il reste.
  assert.equal(wantsBreak(done({ stoppedAt: null }), now), false);
  assert.equal(wantsBreak(done({ stoppedAt: undefined }), now), false);
  assert.equal(wantsBreak(null, now), false);
});

test('pause : une activité au hasard, le mur seulement s’il est libre', () => {
  const seen = new Set();
  for (let k = 0; k < 100; k++) seen.add(pickActivity(k / 100, true));
  assert.deepEqual([...seen].sort(), [...DEHORS, TAG].sort());
  seen.clear();
  for (let k = 0; k < 100; k++) seen.add(pickActivity(k / 100, false));
  assert.deepEqual([...seen].sort(), [...DEHORS].sort(), 'mur pris : jamais de tag');
  // Bornes du hasard.
  assert.equal(pickActivity(0, true), DEHORS[0]);
  assert.equal(pickActivity(0.999999, true), TAG);
  assert.equal(pickActivity(1, false), DEHORS[DEHORS.length - 1]);
});

test('pause : la première place libre devant le bâtiment, ou aucune', () => {
  assert.equal(freeSpot(3, new Set()), 0);
  assert.equal(freeSpot(3, new Set([0, 2])), 1);
  assert.equal(freeSpot(3, new Set([0, 1, 2])), -1);
  assert.equal(freeSpot(0, new Set()), -1);
});

test('pause : un banc seulement s’il en reste un de libre, et ce qu’on y fait', () => {
  const seen = new Set();
  for (let k = 0; k < 100; k++) seen.add(pickActivity(k / 100, true, true));
  assert.deepEqual([...seen].sort(), [...DEHORS, TAG, BANC].sort());
  seen.clear();
  for (let k = 0; k < 100; k++) seen.add(pickActivity(k / 100, false, true));
  assert.deepEqual([...seen].sort(), [...DEHORS, BANC].sort(), 'mur pris : un banc quand même');
  assert.equal(pickActivity(0.999999, true, true), BANC);
  for (let k = 0; k < 100; k++) assert.ok(ON_BENCH.includes(benchActivity(k / 100)));
  assert.equal(benchActivity(0.999999), ON_BENCH[ON_BENCH.length - 1]);
});

test('pause : certains restent devant leur bâtiment, d’autres finiront peut-être au square', () => {
  let stay = 0;
  for (let k = 0; k < 100; k++) if (staysPut(k / 100)) stay++;
  assert.equal(stay, Math.round(100 / STAY_CHANCE));
  assert.equal(staysPut(0), true);
  assert.equal(staysPut(0.999999), false);
});

test('pause : un univers change ce qu’on fait devant son bâtiment et ajoute ses activités', () => {
  const dehors = ['coco', 'music', 'phone'], extras = ['swim', 'volley'];
  const seen = new Set();
  for (let k = 0; k < 200; k++) seen.add(pickActivity(k / 200, true, true, { dehors, extras }));
  assert.deepEqual([...seen].sort(), [...dehors, TAG, BANC, ...extras].sort());
  assert.ok(!seen.has('smoke'), 'pas de cigarette quand l’univers a ses propres activités');
  // Une activité sans place libre n'est pas proposée (l'appelant ne la passe pas) ; les bornes du hasard.
  seen.clear();
  for (let k = 0; k < 200; k++) seen.add(pickActivity(k / 200, false, false, { dehors, extras: ['swim'] }));
  assert.deepEqual([...seen].sort(), [...dehors, 'swim'].sort());
  assert.equal(pickActivity(0, true, true, { dehors, extras }), 'coco');
  assert.equal(pickActivity(0.999999, true, true, { dehors, extras }), 'volley');
  // Sans options : comme avant.
  assert.equal(pickActivity(0, true), DEHORS[0]);
});
