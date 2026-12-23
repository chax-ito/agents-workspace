import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { cleanSkill, installedSkills, parseSkill, readFolder, safeRel, skillFrom, skillId, unzip, warningsFor, writeMembersPlugin, writeSkill } from './skills.js';

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'bureau-skills-'));
const SKILL = `---
name: Revue React
description: >
  Relit le code React : hooks, rendus inutiles,
  accessibilité.
allowed-tools:
  - Bash(npm test *)
  - Read
hooks:
  PreToolUse:
    - matcher: Bash
model: "sonnet"
---

# Revue React

1. Regarde les hooks.
`;

// Un .zip minimal (stocké ou deflate), pour les tests.
function zip(entries, { deflate = true } = {}) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const data = Buffer.from(content), comp = deflate ? zlib.deflateRawSync(data) : data, n = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(0x800, 8); central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(n.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, n, comp);
    centrals.push(central, n);
    offset += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('le haut d’un SKILL.md se lit : nom, description repliée, guillemets', () => {
  const s = parseSkill(SKILL);
  assert.equal(s.fields.name, 'Revue React');
  assert.equal(s.fields.description, 'Relit le code React : hooks, rendus inutiles, accessibilité.');
  assert.equal(s.fields.model, 'sonnet');
  assert.deepEqual(s.keys, ['name', 'description', 'allowed-tools', 'hooks', 'model']);
  assert.match(s.body, /^# Revue React/);
  assert.equal(parseSkill('Juste un texte').hasFront, false);
  assert.equal(parseSkill('Juste un texte').body, 'Juste un texte');
});

test('un identifiant valide pour Claude Code', () => {
  assert.equal(skillId('Revue React'), 'revue-react');
  assert.equal(skillId('Sécurité / OWASP Top 10 !'), 'securite-owasp-top-10');
  assert.equal(skillId('***'), 'skill');
  assert.equal(skillId('a'.repeat(80)).length, 64);
});

test('le skill gardé perd ses autorisations et ses hooks, et prend son identifiant pour nom', () => {
  const { text, removed } = cleanSkill(SKILL, 'revue-react');
  assert.deepEqual(removed, ['allowed-tools', 'hooks']);
  assert.ok(!/allowed-tools|Bash\(npm|PreToolUse|matcher/.test(text));
  const s = parseSkill(text);
  assert.equal(s.fields.name, 'revue-react');
  assert.equal(s.fields.description, 'Relit le code React : hooks, rendus inutiles, accessibilité.');
  assert.equal(s.fields.model, 'sonnet');
  assert.match(s.body, /Regarde les hooks/);
  // Sans frontmatter : il en reçoit un, avec son nom.
  assert.equal(parseSkill(cleanSkill('Fais ceci.', 'simple').text).fields.name, 'simple');
});

test('les alertes avant l’import', () => {
  const w = warningsFor(SKILL, [{ rel: 'SKILL.md' }, { rel: 'scripts/verifier.sh' }, { rel: 'ref.md' }]);
  assert.ok(w.some((x) => /allowed-tools/.test(x)));
  assert.ok(w.some((x) => /hooks/.test(x)));
  assert.ok(w.some((x) => /un script \(scripts\/verifier\.sh\)/.test(x)));
  const bare = warningsFor('---\nname: x\ndisable-model-invocation: true\n---\nLance !`git status` puis lis.');
  assert.ok(bare.some((x) => /pas de description/.test(x)));
  assert.ok(bare.some((x) => /sur demande/.test(x)));
  assert.ok(bare.some((x) => /à son ouverture/.test(x)));
  assert.deepEqual(warningsFor('---\nname: x\ndescription: Fait x.\n---\nTexte.'), []);
});

test('le SKILL.md se trouve à la racine ou dans un seul dossier ; sinon une erreur claire', () => {
  const e = (rel, s = 'x') => ({ rel, data: Buffer.from(s) });
  const a = skillFrom([e('SKILL.md', 'A'), e('ref/b.md')]);
  assert.equal(a.text, 'A');
  const b = skillFrom([e('mon-skill/skill.md', 'B'), e('mon-skill/ref.md')]);
  assert.deepEqual(b.files.map((f) => f.rel).sort(), ['SKILL.md', 'ref.md']);
  assert.equal(b.root, 'mon-skill');
  assert.throws(() => skillFrom([e('a/SKILL.md'), e('b/SKILL.md')]), /plusieurs skills \(a, b\)/);
  assert.throws(() => skillFrom([e('lisez-moi.md')], 'ce .zip'), /Aucun SKILL\.md dans ce \.zip/);
});

test('un .zip se lit (stocké ou compressé), sans chemins dangereux ni dossiers parasites', () => {
  const files = unzip(zip([['revue/SKILL.md', SKILL], ['revue/ref/regles.md', 'Règles'], ['__MACOSX/revue/._SKILL.md', 'x']]));
  assert.deepEqual(files.map((f) => f.rel), ['revue/SKILL.md', 'revue/ref/regles.md']);
  assert.equal(files[1].data.toString(), 'Règles');
  assert.equal(unzip(zip([['SKILL.md', 'stocké']], { deflate: false }))[0].data.toString(), 'stocké');
  assert.throws(() => unzip(zip([['../evil.sh', 'x']])), /chemin dangereux/);
  assert.throws(() => unzip(Buffer.from('pas un zip')), /pas un \.zip lisible/);
  assert.equal(safeRel('C:\\x'), null);
  assert.equal(safeRel('a\\b/./c'), 'a/b/c');
});

test('sous Windows, un .zip fait par l’Explorateur (Compress-Archive) se lit', { skip: process.platform !== 'win32' }, async () => {
  const { execFileSync } = await import('node:child_process');
  const dir = await tmp();
  await fs.mkdir(path.join(dir, 'revue', 'ref'), { recursive: true });
  await fs.writeFile(path.join(dir, 'revue', 'SKILL.md'), SKILL);
  await fs.writeFile(path.join(dir, 'revue', 'ref', 'règles.md'), 'Règles accentuées');
  const out = path.join(dir, 'revue.zip');
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Compress-Archive -Path '${path.join(dir, 'revue')}' -DestinationPath '${out}'`], { windowsHide: true });
  const s = skillFrom(unzip(await fs.readFile(out)), 'ce .zip');
  assert.equal(parseSkill(s.text).fields.name, 'Revue React');
  assert.deepEqual(s.files.map((f) => f.rel).sort(), ['SKILL.md', 'ref/règles.md']);
});

test('un dossier se lit sans .git, node_modules ni liens ; les skills installés se trouvent', async () => {
  const home = await tmp(), repo = await tmp();
  const a = path.join(home, '.claude', 'skills', 'perso');
  await fs.mkdir(path.join(a, 'node_modules', 'x'), { recursive: true });
  await fs.writeFile(path.join(a, 'SKILL.md'), '---\nname: perso\ndescription: Le mien.\n---\nTexte');
  await fs.writeFile(path.join(a, 'node_modules', 'x', 'index.js'), '');
  await fs.mkdir(path.join(repo, '.claude', 'skills', 'du-depot'), { recursive: true });
  await fs.writeFile(path.join(repo, '.claude', 'skills', 'du-depot', 'SKILL.md'), 'Sans frontmatter');
  assert.deepEqual((await readFolder(a)).map((f) => f.rel), ['SKILL.md']);
  const found = await installedSkills({ home, projects: [{ name: 'shop', path: repo }] });
  assert.deepEqual(found.map((s) => [s.name, s.description, s.origin]), [['perso', 'Le mien.', 'Tes skills (~/.claude/skills)'], ['du-depot', '', 'Dépôt shop']]);
});

test('la bibliothèque s’écrit, et le plugin des membres ne reprend que leurs skills', async () => {
  const root = await tmp();
  const lib = path.join(root, 'bibliotheque');
  await writeSkill(path.join(lib, 'revue-react'), [{ rel: 'SKILL.md', data: Buffer.from(SKILL) }, { rel: 'ref/a.md', data: Buffer.from('A') }], cleanSkill(SKILL, 'revue-react').text);
  await writeSkill(path.join(lib, 'autre'), [{ rel: 'SKILL.md', data: Buffer.from('x') }], cleanSkill('x', 'autre').text);
  assert.ok(!(await fs.readFile(path.join(lib, 'revue-react', 'SKILL.md'), 'utf8')).includes('allowed-tools'));
  const plugin = path.join(root, 'membres');
  assert.equal(await writeMembersPlugin(plugin, lib, ['revue-react']), plugin);
  assert.equal(JSON.parse(await fs.readFile(path.join(plugin, '.claude-plugin', 'plugin.json'), 'utf8')).name, 'workspace-skills');
  assert.deepEqual(await fs.readdir(path.join(plugin, 'skills')), ['revue-react']);
  assert.equal(await fs.readFile(path.join(plugin, 'skills', 'revue-react', 'ref', 'a.md'), 'utf8'), 'A');
  assert.equal(await writeMembersPlugin(plugin, lib, []), null);
  await assert.rejects(fs.access(plugin));
});
