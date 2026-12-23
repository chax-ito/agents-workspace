// Mode navigateur : le même cœur que l'application Electron, servi sur 127.0.0.1 avec un jeton secret, et ouvert
// dans le navigateur. C'est le Bureau du plugin Claude Code (lancer.js le démarre en arrière-plan) et celui du
// développement (npm run web). Ne jamais l'exposer sur le réseau.
//
// Un seul serveur par dossier de données : où le joindre est dans serveur.json (instance.js). Sa clé (le jeton de
// l'API) reste la même d'un lancement à l'autre, chiffrée dans acces.json ; le lanceur ouvre la page avec un ticket à
// usage unique, que la page échange contre la clé et retient. Les secrets (le jeton Jira) sont chiffrés par
// coffre.js ; « Brancher un dépôt » ouvre le sélecteur de dossier du système.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Office, PUBLIC_METHODS } from '../core/office.js';
import { openVault } from '../core/coffre.js';
import { chooseFolder } from '../core/selecteur.js';
import { accessKey, clearInfo, pageAddress, running, writeInfo } from './instance.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..', 'renderer');
const PORT = Number(process.env.BUREAU_PORT || process.env.PORT || 4330);
const FIXED_TOKEN = process.env.BUREAU_TOKEN || '';
// Les sessions héritent de l'environnement : le jeton n'y reste pas, sinon un membre pourrait appeler l'API.
delete process.env.BUREAU_TOKEN;
// Lancé en arrière-plan par lancer.js : son journal est un fichier, la clé n'y est jamais écrite.
const BACKGROUND = process.env.BUREAU_ARRIERE_PLAN === '1';
delete process.env.BUREAU_ARRIERE_PLAN;
const TICKET_LIFE = 10 * 60 * 1000;
const MAX_BODY = 80 * 1024 * 1024;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };

// --simulated force des membres simulés même si claude est connecté (tests sans consommer l'abonnement).
const forceMode = process.env.BUREAU_MODE || (process.argv.includes('--simulated') ? 'simulated' : null);
// BUREAU_DATA : le dossier des données (le plugin y met le sien) ; sinon .bureau-data, à la racine du dépôt.
const dataDir = process.env.BUREAU_DATA ? path.resolve(process.env.BUREAU_DATA) : path.resolve(here, '..', '..', '.bureau-data');

const already = await running(dataDir);
if (already) {
  console.log(`Le Bureau tourne déjà pour ces données (pid ${already.pid}) : ${pageAddress(already.port)}`);
  process.exit(0);
}

const secrets = await openVault({ dataDir });
if (!secrets.available) console.log(`Coffre indisponible : ${secrets.reason} Le jeton Jira et la clé du Bureau seraient gardés en clair.`);
const TOKEN = FIXED_TOKEN || await accessKey(dataDir, secrets);
// Les tickets à usage unique (ticket → fin de validité), que la page échange contre la clé.
const tickets = new Map();
const office = new Office({ dataDir, forceMode, secrets });
await office.init();
const clients = new Set();
for (const ev of ['agent', 'agent-removed', 'task', 'task-removed', 'project', 'project-removed', 'state', 'cost', 'toast', 'limits', 'log', 'processes', 'archives', 'support']) {
  office.on(ev, (payload) => { const msg = `data: ${JSON.stringify({ event: ev, payload })}\n\n`; for (const c of clients) c.write(msg); });
}

const okHost = (req) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => { if (!res.headersSent) send(res, 500, { error: e.message }); else res.end(); });
});
// Le port habituel, sinon le premier libre juste après (un autre Bureau, un autre programme) : d'un lancement à
// l'autre, le Bureau retombe ainsi sur la même adresse, celle où le navigateur a retenu sa clé. En dernier recours,
// un port libre quelconque.
const listenOn = (p) => new Promise((resolve, reject) => {
  const onError = (e) => reject(e);
  server.once('error', onError);
  server.listen(p, '127.0.0.1', () => { server.off('error', onError); resolve(server.address().port); });
});
let port = null;
for (const p of [...Array.from({ length: 20 }, (_, i) => PORT + i), 0]) {
  try { port = await listenOn(p); break; } catch (e) { if (e.code !== 'EADDRINUSE') throw e; }
}
if (port !== PORT) console.log(`Le port ${PORT} est pris : le Bureau prend le ${port}.`);
const info = { pid: process.pid, port, mode: office.mode, trial: !!forceMode, startedAt: new Date().toISOString() };
await writeInfo(dataDir, info);
console.log(`Agents' Workspace (mode navigateur, ${office.mode === 'real' ? 'vraies sessions' : 'sessions simulées'}), données : ${dataDir}`);
console.log(`Ouvre ${pageAddress(port, BACKGROUND ? {} : { token: TOKEN })}`);

