// Tests du cœur sur un vrai dépôt git temporaire, avec des sessions simulées accélérées.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Office, markStopped, LEAD_SLOT } from './office.js';
import { git, worktrees } from './git.js';
import { describeTool, describeRequest } from './describe.js';
import { parseStatus, maskUrl } from './delivery.js';

// Les tests ne dépendent pas de la configuration git de la machine (identité, hooks globaux…).
const isolated = path.join(os.tmpdir(), `bureau-gitconfig-${process.pid}`);
await fs.writeFile(isolated, '');
process.env.GIT_CONFIG_GLOBAL = isolated;
process.env.GIT_CONFIG_NOSYSTEM = '1';
after(() => fs.rm(isolated, { force: true }));

async function tempRepo() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-'));
  const repo = path.join(base, 'demo-repo');
  await fs.mkdir(repo);
  await git(repo, ['init', '-q', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Test']);
  await git(repo, ['config', 'user.email', 'test@example.invalid']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Démo\n');
  await git(repo, ['add', '.']);
  await git(repo, ['commit', '-q', '-m', 'init']);
  return { base, repo };
}

const waitFor = (office, pred, ms = 30000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => { office.off('agent', on); reject(new Error('délai dépassé')); }, ms);
  const on = (a) => { if (pred(a)) { clearTimeout(t); office.off('agent', on); resolve(a); } };
  office.on('agent', on);
});

// Un dépôt et une tâche avec son worktree, prêts à recevoir des membres.
async function taskOn(office, repo, branch, extra = {}) {
  const project = (await office.addProject(repo));
  const task = await office.createTask({ name: extra.name || 'Export CSV', brief: extra.brief || '', branch, projectIds: [project.id] });
  return { project, task, wt: task.worktrees[0] };
}

