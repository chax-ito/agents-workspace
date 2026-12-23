// Tests du rendu Markdown des messages (fonctions pures, sans navigateur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markdown, inline, plainText } from './markdown.js';

test('rien du message n’est interprété comme du HTML, et seuls les liens http(s) sont cliquables', () => {
  const html = markdown('<script>alert(1)</script>\n<img src=x onerror=alert(1)>');
  assert.ok(!html.includes('<script>') && !html.includes('<img'));
  assert.match(html, /&lt;script&gt;/);
  assert.equal(inline('[clic](javascript:alert(1))'), '[clic](javascript:alert(1))');
  assert.equal(inline('[doc](https://exemple.fr/a?b=1&c=2)'), '<a href="https://exemple.fr/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">doc</a>');
  assert.match(inline('voir https://exemple.fr/page.'), /href="https:\/\/exemple\.fr\/page"/);
  assert.equal(inline('"x" \' y'), '&quot;x&quot; &#39; y');
});

test('mise en forme en ligne : gras, italique, code (jamais retouché), noms avec des tirets bas', () => {
  assert.equal(inline('**Fichier `a_b*c*.js`** modifié'), '<strong>Fichier <code>a_b*c*.js</code></strong> modifié');
  assert.equal(inline('un *mot* et _autre_'), 'un <em>mot</em> et <em>autre</em>');
  assert.equal(inline('ma_variable_longue reste telle quelle'), 'ma_variable_longue reste telle quelle');
  assert.equal(inline('5 * 3 = 15'), '5 * 3 = 15');
  assert.equal(inline('~~ancien~~'), '<del>ancien</del>');
});

test('blocs : titres, code, listes imbriquées, cases à cocher, citations, tableau', () => {
  const src = [
    '## Ce que j’ai fait',
    '- Lu `README.md`',
    '- Modifié :',
    '  - `src/a.js`',
    '  - `src/b.js`',
    '- [x] Tests',
    '- [ ] Docs',
    'Tests : OK',
    '',
    '1. Premier',
    '2. Second',
    '',
    '```js',
    'const a = 1 < 2;',
    '```',
    '> Attention',
    '',
    '| Fichier | Lignes |',
    '|:--|--:|',
    '| a.js | 12 |',
  ].join('\n');
  const html = markdown(src);
  assert.match(html, /^<p class="md-h md-h2">Ce que j’ai fait<\/p><ul><li>Lu <code>README\.md<\/code><\/li><li>Modifié :<ul><li><code>src\/a\.js<\/code><\/li><li><code>src\/b\.js<\/code><\/li><\/ul><\/li>/);
  assert.match(html, /<li class="md-task"><span class="md-box done"[^>]*>☑<\/span> Tests<\/li>/);
  // Une ligne non indentée qui n'est pas un élément termine la liste.
  assert.match(html, /<\/ul><p>Tests : OK<\/p><ol><li>Premier<\/li><li>Second<\/li><\/ol>/);
  assert.match(html, /<pre class="md-code" data-lang="js"><code>const a = 1 &lt; 2;<\/code><\/pre>/);
  assert.match(html, /<blockquote><p>Attention<\/p><\/blockquote>/);
  assert.match(html, /<th class="al-r">Lignes<\/th>/);
  assert.match(html, /<td class="al-r">12<\/td>/);
});

test('paragraphes : les retours à la ligne restent, un bloc de code non fermé va jusqu’au bout', () => {
  assert.equal(markdown('Ligne 1\nLigne 2\n\nAutre'), '<p>Ligne 1<br>Ligne 2</p><p>Autre</p>');
  assert.equal(markdown('```\nnon fermé'), '<pre class="md-code"><code>non fermé</code></pre>');
  assert.equal(markdown(''), '');
  assert.equal(markdown(null), '');
});

test('aperçu en texte brut', () => {
  assert.equal(plainText('## Titre\n- **un** point\n```js\ncode\n```\nfin'), 'Titre un point fin');
  assert.equal(plainText('a'.repeat(300), 20).length, 20);
});
