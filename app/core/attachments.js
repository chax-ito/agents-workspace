// Pièces jointes du chef (fichiers, images, captures d'écran) dans une consigne, une mission ou un message à
// toute l'équipe. Elles sont copiées dans le dossier du bureau, hors des worktrees (rien ne part dans une
// livraison), un dossier par tâche : ses membres les lisent sans demander, sans pouvoir les modifier.
// Les images sont en plus montrées à Claude dans le message lui-même, réduites par l'interface.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 40 * 1024 * 1024;
// Image montrée dans le message : 5 Mo une fois encodée en base64, limite de l'API.
const MAX_INLINE_BYTES = Math.floor((5 * 1024 * 1024 * 3) / 4);
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

export const sizeLabel = (n) => (n < 1024 ? `${n} o` : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} Ko` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`);
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

// Type réel d'une image d'après ses premiers octets (le type annoncé par le navigateur ne compte pas).
export function imageType(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 6 && /^GIF8[79]a$/.test(buf.subarray(0, 6).toString('latin1'))) return 'image/gif';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

// Nom de fichier sûr sous Windows : jamais de dossier, de caractère interdit ni de nom réservé (CON, NUL…).
export function safeName(name) {
  let n = String(name || '').split(/[\\/]/).pop().normalize('NFC').replace(/[\x00-\x1f<>:"|?*]/g, '_').replace(/[. ]+$/, '').trim();
  if (n.length > 120) {
    const ext = path.extname(n).slice(0, 16);
    n = n.slice(0, 120 - ext.length) + ext;
  }
  if (!n || /^\.+$/.test(n)) n = 'piece-jointe';
  return RESERVED.test(n) ? `_${n}` : n;
}

function decode(data, label) {
  const s = typeof data === 'string' ? data : '';
  if (s.length % 4 || !BASE64.test(s)) throw new Error(`La pièce jointe « ${label} » est illisible : réessaie de la joindre.`);
  return Buffer.from(s, 'base64');
}

// Vérifie la liste envoyée par l'interface : [{ name, data (base64), inline?: { data (base64) } }].
// Lève une erreur en français ; renvoie les fichiers décodés.
export function readAttachments(list) {
  if (list == null) return [];
  if (!Array.isArray(list)) throw new Error('Pièces jointes illisibles.');
  if (list.length > MAX_FILES) throw new Error(`${MAX_FILES} pièces jointes au plus par message.`);
  let total = 0;
  return list.map((f) => {
    const name = safeName(f?.name);
    const buf = decode(f?.data, name);
    if (buf.length > MAX_FILE_BYTES) throw new Error(`« ${name} » est trop gros (${sizeLabel(buf.length)}) : ${sizeLabel(MAX_FILE_BYTES)} au plus par fichier.`);
    total += buf.length;
    if (total > MAX_TOTAL_BYTES) throw new Error(`Pièces jointes trop lourdes : ${sizeLabel(MAX_TOTAL_BYTES)} au plus par message.`);
    // La version montrée à Claude : une vraie image, pas trop lourde. Sinon, le fichier reste lisible par son chemin.
    let inline = null;
    if (f?.inline?.data) {
      try {
        const img = decode(f.inline.data, name);
        const mediaType = imageType(img);
        if (mediaType && img.length <= MAX_INLINE_BYTES) inline = { mediaType, data: f.inline.data };
      } catch { inline = null; }
    }
    return { name, buf, inline };
  });
}

// Copie les pièces jointes dans un nouveau dossier sous root (un par message). Renvoie
// { files: [{ name, path, size, image }], images: [blocs image pour le message] }, ou null s'il n'y a rien.
export async function saveAttachments(root, list) {
  const items = Array.isArray(list) && list.length && Buffer.isBuffer(list[0]?.buf) ? list : readAttachments(list);
  if (!items.length) return null;
  const d = new Date();
  const p2 = (x) => String(x).padStart(2, '0');
  const dir = path.join(root, `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}-${randomBytes(3).toString('hex')}`);
  await fs.mkdir(dir, { recursive: true });
  const used = new Set();
  const files = [];
  const images = [];
  for (const it of items) {
    // Deux captures collées s'appellent souvent toutes les deux « image.png ».
    const ext = path.extname(it.name);
    const stem = it.name.slice(0, it.name.length - ext.length) || it.name;
    let name = it.name;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${stem} (${i})${ext}`;
    used.add(name.toLowerCase());
    const file = path.join(dir, name);
    await fs.writeFile(file, it.buf, { flag: 'wx' });
    files.push({ name, path: file, size: it.buf.length, image: !!it.inline });
    if (it.inline) images.push({ type: 'image', source: { type: 'base64', media_type: it.inline.mediaType, data: it.inline.data } });
  }
  return { dir, files, images };
}

// Le message envoyé au membre : le texte, la liste des pièces jointes (avec leur chemin), puis les images.
// Sans image, le message reste un simple texte.
export function messageWith(text, att) {
  if (!att?.files?.length) return text;
  const n = att.files.length;
  const list = att.files.map((f) => `- ${f.name} (${sizeLabel(f.size)}${f.image ? ', visible dans ce message' : ''}) : ${f.path}`);
  const full = [
    text, '',
    `${n > 1 ? 'Pièces jointes' : 'Pièce jointe'} du chef, ${n > 1 ? 'rangées' : 'rangée'} hors de ton worktree. Tu peux ${n > 1 ? 'les' : 'la'} lire sans demander (Read), pas ${n > 1 ? 'les' : 'la'} modifier ; si le projet en a besoin (une image, un fichier de données), copie-${n > 1 ? 'les' : 'la'} dans ton worktree.`,
    ...list,
  ].join('\n');
  return att.images?.length ? [{ type: 'text', text: full }, ...att.images] : full;
}

// « + 2 pièces jointes », pour la ligne d'activité du membre.
export const attachLabel = (att) => (att?.files?.length ? ` + ${plural(att.files.length, 'pièce jointe', 'pièces jointes')}` : '');

// Texte d'un message (simple texte ou blocs) : utile à la simulation et aux lignes d'activité.
export const textOf = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.filter((b) => b?.type === 'text').map((b) => b.text).join('\n') : '');
