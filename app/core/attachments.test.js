// Pièces jointes : vérification, copie hors des worktrees, message envoyé au membre, accès en lecture seule.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { safeName, readAttachments, saveAttachments, messageWith, imageType, MAX_FILES } from './attachments.js';
import { startRealSession } from './session-real.js';
import { Office } from './office.js';
import { git } from './git.js';

const isolated = path.join(os.tmpdir(), `bureau-gitconfig-att-${process.pid}`);
await fs.writeFile(isolated, '');
process.env.GIT_CONFIG_GLOBAL = isolated;
process.env.GIT_CONFIG_NOSYSTEM = '1';
after(() => fs.rm(isolated, { force: true }));

// Plus petite image PNG valide (1 × 1 pixel).
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const b64 = (s) => Buffer.from(s).toString('base64');

test('noms de fichiers sûrs sous Windows', () => {
  assert.equal(safeName('..\\..\\bureau.json'), 'bureau.json');
  assert.equal(safeName('dossier/maquette.png'), 'maquette.png');
  assert.equal(safeName('a<b>c:d"e|f?g*h.txt'), 'a_b_c_d_e_f_g_h.txt');
  assert.equal(safeName('CON.txt'), '_CON.txt');
  assert.equal(safeName('nul'), '_nul');
  assert.equal(safeName('fin. . '), 'fin');
  assert.equal(safeName(''), 'piece-jointe');
  assert.equal(safeName('..'), 'piece-jointe');
  assert.ok(safeName(`${'x'.repeat(300)}.json`).endsWith('.json'));
  assert.ok(safeName(`${'x'.repeat(300)}.json`).length <= 120);
});

test('vérification : nombre, taille, contenu illisible ; une image annoncée mais fausse n’est pas montrée', () => {
  assert.deepEqual(readAttachments(undefined), []);
  assert.throws(() => readAttachments('x'), /illisibles/);
  assert.throws(() => readAttachments(Array.from({ length: MAX_FILES + 1 }, () => ({ name: 'a', data: '' }))), /10 pièces jointes au plus/);
  assert.throws(() => readAttachments([{ name: 'a.txt', data: 'pas du base64 !' }]), /« a\.txt » est illisible/);
  assert.throws(() => readAttachments([{ name: 'gros.bin', data: Buffer.alloc(16 * 1024 * 1024).toString('base64') }]), /« gros\.bin » est trop gros/);
  const [img, fake] = readAttachments([
    { name: 'pixel.png', data: PNG, inline: { data: PNG } },
    { name: 'faux.png', data: b64('texte'), inline: { data: b64('<svg onload=alert(1)>') } },
  ]);
  assert.equal(img.inline.mediaType, 'image/png');
  assert.equal(fake.inline, null, 'seule une vraie image est montrée à Claude');
  assert.equal(imageType(Buffer.from('GIF89a......')), 'image/gif');
});

test('copie dans un dossier par message, noms en double, message avec chemins et images', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-pj-'));
  const att = await saveAttachments(root, [
    { name: 'image.png', data: PNG, inline: { data: PNG } },
    { name: 'image.png', data: PNG },
    { name: 'contrat.json', data: b64('{"route":"POST /api/favoris"}') },
  ]);
  assert.deepEqual(att.files.map((f) => f.name), ['image.png', 'image (2).png', 'contrat.json']);
  assert.ok(att.files.every((f) => path.dirname(f.path) === att.dir && path.dirname(att.dir) === root));
  assert.equal(await fs.readFile(att.files[2].path, 'utf8'), '{"route":"POST /api/favoris"}');
  const content = messageWith('Respecte ce contrat', att);
  assert.ok(Array.isArray(content), 'avec une image, le message est fait de blocs');
  assert.equal(content[0].type, 'text');
  assert.match(content[0].text, /^Respecte ce contrat\n\nPièces jointes du chef/);
  assert.ok(content[0].text.includes(`- image.png (${att.files[0].size} o, visible dans ce message) : ${att.files[0].path}`));
  assert.ok(content[0].text.includes(`- image (2).png (${att.files[1].size} o) : ${att.files[1].path}`), 'sans version réduite, l’image se lit par son chemin');
  assert.ok(content[0].text.includes(`- contrat.json (29 o) : ${att.files[2].path}`));
  assert.deepEqual(content.slice(1), [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } }]);
  // Sans image : un simple texte. Sans pièce jointe : le texte tel quel.
  const plain = await saveAttachments(root, [{ name: 'notes.md', data: b64('# Notes') }]);
  assert.equal(typeof messageWith('Lis ça', plain), 'string');
  assert.equal(messageWith('Seul', null), 'Seul');
  assert.equal(await saveAttachments(root, []), null);
  await fs.rm(root, { recursive: true, force: true });
});

