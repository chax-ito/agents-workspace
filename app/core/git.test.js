// Tests de l'accès à git : worktrees abîmés, copie principale mise à jour avant une nouvelle branche, délai dépassé,
// noms de branche refusés.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { git, run, repoRoot, addWorktree, worktrees, worktreeState, isValidBranchName } from './git.js';

// Les tests ne dépendent pas de la configuration git de la machine (identité, hooks globaux…).
const isolated = path.join(os.tmpdir(), `bureau-gitconfig-git-${process.pid}`);
await fs.writeFile(isolated, '');
process.env.GIT_CONFIG_GLOBAL = isolated;
process.env.GIT_CONFIG_NOSYSTEM = '1';

const cleanup = (dir) => fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

async function tempRepo() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-git-'));
  const dir = path.join(base, 'demo-repo');
  await fs.mkdir(dir);
  await git(dir, ['init', '-q', '-b', 'main']);
  await git(dir, ['config', 'user.name', 'Test']);
  await git(dir, ['config', 'user.email', 'test@example.invalid']);
  await fs.writeFile(path.join(dir, 'README.md'), '# Démo\n');
  await git(dir, ['add', '.']);
  await git(dir, ['commit', '-q', '-m', 'init']);
  // Comme l'application : le chemin donné par git (jamais un chemin court 8.3 de Windows).
  return { base, repo: await repoRoot(dir) };
}

const entryFor = async (repo, dir) => (await worktrees(repo)).find((w) => w.path.toLowerCase() === path.resolve(dir).toLowerCase());

test('addWorktree recrée un worktree dont le dossier a été supprimé', async (t) => {
  const { base, repo } = await tempRepo();
  t.after(() => cleanup(base));
  const wt = await addWorktree(repo, 'feat/x');
  assert.ok(existsSync(path.join(wt, 'README.md')));
  // Réutilisation normale : même chemin, rien de recréé.
  assert.equal(await addWorktree(repo, 'feat/x'), wt);

  await cleanup(wt);
  assert.ok((await entryFor(repo, wt))?.prunable, 'git garde l’ancien poste, marqué « prunable »');
  assert.equal(await addWorktree(repo, 'feat/x'), wt);
  assert.ok(existsSync(path.join(wt, 'README.md')), 'le dossier est recréé');
  const entry = await entryFor(repo, wt);
  assert.equal(entry.branch, 'feat/x');
  assert.equal(entry.prunable, undefined);
});

test('addWorktree reprend un dossier resté vide, mais refuse un dossier qui contient encore des fichiers', async (t) => {
  const { base, repo } = await tempRepo();
  t.after(() => cleanup(base));
  const wt = await addWorktree(repo, 'feat/vide');
  // Suppression à moitié finie (Windows garde un dossier ouvert par un processus) : il ne reste qu'un dossier vide.
  for (const f of await fs.readdir(wt)) await cleanup(path.join(wt, f));
  assert.equal(await addWorktree(repo, 'feat/vide'), wt);
  assert.ok(existsSync(path.join(wt, '.git')));
  assert.equal((await entryFor(repo, wt)).prunable, undefined);

  // Plus de fichier .git mais du travail dedans : on n'y touche pas.
  await fs.rm(path.join(wt, '.git'), { force: true });
  await assert.rejects(addWorktree(repo, 'feat/vide'), /existe déjà et n’est pas un worktree/);
  assert.ok(existsSync(path.join(wt, 'README.md')));
});

test('addWorktree ne touche jamais au poste d’une autre branche qui tombe sur le même dossier', async (t) => {
  const { base, repo } = await tempRepo();
  t.after(() => cleanup(base));
  // fix/login et fix-login donnent le même dossier « fix-login ».
  const wt = await addWorktree(repo, 'fix/login');
  await fs.writeFile(path.join(wt, 'travail-non-commite.txt'), 'à garder\n');
  await assert.rejects(addWorktree(repo, 'fix-login'), /déjà un worktree sur une autre branche \(fix\/login\)/);
  assert.ok(existsSync(path.join(wt, 'travail-non-commite.txt')), 'le travail de l’autre membre est intact');

  // Même si son dossier a disparu (disque débranché…), son entrée reste à lui : git worktree repair pourra la rétablir.
  await cleanup(wt);
  await assert.rejects(addWorktree(repo, 'fix-login'), /déjà un worktree sur une autre branche/);
  const entry = await entryFor(repo, wt);
  assert.equal(entry?.branch, 'fix/login');
  assert.ok(entry.prunable);
});

