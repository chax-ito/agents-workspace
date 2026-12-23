// L'heure du monde : la part de nuit selon l'heure, l'heure lisible, et l'horloge (heure du PC ou réglée à la main,
// réglage retenu).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nightOf, isNightHour, wrapHour, formatHour, createClock, DAWN, DUSK } from './heure.js';

test('la part de nuit : plein jour, nuit noire, et des transitions douces à l’aube et au crépuscule', () => {
  assert.equal(nightOf(12), 0);
  assert.equal(nightOf(DAWN[1]), 0);
  assert.equal(nightOf(DUSK[0]), 0);
  assert.equal(nightOf(2), 1);
  assert.equal(nightOf(23.5), 1);
  // Au milieu du crépuscule et de l'aube, la moitié.
  assert.ok(Math.abs(nightOf((DUSK[0] + DUSK[1]) / 2) - 0.5) < 1e-9);
  assert.ok(Math.abs(nightOf((DAWN[0] + DAWN[1]) / 2) - 0.5) < 1e-9);
  // Toujours entre 0 et 1, et la nuit tombe sans jamais remonter.
  let prev = 0;
  for (let h = DUSK[0]; h <= DUSK[1]; h += 0.1) {
    const k = nightOf(h);
    assert.ok(k >= 0 && k <= 1 && k >= prev - 1e-12, `${h} h`);
    prev = k;
  }
  assert.equal(isNightHour(20.5), true);
  assert.equal(isNightHour(18.2), false);
});

test('une heure hors bornes est ramenée dans la journée', () => {
  assert.equal(wrapHour(25), 1);
  assert.equal(wrapHour(-1), 23);
  assert.equal(nightOf(24 + 12), 0);
});

test('l’heure lisible', () => {
  assert.equal(formatHour(7.0833333), '7 h 05');
  assert.equal(formatHour(23.5), '23 h 30');
  assert.equal(formatHour(0), '0 h 00');
  assert.equal(formatHour(9.9999), '10 h 00', 'les minutes arrondies ne débordent pas');
});

function memory() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('l’horloge suit le PC, puis l’heure réglée à la main (retenue), puis le PC à nouveau', () => {
  const storage = memory();
  const now = () => new Date(2026, 11, 18, 14, 30);
  const c = createClock({ storage, now });
  assert.equal(c.isManual(), false);
  assert.equal(c.hour(), 14.5);
  const seen = [];
  c.onChange((h, manual) => seen.push([h, manual]));
  c.set(21.25);
  assert.equal(c.hour(), 21.25);
  assert.equal(c.isManual(), true);
  // Le réglage survit au rechargement de la page.
  assert.equal(createClock({ storage, now }).hour(), 21.25);
  c.set(null);
  assert.equal(c.hour(), 14.5);
  assert.equal(createClock({ storage, now }).isManual(), false);
  assert.deepEqual(seen, [[21.25, true], [14.5, false]]);
});

test('un réglage illisible est ignoré', () => {
  const storage = memory();
  storage.setItem('bureau.heure', 'midi');
  const c = createClock({ storage, now: () => new Date(2026, 0, 1, 9, 0) });
  assert.equal(c.isManual(), false);
  assert.equal(c.hour(), 9);
});

test('l’heure par défaut d’un univers (la Mégapole : minuit), tant que le chef n’a rien choisi', () => {
  const storage = memory();
  const now = () => new Date(2026, 11, 23, 16, 5);
  const c = createClock({ storage, now, fallback: 0 });
  assert.equal(c.mode(), 'default');
  assert.equal(c.hour(), 0);
  assert.equal(c.isManual(), false);
  const seen = [];
  c.onChange((h, manual, mode) => seen.push([h, manual, mode]));
  // « Maintenant » : l'heure du PC, et ce choix est retenu (au rechargement, plus de minuit).
  c.set(null);
  assert.equal(c.hour(), 16 + 5 / 60);
  assert.equal(createClock({ storage, now, fallback: 0 }).mode(), 'pc');
  // Réglée à la main : retenue aussi, et prioritaire sur l'heure par défaut.
  c.set(21.5);
  assert.equal(createClock({ storage, now, fallback: 0 }).hour(), 21.5);
  assert.deepEqual(seen, [[16 + 5 / 60, false, 'pc'], [21.5, true, 'manual']]);
});

test('sans heure par défaut, l’horloge suit le PC ; l’heure par défaut peut être donnée après coup', () => {
  const now = () => new Date(2026, 11, 23, 9, 30);
  const c = createClock({ storage: memory(), now });
  assert.equal(c.mode(), 'pc');
  assert.equal(c.hour(), 9.5);
  c.setDefault(0);
  assert.equal(c.mode(), 'default');
  assert.equal(c.hour(), 0);
  c.setDefault(null);
  assert.equal(c.mode(), 'pc');
  // Une heure par défaut hors bornes est ramenée dans la journée ; une illisible est ignorée.
  assert.equal(createClock({ storage: memory(), now, fallback: 24 }).hour(), 0);
  assert.equal(createClock({ storage: memory(), now, fallback: 'minuit' }).mode(), 'pc');
});
