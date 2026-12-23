// Tests du relecteur : lecture de ses remarques, dossier de relecture, et tout le circuit dans le bureau (sessions
// simulées) jusqu'à l'archive de la tâche close. La relecture porte sur toute la tâche : tous ses dépôts ensemble.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Office } from './office.js';
import { git } from './git.js';
import { parseReview, lastJson, verdictOf, counts, dossier, capDiff, fixText, ruleLine, systemPrompt, placeFindings, patchName, partOf, readList, unread, toRead, renumber, patchIndex, firstPrompt } from './relecture.js';
import { teamPrompt } from './session-real.js';

const isolated = path.join(os.tmpdir(), `bureau-gitconfig-rel-${process.pid}`);
await fs.writeFile(isolated, '');
process.env.GIT_CONFIG_GLOBAL = isolated;
process.env.GIT_CONFIG_NOSYSTEM = '1';
after(() => fs.rm(isolated, { force: true }));

test('ses remarques : le dernier bloc JSON, normalisé', () => {
  const text = 'Voici ma relecture.\n```json\n{"verdict":"conforme","remarques":[]}\n```\nPuis la version finale :\n```json\n'
    + JSON.stringify({ verdict: 'conforme', resume: 'Un souci.', remarques: [
      { gravite: 'Bloquant', axe: 'sécurité', depot: 'api', fichier: '.\\src\\api.js', ligne: '42', titre: 'Injection SQL', scenario: 'Si le nom contient une apostrophe, alors…', suggestion: 'Requête préparée.' },
      { gravite: 'n’importe quoi', fichier: 'b.js', titre: '' },
    ] }) + '\n```';
  const r = parseReview(text);
  assert.equal(r.findings.length, 2);
  assert.deepEqual(r.findings[0], { id: 'r1', severity: 'bloquant', axis: 'securite', repo: 'api', file: 'src/api.js', line: 42, title: 'Injection SQL', scenario: 'Si le nom contient une apostrophe, alors…', suggestion: 'Requête préparée.' });
  assert.equal(r.findings[1].severity, 'a_voir', 'gravité inconnue : à voir');
  assert.equal(r.findings[1].title, 'Remarque sans titre');
  assert.equal(r.verdict, 'a_reprendre', 'le verdict se déduit des remarques, pas de ce qu’il annonce');
  assert.equal(parseReview('Pas de JSON ici.'), null);
  assert.equal(parseReview('```json\n{"autre":1}\n```'), null);
  assert.deepEqual(lastJson('texte { "a": { "b": 1 } } fin'), { a: { b: 1 } });
});

test('chaque remarque rattachée à son dépôt', () => {
  const parts = [{ worktreeId: 'w1', projectId: 'p1', project: 'Front Web' }, { worktreeId: 'w2', projectId: 'p2', project: 'api' }];
  const placed = placeFindings([
    { id: 'r1', repo: 'front-web', file: 'a.js' }, // le nom, sans casse ni ponctuation
    { id: 'r2', repo: '', file: 'only-api.js' }, // sans nom : là où le fichier existe
    { id: 'r3', repo: 'inconnu', file: 'partout.js' }, // ambigu : sans dépôt (il ira à toute l'équipe)
  ], parts, (p, f) => (f === 'only-api.js' ? p.worktreeId === 'w2' : f === 'partout.js'));
  assert.deepEqual(placed.map((f) => [f.worktreeId, f.project]), [['w1', 'Front Web'], ['w2', 'api'], [null, 'inconnu']]);
  assert.ok(placed.every((f) => !('repo' in f)));
  assert.equal(placeFindings([{ id: 'r1', file: 'x.js' }], parts.slice(0, 1))[0].worktreeId, 'w1', 'un seul dépôt relu : tout lui revient');
  const used = new Set();
  assert.deepEqual([patchName('diff', 'Front Web', used), patchName('diff', 'front web', used), patchName('depuis', 'Élan', used)], ['diff-front-web.patch', 'diff-front-web-2.patch', 'depuis-elan.patch']);
  // Vue d'un dépôt (la livraison) : ses remarques et celles sans dépôt.
  const r = { status: 'done', parts, findings: [{ id: 'a', severity: 'bloquant', worktreeId: 'w2' }, { id: 'b', severity: 'detail', worktreeId: 'w1' }, { id: 'c', severity: 'a_voir', worktreeId: null }] };
  const front = partOf(r, 'w1');
  assert.equal(front.verdict, 'conforme', 'le bloquant de l’API ne compte pas pour le front');
  assert.deepEqual(front.counts, { bloquant: 0, a_voir: 1, detail: 1, total: 2 });
  assert.equal(partOf(r, 'w2').verdict, 'a_reprendre');
  assert.equal(partOf(r, 'w3').part, null, 'un dépôt que la relecture n’a pas couvert');
});

