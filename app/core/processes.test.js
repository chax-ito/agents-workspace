// Tests des processus des projets : adresse annoncée, scripts, commande lisible, rattachement aux projets (sur un
// relevé fictif), et un vrai serveur lancé, retrouvé par un vrai relevé du système, puis arrêté.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { detectUrl, scriptsOf, shortCommand, attribute, createRunner, scanSystem, closeScanner } from './processes.js';

after(() => closeScanner());
const wait = (pred, ms = 20000) => new Promise((resolve, reject) => {
  const t0 = Date.now();
  const tick = async () => {
    const v = await pred();
    if (v) resolve(v); else if (Date.now() - t0 > ms) reject(new Error('délai dépassé')); else setTimeout(tick, 100);
  };
  tick();
});

test('adresse annoncée par un serveur : localhost d’abord, 0.0.0.0 devient localhost, couleurs retirées', () => {
  assert.deepEqual(detectUrl('  ➜  Local:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m'), { url: 'http://localhost:5173/', local: true }, 'adresse découpée par des couleurs');
  assert.deepEqual(detectUrl('  ➜  Local:   http://localhost:5173/'), { url: 'http://localhost:5173/', local: true });
  assert.deepEqual(detectUrl('Network: http://192.168.1.20:3000 Local: http://127.0.0.1:3000.'), { url: 'http://127.0.0.1:3000', local: true });
  assert.equal(detectUrl('listening on http://0.0.0.0:8080').url, 'http://localhost:8080');
  assert.equal(detectUrl('Network: http://192.168.1.20:3000').local, false);
  assert.equal(detectUrl('voir https://github.com/o/r'), null);
});

test('scripts du package.json, serveurs d’abord, et gestionnaire de paquets', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-proc-'));
  assert.deepEqual(await scriptsOf(dir), { manager: null, scripts: [] });
  await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node --test', build: 'vite build', dev: 'vite', 'mauvais nom;rm': 'x' } }));
  let s = await scriptsOf(dir);
  assert.equal(s.manager, 'npm');
  assert.deepEqual(s.scripts.map((x) => x.name), ['dev', 'test', 'build']);
  await fs.writeFile(path.join(dir, 'pnpm-lock.yaml'), '');
  s = await scriptsOf(dir);
  assert.equal(s.manager, 'pnpm');
});

test('commande lisible', () => {
  assert.equal(shortCommand('"C:\\Program Files\\nodejs\\node.exe" "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js" run dev'), 'npm run dev');
  assert.equal(shortCommand('C:\\WINDOWS\\system32\\cmd.exe /d /s /c "pnpm run dev"'), 'pnpm run dev');
  assert.equal(shortCommand('"C:\\Program Files\\nodejs\\node.exe" C:\\dev\\app.worktrees\\feat-x\\server.js', 'C:\\dev\\app.worktrees\\feat-x'), 'node ./server.js');
});

