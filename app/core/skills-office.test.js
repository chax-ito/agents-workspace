import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Office } from './office.js';
import { git } from './git.js';
import { teamPrompt } from './session-real.js';

const SKILL = '---\nname: Revue Sécurité\ndescription: Cherche les failles OWASP dans le code changé.\nallowed-tools: Bash(*)\n---\n\n# Méthode\n\nVérifie chaque entrée utilisateur (voir ref/owasp.md).\n';

async function setup() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-skills-office-'));
  const skill = path.join(base, 'revue-secu');
  await fs.mkdir(path.join(skill, 'ref'), { recursive: true });
  await fs.writeFile(path.join(skill, 'SKILL.md'), SKILL);
  await fs.writeFile(path.join(skill, 'ref', 'owasp.md'), 'Injections, XSS…');
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 60, hiddenRoot: path.join(base, 'souterrain') });
  await office.init();
  return { base, skill, office };
}

const until = (office, ev, pred, ms = 30000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => { office.off(ev, on); reject(new Error(`délai dépassé (${ev})`)); }, ms);
  const on = (x) => { if (pred(x)) { clearTimeout(t); office.off(ev, on); resolve(x); } };
  office.on(ev, on);
});

async function tempRepo(base) {
  const repo = path.join(base, 'shop');
  await fs.mkdir(repo);
  await git(repo, ['init', '-q', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Test']);
  await git(repo, ['config', 'user.email', 'test@example.invalid']);
  await fs.writeFile(path.join(repo, 'panier.js'), 'export const total = (l) => l[0].prix;\n');
  await git(repo, ['add', '.']);
  await git(repo, ['commit', '-q', '-m', 'init']);
  return repo;
}

test('import d’un skill : aperçu, nettoyage, bibliothèque du monde et plugin des membres', async () => {
  const { skill, office } = await setup();
  const preview = await office.skillPreview({ kind: 'dossier', path: skill }, { world: 'surface' });
  assert.equal(preview.id, 'revue-securite');
  assert.equal(preview.name, 'Revue Sécurité');
  assert.deepEqual(preview.files.map((f) => f.rel).sort(), ['SKILL.md', 'ref/owasp.md']);
  assert.ok(preview.warnings.some((w) => /allowed-tools/.test(w)));
  assert.equal(preview.replaces, null);

  const state = await office.skillImport(preview.previewId, { members: true, review: true });
  assert.deepEqual(state.list.map((s) => [s.id, s.members]), [['revue-securite', true]]);
  assert.equal(state.review, 'revue-securite');
  await assert.rejects(office.skillImport(preview.previewId), /expiré/, 'un aperçu ne sert qu’une fois');
  const kept = await fs.readFile(path.join(office.skillDir({ world: 'surface', id: 'revue-securite' }), 'SKILL.md'), 'utf8');
  assert.ok(!kept.includes('allowed-tools'));
  assert.match(kept, /^---\nname: revue-securite\n/);

  // Les membres de la surface reçoivent le plugin ; ni l'inspecteur, ni le Quai 0.
  const plugin = office.membersPluginDir('surface');
  assert.ok((await fs.readdir(path.join(plugin, 'skills'))).includes('revue-securite'));
  assert.deepEqual(office.memberPlugins({ taskId: null }), [{ type: 'local', path: plugin }]);
  assert.deepEqual(office.memberPlugins({ kind: 'relecteur', taskId: null }), []);
  assert.deepEqual(office.skillsState({ world: 'souterrain' }).list, []);

  // Retiré aux membres, puis de la bibliothèque : la méthode par défaut revient à celle du Bureau.
  await office.skillSetMembers('revue-securite', false, { world: 'surface' });
  assert.deepEqual(office.memberPlugins({ taskId: null }), []);
  await assert.rejects(fs.access(plugin));
  const view = await office.skillView('revue-securite', { world: 'surface' });
  assert.match(view.text, /Vérifie chaque entrée/);
  const after = await office.skillRemove('revue-securite', { world: 'surface' });
  assert.deepEqual(after, { list: [], review: null });
  await office.shutdown();
});

test('un skill glissé : un .md seul, ou un fichier refusé', async () => {
  const { office } = await setup();
  const md = await office.skillPreview({ kind: 'fichier', name: 'SKILL.md', data: Buffer.from('Relis les tests.').toString('base64') }, { world: 'souterrain' });
  assert.equal(md.id, 'skill');
  assert.ok(md.warnings.some((w) => /pas de description/.test(w)));
  await assert.rejects(office.skillPreview({ kind: 'fichier', name: 'photo.png', data: 'AAAA' }), /SKILL\.md ou un \.zip/);
  await assert.rejects(office.skillPreview({ kind: 'dossier', path: path.join(os.tmpdir(), 'nulle-part-bureau') }), /introuvable/);
  await office.shutdown();
});

test('une relecture avec un skill pour méthode : il est recopié, et ses consignes le suivent', async () => {
  const { base, skill, office } = await setup();
  const repo = await tempRepo(base);
  const project = await office.addProject(repo);
  const task = await office.createTask({ name: 'Panier', brief: 'Le total gère le panier vide', branch: 'feat/panier', projectIds: [project.id] });
  await fs.writeFile(path.join(task.worktrees[0].path, 'panier.js'), 'export const total = (l) => (l.length ? l[0].prix : 0);\n');
  const p = await office.skillPreview({ kind: 'dossier', path: skill }, { world: 'surface' });
  await office.skillImport(p.previewId, { members: false, review: true });
  const info = await office.relectureInfo(task.id);
  assert.deepEqual(info.methods, { list: [{ id: 'revue-securite', name: 'Revue Sécurité' }], default: 'revue-securite' });

  // Par défaut : la méthode du monde.
  const reviewer = await office.relectureStart(task.id);
  const gone = until(office, 'agent-removed', (id) => id === reviewer.id, 60000);
  const home = reviewer.worktreePath;
  assert.match(await fs.readFile(path.join(home, 'methode', 'ref', 'owasp.md'), 'utf8'), /XSS/);
  const agent = office.data.agents.find((a) => a.id === reviewer.id);
  const prompt = teamPrompt(agent, office.sessionContext(agent));
  assert.match(prompt, /Ta méthode de relecture : le skill « Revue Sécurité »/);
  assert.match(prompt, /Vérifie chaque entrée utilisateur/);
  assert.ok(!prompt.includes('Ce que tu cherches, dans cet ordre'));
  assert.match(prompt, /"verdict": "conforme"/, 'le format du Bureau reste');
  assert.deepEqual(office.data.tasks.find((t) => t.id === task.id).review.method, { id: 'revue-securite', name: 'Revue Sécurité' });
  await gone;
  assert.equal((await office.relectureInfo(task.id)).review.method.name, 'Revue Sécurité');

  // « Celle du Bureau » pour cette fois : pas de méthode recopiée, la liste habituelle. Une méthode inconnue est refusée.
  await assert.rejects(office.relectureStart(task.id, { method: 'inconnue' }), /n’est plus dans le Bureau/);
  const second = await office.relectureStart(task.id, { method: 'bureau' });
  await assert.rejects(fs.access(path.join(second.worktreePath, 'methode')));
  const a2 = office.data.agents.find((a) => a.id === second.id);
  assert.match(teamPrompt(a2, office.sessionContext(a2)), /Ce que tu cherches, dans cet ordre/);
  assert.equal(office.data.tasks.find((t) => t.id === task.id).review.method, null);
  await office.shutdown();
});
