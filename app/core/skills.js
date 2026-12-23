// Les skills du Bureau : une bibliothèque de skills Claude Code importés par le chef, pour ses membres (des skills
// qu'ils utilisent d'eux-mêmes quand leur description s'y prête) et comme méthode de relecture (le texte du skill
// remplace « ce que tu cherches » dans les consignes de l'inspecteur). Ce module, sans session ni accès au bureau,
// lit un skill (un dossier, un .zip, un SKILL.md seul), en fait l'aperçu, le nettoie et l'écrit.
//
// Un skill importé est copié : il ne change plus si sa source change (« Réimporter » le met à jour). Il est nettoyé :
// ce qu'il voudrait autoriser d'office (allowed-tools) ou les hooks qu'il déclare ne sont pas repris, pour que les
// membres restent soumis aux règles du Bureau et à tes réponses. Son nom devient un identifiant valide (minuscules,
// chiffres, tirets), celui sous lequel Claude Code le présente.
//
// Les skills des membres d'un monde forment un plugin local (.claude-plugin/plugin.json + skills/<id>/) que le
// Bureau donne à leurs sessions : ils y apparaissent sous le nom workspace-skills:<id>.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

export const PLUGIN_NAME = 'workspace-skills';
export const LIMITS = { files: 300, bytes: 8 * 1024 * 1024, text: 200 * 1024 };
const REMOVED_KEYS = ['allowed-tools', 'hooks'];
const SCRIPT = /\.(sh|bash|zsh|ps1|psm1|bat|cmd|py|js|mjs|cjs|ts|rb|pl|php|exe|dll|so|dylib)$/i;
const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv']);

// ---------- Le texte d'un skill ----------

const FRONT = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

// Le haut du SKILL.md (frontmatter YAML), découpé en clés de premier niveau : chacune avec ses lignes (la sienne et
// celles qui la prolongent : listes, blocs indentés). Assez pour lire name et description et retirer une clé, sans
// prétendre lire tout YAML.
function frontBlocks(front) {
  const lines = front.split(/\r?\n/);
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^([A-Za-z][\w-]*)[ \t]*:(.*)$/.exec(lines[i]);
    if (!m) { if (blocks.length) blocks.at(-1).lines.push(lines[i]); else blocks.push({ key: null, value: '', lines: [lines[i]] }); continue; }
    blocks.push({ key: m[1], value: m[2].trim(), lines: [lines[i]] });
  }
  return blocks;
}

function scalar(b) {
  const rest = b.lines.slice(1).filter((l) => l.trim());
  if (/^[>|][+-]?$/.test(b.value)) return rest.map((l) => l.trim()).join(b.value.startsWith('>') ? ' ' : '\n').trim();
  if (!b.value && rest.length) return rest.map((l) => l.trim()).join(' ').trim();
  const q = /^(["'])([\s\S]*)\1$/.exec(b.value);
  return q ? q[2] : b.value;
}

// { fields: { name, description, … }, keys: [...], body }
export function parseSkill(text) {
  const src = String(text ?? '');
  const m = FRONT.exec(src);
  const blocks = m ? frontBlocks(m[1]) : [];
  const fields = {};
  for (const b of blocks) if (b.key) fields[b.key] = scalar(b);
  return { fields, keys: blocks.filter((b) => b.key).map((b) => b.key), body: (m ? src.slice(m[0].length) : src).trim(), hasFront: !!m };
}

// Un identifiant de skill valide pour Claude Code : minuscules, chiffres et tirets, 64 caractères au plus.
export function skillId(name) {
  const id = String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/, '');
  return id || 'skill';
}

// Le SKILL.md tel que le Bureau le garde : sans allowed-tools ni hooks, avec son identifiant pour nom. Rend aussi
// ce qui a été retiré.
export function cleanSkill(text, id) {
  const src = String(text ?? '');
  const m = FRONT.exec(src);
  const body = m ? src.slice(m[0].length) : src;
  const blocks = m ? frontBlocks(m[1]) : [];
  const removed = blocks.filter((b) => REMOVED_KEYS.includes(b.key)).map((b) => b.key);
  const kept = blocks.filter((b) => !REMOVED_KEYS.includes(b.key) && b.key !== 'name');
  const front = [`name: ${id}`, ...kept.flatMap((b) => b.lines)].join('\n').replace(/\n+$/, '');
  return { text: `---\n${front}\n---\n\n${body.replace(/^\s*\n/, '')}`, removed };
}

// Ce qui mérite l'attention du chef avant d'importer. files : [{ rel, size }].
export function warningsFor(text, files = []) {
  const { fields, keys, body } = parseSkill(text);
  const w = [];
  if (!String(fields.description || '').trim()) w.push('Il n’a pas de description : Claude ne saura pas quand s’en servir de lui-même.');
  if (keys.includes('allowed-tools')) w.push('Il voulait autoriser des commandes sans te demander (allowed-tools) : ces autorisations ne sont pas reprises.');
  if (keys.includes('hooks')) w.push('Il déclarait des hooks : ils ne sont pas repris.');
  if (/(^|\s)!`[^`\n]+`|^```!/m.test(body)) w.push('Il lance des commandes à son ouverture (!`…`) : elles ne marchent que si tes réglages de Claude Code les autorisent ; en méthode de relecture, elles restent du texte.');
  if (String(fields['disable-model-invocation']).trim() === 'true') w.push('Il ne se déclenche que sur demande (/nom) : un membre ne l’utilisera pas de lui-même, sauf si sa mission le cite.');
  const scripts = files.filter((f) => SCRIPT.test(f.rel)).map((f) => f.rel);
  if (scripts.length) w.push(`Il contient ${scripts.length > 1 ? `${scripts.length} scripts` : 'un script'} (${scripts.slice(0, 4).join(', ')}${scripts.length > 4 ? '…' : ''}) : un membre peut les lancer, comme toute commande, selon son autonomie.`);
  if (body.length > 40000) w.push('Son texte est long : il occupera une bonne part du contexte quand il sera utilisé.');
  return w;
}

