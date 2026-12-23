// Tests du récapitulatif de livraison, sur un vrai dépôt git temporaire.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { git } from './git.js';
import { inspect } from './delivery.js';

const isolated = path.join(os.tmpdir(), `bureau-gitconfig-delivery-${process.pid}`);
await fs.writeFile(isolated, '');
process.env.GIT_CONFIG_GLOBAL = isolated;
process.env.GIT_CONFIG_NOSYSTEM = '1';
after(() => fs.rm(isolated, { force: true }));

// La branche main locale est en retard : origin/main a avancé de deux commits faits par d'autres, et la branche
// livrée a été rebasée dessus. Le récapitulatif (et la description de PR) ne parle que des commits de la branche.
test('base locale en retard : seuls les commits de la branche sont comptés et listés', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-delivery-'));
  after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const g = (...a) => git(dir, a);
  await g('init', '-q', '-b', 'main');
  await g('config', 'user.name', 'Test');
  await g('config', 'user.email', 'test@example.invalid');
  await fs.writeFile(path.join(dir, 'README.md'), '# Démo\n');
  await g('add', '.');
  await g('commit', '-q', '-m', 'init');
  await g('checkout', '-q', '-b', 'feat/x');
  for (const n of ['1', '2']) {
    await fs.writeFile(path.join(dir, `autre${n}.txt`), n);
    await g('add', '.');
    await g('commit', '-q', '-m', `Autre ${n}`);
  }
  await g('update-ref', 'refs/remotes/origin/main', 'HEAD');
  await fs.writeFile(path.join(dir, 'export.js'), 'export const csv = () => "";\n');
  await g('add', '.');
  await g('commit', '-q', '-m', 'Ajoute export CSV');

  const target = { worktreePath: dir, branch: 'feat/x', taskName: 'Export CSV', members: [] };
  const info = await inspect(target, { base: 'main' });
  assert.equal(info.baseFound, true);
  assert.equal(info.commitsAhead, 1);
  assert.deepEqual(info.commits.map((c) => c.replace(/^\w+ /, '')), ['Ajoute export CSV']);
  assert.match(info.defaultBody, /## Résumé\n\n- \w+ Ajoute export CSV\n/);
  assert.doesNotMatch(info.defaultBody, /Autre/);

  // Sans origin/main, la base locale seule : les deux autres commits comptent alors.
  await g('update-ref', '-d', 'refs/remotes/origin/main');
  assert.equal((await inspect(target, { base: 'main' })).commitsAhead, 3);
  // Sans aucune base, on ne sait pas.
  const none = await inspect(target, { base: 'inexistante' });
  assert.deepEqual([none.baseFound, none.commitsAhead, none.commits], [false, null, []]);
});
