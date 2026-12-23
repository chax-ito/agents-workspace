// Tests de la lecture d'un diff unifié par la visionneuse (fonction pure, sans navigateur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffRows, stepsOf, pickStep } from './viewer.js';

test('par commit : les commits dans l’ordre, puis « Non commité » ; l’étape suivie reste la dernière', () => {
  const log = { commits: [{ sha: 'a1' }, { sha: 'b2' }] };
  const local = { files: [{ path: 'x.js', add: 3, del: 1 }, { path: 'y.js', add: 2, del: 0 }] };
  assert.deepEqual(stepsOf(log, local).map((s) => s.id), ['a1', 'b2', 'local']);
  assert.deepEqual(stepsOf(log, local)[2].local, { files: 2, add: 5, del: 1 });
  assert.deepEqual(stepsOf(log, { files: [] }).map((s) => s.id), ['a1', 'b2']);
  assert.deepEqual(stepsOf(null, null), []);
  const steps = stepsOf(log, local);
  // Premier affichage : la dernière étape.
  assert.equal(pickStep(steps, null, true), 'local');
  // Un commit choisi par le chef reste choisi ; disparu (branche réécrite), on revient à la dernière.
  assert.equal(pickStep(steps, 'a1', false), 'a1');
  assert.equal(pickStep(steps, 'zz', false), 'local');
  // Le chef suivait le non commité, le membre a tout commité : il suit son nouveau commit.
  assert.equal(pickStep(stepsOf({ commits: [{ sha: 'a1' }, { sha: 'b2' }, { sha: 'c3' }] }, { files: [] }), 'local', true), 'c3');
  assert.equal(pickStep([], 'a1', false), null);
});

test('diff unifié : blocs, lignes ajoutées, supprimées et inchangées avec leurs numéros', () => {
  const diff = [
    'diff --git a/a.js b/a.js', 'index 1..2 100644', '--- a/a.js', '+++ b/a.js',
    '@@ -1,3 +1,3 @@ function f() {', ' const a = 1;', '-const b = 2;', '+const b = 3;', ' const c = 4;',
    '@@ -10,0 +11,1 @@', '+// fin', '\\ No newline at end of file',
  ].join('\n');
  const rows = diffRows(diff);
  assert.deepEqual(rows.map((r) => r.kind), ['hunk', 'ctx', 'del', 'add', 'ctx', 'hunk', 'add', 'meta']);
  assert.deepEqual([rows[0].text, rows[1].o, rows[1].n], ['function f() {', 1, 1]);
  assert.deepEqual([rows[2].o, rows[2].n, rows[2].text], [2, undefined, 'const b = 2;']);
  assert.deepEqual([rows[3].o, rows[3].n, rows[3].text], [undefined, 2, 'const b = 3;']);
  assert.deepEqual([rows[4].o, rows[4].n], [3, 3]);
  assert.equal(rows[6].n, 11);
  // Les en-têtes (---, +++) ne sont pas pris pour des lignes ; un renommage est signalé.
  assert.deepEqual(diffRows('diff --git a/x b/y\nsimilarity index 90%\nrename from x\nrename to y\n--- a/x\n+++ b/y').map((r) => r.text), ['Renommé depuis x']);
  assert.deepEqual(diffRows(''), []);
});
