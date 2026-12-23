// Tests de l'arbre des branches (fonctions pures, sans navigateur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ago, branchState, badges, detailLines, forkOffset, treeOrder, summary } from './branches.js';

const now = Date.parse('2026-11-18T12:00:00Z');
const pr = (o = {}) => ({ number: 4, title: 'Export', state: 'OPEN', isDraft: false, review: null, mergeable: 'MERGEABLE', checks: { ok: 0, failed: 0, pending: 0, total: 0, failing: [] }, ...o });
const row = (o = {}) => ({ branch: 'feat/x', path: '/w/x', kind: 'task', branchExists: true, exists: true, main: 'origin/main', vsMain: { ahead: 2, behind: 0 }, upstream: 'origin/feat/x', vsUpstream: { ahead: 0, behind: 0 }, files: 0, conflicts: [], pr: null, ...o });
const texts = (r) => badges(r).map(([, t]) => t);

test('durées : de « à l’instant » à la date', () => {
  assert.equal(ago(now - 20 * 1000, now), 'à l’instant');
  assert.equal(ago(now - 3 * 3600 * 1000, now), 'il y a 3 h');
  assert.match(ago(now - 90 * 86400 * 1000, now), /^le \d+ /);
});

test('état d’une branche : bloquée, à reprendre, en ordre, fusionnée, rien encore', () => {
  assert.equal(branchState(row({ conflicts: ['a.js'] })), 'fail');
  assert.equal(branchState(row({ pr: pr({ checks: { failed: 1, failing: ['tests'] } }) })), 'fail');
  assert.equal(branchState(row({ pr: pr({ review: 'CHANGES_REQUESTED' }) })), 'fail');
  assert.equal(branchState(row({ vsMain: { ahead: 2, behind: 3 } })), 'warn');
  assert.equal(branchState(row({ vsUpstream: { ahead: 1, behind: 0 } })), 'warn');
  assert.equal(branchState(row({ upstream: null })), 'warn', 'jamais poussée');
  assert.equal(branchState(row()), 'ok');
  assert.equal(branchState(row({ pr: pr({ state: 'MERGED' }), vsMain: { ahead: 2, behind: 5 } })), 'merged');
  assert.equal(branchState(row({ vsMain: { ahead: 0, behind: 0 } })), 'idle');
});

test('signaux d’une feuille : seulement ce qui compte', () => {
  assert.deepEqual(texts(row()), ['✓']);
  assert.deepEqual(texts(row({ vsMain: { ahead: 0, behind: 0 } })), ['–']);
  assert.deepEqual(texts(row({ vsMain: { ahead: 3, behind: 2 }, vsUpstream: { ahead: 1, behind: 0 }, files: 4, conflicts: ['README.md'] })), ['⚡', '↓2', '↑1', '✎4']);
  assert.deepEqual(texts(row({ upstream: null, vsMain: { ahead: 3, behind: 0 } })), ['↑3'], 'jamais poussée : tous ses commits');
  assert.deepEqual(texts(row({ pr: pr({ checks: { ok: 1, failed: 1, pending: 0, total: 2, failing: ['tests'] } }) })), ['#4 ✗']);
  assert.deepEqual(texts(row({ pr: pr({ isDraft: true }) })), ['#4 ◌']);
  assert.deepEqual(texts(row({ pr: pr({ review: 'APPROVED' }) })), ['#4 ✓']);
  // Fusionnée : plus de retard ni de commits à pousser à signaler.
  assert.deepEqual(texts(row({ pr: pr({ state: 'MERGED' }), vsMain: { ahead: 2, behind: 4 }, vsUpstream: { ahead: 1, behind: 0 } })), ['#4 ✓']);
  assert.match(badges(row({ conflicts: ['a.js', 'b.js'] }))[0][2], /Conflit avec origin\/main : a\.js, b\.js/);
});

test('détail d’une branche : ce qui bloque d’abord', () => {
  const lines = detailLines(row({ conflicts: ['a.js'], vsMain: { ahead: 3, behind: 2 }, pr: pr({ checks: { failed: 1, failing: ['tests'] } }), last: { subject: 'Ajoute csv', at: Date.now() - 60000 } }));
  assert.deepEqual(lines.map(([cls]) => cls), ['fail', 'fail', 'warn', '', '']);
  assert.match(lines[0][1], /Conflit avec origin\/main sur a\.js/);
  assert.match(lines[1][1], /1 vérification en échec \(tests\)/);
  assert.match(lines.at(-1)[1], /3 commits sur la branche · dernier : « Ajoute csv »/);
});

test('arbre : départ sur le tronc et ordre des feuilles', () => {
  assert.equal(forkOffset(0), 0, 'main n’a pas bougé : la branche part de sa tête');
  assert.ok(forkOffset(1) < forkOffset(10) && forkOffset(10) < forkOffset(100), 'plus main a avancé, plus elle part tôt');
  assert.ok(forkOffset(100000) <= 400, 'reste dans le tronc');
  const order = treeOrder([row({ branch: 'b', vsMain: { ahead: 1, behind: 1 } }), row({ branch: 'c', kind: 'kept', vsMain: { ahead: 0, behind: 9 } }), row({ branch: 'a', vsMain: { ahead: 1, behind: 5 } })]);
  assert.deepEqual(order.map((r) => r.branch), ['a', 'b', 'c']);
});

test('tuiles : ce qui demande de l’attention', () => {
  const rows = [row({ conflicts: ['x'], vsMain: { ahead: 1, behind: 1 } }), row({ vsUpstream: { ahead: 2, behind: 0 }, pr: pr() }), row()];
  assert.deepEqual(summary({ projects: [{ rows }] }).map(([, n, t]) => `${n} ${t}`), ['3 worktrees', '1 PR ouverte', '1 bloquée', '1 en retard sur main', '1 à pousser']);
});