test('créer une tâche, recruter, autoriser, terminer, donner une consigne, mettre en pause et libérer', async () => {
  const { base, repo } = await tempRepo();
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 40 });
  await office.init();
  const project = await office.addProject(path.join(repo));
  assert.equal(project.name, 'demo-repo');
  assert.ok(project.color);
  await assert.rejects(office.createTask({ name: 'X', branch: 'feat/x', projectIds: [] }), /au moins un projet/);
  await assert.rejects(office.createTask({ name: 'X', branch: 'feat/..bad', projectIds: [project.id] }), /pas accepté/);
  const task = await office.createTask({ name: 'Export CSV', brief: 'GET /api/export renvoie du CSV', branch: 'feat/export-csv', projectIds: [project.id] });
  assert.equal(task.cell, 0);
  assert.equal(task.worktrees.length, 1);
  const wts = await worktrees(repo);
  assert.ok(wts.some((w) => w.branch === 'feat/export-csv'), 'le worktree de la tâche doit exister');
  // Une branche d'un projet ne sert qu'à une tâche à la fois.
  await assert.rejects(office.createTask({ name: 'Autre', branch: 'feat/export-csv', projectIds: [project.id] }), /déjà utilisée par la tâche « Export CSV »/);

  const waiting = waitFor(office, (a) => a.state === 'waiting');
  const agent = await office.recruit({ taskId: task.id, worktreeId: task.worktrees[0].id, mission: 'Ajouter un export CSV', role: 'junior' });
  assert.equal(agent.slot, 0);
  assert.equal(agent.worktreePath, task.worktrees[0].path);
  assert.equal(agent.branch, 'feat/export-csv');
  const w = await waiting;
  assert.ok(w.request?.id, 'une demande de permission est en attente');

  assert.throws(() => office.decide(agent.id, 'autre-demande', 'approve'), /plus valable/);
  const done = waitFor(office, (a) => a.state === 'done');
  office.decide(agent.id, w.request.id, 'approve');
  assert.equal((await done).cost, 0, 'une session simulée ne coûte rien');
  assert.throws(() => office.decide(agent.id, w.request.id, 'approve'), /plus valable/);

  const working = waitFor(office, (a) => a.state === 'working' && a.action.startsWith('Applique'));
  await office.talk(agent.id, 'Ajoute aussi des tests');
  await working;
  await office.pause(agent.id);
  assert.equal(office.getState().agents[0].state, 'idle');
  // Historique de la conversation : mission, son message, ses étapes, la demande et la décision, la fin du tour
  // (avec son compte rendu), puis la consigne.
  const conv = await office.conversation(agent.id);
  const kinds = conv.map((e) => e.kind);
  assert.deepEqual(conv[0], { ...conv[0], kind: 'chef', via: 'mission', text: 'Ajouter un export CSV' });
  for (const k of ['say', 'step', 'ask', 'decision', 'end']) assert.ok(kinds.includes(k), `entrée ${k} attendue dans ${kinds.join(', ')}`);
  assert.match(conv.find((e) => e.kind === 'end').report, /## Ce que j’ai fait/);
  assert.equal(conv.findLast((e) => e.kind === 'chef').text, 'Ajoute aussi des tests');
  assert.ok(office.data.agents[0].todos?.length, 'sa liste de tâches suit son avancement');

  // Un deuxième membre rejoint le même worktree : ils partagent les fichiers, et chacun sait que l'autre est là.
  const mate = await office.recruit({ taskId: task.id, worktreeId: task.worktrees[0].id, mission: 'Écrire les tests de l’export' });
  // Le chef s'est trompé de mission : il l'arrête net, pour lui dire autre chose.
  await office.stop(mate.id);
  const stopped = office.getState().agents.find((a) => a.id === mate.id);
  assert.deepEqual([stopped.state, stopped.action, stopped.halted], ['idle', 'Arrêté à ta demande', true]);
  assert.equal(office.getState().agents[0].halted, false, 'une simple pause n’est pas un arrêt');
  assert.equal(mate.worktreePath, agent.worktreePath);
  assert.notEqual(mate.slot, agent.slot);
  const ctx = office.sessionContext(office.data.agents.find((a) => a.id === mate.id));
  assert.deepEqual(ctx.task, { name: 'Export CSV', brief: 'GET /api/export renvoie du CSV' });
  assert.deepEqual(ctx.mates, [{ name: agent.name, mission: 'Ajouter un export CSV' }]);

  // Le départ d'un membre laisse le worktree à la tâche (et au collègue qui y travaille).
  const released = await office.release(agent.id);
  assert.deepEqual([released.taskName, released.others], ['Export CSV', [mate.name]]);
  assert.equal(office.getState().agents.length, 1);
  assert.equal(office.getState().tasks[0].worktrees.length, 1);
  // Sa conversation part avec lui.
  await assert.rejects(fs.access(path.join(base, 'data', 'journaux', `${agent.id}.jsonl`)));
  await office.release(mate.id);

  // Deux recrutements simultanés obtiennent des postes et des noms différents.
  const [r1, r2] = await Promise.all([
    office.recruit({ taskId: task.id, worktreeId: task.worktrees[0].id, mission: 'A' }),
    office.recruit({ taskId: task.id, worktreeId: task.worktrees[0].id, mission: 'B' }),
  ]);
  assert.notEqual(r1.slot, r2.slot);
  assert.notEqual(r1.name, r2.name);
  assert.equal((await office.addProject(repo)).existed, true);
  await office.shutdown();
  const saved = JSON.parse(await fs.readFile(path.join(base, 'data', 'bureau.json'), 'utf8'));
  assert.equal(saved.projects.length, 1);
  assert.equal(saved.tasks.length, 1);
  await fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('une tâche sur deux dépôts : un worktree par dépôt, lisibles entre eux, consigne à toute l’équipe', async () => {
  const front = await tempRepo();
  const back = await tempRepo();
  const office = new Office({ dataDir: path.join(front.base, 'data'), forceMode: 'simulated', simSpeed: 40 });
  await office.init();
  const pf = await office.addProject(front.repo);
  // Deux dépôts du même nom de dossier restent deux projets distincts.
  const pb = await office.addProject(back.repo);
  assert.notEqual(pf.id, pb.id);
  assert.notEqual(pf.color, pb.color);
  const task = await office.createTask({ name: 'Favoris', brief: 'POST /api/favoris { produitId }', branch: 'feat/favoris', projectIds: [pf.id] });
  // Le second dépôt est ajouté en recrutant directement dessus.
  const b = await office.recruit({ taskId: task.id, projectId: pb.id, mission: 'Créer la route POST /api/favoris' });
  const f = await office.recruit({ taskId: task.id, projectId: pf.id, mission: 'Bouton « Ajouter aux favoris »' });
  await Promise.all([office.pause(b.id), office.pause(f.id)]);
  const t = office.getState().tasks[0];
  assert.equal(t.worktrees.length, 2);
  assert.equal(b.branch, 'feat/favoris');
  assert.ok((await worktrees(back.repo)).some((w) => w.branch === 'feat/favoris'));
  await assert.rejects(office.addTaskWorktree(task.id, pb.id), /fait déjà partie/);

  // Chaque membre peut lire le worktree de l'autre dépôt, jamais le sien en double.
  const fa = office.data.agents.find((a) => a.id === f.id);
  assert.deepEqual(office.siblingRoots(fa), [b.worktreePath]);
  const ctx = office.sessionContext(fa);
  assert.deepEqual(ctx.siblings.map((s) => [s.project, s.members]), [[pb.name, [b.name]]]);

  const info = await office.taskInfo(task.id);
  assert.deepEqual(info.worktrees.map((w) => [w.projectName, w.members.map((m) => m.name), w.files]), [[pf.name, [f.name], 0], [pb.name, [b.name], 0]]);

  const sent = await office.talkTask(task.id, 'La route devient POST /api/v2/favoris');
  assert.deepEqual(sent.sent.sort(), [b.name, f.name].sort());
  assert.match(office.getState().agents[0].action, /message à toute l’équipe/);
  await office.shutdown();
  for (const r of [front, back]) await fs.rm(r.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('migration : un ancien bureau par projet devient un bureau par tâche, sans perdre de membre', async () => {
  const { base, repo } = await tempRepo();
  const dataDir = path.join(base, 'data');
  await fs.mkdir(dataDir);
  const wt = path.join(base, 'demo-repo.worktrees', 'feat-a');
  const legacy = {
    projects: [{ id: 'p1', name: 'demo-repo', path: repo, cell: 2, color: '#000', base: 'main' }, { id: 'p2', name: 'api', path: base, cell: 0, color: '#111', base: 'main' }],
    agents: [
      { id: 'a1', name: 'Léa', projectId: 'p1', slot: 3, branch: 'feat/a', worktreePath: wt, state: 'idle', action: 'x', requests: [], mode: 'simulated', pr: { url: 'https://github.com/o/r/pull/7', number: 7 } },
      { id: 'a2', name: 'Hugo', projectId: 'p2', slot: 0, branch: 'feat/a', worktreePath: path.join(base, 'api.worktrees', 'feat-a'), state: 'done', action: 'Fini', requests: [], mode: 'simulated' },
      { id: 'a3', name: 'Inès', projectId: 'p1', slot: 1, branch: 'fix/b', worktreePath: path.join(base, 'demo-repo.worktrees', 'fix-b'), state: 'idle', action: 'y', requests: [], mode: 'simulated' },
    ],
    cost: { '2026-11-01': 1.5 },
  };
  await fs.writeFile(path.join(dataDir, 'bureau.json'), JSON.stringify(legacy));
  const office = new Office({ dataDir, forceMode: 'simulated' });
  const state = await office.init();
  // La même branche dans deux projets : une seule tâche, avec un worktree par projet.
  assert.deepEqual(state.tasks.map((t) => [t.name, t.branch, t.worktrees.length]), [['A', 'feat/a', 2], ['B', 'fix/b', 1]]);
  assert.equal(state.agents.length, 3);
  const [ta, tb] = state.tasks;
  assert.deepEqual(state.agents.map((a) => [a.name, a.taskId === ta.id ? 'A' : 'B', a.slot]), [['Léa', 'A', 0], ['Hugo', 'A', 1], ['Inès', 'B', 0]]);
  assert.equal(ta.worktrees[0].pr.number, 7, 'la PR du membre devient celle de son worktree');
  assert.equal(state.agents[0].pr.number, 7);
  assert.ok(state.projects.every((p) => p.cell === undefined));
  await office.shutdown();
  assert.ok((await fs.readdir(dataDir)).includes('bureau.json.avant-taches'), 'l’ancien fichier est gardé');
  const saved = JSON.parse(await fs.readFile(path.join(dataDir, 'bureau.json'), 'utf8'));
  assert.equal(saved.tasks.length, 2);
  assert.equal(tb.cell, 1);
  await fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('livrer : récapitulatif, commit puis push vers un remote', async () => {
  const { base, repo } = await tempRepo();
  const remote = path.join(base, 'remote.git');
  await git(base, ['init', '-q', '--bare', remote]);
  await git(repo, ['remote', 'add', 'origin', remote]);
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 40 });
  await office.init();
  const { task, wt } = await taskOn(office, repo, 'feat/export-csv', { brief: 'Colonnes : id, date, total' });
  const agent = await office.recruit({ taskId: task.id, worktreeId: wt.id, mission: 'Ajouter un export CSV' });
  await office.pause(agent.id);

  await fs.writeFile(path.join(agent.worktreePath, 'export.js'), 'export const csv = () => "";\n');
  await fs.appendFile(path.join(agent.worktreePath, 'README.md'), 'Export CSV.\n');
  // Un dépôt imbriqué est montré mais jamais commité ; un .env est signalé.
  const nested = path.join(agent.worktreePath, 'vendor', 'outil');
  await fs.mkdir(nested, { recursive: true });
  await git(nested, ['init', '-q']);
  await fs.writeFile(path.join(nested, 'x.txt'), 'x');
  await git(nested, ['add', '.']);
  await git(nested, ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'x']);
  await fs.writeFile(path.join(agent.worktreePath, '.env.local'), 'TOKEN=factice\n');
  let info = await office.deliveryInfo(wt.id);
  assert.deepEqual(info.files.map((f) => `${f.status} ${f.path}`).sort(), ['dépôt imbriqué vendor/outil/', 'modifié README.md', 'nouveau .env.local', 'nouveau export.js']);
  assert.equal(info.files.find((f) => f.path === '.env.local').sensitive, true);
  assert.equal(info.blocker, null);
  assert.equal(info.remote, remote);
  assert.equal(info.isGitHub, false);
  assert.equal(info.commitsAhead, 0);
  assert.match(info.defaultMessage, /^feat: ajouter un export CSV/);
  assert.match(info.defaultBody, /## Tâche\n\nExport CSV\n\nColonnes : id, date, total/);
  assert.deepEqual(info.members, [agent.name]);

  // Un worktree se livre en entier : tant qu'un de ses membres travaille, la livraison attend.
  const mate = await office.recruit({ taskId: task.id, worktreeId: wt.id, mission: 'Documenter l’export' });
  await assert.rejects(office.deliver(wt.id, { message: 'x', expected: info.fingerprint }), new RegExp(`${mate.name} est encore au travail dans ce worktree`));
  await office.release(mate.id);

  // Ce qui a changé depuis l'affichage n'est pas commité en douce.
  await fs.rm(path.join(agent.worktreePath, '.env.local'));
  await assert.rejects(office.deliver(wt.id, { message: 'feat: export CSV', push: true, expected: info.fingerprint }), /ont évolué/);
  info = await office.deliveryInfo(wt.id);
  await assert.rejects(office.deliver(wt.id, { message: '  ', push: true, expected: info.fingerprint }), /message de commit/);
  // Pas de consigne pendant une livraison.
  const delivering = office.deliver(wt.id, { message: 'feat: export CSV\n\nAvec un test.', push: true, expected: info.fingerprint });
  await assert.rejects(office.talk(agent.id, 'encore une chose'), /Livraison .* en cours/);
  const done = await delivering;
  const committed = await git(agent.worktreePath, ['show', '--name-only', '--format=', 'HEAD']);
  assert.deepEqual(committed.trim().split('\n').sort(), ['README.md', 'export.js']);
  assert.ok(done.committed);
  assert.equal(done.pushed, true);
  const remoteRefs = await git(remote, ['show-ref']);
  assert.match(remoteRefs, /refs\/heads\/feat\/export-csv/);
  const subject = await git(agent.worktreePath, ['log', '-1', '--format=%s']);
  assert.equal(subject.trim(), 'feat: export CSV');
  info = await office.deliveryInfo(wt.id);
  assert.deepEqual(info.files.map((f) => f.path), ['vendor/outil/']);
  assert.equal(info.commitsAhead, 1);
  assert.match(office.getState().agents[0].action, /Travail livré/);
  await assert.rejects(office.deliver(wt.id, { pr: { title: 'x' }, expected: info.fingerprint }), /branche poussée ; pull request impossible .*pas sur GitHub/i);

  // Un poste qui a quitté sa branche ne se livre pas.
  await git(agent.worktreePath, ['switch', '-q', '--detach']);
  info = await office.deliveryInfo(wt.id);
  assert.match(info.blocker, /HEAD détachée/);
  await assert.rejects(office.deliver(wt.id, { push: true, expected: info.fingerprint }), /plus sur la branche/);
  // « +branche » serait un push forcé.
  await assert.rejects(office.createTask({ name: 'x', branch: '+hotfix', projectIds: [office.data.projects[0].id] }), /pas accepté/);
  await office.shutdown();
  await fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('un fichier de données illisible est mis de côté, pas écrasé', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-'));
  const dataDir = path.join(base, 'data');
  await fs.mkdir(dataDir);
  await fs.writeFile(path.join(dataDir, 'bureau.json'), '{ pas du json');
  const office = new Office({ dataDir, forceMode: 'simulated' });
  const state = await office.init();
  assert.match(state.warning, /illisibles/);
  const files = await fs.readdir(dataDir);
  assert.ok(files.some((f) => f.startsWith('bureau.json.illisible-')));
  await fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('refuser un dossier qui n’est pas un dépôt git', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-'));
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated' });
  await office.init();
  await assert.rejects(office.addProject(base), /pas un dépôt git/);
  await fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('deux mondes : le souterrain ne branche que les dépôts de son dossier, a ses emplacements et ne mélange rien', async () => {
  const { base, repo } = await tempRepo();
  // Le dossier du souterrain et un dépôt rangé dedans (plus un dossier ordinaire, ignoré).
  const root = path.join(base, 'dev');
  const perso = path.join(root, 'perso');
  await fs.mkdir(perso, { recursive: true });
  await fs.mkdir(path.join(root, 'pas-un-depot'));
  await git(perso, ['init', '-q', '-b', 'main']);
  await git(perso, ['config', 'user.name', 'Test']);
  await git(perso, ['config', 'user.email', 'test@example.invalid']);
  await fs.writeFile(path.join(perso, 'README.md'), '# Perso\n');
  await git(perso, ['add', '.']);
  await git(perso, ['commit', '-q', '-m', 'init']);
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 40, hiddenRoot: root });
  await office.init();
  assert.equal(office.getState().hiddenRoot, path.resolve(root));

  await assert.rejects(office.addProject(repo, 'souterrain'), /seuls les dépôts rangés dans/);
  await assert.rejects(office.addProject(repo, 'atlantide'), /Monde inconnu/);
  const surf = await office.addProject(repo);
  assert.equal(surf.world, 'surface');
  const below = await office.addProject(perso, 'souterrain');
  assert.equal(below.world, 'souterrain');
  // Un dépôt ne vit que dans un monde, sans que le message trahisse l'autre.
  await assert.rejects(office.addProject(perso), /déjà branché ailleurs/);
  await assert.rejects(office.addProject(repo, 'souterrain'), /seuls les dépôts/);
  assert.equal((await office.addProject(perso, 'souterrain')).existed, true);
  const local = await office.localRepos();
  assert.deepEqual(local.repos.map((r) => [r.name, r.projectId]), [['perso', below.id]]);

  // Une tâche n'utilise que des projets de son monde, et chaque monde a ses propres emplacements.
  await assert.rejects(office.createTask({ name: 'X', branch: 'feat/x', projectIds: [below.id] }), /n’est pas branché ici/);
  const up = await office.createTask({ name: 'Travail', branch: 'feat/a', projectIds: [surf.id] });
  const down = await office.createTask({ name: 'Perso', branch: 'feat/b', projectIds: [below.id], world: 'souterrain' });
  assert.deepEqual([up.cell, up.world, down.cell, down.world], [0, 'surface', 0, 'souterrain']);
  assert.ok(await office.inHiddenRoot(down.worktrees[0].path), 'le worktree est rangé dans le dossier du souterrain');
  await assert.rejects(office.addTaskWorktree(down.id, surf.id), /n’est pas branché ici/);
  await assert.rejects(office.recruit({ taskId: up.id, projectId: below.id, mission: 'm' }), /n’est pas branché ici/);

  // Un membre est du monde de sa tâche ; le suivi des branches et les processus se lisent par monde.
  const a = await office.recruit({ taskId: down.id, worktreeId: down.worktrees[0].id, mission: 'Ranger le README', role: 'junior' });
  assert.equal(a.world, 'souterrain');
  await office.pause(a.id);
  assert.equal(office.getState().agents.find((x) => x.id === a.id).world, 'souterrain');
  const scan = async () => ({ procs: [], listens: [] });
  const procs = await office.processesOverview({ scan, world: 'souterrain' });
  assert.ok(procs.places.length && procs.places.every((pl) => pl.projectId === below.id));
  const tracked = await office.worktreesOverview({ runGh: async () => '[]', world: 'surface' });
  assert.deepEqual(tracked.projects.map((p) => p.id), [surf.id]);
  await office.release(a.id);
  await office.shutdown();
  await fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('descriptions des outils et des demandes', () => {
  // Chemins construits pour le système courant : le test passe aussi sous macOS et Linux.
  const r = path.join(os.tmpdir(), 'bureau-r');
  assert.equal(describeTool('Read', { file_path: path.join(r, 'src', 'app.ts') }, r), 'Lit src/app.ts');
  assert.equal(describeTool('Bash', { command: 'npm test', description: 'Lancer les tests' }), 'Lancer les tests');
  assert.deepEqual(describeRequest('Bash', { command: 'npm run migrate', description: 'Créer la table' }),
    { tool: 'Commande', detail: 'npm run migrate', full: 'npm run migrate', why: 'Créer la table' });
  const edit = describeRequest('Edit', { file_path: path.join(path.dirname(r), 'autre', 'x.ts'), old_string: 'a', new_string: 'b' }, r);
  assert.equal(edit.outside, true, 'un fichier hors du worktree est signalé');
  assert.match(edit.full, /--- avant\na\n\+\+\+ après\nb/);
  assert.equal(describeRequest('Edit', { file_path: path.join(r, 'src', 'a.ts') }, r).detail, 'src/a.ts');
});

test('depuis quand un membre ne travaille plus : noté à l’arrêt, gardé d’un arrêt à l’autre, effacé à la reprise', () => {
  const a = { state: 'working' };
  assert.equal(markStopped(a, 1000).stoppedAt, null);
  a.state = 'waiting';
  assert.equal(markStopped(a, 2000).stoppedAt, 2000);
  // Il attend toujours, puis le chef le met en pause : c'est le même arrêt.
  assert.equal(markStopped(a, 3000).stoppedAt, 2000);
  a.state = 'idle';
  assert.equal(markStopped(a, 4000).stoppedAt, 2000);
  a.state = 'working';
  assert.equal(markStopped(a, 5000).stoppedAt, null);
  a.state = 'done';
  assert.equal(markStopped(a, 6000).stoppedAt, 6000);
});

test('lecture du status git (porcelain v2) et masquage des identifiants', () => {
  const out = ['# branch.head feat/x', '2 R. N... 100644 100644 100644 a b R100 nouveau nom.txt', 'ancien.txt',
    '1 .M S.M. 160000 160000 160000 c c lib', '1 M. SC.. 160000 160000 160000 d e outil', 'u UU N... 1 1 1 1 f g h conflit.txt', '? doc/café.md', ''].join('\0');
  const { head, files } = parseStatus(out);
  assert.equal(head, 'feat/x');
  assert.deepEqual(files.map((f) => [f.status, f.path, f.committable, !!f.unstaged]), [
    ['renommé', 'nouveau nom.txt', true, false], ['sous-module', 'lib', false, true], ['sous-module', 'outil', true, false],
    ['en conflit', 'conflit.txt', false, false], ['nouveau', 'doc/café.md', true, true]]);
  assert.equal(files[0].orig, 'ancien.txt');
  assert.equal(maskUrl('https://moi:jeton@github.com/a/b.git'), 'https://***@github.com/a/b.git');
  assert.equal(maskUrl('git@github.com:a/b.git'), 'git@github.com:a/b.git');
});

test('référent : son bureau à part, ses outils pour recruter et coordonner, limités à sa tâche', async () => {
  const { base, repo } = await tempRepo();
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 40 });
  await office.init();
  const { task, wt } = await taskOn(office, repo, 'feat/referent');
  const lead = await office.recruit({ taskId: task.id, worktreeId: wt.id, mission: 'Organiser l’export', autonomy: 'edits', referent: true });
  assert.equal(lead.slot, LEAD_SLOT);
  assert.equal(lead.referent, true);
  // Il n'a pas de worktree (même si on lui en indique un) : son dossier de travail est un dossier de notes, à lui.
  assert.deepEqual([lead.worktreeId, lead.projectId, lead.branch], [null, null, null]);
  assert.equal(lead.worktreePath, office.leadHome(task.id));
  assert.ok((await fs.stat(lead.worktreePath)).isDirectory());
  await assert.rejects(office.recruit({ taskId: task.id, worktreeId: wt.id, mission: 'Autre', referent: true }), new RegExp(`déjà un référent : ${lead.name}`));
  // Son bureau n'est pas un poste de membre : les six restent libres.
  assert.equal(office.freeSlot(task.id), 0);
  const team = office.teamApi(lead.id);
  assert.match(await team.state(), /Postes libres : 6 sur 6/);
  assert.match(await team.state(), /demo-repo \(branche feat\/referent\)/);
  // Sa recrue : jamais référente, jamais plus autonome que lui.
  assert.match(await team.recruit({ depot: 'DEMO-REPO', mission: 'Écrire les tests', profil: 'junior', autonomie: 'auto' }), /rejoint l’équipe : Junior rapide \(Haiku\), autonome sur les fichiers/);
  const r = office.data.agents.find((a) => a.leadId === lead.id);
  assert.deepEqual([r.role, r.autonomy, !!r.referent, r.slot], ['junior', 'edits', false, 0]);
  assert.match(await team.state(), new RegExp(`${r.name} — Junior rapide \\(Haiku\\).*ta recrue`));
  await assert.rejects(team.recruit({ depot: 'inconnu', mission: 'x' }), /Aucun dépôt « inconnu »/);
  // Le journal de la recrue dit qui lui a confié sa mission.
  const log = await office.conversation(r.id);
  assert.equal((Array.isArray(log) ? log : log.entries).find((e) => e.kind === 'chef').from, lead.name);
  // Les recrues du chef restent au chef ; un nom inconnu est signalé.
  const mine = await office.recruit({ taskId: task.id, worktreeId: wt.id, mission: 'Doc' });
  await assert.rejects(team.talk(mine.name, 'Bonjour'), /recrue du chef/);
  await assert.rejects(team.report('Personne'), /Aucun membre « Personne »/);
  assert.match(await team.report(r.name), /Mission : Écrire les tests/);
  assert.match(await team.state(), /Ton dossier de notes \(hors des dépôts\)/);
  assert.match(await team.state(), /en lecture seule pour toi/);
  // Le libérer : rien à fermer côté git, son dossier part avec lui, ses recrues restent.
  const info = await office.releaseInfo(lead.id);
  assert.equal(info.noWorktree, true);
  assert.deepEqual(info.recruits, [r.name]);
  const out = await office.release(lead.id);
  assert.equal(out.noWorktree, true);
  await assert.rejects(fs.stat(office.leadHome(task.id)), /ENOENT/);
  assert.ok(office.data.agents.some((a) => a.id === r.id));
  // Un nouveau référent peut s'installer à son bureau.
  assert.equal((await office.recruit({ taskId: task.id, mission: 'Reprendre la coordination', referent: true })).slot, LEAD_SLOT);
  await office.shutdown();
  await fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('mode auto (simulé) : le membre va au bout sans demande de permission', async () => {
  const { base, repo } = await tempRepo();
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 40 });
  await office.init();
  const { task, wt } = await taskOn(office, repo, 'feat/auto');
  const seen = [];
  office.on('agent', (a) => seen.push(a.state));
  const done = waitFor(office, (a) => a.state === 'done');
  const a = await office.recruit({ taskId: task.id, worktreeId: wt.id, mission: 'Corriger une faute', autonomy: 'auto' });
  assert.equal(a.autonomy, 'auto');
  await done;
  assert.ok(!seen.includes('waiting'), 'aucune demande ne remonte au chef');
  await office.setAutonomy(a.id, 'ask');
  assert.equal(office.getState().agents[0].autonomy, 'ask');
  await office.shutdown();
  await fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('question d’un membre simulé : il demande, le chef choisit, il continue et termine', async () => {
  const { base, repo } = await tempRepo();
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 40 });
  await office.init();
  const { task, wt } = await taskOn(office, repo, 'feat/question');
  const asked = waitFor(office, (a) => a.state === 'waiting');
  const agent = await office.recruit({ taskId: task.id, worktreeId: wt.id, mission: 'Ajouter un export : où mettre le bouton ?' });
  const w = await asked;
  assert.equal(w.request.tool, 'Question');
  const q = w.request.questions[0];
  const done = waitFor(office, (a) => a.state === 'done');
  office.answer(agent.id, w.request.id, { [q.question]: q.options[1].label });
  await done;
  const conv = await office.conversation(agent.id);
  assert.deepEqual(conv.find((e) => e.kind === 'decision').answers, { [q.question]: q.options[1].label });
  assert.ok(conv.some((e) => e.kind === 'say' && e.text.includes(q.options[1].label)), 'il reprend avec la réponse');
  await office.shutdown();
  await fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});