// Les méthodes propres au mode navigateur, en plus de celles du cœur : le sélecteur de dossier du système et l'arrêt.
async function webMethod(method, args) {
  if (method === 'pickProject') {
    const world = args[0] === 'souterrain' ? 'souterrain' : 'surface';
    const r = await chooseFolder({ title: 'Choisir le dossier d’un dépôt git', start: world === 'souterrain' ? office.hiddenRoot : '' });
    // Pas de sélecteur sur ce système : l'interface demande le chemin à la main.
    if (r.unavailable) return { manual: true, reason: r.reason };
    return r.path ? office.addProject(r.path, world) : null;
  }
  // Un dossier quelconque (le dossier d'un skill à importer…) : { path }, null (annulé), ou { manual } sans sélecteur.
  if (method === 'pickFolder') {
    const r = await chooseFolder({ title: String(args[0] || 'Choisir un dossier').slice(0, 200) });
    if (r.unavailable) return { manual: true, reason: r.reason };
    return r.path ? { path: r.path } : null;
  }
  // Un ticket pour ouvrir la page sans la clé dans l'adresse (le lanceur en demande un pour l'onglet qu'il ouvre).
  if (method === 'mintTicket') {
    const now = Date.now();
    for (const [t, end] of tickets) if (end < now) tickets.delete(t);
    const ticket = crypto.randomBytes(12).toString('hex');
    tickets.set(ticket, now + TICKET_LIFE);
    return { ticket, minutes: TICKET_LIFE / 60000 };
  }
  if (method === 'stopServer') {
    // Une livraison en cours (commit, push, pull request) serait coupée : on demande confirmation d'abord.
    if (office.delivering.size && !args[0]?.force) return { delivering: true };
    setTimeout(stop, 100);
    return { stopping: true };
  }
  return undefined;
}

async function handle(req, res) {
  if (!okHost(req)) return send(res, 403, { error: 'Hôte refusé.' });
  const url = new URL(req.url, `http://${req.headers.host}`);
  // Sans jeton : dit seulement qu'un Bureau répond ici, et lequel (pour le lanceur).
  if (url.pathname === '/api/ping') return send(res, 200, { bureau: true, pid: process.pid });
  // Un ticket à usage unique contre la clé (la page l'échange, puis la retient).
  if (url.pathname === '/api/ticket') {
    const origin = req.headers.origin;
    if (req.method !== 'POST' || (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) return send(res, 403, { error: 'Refusé.' });
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 1000) return send(res, 413, { error: 'Trop long.' }); }
    let ticket = '';
    try { ticket = String(JSON.parse(body).ticket || ''); } catch { /* corps invalide */ }
    const end = tickets.get(ticket);
    tickets.delete(ticket);
    if (!end || end < Date.now()) return send(res, 401, { error: 'Ticket inconnu, déjà utilisé ou périmé.' });
    return send(res, 200, { token: TOKEN });
  }
  if (url.pathname === '/api/events') {
    if (url.searchParams.get('token') !== TOKEN) return send(res, 401, { error: 'Jeton manquant.' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(': connecté\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (url.pathname === '/api/call') {
    if (req.method !== 'POST' || req.headers['x-bureau-token'] !== TOKEN) return send(res, 401, { error: 'Jeton manquant.' });
    const origin = req.headers.origin;
    if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return send(res, 403, { error: 'Origine refusée.' });
    // Les pièces jointes voyagent en base64 dans la requête : 40 Mo de fichiers par message au plus, plus les images réduites.
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) return send(res, 413, { error: 'Requête trop grande : allège les pièces jointes.' });
      chunks.push(chunk);
    }
    try {
      const { method, args = [] } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const own = await webMethod(method, args);
      if (own !== undefined) return send(res, 200, { result: own ?? null });
      if (!PUBLIC_METHODS.has(method)) return send(res, 400, { error: `Méthode inconnue : ${method}` });
      return send(res, 200, { result: (await office[method](...args)) ?? null });
    } catch (e) { return send(res, 400, { error: e.message }); }
  }
  let decoded;
  try { decoded = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Adresse invalide', 'text/plain'); }
  let file = path.normalize(path.join(ROOT, decoded));
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return send(res, 403, 'Interdit', 'text/plain');
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.readFile(file, (err, data) => (err ? send(res, 404, 'Introuvable', 'text/plain') : send(res, 200, data, TYPES[path.extname(file)] || 'application/octet-stream')));
}

// Ctrl+C, fermeture de la console ou « Arrêter le Bureau » : un seul arrêt propre (8 s au plus), puis sortie.
// Tout ce que le Bureau a lancé (sessions, serveurs des projets) s'arrête avec lui.
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  clearInfo(dataDir, process.pid);
  setTimeout(() => process.exit(1), 8000).unref();
  for (const c of clients) c.end();
  server.close();
  try { await office.shutdown(); } catch (e) { console.error('Arrêt du bureau :', e); }
  process.exit(0);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, stop);
process.on('exit', () => clearInfo(dataDir, process.pid));