test('addWorktree reprend son ancien poste sans oublier ceux des autres dont le dossier manque', async (t) => {
  const { base, repo } = await tempRepo();
  t.after(() => cleanup(base));
  const b = await addWorktree(repo, 'feat/b');
  const c = await addWorktree(repo, 'feat/c');
  for (const f of await fs.readdir(b)) await cleanup(path.join(b, f)); // dossier resté vide
  await cleanup(c); // dossier disparu
  assert.ok((await entryFor(repo, b))?.prunable);
  assert.ok((await entryFor(repo, c))?.prunable);

  assert.equal(await addWorktree(repo, 'feat/b'), b);
  assert.equal((await entryFor(repo, b)).prunable, undefined);
  const other = await entryFor(repo, c);
  assert.equal(other?.branch, 'feat/c', 'le poste de feat/c est toujours connu de git');
  assert.ok(other.prunable);
});

test('addWorktree refuse une branche déjà extraite ailleurs', async (t) => {
  const { base, repo } = await tempRepo();
  t.after(() => cleanup(base));
  await assert.rejects(addWorktree(repo, 'main'), /La branche main est déjà utilisée par un autre worktree/);
});

// ---------- Copie principale mise à jour avant une nouvelle branche ----------

// Un dépôt suivi sur son remote (un dépôt nu), et un collègue qui y pousse des commits depuis son propre clone.
async function repoWithRemote() {
  const { base, repo } = await tempRepo();
  const remote = path.join(base, 'remote.git');
  await git(base, ['init', '-q', '--bare', '-b', 'main', remote]);
  await git(repo, ['remote', 'add', 'origin', remote]);
  await git(repo, ['push', '-q', '-u', 'origin', 'main']);
  const other = path.join(base, 'collegue');
  await git(base, ['clone', '-q', remote, other]);
  await git(other, ['config', 'user.name', 'Collègue']);
  await git(other, ['config', 'user.email', 'collegue@example.invalid']);
  const pushFromOther = async (file, text) => {
    await fs.writeFile(path.join(other, file), text);
    await git(other, ['add', '.']);
    await git(other, ['commit', '-q', '-m', `maj ${file}`]);
    await git(other, ['push', '-q']);
    return headOf(other);
  };
  return { base, repo, remote, pushFromOther };
}
const headOf = async (dir) => (await git(dir, ['rev-parse', 'HEAD'])).trim();
const addWithNotes = async (repo, branch) => {
  const notes = [];
  const wt = await addWorktree(repo, branch, { onNote: (n) => notes.push(n) });
  return { wt, notes };
};

test('addWorktree met d’abord la copie principale à jour : la nouvelle branche part du code du remote', async (t) => {
  const { base, repo, pushFromOther } = await repoWithRemote();
  t.after(() => cleanup(base));
  const newer = await pushFromOther('NEWS.md', 'nouveau\n');
  const { wt, notes } = await addWithNotes(repo, 'feat/a-jour');
  assert.deepEqual(notes, []);
  assert.equal(await headOf(repo), newer, 'la copie principale a avancé');
  assert.equal(await headOf(wt), newer, 'le worktree part du code à jour');
  assert.ok(existsSync(path.join(wt, 'NEWS.md')));
  // La nouvelle branche ne suit pas origin/main (elle sera poussée sous son propre nom).
  await assert.rejects(git(repo, ['rev-parse', '--abbrev-ref', 'feat/a-jour@{u}']));
});

test('addWorktree laisse intacte une copie principale dont les changements non commités seraient écrasés', async (t) => {
  const { base, repo, pushFromOther } = await repoWithRemote();
  t.after(() => cleanup(base));
  const before = await headOf(repo);
  const newer = await pushFromOther('README.md', '# Démo à jour\n');
  await fs.writeFile(path.join(repo, 'README.md'), '# Démo, travail en cours\n');
  const { wt, notes } = await addWithNotes(repo, 'feat/sale');
  assert.equal(await headOf(repo), before, 'la copie principale n’a pas bougé');
  assert.equal(await fs.readFile(path.join(repo, 'README.md'), 'utf8'), '# Démo, travail en cours\n', 'le travail en cours est intact');
  assert.equal(await headOf(wt), newer, 'le worktree part tout de même du code à jour');
  assert.equal(notes.length, 1);
  assert.match(notes[0], /changements non commités.*part tout de même de origin\/main/);
});

test('addWorktree ne fusionne jamais une copie principale qui a divergé : le worktree part de sa version locale', async (t) => {
  const { base, repo, pushFromOther } = await repoWithRemote();
  t.after(() => cleanup(base));
  await pushFromOther('NEWS.md', 'nouveau\n');
  await fs.writeFile(path.join(repo, 'LOCAL.md'), 'pas encore poussé\n');
  await git(repo, ['add', '.']);
  await git(repo, ['commit', '-q', '-m', 'local']);
  const local = await headOf(repo);
  const { wt, notes } = await addWithNotes(repo, 'feat/diverge');
  assert.equal(await headOf(repo), local);
  assert.equal(await headOf(wt), local);
  assert.match(notes.join(' '), /main a divergé de origin\/main/);
});