// ---------- Lire un skill : un dossier, un .zip, un SKILL.md seul ----------

const isSkillFile = (rel) => /^skill\.md$/i.test(path.posix.basename(rel));

// Les fichiers d'un skill ([{ rel, data }]) depuis une liste à plat : le SKILL.md à la racine, ou dans un seul dossier
// de premier niveau (un .zip qui contient « mon-skill/SKILL.md »). Rend { root, files, text } ou lève une erreur claire.
export function skillFrom(entries, label = 'ce dossier') {
  const atRoot = entries.find((e) => isSkillFile(e.rel) && !e.rel.includes('/'));
  let root = '';
  if (!atRoot) {
    const tops = [...new Set(entries.map((e) => e.rel.split('/')[0]))];
    const nested = entries.filter((e) => isSkillFile(e.rel) && e.rel.split('/').length === 2);
    if (tops.length === 1 && nested.length === 1) root = tops[0];
    else if (nested.length > 1) throw new Error(`${label} contient plusieurs skills (${nested.map((e) => e.rel.split('/')[0]).slice(0, 5).join(', ')}) : importe-les un par un.`);
    else throw new Error(`Aucun SKILL.md dans ${label} : un skill est un dossier qui contient un fichier SKILL.md.`);
  }
  const files = entries.filter((e) => !root || e.rel.startsWith(`${root}/`)).map((e) => ({ rel: root ? e.rel.slice(root.length + 1) : e.rel, data: e.data }));
  const main = files.find((f) => isSkillFile(f.rel) && !f.rel.includes('/'));
  if (main.data.length > LIMITS.text) throw new Error('Son SKILL.md est trop long (plus de 200 Ko).');
  // Le SKILL.md garde toujours ce nom exact, que Claude Code attend.
  main.rel = 'SKILL.md';
  return { root, files, text: main.data.toString('utf8') };
}

// Un dossier, lu en entier (sans .git, node_modules ni liens), dans les limites.
export async function readFolder(dir) {
  const out = [];
  let bytes = 0;
  async function walk(abs, rel) {
    for (const ent of await fs.readdir(abs, { withFileTypes: true })) {
      if (ent.isSymbolicLink()) continue;
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) { if (!SKIP_DIRS.has(ent.name)) await walk(path.join(abs, ent.name), r); continue; }
      if (!ent.isFile()) continue;
      if (out.length >= LIMITS.files) throw new Error(`Ce dossier contient trop de fichiers pour un skill (plus de ${LIMITS.files}).`);
      const data = await fs.readFile(path.join(abs, ent.name));
      bytes += data.length;
      if (bytes > LIMITS.bytes) throw new Error('Ce dossier est trop lourd pour un skill (plus de 8 Mo).');
      out.push({ rel: r, data });
    }
  }
  await walk(dir, '');
  return out;
}

// Un chemin de fichier d'archive sûr (relatif, sans « .. »), ou null.
export function safeRel(name) {
  const n = String(name).replace(/\\/g, '/');
  if (!n || n.startsWith('/') || /^[A-Za-z]:/.test(n) || n.split('/').some((p) => p === '..')) return null;
  return n.split('/').filter((p) => p && p !== '.').join('/') || null;
}

