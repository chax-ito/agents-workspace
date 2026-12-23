// Processus des projets : ceux que le Bureau lance (un script du package.json ou une commande, dans un worktree ou
// un dépôt), et ceux qu'il découvre (lancés par un membre ou à la main) en écoute sur un port. Pour chacun : le projet
// où il tourne, qui l'a lancé, ses ports (l'adresse à ouvrir en aperçu), ses dernières lignes de sortie (ceux que le
// Bureau a lancés), et l'arrêt de tout ce qu'il a lancé.
import { spawn, execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { run } from './git.js';

const LOG_LINES = 2000;
const KEEP_EXITED = 15;
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g;
const URL_RE = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]|(?:\d{1,3}\.){3}\d{1,3}|[\w-]+\.localhost)(?::\d{2,5})(?:\/[^\s'"<>)\]]*)?/gi;
const LOCAL = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]|[\w-]+\.localhost)$/i;

export const stripAnsi = (s) => String(s).replace(ANSI, '');

// Adresse locale annoncée dans une ligne de sortie (« Local: http://localhost:5173/ »). Une adresse du réseau local
// (192.168…) n'est gardée que faute de mieux ; 0.0.0.0 et [::] deviennent localhost.
export function detectUrl(line) {
  const found = [...stripAnsi(line).matchAll(URL_RE)].map((m) => m[0].replace(/[.,;:]+$/, ''));
  if (!found.length) return null;
  const norm = (u) => u.replace(/\/\/(0\.0\.0\.0|\[::1?\])/, '//localhost');
  const local = found.find((u) => LOCAL.test(new URL(norm(u)).hostname));
  return { url: norm(local || found[0]), local: !!local };
}

// Scripts du package.json d'un dossier, et le gestionnaire de paquets du projet (d'après son fichier de verrou).
export async function scriptsOf(dir) {
  let pkg = null;
  try { pkg = JSON.parse(await fs.readFile(path.join(dir, 'package.json'), 'utf8')); } catch { return { manager: null, scripts: [] }; }
  const has = async (f) => fs.access(path.join(dir, f)).then(() => true, () => false);
  const manager = (await has('pnpm-lock.yaml')) ? 'pnpm' : (await has('yarn.lock')) ? 'yarn' : (await has('bun.lockb')) || (await has('bun.lock')) ? 'bun' : 'npm';
  const scripts = Object.entries(pkg?.scripts || {}).filter(([k, v]) => /^[\w:.@/-]+$/.test(k) && typeof v === 'string').map(([name, cmd]) => ({ name, cmd: cmd.slice(0, 300) }));
  // Les scripts qui lancent d'ordinaire un serveur d'abord.
  const rank = (n) => (/^(dev|start|serve)$/.test(n) ? 0 : /dev|start|serve|preview|watch/.test(n) ? 1 : 2);
  scripts.sort((a, b) => rank(a.name) - rank(b.name));
  return { manager, scripts };
}

// Arrête un processus et tout ce qu'il a lancé (taskkill /T sous Windows, son groupe ailleurs).
export function killTree(pid) {
  return new Promise((resolve) => {
    if (!pid) { resolve(false); return; }
    if (process.platform === 'win32') {
      const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
      execFile(taskkill, ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, (e) => resolve(!e));
      return;
    }
    try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { resolve(false); return; } }
    setTimeout(() => { try { process.kill(-pid, 'SIGKILL'); } catch { /* déjà arrêté */ } resolve(true); }, 1500).unref?.();
  });
}