test('rattachement : par le chemin dans la commande, ou par la session du membre ; le Bureau jamais', () => {
  const W = 'C:\\dev\\app.worktrees\\feat-x', P = 'C:\\dev\\app';
  const places = [{ key: 'w:1', path: W }, { key: 'p:1', path: P }];
  const procs = [
    { pid: 1, ppid: 0, name: 'explorer.exe', cmd: 'explorer.exe' },
    { pid: 10, ppid: 1, name: 'electron.exe', cmd: 'bureau' },
    // Lancé par le Bureau : cmd /c → npm → cmd /c → node vite (chemin du worktree).
    { pid: 11, ppid: 10, name: 'cmd.exe', cmd: 'C:\\WINDOWS\\system32\\cmd.exe /d /s /c "npm run dev"' },
    { pid: 12, ppid: 11, name: 'node.exe', cmd: '"node.exe" "C:\\nodejs\\node_modules\\npm\\bin\\npm-cli.js" run dev' },
    { pid: 13, ppid: 12, name: 'cmd.exe', cmd: 'C:\\WINDOWS\\system32\\cmd.exe /d /s /c vite' },
    { pid: 14, ppid: 13, name: 'node.exe', cmd: `"node.exe" ${W}\\node_modules\\vite\\bin\\vite.js` },
    // Lancé par le membre (session Claude 20) : bash -c → node server.js (sans chemin dans la commande).
    { pid: 20, ppid: 10, name: 'claude.exe', cmd: 'claude' },
    { pid: 21, ppid: 20, name: 'bash.exe', cmd: 'bash.exe -c "node server.js"' },
    { pid: 22, ppid: 21, name: 'node.exe', cmd: 'node server.js' },
    // Lancé à la main dans le dépôt principal (C:\dev\app, pas C:\dev\app.worktrees).
    { pid: 30, ppid: 1, name: 'WindowsTerminal.exe', cmd: 'wt' },
    { pid: 31, ppid: 30, name: 'node.exe', cmd: `node ${P}\\node_modules\\next\\dist\\bin\\next dev` },
    // Sans rapport avec le bureau.
    { pid: 40, ppid: 1, name: 'postgres.exe', cmd: 'postgres -D C:\\pg' },
  ];
  const listens = [{ pid: 14, port: 5173, address: '::1' }, { pid: 14, port: 24678, address: '127.0.0.1' }, { pid: 22, port: 3000, address: '0.0.0.0' }, { pid: 31, port: 3001, address: '::' }, { pid: 40, port: 5432, address: '0.0.0.0' }, { pid: 10, port: 9229, address: '127.0.0.1' }];
  const groups = attribute({ procs, listens }, places, { owners: new Map([[20, { agentId: 'a1', name: 'Léa', placeKey: 'w:1' }]]), ignore: new Set([10]) });
  const by = Object.fromEntries(groups.map((g) => [g.pid, g]));
  assert.deepEqual(Object.keys(by).map(Number).sort((a, b) => a - b), [11, 21, 31]);
  assert.deepEqual([by[11].placeKey, by[11].ports.map((p) => p.port), by[11].member], ['w:1', [5173, 24678], null]);
  assert.ok(by[11].pids.includes(14));
  assert.deepEqual([by[21].placeKey, by[21].member.name, by[21].ports[0].port], ['w:1', 'Léa', 3000]);
  assert.equal(by[31].placeKey, 'p:1');
});

test('un vrai serveur lancé par le Bureau : son adresse, son journal, retrouvé par le relevé, puis arrêté', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-serveur-'));
  await fs.writeFile(path.join(dir, 'server.js'), [
    "const http = require('http');",
    "const s = http.createServer((q, r) => r.end('ok')).listen(0, '127.0.0.1', () => console.log(`Serveur prêt : http://localhost:${s.address().port}/`));",
    "console.error('un avertissement');",
  ].join('\n'));
  const changes = [];
  const runner = createRunner({ onChange: (l) => changes.push(l) });
  const it = runner.start({ placeKey: 'w:1', cwd: dir, command: 'node server.js', preview: true });
  assert.equal(it.status, 'running');
  const url = await wait(() => runner.list()[0].url);
  const port = Number(new URL(url).port);
  assert.equal(await (await fetch(url)).text(), 'ok');
  const logs = runner.logs(it.id);
  assert.ok(logs.lines.some((l) => l.startsWith('Serveur prêt')));
  assert.ok(logs.lines.includes('! un avertissement'));
  assert.equal(runner.logs(it.id, logs.total).lines.length, 0, 'la suite seulement');
  // Le relevé du système retrouve le port, rattaché au processus lancé (par le chemin du dossier ou sa filiation).
  const snap = await scanSystem();
  const groups = attribute(snap, [{ key: 'w:1', path: dir }], { launched: new Map([[it.pid, 'w:1']]), ignore: new Set([process.pid]) });
  const mine = groups.find((g) => g.ports.some((p) => p.port === port));
  assert.ok(mine, `port ${port} retrouvé`);
  await runner.stop(it.id);
  await wait(() => runner.list()[0].status === 'exited');
  assert.equal(runner.list()[0].stopped, true);
  await assert.rejects(fetch(url));
  runner.forget(it.id);
  assert.equal(runner.list().length, 0);
});