// Les fichiers d'un .zip ([{ rel, data }]) : stockés ou compressés (deflate), sans chiffrement ni zip64.
export function unzip(buf) {
  const u32 = (o) => buf.readUInt32LE(o), u16 = (o) => buf.readUInt16LE(o);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (u32(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Ce fichier n’est pas un .zip lisible.');
  const count = u16(eocd + 10);
  let p = u32(eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new Error('Ce .zip est trop gros (zip64) pour un skill.');
  if (count > LIMITS.files) throw new Error(`Ce .zip contient trop de fichiers pour un skill (plus de ${LIMITS.files}).`);
  const out = [];
  let bytes = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || u32(p) !== 0x02014b50) throw new Error('Ce .zip est abîmé.');
    const flags = u16(p + 8), method = u16(p + 10), csize = u32(p + 20), size = u32(p + 24);
    const nlen = u16(p + 28), xlen = u16(p + 30), clen = u16(p + 32), local = u32(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString(flags & 0x800 ? 'utf8' : 'latin1');
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    if (flags & 1) throw new Error('Ce .zip est chiffré : il ne peut pas être importé.');
    const rel = safeRel(name);
    if (!rel) throw new Error(`Ce .zip contient un chemin dangereux (${name}).`);
    if (rel.split('/').some((x) => SKIP_DIRS.has(x)) || /(^|\/)__MACOSX\//.test(rel)) continue;
    bytes += size;
    if (bytes > LIMITS.bytes) throw new Error('Ce .zip est trop lourd pour un skill (plus de 8 Mo une fois décompressé).');
    if (u32(local) !== 0x04034b50) throw new Error('Ce .zip est abîmé.');
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    const raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, size) });
    else throw new Error(`Ce .zip utilise une compression inconnue (${method}).`);
    if (data.length !== size) throw new Error('Ce .zip est abîmé.');
    out.push({ rel, data });
  }
  return out;
}

// ---------- Les skills déjà installés sur ce poste ----------

async function skillsIn(dir, origin) {
  const out = [];
  for (const ent of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (!ent.isDirectory()) continue;
    const file = path.join(dir, ent.name, 'SKILL.md');
    const text = await fs.readFile(file, 'utf8').catch(() => null);
    if (text === null) continue;
    const { fields } = parseSkill(text);
    out.push({ path: path.join(dir, ent.name), name: fields.name || ent.name, description: String(fields.description || '').slice(0, 400), origin });
  }
  return out;
}

// Tes skills personnels (~/.claude/skills) et ceux des dépôts ([{ name, path }]) dans leur .claude/skills.
export async function installedSkills({ home = os.homedir(), projects = [] } = {}) {
  const lists = await Promise.all([
    skillsIn(path.join(home, '.claude', 'skills'), 'Tes skills (~/.claude/skills)'),
    ...projects.map((p) => skillsIn(path.join(p.path, '.claude', 'skills'), `Dépôt ${p.name}`)),
  ]);
  return lists.flat();
}

// ---------- Écrire ----------

// Écrit un skill (ses fichiers, son SKILL.md nettoyé) dans dir, à la place de ce qui y était.
export async function writeSkill(dir, files, text) {
  await fs.rm(dir, { recursive: true, force: true });
  for (const f of files) {
    const rel = safeRel(f.rel);
    if (!rel) continue;
    const abs = path.join(dir, ...rel.split('/'));
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, rel === 'SKILL.md' ? text : f.data);
  }
}

// Le plugin des membres d'un monde : les skills cochés pour eux, recopiés depuis la bibliothèque. Rend le chemin du
// plugin, ou null s'il n'y en a aucun (les sessions n'ont alors rien de plus).
export async function writeMembersPlugin(pluginDir, libraryDir, ids) {
  await fs.rm(pluginDir, { recursive: true, force: true });
  if (!ids.length) return null;
  await fs.mkdir(path.join(pluginDir, '.claude-plugin'), { recursive: true });
  await fs.writeFile(path.join(pluginDir, '.claude-plugin', 'plugin.json'), JSON.stringify({
    name: PLUGIN_NAME, version: '1.0.0', description: 'Les skills importés dans le Bureau pour ses membres.',
  }, null, 2));
  for (const id of ids) await fs.cp(path.join(libraryDir, id), path.join(pluginDir, 'skills', id), { recursive: true });
  return pluginDir;
}