test('addWorktree hors ligne : avance jusqu’à la dernière version récupérée, avec un avertissement', async (t) => {
  const { base, repo, remote, pushFromOther } = await repoWithRemote();
  t.after(() => cleanup(base));
  const newer = await pushFromOther('NEWS.md', 'nouveau\n');
  await git(repo, ['fetch', '-q']);
  await cleanup(remote); // remote injoignable
  const { wt, notes } = await addWithNotes(repo, 'feat/hors-ligne');
  assert.equal(await headOf(repo), newer);
  assert.equal(await headOf(wt), newer);
  assert.match(notes.join(' '), /récupération impossible depuis le remote/);
});

test('addWorktree ne met rien à jour pour une branche qui existe déjà, et partage la mise à jour entre créations simultanées', async (t) => {
  const { base, repo, pushFromOther } = await repoWithRemote();
  t.after(() => cleanup(base));
  await git(repo, ['branch', 'feat/existante']);
  const before = await headOf(repo);
  const newer = await pushFromOther('NEWS.md', 'nouveau\n');
  const kept = await addWorktree(repo, 'feat/existante');
  assert.equal(await headOf(repo), before, 'reprendre une branche ne touche pas à la copie principale');
  assert.equal(await headOf(kept), before);

  const [a, b] = await Promise.all([addWithNotes(repo, 'feat/a'), addWithNotes(repo, 'feat/b')]);
  assert.deepEqual([...a.notes, ...b.notes], []);
  assert.equal(await headOf(a.wt), newer);
  assert.equal(await headOf(b.wt), newer);
  assert.equal(await headOf(repo), newer);
});

test('run() arrête une commande trop longue avec un message clair', async () => {
  const started = Date.now();
  await assert.rejects(
    run(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { timeout: 1000 }),
    (err) => { assert.match(err.message, /délai de 1 s dépassé/); return true; },
  );
  assert.ok(Date.now() - started < 10000);
});

test('run() nomme la sous-commande git dans ses messages, pas la valeur d’un -c', async () => {
  // hash-object --stdin attend une entrée qui ne vient jamais.
  await assert.rejects(
    run('git', ['-c', 'credential.helper=', 'hash-object', '--stdin'], { timeout: 1000 }),
    (err) => { assert.match(err.message, /^git hash-object : délai de 1 s dépassé/); return true; },
  );
});

// Lit le pid écrit par le processus enfant ; il peut l'écrire juste avant d'être arrêté.
async function readPid(pidFile) {
  for (let i = 0; i < 40; i++) {
    const text = await fs.readFile(pidFile, 'utf8').catch(() => '');
    if (text) return Number(text);
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail('le processus enfant n’a pas démarré à temps');
}

test('run() se termine même si un processus lancé par la commande garde sa sortie ouverte', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-pipe-'));
  const pidFile = path.join(dir, 'pid');
  let pid = 0;
  t.after(async () => { if (pid) try { process.kill(pid); } catch { /* déjà arrêté */ } await cleanup(dir); });
  // Comme un hook qui laisse un processus en arrière-plan : la commande se termine, son petit-enfant garde les tubes.
  const script = `const { spawn } = require('node:child_process'); const fs = require('node:fs');
    const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], { stdio: 'inherit', detached: true });
    c.unref(); fs.writeFileSync(${JSON.stringify(pidFile)}, String(c.pid)); console.log('fini');`;
  const started = Date.now();
  assert.match(await run(process.execPath, ['-e', script], { timeout: 30000 }), /fini/);
  pid = await readPid(pidFile);
  assert.ok(Date.now() - started < 10000, 'run() n’attend pas la fin du petit-enfant');
});

test('run() arrête aussi les processus lancés par la commande (Windows)', { skip: process.platform !== 'win32' }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-kill-'));
  t.after(() => cleanup(dir));
  const pidFile = path.join(dir, 'pid');
  // Un processus « petit-enfant », comme un hook ou ssh lancé par git. detached : sinon node le tuerait lui-même
  // en mourant (git, lui, ne le fait pas), et le test passerait même sans arrêter tout l'arbre.
  const script = `const { spawn } = require('node:child_process'); const fs = require('node:fs');
    const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: 'ignore', detached: true });
    fs.writeFileSync(${JSON.stringify(pidFile)}, String(c.pid)); setTimeout(() => {}, 20000);`;
  // Un délai large : sur une machine chargée, node doit avoir le temps de démarrer et d'écrire le pid.
  await assert.rejects(run(process.execPath, ['-e', script], { timeout: 5000 }), /délai de 5 s dépassé/);
  const pid = await readPid(pidFile);
  const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (let i = 0; i < 20 && alive(); i++) await new Promise((r) => setTimeout(r, 100));
  const survived = alive();
  if (survived) process.kill(pid);
  assert.equal(survived, false, 'le petit-enfant doit être arrêté avec la commande');
});

