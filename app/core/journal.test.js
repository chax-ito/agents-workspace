// Tests du journal de conversation des membres (fichiers JSON Lines dans un dossier temporaire).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createJournal, KEEP } from './journal.js';

const tempDir = () => fs.mkdtemp(path.join(os.tmpdir(), 'bureau-journal-'));

test('les entrées gardent leur ordre, reçoivent un identifiant et une heure, et survivent à un redémarrage', async () => {
  const dir = await tempDir();
  const j = createJournal(dir);
  const a = j.add('m1', { kind: 'chef', via: 'mission', text: 'Ajouter un export CSV', files: [] });
  const b = j.add('m1', { kind: 'say', text: 'x'.repeat(30000), report: null, why: '' });
  j.add('m2', { kind: 'step', text: 'Lit README.md' });
  assert.ok(a.id && b.id && a.id !== b.id);
  assert.ok(typeof a.t === 'number');
  // Champs vides retirés, texte trop long coupé.
  assert.equal('report' in b, false);
  assert.equal('why' in b, false);
  assert.ok(b.text.length < 20010 && b.text.endsWith('…'));
  const list = await j.read('m1');
  assert.deepEqual(list.map((e) => e.kind), ['chef', 'say']);
  await j.idle();
  // Une ligne abîmée (arrêt brutal) n'empêche pas de relire le reste.
  await fs.appendFile(path.join(dir, 'm1.jsonl'), '{"kind":"say","te');
  const again = createJournal(dir);
  assert.deepEqual((await again.read('m1')).map((e) => e.id), [a.id, b.id]);
  assert.equal((await again.read('m2')).length, 1);
  assert.deepEqual(await again.read('inconnu'), []);
});

test('un long historique est réécrit pour ne garder que les dernières entrées', async () => {
  const dir = await tempDir();
  const j = createJournal(dir);
  for (let i = 0; i < 1600; i++) j.add('m1', { kind: 'step', text: `étape ${i}` });
  const list = await j.read('m1');
  assert.equal(list.length, KEEP);
  assert.equal(list.at(-1).text, 'étape 1599');
  const lines = (await fs.readFile(path.join(dir, 'm1.jsonl'), 'utf8')).trim().split('\n');
  assert.ok(lines.length <= 1500, `le fichier a été réécrit (${lines.length} lignes)`);
  assert.equal(JSON.parse(lines.at(-1)).text, 'étape 1599');
});

test('les premières entrées d’un ancien membre ne s’écrivent qu’une fois, et le journal part avec lui', async () => {
  const dir = await tempDir();
  const j = createJournal(dir);
  assert.equal(await j.seed('m1', [{ kind: 'chef', via: 'mission', text: 'Mission', t: 1000 }]), true);
  assert.equal(await j.seed('m1', [{ kind: 'chef', via: 'mission', text: 'Encore' }]), false);
  const list = await j.read('m1');
  assert.equal(list.length, 1);
  assert.equal(list[0].t, 1000);
  await j.remove('m1');
  await assert.rejects(fs.access(path.join(dir, 'm1.jsonl')));
  assert.deepEqual(await j.read('m1'), []);
});

test('un dossier impossible à écrire est signalé sans bloquer', async () => {
  const dir = await tempDir();
  const blocker = path.join(dir, 'fichier');
  await fs.writeFile(blocker, 'pas un dossier');
  const errors = [];
  const j = createJournal(path.join(blocker, 'journaux'), { onError: (e) => errors.push(e) });
  const e = j.add('m1', { kind: 'step', text: 'Lit README.md' });
  assert.equal(e.kind, 'step');
  await j.idle();
  assert.equal(errors.length, 1);
});