test('session réelle : pièces jointes lisibles sans demander, jamais modifiables ; images envoyées dans le message', async () => {
  const dir = path.join(os.tmpdir(), 'bureau-pj-tache');
  const wt = path.join(os.tmpdir(), 'bureau-wt-pj');
  const inputs = [];
  let options;
  const fq = ({ prompt, options: o }) => {
    options = o;
    (async () => { for await (const m of prompt) inputs.push(m); })();
    return { [Symbol.asyncIterator]() { return this; }, next: () => new Promise(() => {}), interrupt: async () => ({}), close() {} };
  };
  const content = [{ type: 'text', text: 'Ta mission' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } }];
  const s = startRealSession({ id: 'a', name: 'Nina', role: 'poly', autonomy: 'ask', branch: 'feat/x', mission: 'm', worktreePath: wt }, { onEvent: () => {}, firstPrompt: content, attachDir: () => dir, queryImpl: fq });
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(inputs[0].message.content, content);
  const opts = { signal: new AbortController().signal, suggestions: [], blockedPath: path.join(dir, 'x', 'maquette.png') };
  assert.equal((await options.canUseTool('Read', { file_path: path.join(dir, 'x', 'maquette.png') }, opts)).behavior, 'allow');
  const edit = await options.canUseTool('Write', { file_path: path.join(dir, 'x', 'maquette.png'), content: '' }, { signal: opts.signal, suggestions: [] });
  assert.equal(edit.behavior, 'deny');
  assert.match(edit.message, /pièces jointes du chef/);
  const hook = options.hooks.PreToolUse[0].hooks[0];
  assert.equal((await hook({ tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'x', 'a.md') } }, 'u', {})).hookSpecificOutput.permissionDecision, 'deny');
  s.talk([{ type: 'text', text: 'Et ça' }]);
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(inputs[1].message.content, [{ type: 'text', text: 'Et ça' }]);
  s.close();
});

async function tempTask() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-pj-'));
  const repo = path.join(base, 'app');
  await fs.mkdir(repo);
  await git(repo, ['init', '-q', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Test']);
  await git(repo, ['config', 'user.email', 'test@example.invalid']);
  await fs.writeFile(path.join(repo, 'README.md'), '# App\n');
  await git(repo, ['add', '.']);
  await git(repo, ['commit', '-q', '-m', 'init']);
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 40 });
  await office.init();
  const project = await office.addProject(repo);
  const task = await office.createTask({ name: 'Favoris', branch: 'feat/favoris', projectIds: [project.id] });
  return { base, office, task, wt: task.worktrees[0] };
}

test('bureau : mission, consigne et message à l’équipe avec pièces jointes, rangées par tâche, effacées à la clôture', async () => {
  const { base, office, task, wt } = await tempTask();
  const root = office.attachRoot(task.id);
  assert.equal(path.dirname(root), path.join(base, 'data', 'pieces-jointes'));
  // Une pièce jointe illisible : rien n'est recruté.
  await assert.rejects(office.recruit({ taskId: task.id, worktreeId: wt.id, mission: 'Bouton', files: [{ name: 'a', data: '%%%' }] }), /illisible/);
  assert.equal(office.data.agents.length, 0);
  const a = await office.recruit({ taskId: task.id, worktreeId: wt.id, mission: 'Bouton favoris', files: [{ name: 'maquette.png', data: PNG, inline: { data: PNG } }] });
  const b = await office.recruit({ taskId: task.id, worktreeId: wt.id, mission: 'Tests' });
  await Promise.all([office.pause(a.id), office.pause(b.id)]);
  let dirs = await fs.readdir(root);
  assert.equal(dirs.length, 1);
  assert.deepEqual(await fs.readdir(path.join(root, dirs[0])), ['maquette.png']);

  // Consigne avec une capture et sans texte : la session reçoit le message en blocs, l'activité le dit.
  const got = [];
  const real = { talk: (content, files) => got.push({ content, files }), pendingIds: () => [], decide: () => false, close() {}, closeAndWait: async () => {} };
  office.sessions.set(a.id, real);
  await office.talk(a.id, '', [{ name: 'capture.png', data: PNG, inline: { data: PNG } }]);
  assert.ok(Array.isArray(got[0].content));
  assert.match(got[0].content[0].text, /^Regarde les pièces jointes ci-dessous\.\n\nPièce jointe du chef/);
  assert.equal(got[0].content[1].type, 'image');
  assert.match(office.data.agents.find((x) => x.id === a.id).action, /« capture\.png » \+ 1 pièce jointe$/);
  await assert.rejects(office.talk(a.id, '', []), /Écris une consigne/);

  // Message à toute l'équipe : copié une seule fois, reçu par chacun.
  office.sessions.set(b.id, { ...real });
  const res = await office.talkTask(task.id, 'Nouveau contrat', [{ name: 'contrat.json', data: b64('{}') }]);
  assert.deepEqual(res.sent.sort(), [a.name, b.name].sort());
  dirs = await fs.readdir(root);
  assert.equal(dirs.length, 3);
  const [ta, tb] = got.slice(1);
  assert.equal(ta.content, tb.content, 'le même message, avec le même chemin, pour toute l’équipe');
  assert.match(ta.content, /contrat\.json \(2 o\) : /);
  assert.equal(ta.files[0].name, 'contrat.json');

  office.sessions.clear();
  await office.closeTask(task.id, { releaseMembers: [a.id, b.id], removeCleanWorktrees: true });
  await assert.rejects(fs.access(root), /ENOENT/);
  await office.shutdown();
  await fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('bureau simulé : le membre regarde les pièces jointes de sa mission', async () => {
  const { base, office, task, wt } = await tempTask();
  const seen = [];
  office.on('agent', (x) => seen.push(x.action));
  const a = await office.recruit({ taskId: task.id, worktreeId: wt.id, mission: 'Intégrer le logo', files: [{ name: 'logo.png', data: PNG, inline: { data: PNG } }, { name: 'charte.pdf', data: b64('%PDF-1.4') }] });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('délai dépassé')), 10000);
    const check = () => { if (seen.includes('Lit la pièce jointe charte.pdf')) { clearTimeout(t); resolve(); } else setTimeout(check, 20); };
    check();
  });
  assert.ok(seen.includes('Regarde l’image logo.png'));
  await office.pause(a.id);
  await office.shutdown();
  await fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});