// ---------- Relevé des processus et des ports en écoute ----------
// Sous Windows, une seule session PowerShell sert à tous les relevés (son démarrage coûte plusieurs secondes).
let ps = null;
function psHost() {
  if (ps && !ps.dead) return ps;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', '-'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const host = { child, dead: false, buf: '', waiting: null, queue: Promise.resolve() };
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    host.buf += d;
    const w = host.waiting;
    if (!w) return;
    const at = host.buf.indexOf(w.mark);
    if (at < 0) return;
    const out = host.buf.slice(0, at);
    host.buf = host.buf.slice(at + w.mark.length);
    host.waiting = null;
    w.resolve(out);
  });
  child.stderr.on('data', () => { /* les erreurs de PowerShell ne bloquent pas le relevé */ });
  const fail = () => { host.dead = true; host.waiting?.reject(new Error('PowerShell s’est arrêté.')); host.waiting = null; };
  child.on('exit', fail);
  child.on('error', fail);
  child.stdin.write('[Console]::OutputEncoding = [Text.Encoding]::UTF8; $ProgressPreference = "SilentlyContinue"\n');
  ps = host;
  return host;
}
function psRun(command, timeout = 30000) {
  const host = psHost();
  const job = host.queue.then(() => new Promise((resolve, reject) => {
    const mark = `<<fin-${randomUUID()}>>`;
    const timer = setTimeout(() => { host.waiting = null; reject(new Error('Relevé des processus trop long.')); try { host.child.kill(); } catch { /* déjà arrêté */ } }, timeout);
    host.waiting = { mark, resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } };
    host.buf = '';
    host.child.stdin.write(`${command}; Write-Output '${mark}'\n`);
  }));
  host.queue = job.catch(() => {});
  return job;
}
export function closeScanner() {
  if (ps && !ps.dead) { try { ps.child.stdin.end(); ps.child.kill(); } catch { /* déjà arrêté */ } }
  ps = null;
}

const WIN_SCAN = [
  '$p = Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId,Name,CommandLine,CreationDate | ForEach-Object { [pscustomobject]@{ i = $_.ProcessId; pp = $_.ParentProcessId; n = $_.Name; c = $_.CommandLine; s = $(if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString("o") } else { $null }) } }',
  '$l = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{ a = $_.LocalAddress; o = $_.LocalPort; i = $_.OwningProcess } }',
  '[pscustomobject]@{ p = @($p); l = @($l) } | ConvertTo-Json -Depth 3 -Compress',
].join('; ');

async function scanWindows() {
  const out = await psRun(WIN_SCAN);
  const json = JSON.parse(out.slice(out.indexOf('{')));
  return {
    procs: (json.p || []).map((x) => ({ pid: x.i, ppid: x.pp, name: x.n || '', cmd: x.c || '', start: x.s || null })),
    listens: (json.l || []).map((x) => ({ pid: x.i, port: x.o, address: x.a })),
  };
}

async function scanUnix() {
  const [psOut, lsofOut] = await Promise.all([
    run('ps', ['-axo', 'pid=,ppid=,lstart=,command='], { timeout: 15000 }),
    run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn'], { timeout: 15000 }).catch(() => ''),
  ]);
  const procs = psOut.split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(.*)$/.exec(l)).filter(Boolean)
    .map((m) => ({ pid: +m[1], ppid: +m[2], start: new Date(m[3]).toISOString(), cmd: m[4], name: path.basename(m[4].split(' ')[0]) }));
  const listens = [];
  let pid = null;
  for (const l of lsofOut.split('\n')) {
    if (l[0] === 'p') pid = +l.slice(1);
    else if (l[0] === 'n' && pid) { const m = /:(\d+)$/.exec(l); if (m) listens.push({ pid, port: +m[1], address: l.slice(1, l.lastIndexOf(':')) }); }
  }
  return { procs, listens };
}

export const scanSystem = () => (process.platform === 'win32' ? scanWindows() : scanUnix());

// ---------- Attribution : quel processus tourne sur quel projet ----------
const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
// Lanceurs qu'on remonte pour montrer la commande d'origine (npm run dev plutôt que node …/vite.js).
// Les shells (cmd, sh, bash…, y compris bash.exe de Git Bash) ne comptent que lancés pour une commande (/c, -c).
const WRAPPERS = /^(node(\.exe)?|npm(\.cmd)?|npx(\.cmd)?|pnpm(\.cmd|\.exe)?|yarn(\.cmd)?|bun(\.exe)?|cmd\.exe|(sh|bash|dash|zsh)(\.exe)?)$/i;
const SHELL = /^(sh|bash|dash|zsh)(\.exe)?$/i;
const isWrapper = (p) => WRAPPERS.test(p.name) && (!/^cmd\.exe$/i.test(p.name) || /\s\/[cC]\s/.test(` ${p.cmd} `)) && (!SHELL.test(p.name) || /\s-c\s/.test(` ${p.cmd} `));

