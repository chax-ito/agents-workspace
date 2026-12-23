// Tests de la coloration syntaxique et de la mise en forme de la visionneuse (sans navigateur : highlight.js tourne
// aussi sous Node ; js-beautify, script de navigateur, n'est pas testé ici).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { languageOf, splitLines, highlightLines, looksMinified, canBeautify, beautify } from './syntax.js';
import { diffRows, colorDiff } from './viewer.js';

test('langage d’un fichier : par extension ou par nom', () => {
  assert.equal(languageOf('src/app.tsx'), 'typescript');
  assert.equal(languageOf('app/core/office.js'), 'javascript');
  assert.equal(languageOf('Dockerfile'), 'dockerfile');
  assert.equal(languageOf('docker/Dockerfile.prod'), 'dockerfile');
  assert.equal(languageOf('.env.local'), 'bash');
  assert.equal(languageOf('pages/Index.vue'), 'xml');
  assert.equal(languageOf('README'), null);
  assert.equal(languageOf('photo.png'), null);
});

test('HTML coloré coupé en lignes : une couleur ouverte sur plusieurs lignes est refermée puis rouverte', () => {
  const lines = splitLines('<span class="hljs-comment">/* a\nb */</span> x\n<span class="hljs-string">&quot;c&lt;d&quot;</span>');
  assert.deepEqual(lines, [
    '<span class="hljs-comment">/* a</span>',
    '<span class="hljs-comment">b */</span> x',
    '<span class="hljs-string">&quot;c&lt;d&quot;</span>',
  ]);
  assert.deepEqual(splitLines(''), ['']);
});

test('coloration réelle : mots-clés, chaînes, commentaires ; le code n’est jamais interprété comme du HTML', async () => {
  const lines = await highlightLines('const a = "<b>";\n// fin', 'javascript');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /<span class="hljs-keyword">const<\/span>/);
  assert.match(lines[0], /<span class="hljs-string">&quot;&lt;b&gt;&quot;<\/span>/);
  assert.match(lines[1], /hljs-comment/);
  assert.equal(await highlightLines('x', null), null);
  assert.equal(await highlightLines('x', 'langage-inconnu'), null);
});

test('code compacté et mise en forme du JSON', async () => {
  assert.equal(looksMinified('const a = 1;\nconst b = 2;\n'), false);
  assert.equal(looksMinified(`!function(){${'var a=1;'.repeat(400)}}();`), true);
  assert.equal(canBeautify('json') && canBeautify('javascript') && canBeautify('css') && canBeautify('xml'), true);
  assert.equal(canBeautify('python'), false);
  assert.equal(await beautify('{"a":1,"b":[1,2]}', 'json'), '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}\n');
  await assert.rejects(beautify('{pas du json', 'json'));
});

test('diff coloré : les lignes supprimées sont colorées dans la version d’avant, les autres dans celle d’après', async () => {
  const rows = await colorDiff(diffRows('@@ -1,2 +1,2 @@\n /* début\n-ancien */\n+nouveau */'), 'javascript');
  assert.match(rows[1].html, /hljs-comment/);
  assert.match(rows[2].html, /hljs-comment.*ancien/);
  assert.match(rows[3].html, /hljs-comment.*nouveau/);
  // Sans langage connu : pas de couleur, le texte brut sera affiché.
  const plain = await colorDiff(diffRows('@@ -1 +1 @@\n-a\n+b'), null);
  assert.equal(plain[1].html, undefined);
});
