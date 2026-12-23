// Rendu Markdown des messages (comptes rendus de Claude, consignes du chef) : titres, listes (et cases à cocher),
// blocs de code, code en ligne, gras, italique, citations, tableaux, liens. Tout le texte est échappé : aucun HTML
// venu du message n'est interprété, et seuls les liens http(s) deviennent cliquables.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)[^`]*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>/;
const ITEM = /^(\s*)([-*+•]|\d{1,9}[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const indentOf = (l) => /^\s*/.exec(l)[0].replace(/\t/g, '    ').length;

// Gras, italique, barré : sur du texte déjà échappé.
function emphasis(s) {
  return s
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<strong>$2</strong>')
    .replace(/(^|[^*\w])\*(?=[^\s*])([^*\n]*?[^\s*]|[^\s*])\*(?![*\w])/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_]|[^\s_])_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
}

const link = (href, html) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${html}</a>`;

// Une ligne de texte : le code en ligne et les liens sont mis de côté (leur contenu n'est pas retouché), le reste
// est échappé puis mis en forme, et ils reprennent leur place.
const INLINE = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"»])/g;
export function inline(raw) {
  const kept = [];
  const hold = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  const marked = String(raw ?? '').replace(/\u0000/g, '').replace(INLINE, (all, ticks, code, text, href, url) => (
    ticks ? hold(`<code>${esc(code.replace(/^ (.+) $/, '$1'))}</code>`)
      : text ? hold(link(href, emphasis(esc(text))))
        : hold(link(url, esc(url)))));
  return emphasis(esc(marked)).replace(/\u0000(\d+)\u0000/g, (_, k) => kept[k]);
}

const tableAt = (lines, i) => lines[i].includes('|') && i + 1 < lines.length && lines[i + 1].includes('|') && TABLE_SEP.test(lines[i + 1]);
function startsBlock(lines, i) {
  const l = lines[i];
  return FENCE.test(l) || HEADING.test(l) || RULE.test(l) || QUOTE.test(l) || ITEM.test(l) || tableAt(lines, i);
}

function cells(line) {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  return t.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

function table(lines, i) {
  const head = cells(lines[i]);
  const align = cells(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'c' : /-:$/.test(c) ? 'r' : ''));
  const rows = [];
  i += 2;
  while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
  const cls = (k) => (align[k] ? ` class="al-${align[k]}"` : '');
  const html = `<div class="md-table"><table><thead><tr>${head.map((c, k) => `<th${cls(k)}>${inline(c)}</th>`).join('')}</tr></thead>`
    + `<tbody>${rows.map((r) => `<tr>${head.map((_, k) => `<td${cls(k)}>${inline(r[k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  return [html, i];
}

// Une liste (et ses sous-listes, par l'indentation). Une ligne non indentée qui n'est pas un élément la termine.
function list(lines, i) {
  const first = ITEM.exec(lines[i]);
  const base = indentOf(first[1]);
  const ordered = /\d/.test(first[2]);
  const items = [];
  while (i < lines.length) {
    const line = lines[i];
    const m = ITEM.exec(line);
    if (m && indentOf(m[1]) <= base + 1 && /\d/.test(m[2]) === ordered) {
      items.push({ text: [m[3]], sub: [] });
      i++;
    } else if (m && indentOf(m[1]) <= base + 1) {
      break; // une liste d'un autre type commence
    } else if (!line.trim()) {
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      const n = j < lines.length ? ITEM.exec(lines[j]) : null;
      if (n && indentOf(n[1]) <= base + 1 && /\d/.test(n[2]) === ordered) i = j;
      else if (j < lines.length && indentOf(lines[j]) > base + 1) { items.at(-1).sub.push(''); i = j; } else break;
    } else if (indentOf(line) > base + 1) {
      // Sous-liste, bloc de code ou suite indentée de l'élément.
      const it = items.at(-1);
      if (!it.sub.length && !ITEM.test(line) && !FENCE.test(line)) it.text.push(line.trim()); else it.sub.push(line);
      i++;
    } else break;
  }
  const start = ordered ? parseInt(first[2], 10) : 1;
  const tag = ordered ? 'ol' : 'ul';
  const body = items.map((it) => {
    let text = it.text.join(' ');
    let box = '';
    const task = /^\[([ xX])\]\s+/.exec(text);
    if (task) {
      text = text.slice(task[0].length);
      box = task[1] === ' ' ? '<span class="md-box" aria-label="à faire">☐</span> ' : '<span class="md-box done" aria-label="fait">☑</span> ';
    }
    const cut = it.sub.length ? Math.min(...it.sub.filter((l) => l.trim()).map(indentOf)) : 0;
    const sub = it.sub.length ? render(it.sub.map((l) => l.slice(Math.min(cut, indentOf(l)))).join('\n')) : '';
    return `<li${task ? ' class="md-task"' : ''}>${box}${inline(text)}${sub}</li>`;
  }).join('');
  return [`<${tag}${ordered && start !== 1 ? ` start="${start}"` : ''}>${body}</${tag}>`, i];
}

function render(src) {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  const html = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    let m;
    if ((m = FENCE.exec(line))) {
      const fence = m[1];
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) body.push(lines[i++]);
      i++;
      html.push(`<pre class="md-code"${m[2] ? ` data-lang="${esc(m[2])}"` : ''}><code>${esc(body.join('\n'))}</code></pre>`);
    } else if (!line.trim()) {
      i++;
    } else if ((m = HEADING.exec(line))) {
      html.push(`<p class="md-h md-h${Math.min(m[1].length, 4)}">${inline(m[2])}</p>`);
      i++;
    } else if (RULE.test(line)) {
      html.push('<hr>');
      i++;
    } else if (QUOTE.test(line)) {
      const body = [];
      while (i < lines.length && QUOTE.test(lines[i])) body.push(lines[i++].replace(/^\s{0,3}>\s?/, ''));
      html.push(`<blockquote>${render(body.join('\n'))}</blockquote>`);
    } else if (tableAt(lines, i)) {
      const [h, next] = table(lines, i);
      html.push(h);
      i = next;
    } else if (ITEM.test(line)) {
      const [h, next] = list(lines, i);
      html.push(h);
      i = next;
    } else {
      // Paragraphe : les retours à la ligne du message sont gardés.
      const body = [line];
      i++;
      while (i < lines.length && lines[i].trim() && !startsBlock(lines, i)) body.push(lines[i++]);
      html.push(`<p>${body.map((l) => inline(l.trim())).join('<br>')}</p>`);
    }
  }
  return html.join('');
}

export function markdown(src) { return render(src); }

// Texte brut d'un message en Markdown, pour un aperçu sur une ligne ou deux (carte « À traiter »).
export function plainText(src, max = 240) {
  const t = String(src ?? '')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*([-*+•]|\d{1,9}[.)])\s+(\[[ xX]\]\s+)?/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_~`|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
