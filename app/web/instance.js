// Le Bureau en mode navigateur ne tourne qu'une fois par dossier de données : le serveur en cours écrit où le
// joindre dans serveur.json (pid, port), que le lanceur relit pour rouvrir le navigateur au lieu d'en démarrer un
// second. Un fichier laissé par un serveur mort (arrêt brutal, redémarrage du PC) est ignoré : le pid ne vit plus,
// ou ce n'est plus un Bureau qui répond sur ce port.
//
// La clé de l'API (le jeton secret) est à part, dans acces.json : la même d'un lancement à l'autre, pour que le
// navigateur qui l'a retenue ouvre le Bureau sans elle dans l'adresse. Elle est chiffrée par le coffre du Bureau
// (coffre.js) quand il est là : un simple fichier lu ne la donne pas.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';

export const INFO_FILE = 'serveur.json';
export const ACCESS_FILE = 'acces.json';
const file = (dataDir) => path.join(dataDir, INFO_FILE);

export async function readInfo(dataDir) {
  try {
    const info = JSON.parse(await fs.readFile(file(dataDir), 'utf8'));
    return Number.isInteger(info?.pid) && Number.isInteger(info?.port) ? info : null;
  } catch { return null; }
}

export async function writeInfo(dataDir, info) {
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(file(dataDir), JSON.stringify(info, null, 2), { mode: 0o600 });
}

// Efface le fichier s'il est bien celui de ce serveur (synchrone : appelé juste avant de quitter).
export function clearInfo(dataDir, pid) {
  try {
    const info = JSON.parse(fsSync.readFileSync(file(dataDir), 'utf8'));
    if (info?.pid === pid) fsSync.rmSync(file(dataDir), { force: true });
  } catch { /* rien à effacer */ }
}

export function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// Le serveur de ce fichier répond-il, et est-ce bien lui (même pid) ?
export async function ping(info, { timeout = 2000, fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl(`http://127.0.0.1:${info.port}/api/ping`, { signal: AbortSignal.timeout(timeout) });
    const body = await res.json();
    return res.ok && body?.bureau === true && body?.pid === info.pid;
  } catch { return false; }
}

// Le serveur qui tourne pour ce dossier de données, ou null.
export async function running(dataDir, opts = {}) {
  const info = await readInfo(dataDir);
  if (!info || !isAlive(info.pid)) return null;
  return (await ping(info, opts)) ? info : null;
}

// La clé gardée pour ce dossier de données, ou null (absente, ou chiffrée par un coffre qui ne la relit plus).
// vault : le coffre de coffre.js ({ available, encrypt, decrypt }).
export async function readAccess(dataDir, vault) {
  try {
    const saved = JSON.parse(await fs.readFile(path.join(dataDir, ACCESS_FILE), 'utf8'));
    if (typeof saved?.plain === 'string') return saved.plain;
    if (typeof saved?.sealed === 'string' && vault?.available) return vault.decrypt(saved.sealed);
  } catch { /* absente ou illisible */ }
  return null;
}

// La clé de ce dossier de données : celle qui est gardée, ou une nouvelle, gardée chiffrée si le coffre est là.
export async function accessKey(dataDir, vault) {
  const known = await readAccess(dataDir, vault);
  if (known) return known;
  const key = crypto.randomBytes(16).toString('hex');
  await fs.mkdir(dataDir, { recursive: true });
  const body = vault?.available ? { v: 1, sealed: vault.encrypt(key) } : { v: 1, plain: key };
  await fs.writeFile(path.join(dataDir, ACCESS_FILE), JSON.stringify(body), { mode: 0o600 });
  return key;
}

// L'adresse de la page, avec la clé (npm run web, dans ton terminal) ou un ticket à usage unique (le lanceur).
export function pageAddress(port, { token = '', ticket = '' } = {}) {
  const q = token ? `?token=${encodeURIComponent(token)}` : ticket ? `?ticket=${encodeURIComponent(ticket)}` : '';
  return `http://localhost:${port}/${q}`;
}
