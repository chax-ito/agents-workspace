// Le lanceur d'Agents' Workspace en mode navigateur : les commandes /workspace:open et /workspace:close du plugin
// Claude Code (ou npm run workspace:open / workspace:close). Il vérifie ce qu'il faut (Node, git), installe les
// dépendances au premier lancement s'il le faut, démarre le serveur en arrière-plan s'il ne tourne pas déjà pour ces
// données, puis ouvre le Bureau dans le navigateur. Le serveur continue après la fin de la commande, et même après la
// fermeture de Claude Code : il s'arrête par --close ou par « Arrêter le Bureau » dans son menu.
//
//   node app/web/lancer.js [--data <dossier>] [--simule] [--sans-navigateur]
//   node app/web/lancer.js --close [--forcer] [--data <dossier>]        (--arreter : l'ancien nom de --close)
//
// Ce qu'il écrit est lu par Claude (la commande du plugin le reprend) : des phrases courtes, jamais la clé secrète
// du Bureau. L'onglet qu'il ouvre, et le lien qu'il donne au cas où l'onglet ne s'ouvrirait pas, portent chacun un
// ticket à usage unique (10 minutes) que la page échange contre la clé ; le navigateur la retient ensuite, et
// http://localhost:<port> suffit. Il se termine toujours sans erreur, pour que Claude puisse expliquer un problème.
//
// L'installation légère : lancé depuis Claude Code, le Bureau se sert du claude de Claude Code lui-même
// (CLAUDE_CODE_EXECPATH), sans le binaire de Claude Code que le SDK embarque (plus de 300 Mo par système). Si
// Claude Code n'a pas pu installer les dépendances du plugin (il s'y donne 60 s), le lanceur les installe sans ce
// binaire (npm ci --omit=optional), sans limite de temps.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isAlive, pageAddress, readAccess, readInfo, running } from './instance.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..', '..');
const SERVER = path.join(here, 'server.js');
const READY_TIMEOUT = 120000; // la première vérification de claude peut être lente (antivirus, mise à jour)
const INSTALL_TIMEOUT = 10 * 60 * 1000;
const NAME = 'Agents’ Workspace';

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const option = (name) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : ''; };
// --sans-navigateur, ou BUREAU_SANS_NAVIGATEUR=1 (essais) : démarrer sans ouvrir le navigateur.
const noBrowser = argv.includes('--sans-navigateur') || process.env.BUREAU_SANS_NAVIGATEUR === '1';
const closing = flag('--close') || flag('--arreter');
const say = (...lines) => console.log(lines.filter(Boolean).join('\n'));
const finish = (...lines) => { say(...lines); process.exit(0); };

// Le dossier des données : celui que donne le plugin (son dossier persistant), sinon celui du mode navigateur.
const dataDir = path.resolve(option('--data') || process.env.BUREAU_DATA || path.join(ROOT, '.bureau-data'));
const publicAddress = (info) => `http://localhost:${info.port}`;
const sdkInstalled = () => fs.existsSync(path.join(ROOT, 'node_modules', '@anthropic-ai', 'claude-agent-sdk', 'package.json'));

// La clé du serveur en cours : dans acces.json (chiffrée par le coffre), ou, pour un serveur d'une version
// précédente, dans son serveur.json. Le coffre n'est chargé qu'ici : il vient avec les dépendances installées.
async function keyOf(info) {
  const { openVault } = await import('../core/coffre.js');
  return (await readAccess(dataDir, await openVault({ dataDir }))) || (typeof info.token === 'string' ? info.token : null);
}

async function api(info, token, method, args = []) {
  return fetch(`http://127.0.0.1:${info.port}/api/call`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Bureau-Token': token },
    body: JSON.stringify({ method, args }),
  }).then((r) => r.json()).catch((e) => ({ error: e.message }));
}