test('bureau : lancer un script d’un worktree, voir ce que lance un membre, arrêter', async () => {
  const { Office } = await import('./office.js');
  const { git } = await import('./git.js');
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-proc-office-'));
  const repo = path.join(base, 'appli');
  await fs.mkdir(repo);
  await git(repo, ['init', '-q', '-b', 'main']);
  await fs.writeFile(path.join(repo, 'package.json'), JSON.stringify({ scripts: { dev: 'node server.js', test: 'node --test' } }));
  await fs.writeFile(path.join(repo, 'server.js'), "const s = require('http').createServer((q, r) => r.end('ok')).listen(0, () => console.log(`http://localhost:${s.address().port}`));\n");
  await git(repo, ['add', '.']);
  await git(repo, ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'init']);
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 40 });
  await office.init();
  const project = await office.addProject(repo);
  const task = await office.createTask({ name: 'Export', branch: 'feat/x', projectIds: [project.id] });
  const key = `w:${task.worktrees[0].id}`;
  const empty = async () => ({ procs: [], listens: [] });
  const ov = await office.processesOverview({ scan: empty });
  const place = ov.places.find((p) => p.key === key);
  assert.deepEqual([place.manager, place.scripts.map((s) => s.name), place.taskName], ['npm', ['dev', 'test'], 'Export']);
  assert.ok(ov.places.some((p) => p.key === `p:${project.id}`), 'le dépôt principal aussi');
  await assert.rejects(office.startProcess(key, { script: 'inexistant' }), /n’existe pas/);
  await assert.rejects(office.startProcess(key, { command: 'a\nb' }), /une ligne/);
  const events = [];
  office.on('processes', (l) => events.push(l));
  const it = await office.startProcess(key, { script: 'dev', preview: true });
  assert.equal(it.command, 'npm run dev');
  const url = await wait(() => office.runner.list()[0].url);
  assert.equal(await (await fetch(url)).text(), 'ok');
  assert.ok(events.length >= 2, 'lancement puis adresse annoncés');
  // Un membre a lancé un serveur depuis sa session ; le serveur lancé par le Bureau écoute aussi sur un autre port.
  const agent = await office.recruit({ taskId: task.id, worktreeId: task.worktrees[0].id, mission: 'API' });
  const session = await wait(() => office.sessions.get(agent.id));
  session.pid = () => 500;
  const scan = async () => ({
    procs: [
      { pid: 500, ppid: process.pid, name: 'claude.exe', cmd: 'claude' }, { pid: 501, ppid: 500, name: 'node.exe', cmd: 'node api.js' },
      { pid: it.pid, ppid: process.pid, name: 'cmd.exe', cmd: 'C:\\WINDOWS\\system32\\cmd.exe /d /s /c "npm run dev"' }, { pid: 600, ppid: it.pid, name: 'node.exe', cmd: 'node server.js' },
    ],
    listens: [{ pid: 501, port: 4000, address: '127.0.0.1' }, { pid: 600, port: 4100, address: '::1' }],
  });
  const ov2 = await office.processesOverview({ scan });
  assert.deepEqual(ov2.discovered.map((d) => [d.placeKey, d.member?.name, d.ports[0].port]), [[key, agent.name, 4000]]);
  assert.deepEqual(ov2.managed[0].ports.map((p) => p.port), [4100]);
  // Disparu entre l'affichage et l'arrêt : rien n'est arrêté.
  assert.deepEqual(await office.stopProcess(ov2.discovered[0].id, { scan: empty }), { stopped: false, gone: true });
  await assert.rejects(office.stopProcess('inconnu'), /plus connu/);
  await office.stopProcess(it.id);
  await wait(() => office.runner.list()[0].status === 'exited');
  await assert.rejects(fetch(url));
  assert.ok(office.processLogs(it.id).lines.some((l) => l.includes('http://localhost')));
  await office.shutdown();
  await fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});
