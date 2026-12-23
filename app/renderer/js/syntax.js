// Coloration syntaxique et mise en forme du code pour la visionneuse. Bibliothèques dans vendor/, chargées à la
// demande (rien n'est chargé tant qu'on n'ouvre pas de fichier) : highlight.js 11.11.1 (licence BSD-3-Clause) pour
// la coloration, js-beautify 1.15.4 (licence MIT) pour remettre en forme un code compacté.
const HL = '../vendor/highlight/';
const MAX_HIGHLIGHT = 400 * 1024; // au-delà, le texte reste sans couleur (trop long à colorer)

// Langage highlight.js d'un fichier, d'après son nom ou son extension.
const BY_EXT = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  json: 'json', jsonc: 'json', json5: 'json', map: 'json', webmanifest: 'json',
  css: 'css', scss: 'scss', sass: 'scss', less: 'less',
  html: 'xml', htm: 'xml', xhtml: 'xml', xml: 'xml', svg: 'xml', vue: 'xml', svelte: 'xml', xsd: 'xml', csproj: 'xml',
  md: 'markdown', markdown: 'markdown', mdx: 'markdown',
  py: 'python', pyw: 'python', sh: 'bash', bash: 'bash', zsh: 'bash', ps1: 'powershell', psm1: 'powershell', psd1: 'powershell',
  bat: 'dos', cmd: 'dos', yml: 'yaml', yaml: 'yaml', sql: 'sql', java: 'java', cs: 'csharp', go: 'go', rs: 'rust',
  php: 'php', rb: 'ruby', kt: 'kotlin', kts: 'kotlin', swift: 'swift', c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp',
  hpp: 'cpp', hh: 'cpp', ini: 'ini', cfg: 'ini', conf: 'ini', toml: 'ini', properties: 'properties', diff: 'diff',
  patch: 'diff', graphql: 'graphql', gql: 'graphql', dart: 'dart', scala: 'scala', lua: 'lua', pl: 'perl', pm: 'perl',
  r: 'r', proto: 'protobuf', groovy: 'groovy', gradle: 'groovy', hbs: 'handlebars', handlebars: 'handlebars', twig: 'twig',
  vb: 'vbnet', env: 'bash',
};
const BY_NAME = { dockerfile: 'dockerfile', makefile: 'makefile', gnumakefile: 'makefile', '.gitignore': 'bash', '.env': 'bash', '.editorconfig': 'ini', '.npmrc': 'ini' };
// Grammaires qui en colorent d'autres à l'intérieur (balises <style> et <script>, blocs de code…).
const NEEDS = { xml: ['css', 'javascript'], php: ['xml'], markdown: ['javascript', 'bash', 'json'], handlebars: ['xml'], twig: ['xml'] };

export function languageOf(file) {
  const base = String(file || '').split('/').pop().toLowerCase();
  if (BY_NAME[base]) return BY_NAME[base];
  if (base.startsWith('dockerfile')) return 'dockerfile';
  if (base.startsWith('.env')) return 'bash';
  const ext = base.includes('.') ? base.slice(base.lastIndexOf('.') + 1) : '';
  return BY_EXT[ext] || null;
}

let core = null;
const registered = new Map();
function load(lang) {
  core ??= import(`${HL}core.min.js`).then((m) => m.default);
  if (!registered.has(lang)) {
    registered.set(lang, core.then(async (hljs) => {
      const m = await import(`${HL}languages/${lang}.min.js`);
      hljs.registerLanguage(lang, m.default);
    }));
  }
  return registered.get(lang);
}
async function hljsFor(lang) {
  await Promise.all([lang, ...(NEEDS[lang] || [])].map((l) => load(l).catch(() => null)));
  return core;
}

// Le HTML coloré, coupé en lignes : une balise ouverte sur plusieurs lignes (commentaire, chaîne…) est refermée
// en fin de ligne et rouverte au début de la suivante.
export function splitLines(html) {
  const lines = [];
  const open = [];
  let cur = '';
  for (const m of String(html).matchAll(/<span class="([^"]*)">|<\/span>|\n|[^<\n]+|</g)) {
    const t = m[0];
    if (t === '\n') {
      lines.push(cur + '</span>'.repeat(open.length));
      cur = open.map((c) => `<span class="${c}">`).join('');
    } else if (t === '</span>') { open.pop(); cur += t; } else if (m[1] !== undefined) { open.push(m[1]); cur += t; } else cur += t;
  }
  lines.push(cur + '</span>'.repeat(open.length));
  return lines;
}

// Lignes colorées (HTML, déjà échappé par highlight.js), ou null si le langage est inconnu ou le texte trop long.
export async function highlightLines(text, lang) {
  if (!lang || text.length > MAX_HIGHLIGHT) return null;
  try {
    const hljs = await hljsFor(lang);
    if (!hljs.getLanguage(lang)) return null;
    return splitLines(hljs.highlight(text, { language: lang, ignoreIllegals: true }).value);
  } catch { return null; }
}

// ---------- Mise en forme (« beautify ») ----------
const KIND = { javascript: 'js', typescript: 'js', json: 'json', css: 'css', scss: 'css', less: 'css', xml: 'html' };
export const canBeautify = (lang) => !!KIND[lang];

// Code compacté (minifié) : des lignes très longues.
export function looksMinified(text) {
  const lines = String(text || '').split('\n');
  const long = lines.filter((l) => l.length > 400).length;
  return long > 0 && (long / lines.length > 0.1 || lines.some((l) => l.length > 2000));
}

// js-beautify est un script classique (UMD) : il s'installe sur window, chargé une seule fois.
const scripts = new Map();
function script(name) {
  if (!scripts.has(name)) {
    scripts.set(name, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = new URL(`../vendor/beautify/${name}`, import.meta.url).href;
      s.onload = () => resolve();
      s.onerror = () => { scripts.delete(name); reject(new Error('Mise en forme indisponible.')); };
      document.head.appendChild(s);
    }));
  }
  return scripts.get(name);
}

const OPTIONS = { indent_size: 2, max_preserve_newlines: 2, wrap_line_length: 0, end_with_newline: true };
// Le code remis en forme pour la lecture (indentation, une instruction par ligne). Le fichier n'est pas modifié.
export async function beautify(text, lang) {
  const kind = KIND[lang];
  if (kind === 'json') return `${JSON.stringify(JSON.parse(text), null, 2)}\n`;
  if (kind === 'js') { await script('beautify.js'); return window.js_beautify(text, OPTIONS); }
  if (kind === 'css') { await script('beautify-css.js'); return window.css_beautify(text, OPTIONS); }
  if (kind === 'html') {
    await script('beautify.js');
    await script('beautify-css.js');
    await script('beautify-html.js');
    return window.html_beautify(text, { ...OPTIONS, indent_inner_html: true });
  }
  throw new Error('Ce type de fichier ne se met pas en forme ici.');
}