// Commande lisible : « npm run dev » plutôt que « node C:\…\npm-cli.js run dev ».
export function shortCommand(cmd, base = '') {
  const c = String(cmd || '').replace(/\s+/g, ' ').trim();
  const tool = /(?:^|[\\/"\s])(npm|npx|pnpm|yarn|bun)(?:-cli)?(?:\.c?js|\.cmd|\.exe)?"?\s+(.*)$/i.exec(c);
  if (tool) return `${tool[1].toLowerCase()} ${tool[2].replace(/"\s*$/, '')}`.trim();
  const slash = c.replace(/\\/g, '/');
  const b = norm(base);
  const rel = b ? slash.replace(new RegExp(b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '.') : slash;
  // Le chemin de l'exécutable (même entre guillemets, avec des espaces) devient son seul nom.
  return rel.replace(/^(?:"[^"]*[/\\]|[^\s"]*[/\\])?(node|python\d?|java|dotnet|go|ruby|php)(?:\.exe)?"?(?=\s|$)/i, '$1').slice(0, 200);
}

// Rattache les processus en écoute à un lieu (worktree ou dépôt) : par leur ligne de commande, qui contient le
// chemin du lieu, ou parce qu'ils descendent de la session Claude d'un membre. places : [{ key, path }] ;
// owners : pid → { agentId, name, placeKey } (sessions des membres) ; ignore : pids jamais montrés (le Bureau).
// launched : pid → lieu, pour les processus lancés par le Bureau (tout ce qui en descend est à eux).
export function attribute({ procs, listens }, places, { owners = new Map(), launched = new Map(), ignore = new Set() } = {}) {
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  const paths = places.map((pl) => ({ key: pl.key, p: norm(pl.path) })).filter((x) => x.p).sort((x, y) => y.p.length - x.p.length);
  const placeOf = (proc) => {
    const c = norm(proc.cmd);
    for (const { key, p } of paths) {
      let at = c.indexOf(p);
      while (at >= 0) {
        const next = c[at + p.length];
        if (next === undefined || next === '/' || next === '"' || next === "'" || next === ' ') return key;
        at = c.indexOf(p, at + 1);
      }
    }
    return null;
  };
  const ancestors = (proc) => {
    const out = [];
    const seen = new Set([proc.pid]);
    for (let p = byPid.get(proc.ppid); p && !seen.has(p.pid) && out.length < 40; p = byPid.get(p.ppid)) { seen.add(p.pid); out.push(p); }
    return out;
  };
  const groups = new Map();
  for (const l of listens) {
    const proc = byPid.get(l.pid);
    if (!proc || ignore.has(proc.pid) || owners.has(proc.pid)) continue;
    const up = ancestors(proc);
    const ownerAt = up.findIndex((a) => owners.has(a.pid) || ignore.has(a.pid));
    const owner = ownerAt >= 0 ? owners.get(up[ownerAt].pid) || null : null;
    const chain = ownerAt >= 0 ? up.slice(0, ownerAt) : up;
    // Lancé par le Bureau (lui ou un de ses parents) : rattaché au dossier où il a été lancé.
    const byBureau = [proc, ...chain].find((p) => launched.has(p.pid));
    const place = placeOf(proc) || chain.map(placeOf).find(Boolean) || (byBureau ? launched.get(byBureau.pid) : null) || owner?.placeKey || null;
    if (!place) continue;
    // Racine : on remonte les lanceurs (npm, cmd /c, sh -c, node), jamais au-delà de la session d'un membre.
    let root = proc;
    for (const a of chain) { if (!isWrapper(a)) break; root = a; }
    const key = `${root.pid}:${root.start || ''}`;
    if (!groups.has(key)) groups.set(key, { key, pid: root.pid, start: root.start, name: root.name, cmd: root.cmd, placeKey: place, member: owner ? { agentId: owner.agentId, name: owner.name } : null, ports: [], pids: new Set([root.pid]) });
    const g = groups.get(key);
    g.pids.add(proc.pid);
    for (const a of chain) { if (a === root) break; g.pids.add(a.pid); }
    if (!g.ports.some((x) => x.port === l.port)) g.ports.push({ port: l.port, address: l.address });
  }
  return [...groups.values()].map((g) => ({ ...g, pids: [...g.pids], ports: g.ports.sort((x, y) => x.port - y.port) }));
}

// ---------- Processus lancés par le Bureau ----------
// onChange : la liste a changé (lancement, adresse trouvée, fin) ; elle est renvoyée résumée (sans le journal).
export function createRunner({ onChange = () => {} } = {}) {
  const items = new Map();
  const summary = (it) => ({ id: it.id, placeKey: it.placeKey, label: it.label, command: it.command, pid: it.pid, startedAt: it.startedAt, endedAt: it.endedAt, status: it.status, exitCode: it.exitCode, url: it.url, preview: it.preview, lines: it.total, stopped: !!it.stopping });
  const changed = () => onChange([...items.values()].map(summary));

  function start({ placeKey, cwd, command, label, preview = false }) {
    const id = randomUUID();
    const child = spawn(command, {
      cwd, shell: true, windowsHide: true, detached: process.platform !== 'win32',
      // BROWSER=none : les serveurs de développement n'ouvrent pas d'onglet tout seuls (l'aperçu est dans le Bureau).
      env: { ...process.env, BROWSER: 'none', FORCE_COLOR: '0', NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const it = { id, placeKey, label: label || command, command, cwd, pid: child.pid, startedAt: Date.now(), endedAt: null, status: 'running', exitCode: null, url: null, preview, log: [], total: 0, partial: '', child };
    const push = (chunk, err) => {
      const text = it.partial + stripAnsi(chunk.toString('utf8')).replace(/\r(?!\n)/g, '\n');
      const lines = text.split(/\r?\n/);
      it.partial = lines.pop();
      for (const l of lines) {
        it.log.push(err ? `! ${l}` : l);
        it.total++;
        if (!it.url || !it.urlLocal) {
          const u = detectUrl(l);
          if (u && (!it.url || u.local)) { it.url = u.url; it.urlLocal = u.local; changed(); }
        }
      }
      if (it.log.length > LOG_LINES) it.log.splice(0, it.log.length - LOG_LINES);
    };
    child.stdout.on('data', (d) => push(d, false));
    child.stderr.on('data', (d) => push(d, true));
    const end = (code) => {
      if (it.status !== 'running') return;
      if (it.partial) { it.log.push(it.partial); it.partial = ''; it.total++; }
      Object.assign(it, { status: 'exited', exitCode: code, endedAt: Date.now(), child: null });
      const done = [...items.values()].filter((x) => x.status !== 'running');
      for (const x of done.slice(0, Math.max(0, done.length - KEEP_EXITED))) items.delete(x.id);
      changed();
    };
    child.on('exit', (code) => end(code));
    child.on('error', (e) => { it.log.push(`! ${e.message}`); end(-1); });
    items.set(id, it);
    changed();
    return summary(it);
  }

  async function stop(id) {
    const it = items.get(id);
    if (!it) throw new Error('Ce processus n’est plus connu.');
    if (it.status !== 'running') return summary(it);
    it.stopping = true;
    await killTree(it.pid);
    return summary(it);
  }

  return {
    start, stop,
    list: () => [...items.values()].map(summary),
    get: (id) => items.get(id) || null,
    // Dernières lignes de sortie ; since : nombre de lignes déjà reçues (pour n'envoyer que la suite).
    logs(id, since = 0) {
      const it = items.get(id);
      if (!it) throw new Error('Ce processus n’est plus connu.');
      const first = it.total - it.log.length;
      const from = Math.max(first, since);
      return { total: it.total, from, lines: it.log.slice(from - first), status: it.status, exitCode: it.exitCode, url: it.url };
    },
    forget(id) { const it = items.get(id); if (it && it.status !== 'running') { items.delete(id); changed(); } },
    stopAll: () => Promise.all([...items.values()].filter((x) => x.status === 'running').map((x) => killTree(x.pid))),
    runningPids: () => new Set([...items.values()].filter((x) => x.status === 'running').map((x) => x.pid)),
  };
}
