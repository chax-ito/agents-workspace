// Descriptions affichées dans le Bureau : chemins relatifs au worktree, première phrase, commandes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describeTool, describeRequest, firstLine } from './describe.js';

const win = process.platform === 'win32';

// Un vrai dossier, pour que les noms courts (8.3) et la casse puissent être résolus.
function worktree() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'bureau-desc-'));
  const wt = path.join(base, 'projet.worktrees', 'feat-remise-reelle');
  fs.mkdirSync(path.join(wt, 'src', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(wt, 'README.md'), '# x\n');
  fs.writeFileSync(path.join(wt, 'src', 'lib', 'cart.js'), '');
  return { base, wt, long: fs.realpathSync.native(wt) };
}

test('chemins : relatifs au worktree, quelle que soit la forme du chemin', () => {
  const { base, wt, long } = worktree();
  try {
    // Fichier à la racine du worktree : pas le nom du dossier du worktree.
    assert.equal(describeTool('Read', { file_path: path.join(wt, 'README.md') }, wt), 'Lit README.md');
    // Fichier profond : tout le chemin depuis le worktree.
    assert.equal(describeTool('Edit', { file_path: path.join(wt, 'src', 'lib', 'cart.js') }, wt), 'Modifie src/lib/cart.js');
    // Chemin relatif : lu depuis le worktree, pas depuis le dossier de l'application.
    assert.equal(describeTool('Write', { file_path: 'src/nouveau.js' }, wt), 'Écrit src/nouveau.js');
    // Forme courte (8.3, celle d'os.tmpdir() sur certains postes) d'un côté, forme longue de l'autre.
    assert.equal(describeTool('Read', { file_path: path.join(long, 'src', 'lib', 'cart.js') }, wt), 'Lit src/lib/cart.js');
    assert.equal(describeTool('Read', { file_path: path.join(wt, 'README.md') }, long), 'Lit README.md');
    const req = describeRequest('Edit', { file_path: path.join(long, 'src', 'lib', 'cart.js'), old_string: 'a', new_string: 'b' }, wt);
    assert.equal(req.detail, 'src/lib/cart.js');
    assert.equal(req.outside, false, 'pas de fausse alerte « hors de son worktree »');
    // Fichier pas encore créé : le dossier existant le plus proche suffit.
    assert.equal(describeRequest('Write', { file_path: path.join(long, 'src', 'neuf', 'a.js'), content: 'x' }, wt).outside, false);
    if (win) {
      // Barres obliques et casse différentes (Windows ne distingue pas la casse).
      const mixed = `${long.toUpperCase().replace(/\\/g, '/')}/src/lib/cart.js`;
      assert.equal(describeTool('Read', { file_path: mixed }, wt), 'Lit src/lib/cart.js');
      assert.equal(describeRequest('Edit', { file_path: mixed, old_string: 'a', new_string: 'b' }, wt).detail, 'src/lib/cart.js');
    }
    // Hors du worktree : signalé, avec le chemin complet dans la demande.
    const out = path.join(base, 'ailleurs', 'secret.txt');
    assert.equal(describeTool('Read', { file_path: out }, wt), 'Lit …/ailleurs/secret.txt (hors du worktree)');
    const edit = describeRequest('Edit', { file_path: out, old_string: 'a', new_string: 'b' }, wt);
    assert.equal(edit.outside, true);
    assert.equal(edit.detail, out);
    // Sans worktree connu : les deux derniers segments, comme avant.
    assert.equal(describeTool('Read', { file_path: 'C:\\dev\\x\\src\\app.ts' }), 'Lit src/app.ts');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('lectures et recherches hors du worktree : décrites et signalées', () => {
  const { base, wt } = worktree();
  try {
    const out = path.join(base, '.aws', 'credentials');
    const read = describeRequest('Read', { file_path: out }, wt);
    assert.equal(read.tool, 'Lecture');
    assert.equal(read.detail, out);
    assert.equal(read.outside, true);
    assert.match(read.why, /hors du worktree/);
    const grep = describeRequest('Grep', { pattern: 'TODO', path: base }, wt);
    assert.equal(grep.tool, 'Recherche');
    assert.equal(grep.detail, `« TODO » dans ${base}`);
    assert.equal(grep.outside, true);
    assert.equal(describeRequest('Glob', { pattern: '**/*.js' }, wt).outside, false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('modifications : remplacement de toutes les occurrences signalé, raison de Claude reprise', () => {
  const all = describeRequest('Edit', { file_path: 'C:\\r\\a.js', old_string: 'x', new_string: 'y', replace_all: true }, 'C:\\r');
  assert.match(all.full, /^ATTENTION : remplace TOUTES les occurrences/);
  assert.match(all.why, /toutes les occurrences du fichier/);
  assert.equal(describeRequest('Edit', { file_path: 'C:\\r\\a.js', old_string: 'x', new_string: 'y' }, 'C:\\r', 'Corriger le calcul de la remise').why,
    'Remplacer 1 ligne par 1 ligne — Corriger le calcul de la remise');
  assert.equal(describeRequest('ExitPlanMode', { plan: '1. faire' }).why, 'Passer à l’action une fois le plan validé');
});

test('« Pourquoi » : l’effet réel d’abord, la phrase de Claude ensuite (elle peut parler d’autre chose)', () => {
  const { base, wt } = worktree();
  try {
    const said = 'Les tests passent déjà.';
    // Écraser un fichier existant ne doit pas se cacher derrière une phrase sans rapport.
    const over = describeRequest('Write', { file_path: path.join(wt, 'README.md'), content: 'a\nb' }, wt, said);
    assert.equal(over.why, `Remplacer tout le contenu de ce fichier (2 lignes) — ${said}`);
    assert.equal(describeRequest('Write', { file_path: 'src/neuf.js', content: 'x' }, wt, said).why, `Créer ce fichier (1 ligne) — ${said}`);
    assert.equal(describeRequest('Write', { file_path: 'src/neuf.js', content: 'x' }, wt).why, 'Créer ce fichier (1 ligne)');
    const all = describeRequest('Edit', { file_path: 'a.js', old_string: 'x', new_string: 'y', replace_all: true }, wt, said);
    assert.equal(all.why, `Remplacer 1 ligne par 1 ligne (toutes les occurrences du fichier) — ${said}`);
    const read = describeRequest('Read', { file_path: path.join(base, 'ailleurs.txt') }, wt, said);
    assert.equal(read.why, `Lire un fichier hors du worktree — ${said}`);
    // Une longue phrase de Claude est coupée, jamais l'effet.
    const long = describeRequest('Write', { file_path: 'b.js', content: 'x' }, wt, 'blabla '.repeat(60)).why;
    assert.ok(long.startsWith('Créer ce fichier (1 ligne) — blabla'));
    assert.ok(long.length <= 160 && long.endsWith('…'));
    // Commande : la description de Claude reste prioritaire ; sinon l'effet, puis sa phrase.
    assert.equal(describeRequest('Bash', { command: 'ls', description: 'Lister les fichiers' }, wt, said).why, 'Lister les fichiers');
    assert.equal(describeRequest('Bash', { command: 'ls' }, wt, said).why, `Lancer cette commande — ${said}`);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('chemins réseau : jamais touchés par fs (pas de connexion SMB avant autorisation)', () => {
  const calls = [];
  const realpath = fs.realpathSync.native, rp = fs.realpathSync, exists = fs.existsSync, stat = fs.statSync, lstat = fs.lstatSync, access = fs.accessSync;
  const boom = (fn) => (p) => { calls.push([fn, String(p)]); throw new Error(`${fn} interdit`); };
  fs.realpathSync.native = boom('realpathSync.native');
  fs.realpathSync = Object.assign(boom('realpathSync'), { native: fs.realpathSync.native });
  fs.existsSync = boom('existsSync');
  fs.statSync = boom('statSync');
  fs.lstatSync = boom('lstatSync');
  fs.accessSync = boom('accessSync');
  try {
    const wt = win ? 'C:\\r\\wt' : '/r/wt';
    // Hors de Windows, \\ n'est pas un séparateur : seule la forme //hôte/partage compte.
    const paths = ['//192.0.2.1/share/notes/x.txt', ...(win ? ['\\\\host\\share\\x.txt', '\\\\?\\UNC\\host\\share\\x.txt', '\\\\.\\pipe\\tuyau'] : [])];
    for (const p of paths) {
      assert.match(describeTool('Read', { file_path: p }, wt), /hors du worktree/, p);
      for (const [tool, input] of [['Read', { file_path: p }], ['Write', { file_path: p, content: 'x' }],
        ['Edit', { file_path: p, old_string: 'a', new_string: 'b' }], ['Grep', { pattern: 'x', path: p }]]) {
        const req = describeRequest(tool, input, wt);
        assert.equal(req.outside, true, `${tool} ${p}`);
      }
      // Existence inconnue : on n'affirme ni création ni remplacement.
      assert.match(describeRequest('Write', { file_path: p, content: 'x' }, wt).why, /^Écrire ce fichier \(1 ligne\), en remplaçant son contenu s’il existe/);
    }
    // Un worktree lui-même sur un partage réseau : comparaison texte seulement.
    assert.equal(describeTool('Read', { file_path: '//host/share/wt/src/a.js' }, '//host/share/wt'), 'Lit src/a.js');
    assert.match(describeTool('Read', { file_path: path.join(win ? 'C:\\' : '/', 'ailleurs', 'a.js') }, '//host/share/wt'), /hors du worktree/);
    assert.deepEqual(calls, [], 'aucun appel fs sur un chemin réseau');
    // Chemins locaux avec un fs qui échoue : pas d'exception, repli sur la comparaison texte.
    assert.match(describeTool('Read', { file_path: path.join(wt, '..', 'autre', 'x.js') }, wt), /hors du worktree/);
    assert.equal(describeTool('Read', { file_path: path.join(wt, 'src', 'x.js') }, wt), 'Lit src/x.js');
    assert.equal(describeRequest('Write', { file_path: 'a.js', content: 'x' }, wt).why, 'Écrire ce fichier (1 ligne), en remplaçant son contenu s’il existe');
    assert.equal(describeRequest('Edit', { file_path: path.join(wt, '..', 'b.js'), old_string: 'a', new_string: 'b' }, wt).outside, true);
  } finally {
    Object.assign(fs, { realpathSync: rp, existsSync: exists, statSync: stat, lstatSync: lstat, accessSync: access });
    fs.realpathSync.native = realpath;
  }
});

test('entrées inattendues : jamais d’exception', () => {
  assert.equal(describeTool(undefined, null), 'Utilise undefined');
  const multi = describeRequest('MultiEdit', { file_path: 'a.js', edits: [null] }, 'C:\\r', 'Je corrige.');
  assert.equal(multi.outside, true, 'dans le doute, pas de « Toujours »');
  assert.match(multi.why, /^Utiliser l’outil MultiEdit — Je corrige\.$/);
  assert.equal(describeRequest('MultiEdit', { file_path: 'a.js', edits: 'pas une liste' }, 'C:\\r').why, '0 modification dans ce fichier');
});

test('commandes : la description de Claude est déjà une action', () => {
  assert.equal(describeTool('Bash', { command: 'npm test', description: 'Lancer les tests' }), 'Lancer les tests');
  assert.equal(describeTool('Bash', { command: 'npm test', description: 'run the test suite' }), 'Run the test suite');
  assert.equal(describeTool('PowerShell', { command: 'Get-ChildItem' }), 'Lance Get-ChildItem');
});

test('première phrase d’un message en Markdown', () => {
  // Les _ et * des identifiants restent ; la mise en forme part.
  assert.equal(firstLine("J'ai ajouté `remise_fidelite()` dans `src/cart_utils.js` et __init__.py."),
    "J'ai ajouté remise_fidelite() dans src/cart_utils.js et __init__.py.");
  assert.equal(firstLine('Calcul de 2 * 3 * 4, *vraiment* **fini**.'), 'Calcul de 2 * 3 * 4, vraiment fini.');
  // Titres, blocs de code et puces sont sautés.
  assert.equal(firstLine('**Résumé**\n- ajouté x'), 'ajouté x');
  assert.equal(firstLine('## Bilan\n\n1. Tests verts'), 'Tests verts');
  assert.equal(firstLine('```js\nconst a = 1;\n```\nFini.'), 'Fini.');
  assert.equal(firstLine('---\nFini.'), 'Fini.');
  assert.equal(firstLine('- - -\nFini.'), 'Fini.');
  assert.equal(firstLine('> ---\nFini.'), 'Fini.');
  // Citation ou puce vide en tête : la vraie phrase vient après.
  assert.equal(firstLine('>\n> Tout est prêt.'), 'Tout est prêt.');
  assert.equal(firstLine('> \n> Tout est prêt.'), 'Tout est prêt.');
  assert.equal(firstLine('-\nFait.'), 'Fait.');
  assert.equal(firstLine('*\nFait.'), 'Fait.');
  assert.equal(firstLine('1.\nFait.'), 'Fait.');
  assert.equal(firstLine('> # Résumé\n> Fait x.'), 'Fait x.');
  assert.equal(firstLine('> **Résumé**\n> Fait x.'), 'Fait x.');
  // Une puce entièrement en gras reste une phrase ; « #123 » n'est pas un titre.
  assert.equal(firstLine('Résultat :\n- **Tests verts**'), 'Résultat : Tests verts');
  assert.equal(firstLine('- #123 corrigé'), '#123 corrigé');
  // Une phrase entière en gras n'est pas un titre.
  assert.equal(firstLine('**Tout est fait.**\nDétails'), 'Tout est fait.');
  // Une ligne qui annonce la suite (« : ») est complétée, ou perd ses deux-points.
  assert.equal(firstLine("Voici ce que j'ai fait :\n\n- ajouté **remiseFidelite**"), "Voici ce que j'ai fait : ajouté remiseFidelite");
  assert.equal(firstLine('Avant de continuer, j’ai deux questions :\n\n1. Faut-il arrondir ?\n2. Quelle devise ?'),
    'Avant de continuer, j’ai deux questions : Faut-il arrondir ?');
  assert.equal(firstLine('Questions :'), 'Questions');
  assert.equal(firstLine(''), '');
  assert.equal(firstLine('a'.repeat(200), 10), `${'a'.repeat(9)}…`);
});