// Ouvre le navigateur sur le Bureau et rend le lien à donner au chef : chacun avec son ticket à usage unique.
// Un serveur d'une version précédente ne connaît pas les tickets : la clé va alors dans l'adresse de l'onglet.
async function openPage(info) {
  const token = await keyOf(info);
  if (!token) return { opened: false, link: null };
  const ticket = async () => (await api(info, token, 'mintTicket')).result?.ticket || null;
  const first = await ticket();
  const opened = !noBrowser && openBrowser(first ? pageAddress(info.port, { ticket: first }) : pageAddress(info.port, { token }));
  const second = first ? await ticket() : null;
  return { opened, link: second ? pageAddress(info.port, { ticket: second }) : null };
}
const linkLine = (link) => link && `Si l’onglet ne s’est pas ouvert : ${link} (lien à usage unique, valable 10 minutes). Ensuite, ${link.replace(/\/\?ticket=.*$/, '')} suffit dans ce navigateur.`;

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref(); return true; } catch { return false; }
}

// Le claude de Claude Code, quand le lanceur est appelé par une de ses commandes (et que c'est bien son exécutable,
// pas node qui ferait tourner une ancienne installation npm). Sinon null : le Bureau cherche lui-même.
export function claudeOfClaudeCode(env = process.env) {
  const p = env.CLAUDE_CODE_EXECPATH || '';
  return p && /^claude(\.exe)?$/i.test(path.basename(p)) && fs.existsSync(p) ? p : null;
}

// npm, tel que Node l'installe à côté de lui (sans passer par un shell) ; sinon la commande npm.
function npmCommand() {
  const dir = path.dirname(process.execPath);
  const cli = [path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'), path.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')].find((p) => fs.existsSync(p));
  return cli ? { cmd: process.execPath, pre: [cli], shell: false } : { cmd: 'npm', pre: [], shell: process.platform === 'win32' };
}

// Les dépendances du Bureau, sans le binaire de Claude Code du SDK ni les outils de développement. Rend null si tout
// va bien, sinon le message d'erreur.
function installDependencies() {
  const { cmd, pre, shell } = npmCommand();
  const args = [...pre, fs.existsSync(path.join(ROOT, 'package-lock.json')) ? 'ci' : 'install', '--omit=dev', '--omit=optional', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'];
  try {
    execFileSync(cmd, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: INSTALL_TIMEOUT, shell });
    return sdkInstalled() ? null : 'l’installation s’est terminée sans le SDK.';
  } catch (e) {
    return String(e.stderr || e.message || e).trim().split('\n').slice(-4).join('\n') || 'npm a échoué.';
  }
}

function missingPrerequisites() {
  const problems = [];
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 22) problems.push(`Node.js ${process.versions.node} est trop ancien : il faut la version 22 ou plus (https://nodejs.org).`);
  try { execFileSync('git', ['--version'], { stdio: 'ignore', windowsHide: true, timeout: 15000 }); } catch {
    problems.push(process.platform === 'win32'
      ? 'git est introuvable : installe-le (« winget install --id Git.Git -e », ou https://git-scm.com), puis rouvre Claude Code.'
      : 'git est introuvable : installe-le (https://git-scm.com).');
  }
  return problems;
}

async function stopServer() {
  const info = await running(dataDir);
  if (!info) finish(`${NAME} n’était pas lancé.`);
  const token = await keyOf(info);
  if (!token) finish('La clé du Bureau est illisible (coffre indisponible) : arrête-le depuis son menu ⋯ › Arrêter le Bureau.');
  const res = await api(info, token, 'stopServer', [{ force: flag('--forcer') }]);
  if (res.error) finish(`${NAME} n’a pas pu être arrêté : ${res.error}`);
  if (res.result?.delivering) {
    finish('Une livraison est en cours (commit, push ou pull request) : le Bureau ne s’arrête pas, pour ne pas la couper.',
      'Réessaie quand elle sera finie, ou arrête-le quand même depuis son menu ⋯ › Arrêter le Bureau.');
  }
  for (let t = 0; t < 40 && isAlive(info.pid); t++) await new Promise((r) => setTimeout(r, 250));
  finish(isAlive(info.pid) ? `${NAME} s’arrête (ses sessions se ferment encore).` : `${NAME} est arrêté, avec tout ce qu’il avait lancé.`);
}