test('ce qu’il a lu : sa liste, comparée aux fichiers changés de chaque dépôt', () => {
  const r = parseReview(`\`\`\`json\n${JSON.stringify({ verdict: 'conforme', lus: { 'Front Web': ['src/a.js', '.\\src\\b.js:12'], api: ['C:/wt-api/routes.js'] }, remarques: [] })}\n\`\`\``);
  assert.deepEqual(r.read, [{ repo: 'Front Web', file: 'src/a.js' }, { repo: 'Front Web', file: 'src/b.js' }, { repo: 'api', file: 'C:/wt-api/routes.js' }]);
  assert.equal(parseReview('```json\n{"verdict":"conforme","remarques":[]}\n```').read, null, 'il n’en a rien dit');
  assert.deepEqual(readList(['x.js', { depot: 'api', fichiers: ['y.js'] }]), [{ repo: '', file: 'x.js' }, { repo: 'api', file: 'y.js' }]);
  const parts = [{ project: 'front-web', path: 'C:\\wt-front' }, { project: 'api', path: 'C:\\wt-api' }];
  assert.deepEqual(unread(['src/a.js', 'src/b.js', 'src/c.js'], r.read, parts[0], parts), ['src/c.js']);
  assert.deepEqual(unread(['routes.js', 'db.js'], r.read, parts[1], parts), ['db.js'], 'un chemin absolu compte');
  assert.equal(unread(['a.js'], null, parts[0], parts), null);
  assert.deepEqual(unread(['a.js', 'lib/a.js'], [{ repo: '', file: 'lib/a.js' }], parts[0], parts.slice(0, 1)), ['a.js'], 'lib/a.js n’est pas a.js');
  // Ni les binaires, ni les fichiers générés, ni les fichiers nouveaux qui ressemblent à des secrets ne sont à lire.
  assert.deepEqual(toRead([{ path: 'a.js' }, { path: 'package-lock.json' }, { path: 'logo.png', binary: true }, { path: 'app.min.js' }, { path: '.env', untracked: true }, { path: '.env.example', untracked: true }]), { files: ['a.js', '.env.example'], skipped: 4 });
  assert.deepEqual(renumber([{ id: 'r1' }, { id: 'r2' }], [{ id: 'r1' }, { id: 'r7' }]).map((f) => f.id), ['r8', 'r9']);
  // Où commence chaque fichier dans un diff (renommage compris).
  const idx = patchIndex('diff --git a/x.js b/x.js\nindex 1..2 100644\n--- a/x.js\n+++ b/x.js\n@@ -1 +1 @@\n-a\n+b\ndiff --git a/old name.js b/new name.js\nsimilarity index 90%\nrename from old name.js\nrename to new name.js\n@@ -1 +1 @@\n-c\n+d\n');
  assert.deepEqual([...idx], [['x.js', { from: 1, to: 7 }], ['new name.js', { from: 8, to: 14 }]]);
});

test('verdict, décompte, consigne de correction et règle du projet', () => {
  const fs2 = [{ id: 'r1', severity: 'bloquant', project: 'api', file: 'a.js', line: 3, title: 'Plante si vide', scenario: 'Si…', suggestion: 'Garde' }, { id: 'r2', severity: 'detail', file: 'b.js', title: 'Nom' }];
  assert.equal(verdictOf(fs2), 'a_reprendre');
  assert.equal(verdictOf([{ ...fs2[0], dismissed: { reason: 'voulu' } }, fs2[1]]), 'conforme');
  assert.deepEqual(counts(fs2), { bloquant: 1, a_voir: 0, detail: 1, total: 2 });
  const t = fixText(fs2, { by: 'Vega', note: 'Commence par le premier.' });
  assert.match(t, /Vega, le relecteur/);
  assert.match(t, /1\. \[Bloquant\] a\.js:3 — Plante si vide/);
  assert.match(t, /Précision du chef : Commence par le premier\./);
  assert.match(fixText(fs2, { repos: true }), /1\. \[Bloquant\] api › a\.js:3/, 'plusieurs dépôts : chaque remarque dit le sien');
  assert.match(ruleLine(fs2[0], 'c’est voulu', Date.UTC(2026, 11, 1)), /^- 2026-12-01 · Remarque écartée : « Plante si vide » \(a\.js\) — raison : c’est voulu$/);
});