test('isValidBranchName refuse les noms lus comme un push forcé ou une option', async () => {
  assert.equal(await isValidBranchName('+x'), false);
  assert.equal(await isValidBranchName('-x'), false);
  assert.equal(await isValidBranchName(''), false);
  assert.equal(await isValidBranchName('feat/ok'), true);
});

test('addWorktree recopie la configuration locale de la copie principale, sans jamais la laisser partir dans un commit', async (t) => {
  const { base, repo } = await tempRepo();
  t.after(() => cleanup(base));
  const props = 'api/src/main/resources/application.properties';
  await fs.mkdir(path.join(repo, 'api/src/main/resources'), { recursive: true });
  await fs.writeFile(path.join(repo, props), 'db.password=changeme\n');
  await fs.writeFile(path.join(repo, '.gitignore'), '/.env.local\ntarget/\n');
  await git(repo, ['add', '.']);
  await git(repo, ['commit', '-q', '-m', 'config']);
  // Réglages du poste : .env.local ignoré, application.properties suivi mais modifié, une copie compilée dans target/.
  await fs.writeFile(path.join(repo, '.env.local'), 'API_KEY=secret\n');
  await fs.writeFile(path.join(repo, props), 'db.password=local\n');
  await fs.mkdir(path.join(repo, 'api/target/classes'), { recursive: true });
  await fs.writeFile(path.join(repo, 'api/target/classes/application.properties'), 'compilé\n');
  // Non ignoré et non suivi : il finirait dans un commit, il n'est pas copié.
  await fs.mkdir(path.join(repo, 'web'));
  await fs.writeFile(path.join(repo, 'web/.env.local'), 'X=1\n');

  const notes = [];
  const wt = await addWorktree(repo, 'feat/config', { onNote: (n) => notes.push(n) });
  assert.equal(await fs.readFile(path.join(wt, '.env.local'), 'utf8'), 'API_KEY=secret\n');
  assert.equal(await fs.readFile(path.join(wt, props), 'utf8'), 'db.password=local\n');
  assert.ok(!existsSync(path.join(wt, 'api/target')), 'les caches ne sont pas copiés');
  assert.ok(!existsSync(path.join(wt, 'web/.env.local')));
  assert.equal(notes.length, 1);
  assert.match(notes[0], /web\/\.env\.local non copié : git ne l’ignore pas/);
  // Rien à commiter, et rien de perdu à la suppression : ce ne sont que des copies.
  assert.equal((await git(wt, ['status', '--porcelain'])).trim(), '');
  const st = await worktreeState(repo, { worktreePath: wt, branch: 'feat/config', base: 'main' });
  assert.deepEqual([st.files, st.ignored], [0, 0]);
  // Une configuration changée dans le worktree, elle, est signalée.
  await fs.writeFile(path.join(wt, '.env.local'), 'API_KEY=autre\n');
  assert.deepEqual((await worktreeState(repo, { worktreePath: wt, branch: 'feat/config', base: 'main' })).ignoredSample, ['.env.local']);

  // Un poste repris tel quel n'est jamais écrasé.
  await fs.writeFile(path.join(repo, '.env.local'), 'API_KEY=nouvelle\n');
  assert.equal(await addWorktree(repo, 'feat/config'), wt);
  assert.equal(await fs.readFile(path.join(wt, '.env.local'), 'utf8'), 'API_KEY=autre\n');
});

test('addWorktree garde la version d’application.properties propre à une branche reprise', async (t) => {
  const { base, repo } = await tempRepo();
  t.after(() => cleanup(base));
  await fs.writeFile(path.join(repo, 'application.properties'), 'port=8080\n');
  await git(repo, ['add', '.']);
  await git(repo, ['commit', '-q', '-m', 'config']);
  await git(repo, ['branch', 'feat/reprise']);
  await git(repo, ['worktree', 'add', '-q', path.join(base, 'tmp'), 'feat/reprise']);
  await fs.writeFile(path.join(base, 'tmp', 'application.properties'), 'port=9090\n');
  await git(path.join(base, 'tmp'), ['commit', '-q', '-am', 'port de la branche']);
  await git(repo, ['worktree', 'remove', path.join(base, 'tmp')]);
  await fs.writeFile(path.join(repo, 'application.properties'), 'port=8080\ndb.password=local\n');

  const notes = [];
  const wt = await addWorktree(repo, 'feat/reprise', { onNote: (n) => notes.push(n) });
  assert.equal(await fs.readFile(path.join(wt, 'application.properties'), 'utf8'), 'port=9090\n');
  assert.match(notes.join(' '), /application\.properties non copié : la branche en a sa propre version/);
});

after(() => fs.rm(isolated, { force: true }));