async function openServer() {
  const current = await running(dataDir);
  if (current) {
    const { opened, link } = await openPage(current);
    finish(`${NAME} tournait déjà${opened ? ' : je l’ai rouvert dans ton navigateur' : ''} (${publicAddress(current)}).`, linkLine(link));
  }
  const problems = missingPrerequisites();
  if (problems.length) finish(`${NAME} ne peut pas démarrer :`, ...problems.map((p) => `- ${p}`));

  // Premier lancement : les dépendances (quelques Mo, sans le binaire de Claude Code du SDK).
  let installed = '';
  if (!sdkInstalled()) {
    const started = Date.now();
    const failed = installDependencies();
    if (failed) finish(`${NAME} n’a pas pu installer ses dépendances :`, failed, `Essaie à la main, dans ${ROOT} : npm ci --omit=dev --omit=optional`);
    installed = `Première ouverture : dépendances installées (${Math.max(1, Math.round((Date.now() - started) / 1000))} s).`;
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const logFile = path.join(dataDir, 'serveur.log');
  const log = fs.openSync(logFile, 'w');
  const env = { ...process.env, BUREAU_DATA: dataDir, BUREAU_ARRIERE_PLAN: '1' };
  delete env.PORT; // une variable PORT générique de l'environnement ne doit pas choisir le port du Bureau
  // Lancé par Claude Code : ses membres utilisent son claude (même version, même compte).
  const own = claudeOfClaudeCode();
  if (own && !env.BUREAU_CLAUDE_PATH) env.BUREAU_CLAUDE_PATH = own;
  const child = spawn(process.execPath, [SERVER, ...(flag('--simule') ? ['--simulated'] : [])], {
    cwd: ROOT, env, detached: true, stdio: ['ignore', log, log], windowsHide: true,
  });
  fs.closeSync(log);
  let exited = null;
  child.on('exit', (code) => { exited = code ?? 'signal'; });
  child.unref();

  const start = Date.now();
  let info = null;
  while (Date.now() - start < READY_TIMEOUT && exited === null) {
    await new Promise((r) => setTimeout(r, 400));
    const candidate = await readInfo(dataDir);
    if (candidate?.pid === child.pid && (info = await running(dataDir))) break;
    info = null;
  }
  if (!info) {
    const tail = (() => { try { return fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-6).join('\n'); } catch { return ''; } })();
    if (exited === null) { try { process.kill(child.pid); } catch { /* déjà arrêté */ } }
    finish(exited === null ? `${NAME} n’a pas répondu à temps (2 min).` : `${NAME} s’est arrêté au démarrage.`,
      tail && `Dernières lignes de son journal (${logFile}) :\n${tail}`);
  }
  const { opened, link } = await openPage(info);
  finish(
    installed,
    `${NAME} est ${opened ? 'ouvert dans ton navigateur' : 'démarré'} : ${publicAddress(info)}.`,
    linkLine(link),
    info.mode === 'real' ? 'Ses membres sont de vraies sessions Claude Code, avec le compte auquel claude est connecté.'
      : info.trial ? 'Mode d’essai : ses membres sont simulés (ils lisent les fichiers, n’exécutent rien et ne consomment rien).'
        : 'claude n’est connecté à aucun compte : ses membres sont simulés. Connecte-toi (/login), puis « Vérifier la connexion » dans le Bureau.',
    `Ses données : ${dataDir}.`,
    'Il continue à tourner en arrière-plan ; pour l’arrêter : /workspace:close, ou ⋯ › Arrêter le Bureau dans sa barre du haut.',
  );
}

// Importé (tests) : rien ne se lance.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await (closing ? stopServer() : openServer());