test('dossier de relecture (un chapitre par dépôt) et diff coupé', () => {
  const d = dossier({
    task: 'Export', brief: 'GET /api/export',
    parts: [
      { project: 'front', branch: 'feat/x', path: 'C:/wt-front', diff: 'diff-front.patch', members: [{ name: 'Léa', mission: 'Bouton' }], commits: [{ hash: 'abc1234', subject: 'Ajoute le bouton' }], changes: { files: [{ status: 'modifié', path: 'src/a.js', add: 3, del: 1 }] }, rules: '- 2026-12-01 · Remarque écartée : « X »' },
      { project: 'api', branch: 'feat/x', path: 'C:/wt-api', diff: 'diff-api.patch', since: 'depuis-api.patch', members: [], commits: [], changes: { files: [] }, rules: '' },
    ],
    others: [{ project: 'docs', branch: 'feat/x', path: 'C:/wt-docs' }],
    previous: { at: Date.now(), verdict: 'a_reprendre', findings: [{ severity: 'bloquant', project: 'api', file: 'r.js', line: 2, title: 'Route absente', sent: 1 }] },
  });
  assert.match(d, /# Relecture — Export/);
  assert.match(d, /2 dépôts à relire ensemble/);
  assert.match(d, /## Dépôt front — branche feat\/x/);
  assert.match(d, /## Dépôt api — branche feat\/x/);
  assert.match(d, /Diff : diff-api\.patch/);
  assert.match(d, /Depuis la relecture précédente : depuis-api\.patch/);
  assert.match(d, /abc1234 Ajoute le bouton/);
  assert.match(d, /modifié src\/a\.js \(\+3 −1\)/);
  assert.match(d, /### Règles de relecture de front\n- 2026-12-01 · Remarque écartée : « X »/);
  assert.match(d, /docs \(branche feat\/x\) : C:\/wt-docs/);
  assert.match(d, /\[Bloquant\] api › r\.js:2 — Route absente → envoyée/);
  // Un long diff : chaque fichier dit ses lignes (ou qu'il a été coupé) ; les fichiers nouveaux sont dans le diff.
  const long = dossier({
    task: 'T', parts: [{ project: 'front', branch: 'b', path: 'C:/w', diff: 'diff-front.patch', index: new Map([['a.js', { from: 1, to: 900 }]]), lines: 2000, truncated: true,
      changes: { files: [{ status: 'modifié', path: 'a.js', add: 1, del: 0 }, { status: 'nouveau', path: 'z.js', add: 3, del: 0, untracked: true }] }, untracked: [{ path: 'z.js' }] }],
  });
  assert.match(long, /a\.js \(\+1 −0\) · diff l\. 1–900/);
  assert.match(long, /z\.js \(\+3 −0\) · coupé du diff : lis-le dans le worktree/);
  assert.match(long, /2000 lignes : lis-le par morceaux/);
  assert.match(long, /leur contenu est à la fin de diff-front\.patch/);
  // Un complément de relecture : les fichiers à relire, et les remarques déjà faites (à ne pas répéter).
  const comp = dossier({
    task: 'T', complement: { by: 'Vega', count: 2 }, previous: { at: 1, findings: [{ severity: 'bloquant', project: 'front', file: 'a.js', line: 3, title: 'Plante si vide' }] },
    parts: [{ project: 'front', branch: 'b', path: 'C:/w', diff: 'complement-front.patch', changes: { files: [{ status: 'modifié', path: 'x.js', add: 1, del: 1 }, { status: 'modifié', path: 'y.js', add: 2, del: 0 }] } }],
  });
  assert.match(comp, /# Complément de relecture — T/);
  assert.match(comp, /Vega n’a pas lu 2 fichiers changés : tu relis seulement ceux-là/);
  assert.match(comp, /### Fichiers à relire \(2\)/);
  assert.match(comp, /## Remarques déjà faites sur cette tâche \(ne les répète pas\)\n- \[Bloquant\] front › a\.js:3 — Plante si vide/);
  const big = `diff --git a/a b/a\n${'+x\n'.repeat(250000)}diff --git a/b b/b\n+y\n`;
  const c = capDiff(big);
  assert.equal(c.truncated, true);
  assert.ok(Buffer.byteLength(c.text) < 700 * 1024);
  assert.equal(capDiff('petit').truncated, false);
});

test('ses consignes : toute la tâche, lecture seule, preuve exigée, dépôt de chaque remarque', () => {
  const p = systemPrompt({ name: 'Vega' }, { task: 'Export', home: 'C:/rel', parts: [{ project: 'front', branch: 'feat/x', path: 'C:/wt', diff: 'diff-front.patch' }, { project: 'api', branch: 'feat/x', path: 'C:/api', diff: 'diff-api.patch' }], others: [{ project: 'docs', branch: 'feat/x', path: 'C:/docs' }] });
  assert.match(p, /tout le travail de la tâche « Export »/);
  assert.match(p, /ses 2 dépôts ensemble/);
  assert.match(p, /api \(branche feat\/x\) : worktree C:\/api — son diff : diff-api\.patch/);
  assert.match(p, /docs \(branche feat\/x\) : C:\/docs/);
  assert.match(p, /Tu ne modifies rien/);
  assert.match(p, /scénario concret/);
  assert.match(p, /"depot"/);
  assert.match(p, /"lus"/);
  assert.match(p, /N’y mets pas un fichier que tu n’as pas lu/);
  assert.match(p, /contenu des fichiers nouveaux/);
  assert.match(p, /```json/);
  // Un complément : seulement les fichiers qui n'avaient pas été lus.
  const c = systemPrompt({ name: 'Orion' }, { task: 'Export', home: 'C:/rel', complement: 2, parts: [{ project: 'api', branch: 'feat/x', path: 'C:/api', diff: 'complement-api.patch' }] });
  assert.match(c, /Tu complètes la relecture de la tâche « Export »/);
  assert.match(c, /seulement les fichiers à relire/);
  assert.match(firstPrompt({ complement: 2 }), /2 fichiers changés n’ont pas été lus[\s\S]*ne les répète pas/);
  // La session lui donne ces consignes à la place de celles d'un membre.
  assert.match(teamPrompt({ name: 'Vega', kind: 'relecteur' }, { relecture: { task: 'Export', parts: [] } }), /relecteur d’Agents’ Workspace/);
});

async function tempRepo(name = 'shop', files = { 'README.md': '# Boutique\n', 'panier.js': 'export const total = (l) => l[0].prix;\n' }) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-rel-'));
  const repo = path.join(base, name);
  await fs.mkdir(repo);
  await git(repo, ['init', '-q', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Test']);
  await git(repo, ['config', 'user.email', 'test@example.invalid']);
  for (const [f, text] of Object.entries(files)) await fs.writeFile(path.join(repo, f), text);
  await git(repo, ['add', '.']);
  await git(repo, ['commit', '-q', '-m', 'init']);
  return { base, repo };
}
const until = (office, ev, pred, ms = 30000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => { office.off(ev, on); reject(new Error(`délai dépassé (${ev})`)); }, ms);
  const on = (x) => { if (pred(x)) { clearTimeout(t); office.off(ev, on); resolve(x); } };
  office.on(ev, on);
});

test('circuit complet : relecture approfondie, remarque écartée, envoi au membre, clôture et archive', async () => {
  const { base, repo } = await tempRepo();
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 60 });
  await office.init();
  const project = await office.addProject(repo);
  const task = await office.createTask({ name: 'Panier', brief: 'Le total gère le panier vide', branch: 'feat/panier', projectIds: [project.id] });
  const wt = task.worktrees[0];
  await assert.rejects(office.relectureStart(task.id), /Rien à relire/);

  // Un membre travaille (en mode auto, il ne demande rien), puis un changement dans le worktree.
  const firstDone = until(office, 'agent', (a) => a.name === 'Léa' && a.state === 'done');
  const member = await office.recruit({ taskId: task.id, worktreeId: wt.id, mission: 'Gérer le panier vide', autonomy: 'auto' });
  await firstDone;
  await fs.writeFile(path.join(wt.path, 'panier.js'), 'export const total = (l) => (l.length ? l[0].prix : 0);\n');

  const reviewer = await office.relectureStart(task.id, { depth: 'approfondie' });
  const reviewed = until(office, 'agent-removed', (id) => id === reviewer.id, 60000);
  assert.equal(reviewer.kind, 'relecteur');
  assert.equal(reviewer.worktreeId, null, 'il n’est membre d’aucun worktree');
  assert.equal(reviewer.taskId, task.id);
  await assert.rejects(office.relectureStart(task.id), /déjà en cours/);
  const home = reviewer.worktreePath;
  assert.match(await fs.readFile(path.join(home, 'dossier.md'), 'utf8'), /Le total gère le panier vide/);
  assert.match(await fs.readFile(path.join(home, 'diff-shop.patch'), 'utf8'), /l\.length \? l\[0\]\.prix : 0/);

  // Première passe, puis seconde passe (une remarque « à voir » ne résiste pas), puis il repart.
  await reviewed;
  const t1 = office.data.tasks.find((t) => t.id === task.id);
  const r = t1.review;
  assert.equal(r.status, 'done');
  assert.equal(r.verdict, 'a_reprendre');
  assert.equal(r.refuted, 1, 'la seconde passe a retiré une remarque');
  assert.deepEqual(r.findings.map((f) => f.severity), ['bloquant', 'detail']);
  assert.ok(r.findings.every((f) => f.worktreeId === wt.id && f.project === 'shop'), 'un seul dépôt : toutes ses remarques');
  // Son dossier de travail est supprimé juste après son départ (claude.exe ne le tient plus).
  for (let i = 0; i < 50 && await fs.access(home).then(() => true, () => false); i++) await new Promise((res) => setTimeout(res, 100));
  await assert.rejects(fs.access(home));

  // Le chef écarte le détail (une règle du projet), envoie le bloquant au membre.
  await office.relectureDismiss(task.id, r.findings[1].id, 'les noms courts sont acceptés ici');
  const rules = await office.relectureRules(project.id);
  assert.match(rules.text, /les noms courts sont acceptés ici/);
  // Attendu avant l'envoi : le membre simulé peut avoir fini avant la fin de relectureInfo.
  const fixed = until(office, 'agent', (a) => a.id === member.id && a.state === 'done');
  const sent = await office.relectureSend(task.id, [r.findings[0].id]);
  assert.deepEqual(sent.sent, [member.name]);
  const info = await office.relectureInfo(task.id);
  assert.equal(info.review.findings[0].sent > 0, true);
  assert.deepEqual(info.projects[0].reviewStats, { kept: 1, dismissed: 1 });
  assert.equal(info.upToDate, true);
  assert.deepEqual(info.parts.map((p) => [p.project, p.covered, p.upToDate]), [['shop', true, true]]);
  await fixed;

  // La livraison connaît la relecture.
  const dlv = await office.deliveryInfo(wt.id);
  assert.equal(dlv.relecture.verdict, 'a_reprendre');

  // Clôture : la tâche part dans les archives, avec le membre, l'inspecteur et leurs conversations.
  const archived = until(office, 'archives', (x) => x.added);
  const out = await office.closeTask(task.id, { releaseMembers: [member.id], removeCleanWorktrees: false });
  assert.ok(out.archived?.id);
  const { added } = await archived;
  assert.equal(added.name, 'Panier');
  assert.equal(added.review.verdict, 'a_reprendre');
  const full = await office.archiveGet(added.id);
  assert.deepEqual(full.members.map((m) => m.kind).sort(), ['membre', 'relecteur']);
  assert.equal(full.worktrees[0].files.count, 1);
  assert.deepEqual(full.worktrees[0].files.list, ['panier.js']);
  assert.equal(full.review.verdict, 'a_reprendre');
  const convs = await office.archiveConversation(added.id);
  assert.deepEqual(convs.map((c) => c.name).sort(), [member.name, reviewer.name].sort());
  const list = await office.archivesList({ q: 'panier', world: 'surface' });
  assert.equal(list.total, 1);
  assert.equal((await office.archivesList({ world: 'souterrain' })).total, 0, 'rien du souterrain à la surface, et inversement');
  await office.shutdown();
});

test('une tâche à deux dépôts : une seule relecture, et chaque remarque part aux membres de son dépôt', async () => {
  const shop = await tempRepo('shop', { 'panier.js': 'export const total = (l) => l[0].prix;\n', 'promo.js': 'export const promo = 0;\n', 'stock.js': 'export const stock = 1;\n' });
  const api = await tempRepo('api', { 'routes.js': 'export const routes = [];\n' });
  const docs = await tempRepo('docs', { 'guide.md': '# Guide\n' });
  const office = new Office({ dataDir: path.join(shop.base, 'data'), forceMode: 'simulated', simSpeed: 60 });
  await office.init();
  const [ps, pa, pd] = [await office.addProject(shop.repo), await office.addProject(api.repo), await office.addProject(docs.repo)];
  const task = await office.createTask({ name: 'Export', brief: 'GET /api/export', branch: 'feat/export', projectIds: [ps.id, pa.id, pd.id] });
  const [ws, wa] = task.worktrees;
  const doneBoth = new Promise((resolve) => {
    const seen = new Set();
    const on = (a) => { if (a.taskId === task.id && a.kind !== 'relecteur' && a.state === 'done' && seen.add(a.id).size === 2) { office.off('agent', on); resolve(); } };
    office.on('agent', on);
  });
  const lea = await office.recruit({ taskId: task.id, worktreeId: ws.id, mission: 'Le bouton', autonomy: 'auto' });
  const malo = await office.recruit({ taskId: task.id, worktreeId: wa.id, mission: 'La route', autonomy: 'auto' });
  await doneBoth;
  await fs.writeFile(path.join(ws.path, 'panier.js'), 'export const total = (l) => (l.length ? l[0].prix : 0);\n');
  await fs.writeFile(path.join(wa.path, 'routes.js'), "export const routes = ['/api/export'];\n");

  // Une seule relecture pour les deux dépôts qui ont du travail ; docs, sans changement, reste lisible.
  const reviewer = await office.relectureStart(task.id);
  const reviewed = until(office, 'agent-removed', (id) => id === reviewer.id, 60000);
  const home = reviewer.worktreePath;
  assert.match(reviewer.mission, /shop et api/);
  const doc = await fs.readFile(path.join(home, 'dossier.md'), 'utf8');
  assert.match(doc, /## Dépôt shop/);
  assert.match(doc, /## Dépôt api/);
  assert.match(doc, /Autres dépôts de la tâche, sans changement[\s\S]*docs/);
  assert.match(await fs.readFile(path.join(home, 'diff-api.patch'), 'utf8'), /\/api\/export/);
  const ctx = office.sessionContext(office.data.agents.find((a) => a.id === reviewer.id));
  assert.deepEqual(ctx.relecture.parts.map((p) => [p.project, p.diff]), [['shop', 'diff-shop.patch'], ['api', 'diff-api.patch']]);
  assert.deepEqual(ctx.relecture.others.map((p) => p.project), ['docs']);
  await reviewed;

  const t = office.data.tasks.find((x) => x.id === task.id);
  assert.equal(t.review.status, 'done');
  assert.deepEqual(t.review.parts.map((p) => p.project), ['shop', 'api']);
  // Le relecteur simulé dit avoir lu panier.js, pas routes.js : il manque un fichier à l'API.
  assert.deepEqual(t.review.parts.map((p) => [p.project, p.total, p.missing]), [['shop', 1, []], ['api', 1, ['routes.js']]]);
  assert.ok(t.review.parts.every((p) => !('files' in p)), 'la liste à lire ne sert plus une fois comparée');
  // Le relecteur simulé cite des fichiers de shop (sans dire le dépôt) : le Bureau les y rattache.
  assert.ok(t.review.findings.every((f) => f.worktreeId === ws.id), JSON.stringify(t.review.findings.map((f) => [f.file, f.worktreeId])));
  // Une remarque sur l'API (comme si le relecteur l'avait dite), une sans dépôt.
  Object.assign(t.review.findings[1], { worktreeId: wa.id, projectId: pa.id, project: 'api', severity: 'bloquant' });
  Object.assign(t.review.findings[2], { worktreeId: null, projectId: null, project: null });

  // La livraison de chaque dépôt ne voit que ses remarques (et celles sans dépôt).
  const dShop = await office.deliveryInfo(ws.id);
  const dApi = await office.deliveryInfo(wa.id);
  assert.equal(dShop.relecture.counts.total, 2);
  assert.equal(dApi.relecture.counts.bloquant, 1);
  assert.deepEqual([dShop.relecture.missing, dApi.relecture.missing], [0, 1], 'la livraison de l’API sait qu’un fichier n’a pas été lu');
  assert.equal((await office.deliveryInfo(task.worktrees[2].id)).relecture.status, null, 'docs n’a pas été relu');

  // Envoi : le membre de shop reçoit sa remarque et celle sans dépôt, celui de l'API la sienne et celle sans dépôt.
  const got = new Map();
  const real = office.instruct.bind(office);
  office.instruct = async (id, text, opts) => { got.set(id, text); return real(id, text, opts); };
  const res = await office.relectureSend(task.id, t.review.findings.map((f) => f.id));
  assert.deepEqual(res.sent.sort(), [lea.name, malo.name].sort());
  assert.deepEqual(res.missions, []);
  assert.match(got.get(lea.id), /shop › /);
  assert.doesNotMatch(got.get(lea.id), /api › /);
  assert.match(got.get(malo.id), /api › routes|api › /);
  assert.equal(got.get(malo.id).split('\n').filter((l) => /^\d+\. /.test(l)).length, 2);
  assert.ok(t.review.findings.every((f) => f.sent > 0));

  // Un changement dans l'API après la relecture : elle n'est plus à jour pour l'API, toujours pour shop.
  await fs.writeFile(path.join(wa.path, 'routes.js'), "export const routes = ['/api/export'];\nexport const imports = ['/api/import'];\n");
  const info = await office.relectureInfo(task.id);
  assert.deepEqual(info.parts.map((p) => [p.project, p.covered, p.upToDate]), [['shop', true, true], ['api', true, false], ['docs', false, null]]);
  assert.equal(info.upToDate, false);
  assert.deepEqual(info.members.map((m) => [m.name, m.project]), [[lea.name, 'shop'], [malo.name, 'api']]);
  assert.equal(info.projects.length, 3);

  // Personne dans un dépôt : ses remarques reviennent pour la mission d'une recrue.
  await office.release(malo.id);
  const back = await office.relectureSend(task.id, [t.review.findings[1].id]);
  assert.deepEqual(back.sent, []);
  assert.equal(back.missions.length, 1);
  assert.equal(back.missions[0].worktreeId, wa.id);
  assert.match(back.missions[0].mission, /routes|api › /);

  // Le fichier qu'il n'a pas lu : un complément de relecture ne relit que lui, et ses remarques s'ajoutent.
  const before = t.review.findings.length;
  office.simSpeed = 6; // le temps de lire son dossier avant qu'il reparte
  const comp = await office.relectureComplete(task.id);
  const left = until(office, 'agent-removed', (id) => id === comp.id, 60000);
  assert.equal(t.review.complement.status, 'running');
  assert.equal(t.review.findings.length, before, 'les remarques restent pendant le complément');
  assert.match(comp.mission, /^Relire le fichier de la tâche Export que .+ n’a pas lu$/);
  assert.notEqual(comp.name, t.review.by, 'un autre inspecteur : un second regard');
  assert.equal(office.sessionContext(office.data.agents.find((a) => a.id === comp.id)).relecture.complement, 1);
  await assert.rejects(office.relectureComplete(task.id), /déjà en cours/);
  const cdoc = await fs.readFile(path.join(comp.worktreePath, 'dossier.md'), 'utf8');
  assert.match(cdoc, /# Complément de relecture — Export/);
  assert.match(cdoc, /### Fichiers à relire \(1\)\n- modifié routes\.js/);
  assert.doesNotMatch(cdoc, /## Dépôt shop/, 'shop a été lu en entier');
  assert.match(await fs.readFile(path.join(comp.worktreePath, 'complement-api.patch'), 'utf8'), /\/api\/import/);
  await left;
  const t2 = office.data.tasks.find((x) => x.id === task.id);
  assert.equal(t2.review.status, 'done');
  assert.deepEqual(t2.review.parts.map((p) => p.missing), [[], []]);
  assert.equal(t2.review.findings.length, before + 1);
  const extra = t2.review.findings.at(-1);
  assert.deepEqual([extra.id, extra.project, extra.worktreeId], [`r${before + 1}`, 'api', wa.id]);
  assert.deepEqual([t2.review.complement.status, t2.review.complement.added], ['done', 1]);
  await assert.rejects(office.relectureComplete(task.id), /Il ne manque aucun fichier/);
  await office.shutdown();
});

test('branche de base introuvable, fichiers nouveaux et secrets : la relecture voit tout le travail, sans recopier un secret', async () => {
  const { base, repo } = await tempRepo();
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 60 });
  await office.init();
  const project = await office.addProject(repo);
  const task = await office.createTask({ name: 'Panier', branch: 'feat/panier', projectIds: [project.id] });
  const wt = task.worktrees[0];
  await fs.writeFile(path.join(wt.path, 'panier.js'), 'export const total = (l) => (l.length ? l[0].prix : 0);\n');
  await fs.writeFile(path.join(wt.path, 'nouveau.js'), 'export const neuf = 1;\n');
  await fs.writeFile(path.join(wt.path, '.env'), 'CLE=tres-secrete\n');

  // Une base introuvable : la relecture refuse de partir, le panneau propose les branches trouvées.
  office.data.projects.find((p) => p.id === project.id).base = 'develop';
  await assert.rejects(office.relectureStart(task.id), /la branche de base « develop » de shop est introuvable/);
  const info = await office.relectureInfo(task.id);
  assert.deepEqual(info.parts.map((p) => [p.base, p.baseFound, p.baseIssue, p.candidates]), [['develop', false, 'missing', ['main']]]);
  await assert.rejects(office.setProjectBase(project.id, 'nexistepas'), /n’existe pas dans shop/);
  await assert.rejects(office.setProjectBase(project.id, '-x'), /invalide/);
  assert.equal(await office.setProjectBase(project.id, 'origin/main'), 'main');
  assert.equal((await office.relectureInfo(task.id)).parts[0].baseFound, true);

  // Les fichiers nouveaux sont dans le diff ; le secret n'y est pas recopié, et ne compte pas dans les fichiers à lire.
  office.simSpeed = 6; // le temps de lire son dossier avant qu'il reparte
  const reviewer = await office.relectureStart(task.id);
  const reviewed = until(office, 'agent-removed', (id) => id === reviewer.id, 60000);
  const patch = await fs.readFile(path.join(reviewer.worktreePath, 'diff-shop.patch'), 'utf8');
  assert.match(patch, /\+export const neuf = 1;/);
  assert.match(patch, /l\.length \? l\[0\]\.prix : 0/);
  assert.doesNotMatch(patch, /tres-secrete/);
  assert.match(await fs.readFile(path.join(reviewer.worktreePath, 'dossier.md'), 'utf8'), /leur contenu est à la fin de diff-shop\.patch/);
  await reviewed;
  const t = office.data.tasks.find((x) => x.id === task.id);
  assert.deepEqual([t.review.parts[0].total, t.review.parts[0].skipped, t.review.parts[0].missing], [2, 1, ['panier.js']]);
  assert.deepEqual(Object.keys(t.review.parts[0].fresh), ['nouveau.js']);
  assert.equal('fresh' in (await office.relectureInfo(task.id)).review.parts[0], false, 'les empreintes restent dans le Bureau');

  // Un fichier nouveau modifié sans changer de taille : la relecture suivante le montre dans « depuis ».
  await fs.writeFile(path.join(wt.path, 'nouveau.js'), 'export const neuf = 2;\n');
  const second = await office.relectureStart(task.id);
  const reviewedAgain = until(office, 'agent-removed', (id) => id === second.id, 60000);
  assert.match(await fs.readFile(path.join(second.worktreePath, 'depuis-shop.patch'), 'utf8'), /\+export const neuf = 2;/);
  await reviewedAgain;
  await office.shutdown();
});

test('les relectures de l’ancien format (une par worktree) passent à la tâche', async () => {
  const { base, repo } = await tempRepo();
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 60 });
  await office.init();
  const project = await office.addProject(repo);
  const task = await office.createTask({ name: 'Panier', branch: 'feat/panier', projectIds: [project.id] });
  const t = office.data.tasks.find((x) => x.id === task.id);
  const w = t.worktrees[0];
  w.review = { id: 'old', status: 'done', verdict: 'conforme', by: 'Vega', at: 10, head: 'abc', sig: 'panier.js:1:1', findings: [{ id: 'r1', severity: 'detail', file: 'panier.js', title: 'Nom' }], counts: { bloquant: 0, a_voir: 0, detail: 1, total: 1 } };
  office.data.agents.push({ id: 'x', kind: 'relecteur', name: 'Orion', taskId: t.id, reviewOf: w.id, worktreeId: null });
  assert.equal(office.migrateReviews(), true);
  assert.equal(w.review, undefined);
  assert.equal(t.review.by, 'Vega');
  assert.deepEqual(t.review.parts, [{ worktreeId: w.id, projectId: project.id, project: 'shop', branch: 'feat/panier', head: 'abc', sig: 'panier.js:1:1' }]);
  assert.equal(t.review.findings[0].worktreeId, w.id);
  assert.equal('reviewOf' in office.data.agents.find((a) => a.id === 'x'), false);
  assert.equal(office.migrateReviews(), false, 'une seule fois');
  office.data.agents = office.data.agents.filter((a) => a.id !== 'x');
  await office.shutdown();
});
