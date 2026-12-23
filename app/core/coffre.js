// Le coffre du mode navigateur : garde les secrets (le jeton Jira) chiffrés sans Electron. Une clé de 32 octets,
// tirée au hasard au premier lancement, chiffre les secrets (AES-256-GCM) ; elle n'est jamais écrite en clair :
// sous Windows, le coffre du système (DPAPI, lié au compte Windows) la protège dans coffre.json, dans le dossier des
// données. Copié sur un autre compte ou une autre machine, ce fichier ne se relit plus : le secret est à redonner.
//
// Même contrat que le coffre d'Electron (main.js) : { available, encrypt(texte) → texte, decrypt(texte) → texte },
// plus reason quand il est indisponible. Ailleurs que sous Windows, il est indisponible pour l'instant : le Bureau
// garde alors le jeton en clair, et le dit.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';

const FILE = 'coffre.json';
const PREFIX = 'c1:';
// Le script DPAPI lit la clé en base64 sur son entrée et rend le résultat en base64 : rien ne passe par la ligne
// de commande. L'entropie propre au Bureau évite qu'un autre programme du même compte relise la clé par mégarde.
const dpapiScript = (verb) => [
  '$ErrorActionPreference = "Stop"',
  'Add-Type -AssemblyName System.Security',
  '$data = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())',
  '$entropy = [Text.Encoding]::UTF8.GetBytes("bureau-des-claudes/coffre")',
  `$out = [Security.Cryptography.ProtectedData]::${verb}($data, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)`,
  '[Console]::Out.Write([Convert]::ToBase64String($out))',
].join('\n');

function powershell(script, input) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const child = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-NoLogo', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) return reject(new Error(String(stderr || err.message).trim().split('\n')[0] || 'PowerShell a échoué.'));
        resolve(String(stdout).trim());
      });
    child.stdin.end(input);
  });
}

// Protection par le compte Windows : base64 → base64.
export const dpapi = {
  protect: (b64) => powershell(dpapiScript('Protect'), b64),
  unprotect: (b64) => powershell(dpapiScript('Unprotect'), b64),
};

const unavailable = (reason) => ({
  available: false, reason,
  encrypt: () => { throw new Error(reason); },
  decrypt: () => { throw new Error(reason); },
});

function vaultWith(key) {
  return {
    available: true, reason: null,
    encrypt(text) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
      return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
    },
    decrypt(sealed) {
      const s = String(sealed || '');
      if (!s.startsWith(PREFIX)) throw new Error('Ce secret n’a pas été chiffré par ce coffre : indique-le à nouveau.');
      const raw = Buffer.from(s.slice(PREFIX.length), 'base64');
      if (raw.length < 28) throw new Error('Secret chiffré illisible : indique-le à nouveau.');
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
        decipher.setAuthTag(raw.subarray(12, 28));
        return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
      } catch {
        throw new Error('Le secret chiffré ne se relit plus (clé du coffre changée) : indique-le à nouveau.');
      }
    },
  };
}

// Ouvre le coffre du dossier des données, en créant sa clé au premier lancement. Ne rejette jamais : un coffre
// indisponible le dit dans reason. protector : { protect, unprotect } (base64 → base64), pour les tests.
export async function openVault({ dataDir, platform = process.platform, protector = null } = {}) {
  const p = protector || (platform === 'win32' ? dpapi : null);
  if (!p) return unavailable('Le coffre du système n’est pas encore pris en charge ici (seulement sous Windows en mode navigateur).');
  const file = path.join(dataDir, FILE);
  let saved = null;
  try { saved = JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) {
    if (e.code !== 'ENOENT') return unavailable(`Le fichier du coffre est illisible (${FILE}).`);
  }
  if (saved) {
    try {
      const key = Buffer.from(await p.unprotect(String(saved.key || '')), 'base64');
      if (key.length !== 32) throw new Error('clé de taille inattendue');
      return vaultWith(key);
    } catch (e) {
      // On ne remplace pas la clé : ce qu'elle protège redeviendrait lisible si le fichier revient sur son compte.
      return unavailable(`La clé du coffre ne se relit pas sur ce compte (${e.message}).`);
    }
  }
  const key = crypto.randomBytes(32);
  try {
    const sealed = await p.protect(key.toString('base64'));
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(file, JSON.stringify({ v: 1, scheme: protector ? 'test' : 'dpapi', key: sealed }), { mode: 0o600 });
  } catch (e) {
    return unavailable(`Le coffre du système a refusé de protéger la clé (${e.message}).`);
  }
  return vaultWith(key);
}
