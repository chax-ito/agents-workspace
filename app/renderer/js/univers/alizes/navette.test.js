// La navette des Alizés (navette.js) : à quai toutes les 20 minutes, trois minutes ; ses trajets restent dans l'eau
// et sortent du décor au large.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CYCLE, DOCKED, SAIL, phaseAt, untilDeparture, boatAt, DEPART, ARRIVEE, along } from './navette.js';
import { NAVETTE, GROUND, EMBARCADERE, onLand, shoreDistance } from './plan.js';

test('navette : à quai à l’heure pile, à 20 et à 40, trois minutes, puis au large jusqu’au retour', () => {
  assert.equal(CYCLE, 1200);
  for (const m of [0, 20, 40]) assert.equal(phaseAt(m * 60 + 10).phase, 'quai', `à ${m} min`);
  assert.equal(phaseAt(DOCKED + 1).phase, 'depart');
  assert.equal(phaseAt(DOCKED + SAIL + 1).phase, 'large');
  assert.equal(phaseAt(CYCLE - 1).phase, 'arrivee');
  assert.equal(phaseAt(-1).phase, 'arrivee', 'avant minuit aussi');
  for (const s of [0, 100, 300, 700, 1150, 1199]) {
    const { k } = phaseAt(s);
    assert.ok(k >= 0 && k <= 1, `avancement à ${s} s`);
  }
  assert.equal(untilDeparture(0), DOCKED);
  assert.equal(untilDeparture(DOCKED), CYCLE);
  assert.equal(untilDeparture(DOCKED + 60), CYCLE - 60);
});

test('navette : à quai, elle est à sa place ; au large, on ne la voit pas', () => {
  const b = boatAt(30);
  assert.ok(b.visible && b.x === NAVETTE.x && b.z === NAVETTE.z && b.yaw === NAVETTE.rot && b.speed === 0);
  assert.equal(boatAt(600).visible, false);
  // Elle part et arrive sans à-coup : au début du départ et à la fin de l'arrivée, elle est contre le quai.
  for (const s of [DOCKED + 0.01, CYCLE - 0.01]) {
    const p = boatAt(s);
    assert.ok(Math.hypot(p.x - NAVETTE.x, p.z - NAVETTE.z) < 0.05, `${s} s : contre le quai`);
    assert.ok(Math.abs(Math.atan2(Math.sin(p.yaw - NAVETTE.rot), Math.cos(p.yaw - NAVETTE.rot))) < 0.05, `${s} s : au cap d’à quai`);
  }
});

test('navette : ses trajets restent dans l’eau, loin du rivage et du quai, et finissent hors du décor', () => {
  const [a, b] = EMBARCADERE;
  const pierDist = (x, z) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
  };
  for (const [name, pts] of [['départ', DEPART], ['arrivée', ARRIVEE]]) {
    for (let k = 0; k <= 200; k++) {
      const p = along(pts, k / 200);
      if (p.x > GROUND.x1 || p.z > GROUND.z1) continue;
      assert.ok(!onLand(p.x, p.z) && shoreDistance(p.x, p.z) > 2.5, `${name} : près du rivage en ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
      // La coque (2,5 m de large) ne touche pas l'embarcadère (1,8 m de large).
      assert.ok(pierDist(p.x, p.z) > 2.0, `${name} : contre l’embarcadère en ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
    }
    const end = name === 'départ' ? pts[pts.length - 1] : pts[0];
    assert.ok(end[0] > GROUND.x1, `${name} : commence ou finit hors du décor`);
  }
});
