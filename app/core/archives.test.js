// Tests des archives : fiches, conversations compressées, plafond, recherche, conversations mises de côté.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createArchives, cleanSettings, filterEntries, fold } from './archives.js';

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'bureau-archives-'));
const entry = (id, extra = {}) => ({
  id, taskId: `t-${id}`, name: `Tâche ${id}`, world: 'surface', brief: 'Exporter les commandes en CSV', branch: `feat/${id}`, closedAt: Date.now(),
  worktrees: [{ projectId: 'p1', project: 'front', branch: `feat/${id}`, pr: null, commits: 1, files: { count: 1, add: 3, del: 0, list: ['src/export.js'] } }],
  members: [{ name: 'Léa', role: 'poly', mission: 'Ajouter le bouton', report: 'Bouton ajouté' }], ...extra,
});
const conv = (text) => [{ name: 'Léa', role: 'poly', kind: 'membre', entries: [{ kind: 'say', text }] }];

test('réglages : conversations gardées par défaut, plafond borné', () => {
  assert.deepEqual(cleanSettings({}), { keepConversations: true, maxMB: 50 });
  assert.equal(cleanSettings({ maxMB: 1 }).maxMB, 5);
  assert.equal(cleanSettings({ maxMB: 99999 }).maxMB, 2000);
  assert.equal(cleanSettings({ keepConversations: false }).keepConversations, false);
});

test('une fiche et sa conversation compressée, relues, puis supprimées', async () => {
  const dir = await tmp();
  const a = createArchives(dir);
  const e = await a.add(entry('a'), conv('Le bouton exporte les commandes.'), {});
  assert.equal(e.conv, true);
  assert.ok(e.convBytes > 0);
  assert.equal((await a.list()).length, 1);
  const members = await a.conversation('a');
  assert.equal(members[0].entries[0].text, 'Le bouton exporte les commandes.');
  // Relue depuis le disque par une autre instance.
  const b = createArchives(dir);
  assert.equal((await b.get('a')).name, 'Tâche a');
  assert.equal(await b.remove('a'), true);
  assert.equal((await b.list()).length, 0);
  await assert.rejects(b.conversation('a'), /n’existe plus/);
});

test('sans conversations : seule la fiche est gardée', async () => {
  const a = createArchives(await tmp());
  const e = await a.add(entry('b'), conv('secret'), { keepConversations: false });
  assert.equal(e.conv, false);
  await assert.rejects(a.conversation('b'), /pas gardé de conversation/);
});

test('le plafond efface les plus vieilles conversations, les fiches restent', async () => {
  const a = createArchives(await tmp());
  // Du texte peu compressible : chaque conversation pèse ~1,6 Mo une fois compressée.
  const noise = (n) => Array.from({ length: n }, () => Math.random().toString(36).slice(2)).join(' ');
  for (const id of ['v1', 'v2', 'v3', 'v4', 'v5']) await a.add(entry(id), conv(noise(220000)), { maxMB: 5 });
  const list = await a.list();
  assert.equal(list.length, 5, 'toutes les fiches restent');
  assert.equal(list[0].id, 'v5', 'la plus récente en tête');
  assert.equal(list.find((e) => e.id === 'v5').conv, true, 'la plus récente garde sa conversation');
  assert.equal(list.find((e) => e.id === 'v1').conv, false, 'la plus ancienne a perdu la sienne');
  assert.equal(list.find((e) => e.id === 'v1').convPruned, true);
  const st = await a.stats();
  assert.ok(st.convBytes <= 5 * 1024 * 1024, `plafond respecté (${st.convBytes} octets)`);
  await assert.rejects(a.conversation('v1'), /plafond/);
});

test('recherche : texte, accents, monde, projet, période, livrées, conversations', async () => {
  const a = createArchives(await tmp());
  await a.add(entry('c', { name: 'Paiement en trois fois', world: 'surface' }), conv('Le code promo était refusé au paiement.'), {});
  await a.add(entry('d', { name: 'Favoris', brief: 'Ajouter des favoris', world: 'souterrain', closedAt: Date.now() - 40 * 86400000, worktrees: [{ projectId: 'p2', project: 'back', commits: 0, pr: null }] }), null, {});
  const all = await a.list();
  assert.deepEqual(filterEntries(all, { q: 'PAIEMENT trois' }).map((e) => e.id), ['c']);
  assert.deepEqual(filterEntries(all, { q: 'éxport' }).map((e) => e.id).sort(), ['c'], 'accents ignorés, brief cherché');
  assert.deepEqual(filterEntries(all, { world: 'souterrain' }).map((e) => e.id), ['d']);
  assert.deepEqual(filterEntries(all, { projectId: 'p2' }).map((e) => e.id), ['d']);
  assert.deepEqual(filterEntries(all, { since: Date.now() - 7 * 86400000 }).map((e) => e.id), ['c']);
  assert.deepEqual(filterEntries(all, { delivered: true }).map((e) => e.id), ['c']);
  const hits = await a.searchConversations('code promo');
  assert.ok(hits.get('c').includes('code promo'));
  assert.equal(fold('Éléphant'), 'elephant');
});

test('conversations mises de côté au départ d’un membre, reprises à la clôture', async () => {
  const a = createArchives(await tmp());
  await a.keepMember('t1', { id: 'm1', name: 'Léa', role: 'poly', kind: 'membre' }, [{ kind: 'say', text: 'premier' }]);
  await new Promise((r) => setTimeout(r, 20));
  await a.keepMember('t1', { id: 'm2', name: 'Hugo', role: 'senior', kind: 'membre' }, [{ kind: 'say', text: 'second' }]);
  const pending = await a.takePending('t1');
  assert.deepEqual(pending.map((m) => m.name), ['Léa', 'Hugo'], 'dans l’ordre des départs');
  assert.deepEqual(await a.takePending('t1'), [], 'le dossier est vidé');
});

test('un index illisible est mis de côté, pas écrasé', async () => {
  const dir = await tmp();
  await fs.writeFile(path.join(dir, 'index.json'), '{ abîmé');
  const errors = [];
  const a = createArchives(dir, { onError: (e) => errors.push(e.message) });
  assert.deepEqual(await a.list(), []);
  assert.ok(errors.some((m) => /illisible/.test(m)));
  assert.ok((await fs.readdir(dir)).some((n) => n.startsWith('index.json.illisible-')));
});
