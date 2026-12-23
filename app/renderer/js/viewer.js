// Visionneuse du travail d'un poste, dans le Bureau : les commits de la tâche un par un (puis ce qui n'est pas encore
// commité), tout son travail en un seul diff depuis la branche de base, le diff coloré de chaque fichier, son contenu
// entier, et tous les fichiers du projet pour parcourir le code. Lecture seule ; VS Code reste à un clic.
import { languageOf, highlightLines, canBeautify, beautify, looksMinified } from './syntax.js';
import { ago } from './branches.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MAX_ROWS = 6000; // lignes affichées au plus (au-delà, VS Code)
const LABELS = { A: 'ajouté', M: 'modifié', D: 'supprimé', R: 'renommé', C: 'copié', N: 'nouveau' };
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const LOCAL = 'local'; // l'étape « Non commité », après les commits

// Diff unifié → lignes à afficher : en-têtes de bloc, lignes ajoutées, supprimées et inchangées, avec leurs numéros
// dans l'ancienne et la nouvelle version.
export function diffRows(text) {
  const rows = [];
  let o = 0, n = 0, inHunk = false;
  for (const line of String(text || '').split('\n')) {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line);
    if (h) { o = +h[1]; n = +h[2]; inHunk = true; rows.push({ kind: 'hunk', text: h[3] || '' }); continue; }
    if (!inHunk) {
      if (/^rename from /.test(line)) rows.push({ kind: 'meta', text: `Renommé depuis ${line.slice(12)}` });
      continue;
    }
    if (line.startsWith('+')) rows.push({ kind: 'add', n: n++, text: line.slice(1) });
    else if (line.startsWith('-')) rows.push({ kind: 'del', o: o++, text: line.slice(1) });
    else if (line.startsWith(' ')) rows.push({ kind: 'ctx', o: o++, n: n++, text: line.slice(1) });
    else if (line.startsWith('\\')) rows.push({ kind: 'meta', text: 'Pas de retour à la ligne à la fin du fichier' });
    else if (line.startsWith('diff --git')) inHunk = false;
  }
  return rows;
}

function rowsHtml(rows) {
  const shown = rows.slice(0, MAX_ROWS);
  const body = shown.map((r) => {
    if (r.kind === 'hunk') return `<tr class="hunk"><td class="ln"></td><td class="ln"></td><td class="tx" colspan="2">${r.text ? esc(r.text) : '⋯'}</td></tr>`;
    if (r.kind === 'meta') return `<tr class="meta"><td class="ln"></td><td class="ln"></td><td class="tx" colspan="2">${esc(r.text)}</td></tr>`;
    const sign = r.kind === 'add' ? '+' : r.kind === 'del' ? '−' : '';
    return `<tr class="${r.kind}"><td class="ln">${r.o ?? ''}</td><td class="ln">${r.n ?? ''}</td><td class="sg">${sign}</td><td class="tx">${r.html || esc(r.text) || ' '}</td></tr>`;
  }).join('');
  const more = rows.length > MAX_ROWS ? `<p class="vw-note">Encore ${rows.length - MAX_ROWS} lignes : ouvre le fichier dans VS Code pour tout voir.</p>` : '';
  return `<table class="vw-table"><tbody>${body}</tbody></table>${more}`;
}

// Couleurs d'un diff : chaque bloc est coloré dans sa version d'avant (lignes inchangées et supprimées) et d'après
// (inchangées et ajoutées), pour qu'un commentaire ou une chaîne sur plusieurs lignes reste bien coloré.
export async function colorDiff(rows, lang) {
  if (!lang) return rows;
  const blocks = [];
  let cur = [];
  for (const r of rows.slice(0, MAX_ROWS)) {
    if (r.kind === 'hunk') { if (cur.length) blocks.push(cur); cur = []; } else if (r.kind !== 'meta') cur.push(r);
  }
  if (cur.length) blocks.push(cur);
  await Promise.all(blocks.map(async (b) => {
    const before = b.filter((r) => r.kind !== 'add');
    const after = b.filter((r) => r.kind !== 'del');
    const [o, n] = await Promise.all([
      highlightLines(before.map((r) => r.text).join('\n'), lang),
      highlightLines(after.map((r) => r.text).join('\n'), lang),
    ]);
    if (o) before.forEach((r, i) => { if (r.kind === 'del') r.html = o[i]; });
    if (n) after.forEach((r, i) => { r.html = n[i]; });
  }));
  return rows;
}

// Contenu entier, coloré : numéros de ligne, et les lignes ajoutées ou modifiées par le membre mises en évidence.
async function fileRows(text, added, lang) {
  const lines = String(text).split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  const colored = await highlightLines(lines.slice(0, MAX_ROWS).join('\n'), lang);
  return lines.map((t, i) => ({ kind: added.has(i + 1) ? 'add' : 'ctx', n: i + 1, text: t, html: colored?.[i] }));
}

const split = (p) => { const i = p.lastIndexOf('/'); return i < 0 ? ['', p] : [p.slice(0, i + 1), p.slice(i + 1)]; };

// Un fichier changé dans une liste : sa pastille (A, M, D, N…), son chemin, ses ajouts et suppressions.
export function changeItemHtml(e) {
  const [dir, base] = split(e.path);
  const badge = e.code ? `<span class="vw-b ${e.code}" title="${LABELS[e.code] || ''}">${e.code}</span>` : '';
  const stat = e.code ? `<span class="vw-st">${e.binary ? 'binaire' : `${e.add != null ? `<b class="a">+${e.add}</b>` : ''} ${e.del ? `<b class="d">−${e.del}</b>` : ''}`}</span>` : '';
  return `${badge}<span class="vw-path"><span class="vw-dir">${esc(dir)}</span>${esc(base)}</span>${stat}`;
}

// Le diff d'un fichier (réponse de workFile en mode diff), coloré et numéroté, pour un autre écran du Bureau.
export async function fileDiffHtml(res, path) {
  if (res?.binary) return '<p class="vw-note">Fichier binaire : il ne s’affiche pas ici.</p>';
  const rows = await colorDiff(diffRows(res?.diff), languageOf(path));
  let html = rows.length ? rowsHtml(rows) : '<p class="vw-note">Aucune différence de contenu (changement de droits ou de fin de ligne).</p>';
  if (res?.truncated) html += '<p class="vw-note">Fichier coupé : il est trop gros pour être affiché en entier ici.</p>';
  return html;
}

// ---------- Commit par commit ----------

const sumOf = (files) => ({
  files: files.length,
  add: files.reduce((s, f) => s + (f.add || 0), 0),
  del: files.reduce((s, f) => s + (f.del || 0), 0),
});

// Les étapes du travail, dans l'ordre : les commits de la tâche (du plus ancien au plus récent), puis « Non commité »
// s'il reste des changements en cours. log : réponse de workCommits ; local : workChanges('local').
export function stepsOf(log, local) {
  const steps = (log?.commits || []).map((c) => ({ id: c.sha, commit: c }));
  if (local?.files?.length) steps.push({ id: LOCAL, local: sumOf(local.files) });
  return steps;
}

// L'étape à montrer : celle qui était choisie si elle existe encore, sauf si le chef suivait la dernière (il continue
// de la suivre quand le membre commite), sinon la dernière.
export function pickStep(steps, current, follow) {
  if (!steps.length) return null;
  if (!follow && current && steps.some((s) => s.id === current)) return current;
  return steps[steps.length - 1].id;
}

const statHtml = (s) => `${s.binary && !s.add && !s.del ? 'binaire' : `<b class="a">+${s.add}</b> <b class="d">−${s.del}</b>`}`;

function stepHtml(s, sel) {
  const on = s.id === sel;
  if (s.id === LOCAL) {
    return `<li role="option" data-step="${LOCAL}" aria-selected="${on}" class="${on ? 'sel' : ''}" title="Changements en cours dans le worktree, pas encore dans un commit">
      <span class="vw-step-dot local" aria-hidden="true"></span><span class="vw-step-txt"><span class="vw-step-subj">Non commité</span>
      <span class="vw-step-meta">en cours · ${plural(s.local.files, 'fichier', 'fichiers')} · ${statHtml(s.local)}</span></span></li>`;
  }
  const c = s.commit;
  const when = c.time ? new Date(c.time).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' }) : '';
  return `<li role="option" data-step="${esc(c.sha)}" aria-selected="${on}" class="${on ? 'sel' : ''}" title="${esc(`${c.subject}\n${c.hash} · ${c.author || ''} · ${when}`)}">
    <span class="vw-step-dot${c.merge ? ' merge' : ''}" aria-hidden="true"></span><span class="vw-step-txt"><span class="vw-step-subj">${esc(c.subject || '(sans message)')}</span>
    <span class="vw-step-meta"><code>${esc(c.hash)}</code> · ${esc(ago(c.time))}${c.merge ? ' · fusion' : ` · ${statHtml(c)}`}</span></span></li>`;
}

// m : la modale du Bureau. api : commits(), changes(scope, commit), file(path, { scope, mode, orig, commit }),
// files(). onVsCode : ouvrir le poste dans VS Code ; onClose : fermer la visionneuse.
// Les remarques du relecteur sur un fichier, au-dessus de son code (findings : celles du worktree).
const SEV = { bloquant: 'Bloquant', a_voir: 'À voir', detail: 'Détail' };
function findingsHtml(list) {
  return `<div class="vw-findings" role="note" aria-label="Remarques du relecteur sur ce fichier"><p class="small"><strong>Remarques du relecteur</strong></p><ul>${list.map((f) => `<li class="${f.dismissed ? 'off' : ''}"><span class="rl-sev ${esc(f.severity)}">${SEV[f.severity] || esc(f.severity)}</span>${f.line ? `<button type="button" class="vw-fline" data-line="${f.line}">ligne ${f.line}</button>` : ''} ${esc(f.title)}${f.dismissed ? ' <span class="muted small">(écartée)</span>' : ''}${f.scenario ? `<p class="small muted">${esc(f.scenario)}</p>` : ''}</li>`).join('')}</ul></div>`;
}

// start : { scope, file, line } pour ouvrir la visionneuse sur un fichier (une remarque du relecteur) ; findings :
// les remarques du relecteur sur ce worktree, montrées au-dessus du code de leur fichier, leurs lignes marquées.
export function createViewer(m, { title, subtitle, api, onVsCode, onClose, start = null, findings = null }) {
  const byFile = new Map();
  for (const f of findings || []) { if (!f?.file) continue; if (!byFile.has(f.file)) byFile.set(f.file, []); byFile.get(f.file).push(f); }
  const st = {
    scope: start?.scope || 'commits', data: null, all: null, log: null, local: null, step: null, follow: true, commitCache: new Map(),
    sel: start?.file || null, goLine: start?.line || null, mode: 'diff', filter: '', wrap: false, seq: 0, fileSeq: 0, view: null, pretty: new Map(),
  };
  m.innerHTML = `<div class="modal-card viewer" role="dialog" aria-modal="true" aria-labelledby="vw-title">
    <header class="vw-head">
      <div class="vw-titles"><h2 id="vw-title" tabindex="-1">${esc(title)}</h2><p class="muted small">${subtitle}</p></div>
      <div class="vw-tabs" role="tablist" aria-label="Que montrer">
        <button type="button" role="tab" data-scope="commits" title="Les commits de la tâche un par un, puis ce qui n’est pas encore commité">Par commit</button>
        <button type="button" role="tab" data-scope="branch" title="Tout ce qui a changé depuis la branche de base, en un seul diff : commits de la tâche et changements non commités">Tout son travail</button>
        <button type="button" role="tab" data-scope="all" title="Parcourir tous les fichiers du projet">Tous les fichiers</button>
      </div>
      <div class="vw-tools"><button type="button" class="btn small-btn" data-act="refresh" title="Relire le worktree">Actualiser</button>
        <button type="button" class="btn small-btn" data-act="vscode">Ouvrir dans VS Code</button>
        <button type="button" class="icon-btn" data-act="close" aria-label="Fermer la visionneuse">×</button></div>
    </header>
    <div class="vw-body">
      <aside class="vw-side">
        <div class="vw-steps-box" hidden>
          <p class="vw-steps-sum muted small"></p>
          <ol class="vw-steps" role="listbox" aria-label="Commits de la tâche" tabindex="0"></ol>
        </div>
        <input type="search" class="vw-filter" placeholder="Filtrer les fichiers…" aria-label="Filtrer les fichiers">
        <p class="vw-sum muted small" aria-live="polite"></p>
        <ul class="vw-files" role="listbox" aria-label="Fichiers" tabindex="0"></ul>
        <div class="vw-commits"></div>
      </aside>
      <section class="vw-main" aria-label="Fichier">
        <div class="vw-step-head" hidden></div>
        <div class="vw-file-head"></div>
        <div class="vw-code" tabindex="0"><p class="vw-note">Chargement…</p></div>
      </section>
    </div></div>`;
  const $ = (s) => m.querySelector(s);
  const list = $('.vw-files'), code = $('.vw-code'), head = $('.vw-file-head');
  const stepsBox = $('.vw-steps-box'), stepList = $('.vw-steps'), stepHead = $('.vw-step-head');
  // Les écouteurs vont sur la carte de la visionneuse : la modale du Bureau sert aussi aux autres écrans.
  const card = $('.modal-card.viewer');

  const steps = () => stepsOf(st.log, st.local);
  function entries() {
    if (st.scope === 'all') return (st.all?.files || []).map((p) => ({ path: p }));
    return st.data?.files || [];
  }
  const visible = () => { const f = st.filter.toLowerCase(); return entries().filter((e) => !f || e.path.toLowerCase().includes(f)); };
  // Où lire un fichier : dans le worktree (tout son travail, non commité, parcours) ou dans le commit choisi.
  function where() {
    if (st.scope === 'all') return { scope: 'local' };
    if (st.scope === 'branch') return { scope: 'branch' };
    return st.step && st.step !== LOCAL ? { scope: 'commit', commit: st.step } : { scope: 'local' };
  }

  // Les fichiers d'une étape : ceux du non commité (déjà lus), ou ceux d'un commit (gardés : un commit ne change pas).
  async function stepData(id) {
    if (!id) return { files: [] };
    if (id === LOCAL) return st.local;
    const hit = st.commitCache.get(id);
    if (hit) return hit;
    const data = await api.changes('commit', id);
    st.commitCache.set(id, data);
    if (st.commitCache.size > 100) st.commitCache.delete(st.commitCache.keys().next().value);
    return data;
  }

  function drawTabs() {
    m.querySelectorAll('[data-scope]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.scope === st.scope)));
  }

  function drawSteps() {
    const on = st.scope === 'commits';
    stepsBox.hidden = !on;
    stepHead.hidden = !on || !st.step;
    if (!on) return;
    const all = steps();
    const log = st.log;
    const n = log?.commits?.length || 0;
    $('.vw-steps-sum').textContent = !log ? ''
      : !log.baseFound ? `Branche ${log.base} introuvable : seuls les changements non commités sont montrés.`
        : n ? `${plural(n, 'commit', 'commits')} depuis ${log.base}${log.truncated ? ` (les ${n} derniers)` : ''}`
          : `Aucun commit depuis ${log.base} pour l’instant.`;
    stepList.innerHTML = all.map((s) => stepHtml(s, st.step)).join('');
    stepList.hidden = !all.length;
    stepList.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    drawStepHead(all);
  }

  // En-tête de l'étape choisie : sa place dans la suite, son message complet, et de quoi passer à la voisine.
  function drawStepHead(all) {
    const i = all.findIndex((s) => s.id === st.step);
    if (i < 0) { stepHead.innerHTML = ''; return; }
    const s = all[i];
    const nav = `<div class="vw-step-nav" role="group" aria-label="Commit précédent ou suivant">
      <button type="button" class="btn small-btn" data-act="prev-step" title="Étape précédente (←)" aria-label="Étape précédente" ${i === 0 ? 'disabled' : ''}>‹</button>
      <span class="vw-step-pos">${i + 1} / ${all.length}</span>
      <button type="button" class="btn small-btn" data-act="next-step" title="Étape suivante (→)" aria-label="Étape suivante" ${i === all.length - 1 ? 'disabled' : ''}>›</button></div>`;
    let info;
    if (s.id === LOCAL) {
      info = '<strong>Non commité</strong><span class="muted small">Changements en cours dans le worktree, pas encore dans un commit.</span>';
    } else {
      const c = st.data?.commit?.sha === s.id ? { ...s.commit, ...st.data.commit } : s.commit;
      const when = c.time ? new Date(c.time).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' }) : '';
      info = `<strong>${esc(c.subject || '(sans message)')}</strong>
        <span class="muted small"><code>${esc(c.hash)}</code>${c.author ? ` · ${esc(c.author)}` : ''}${when ? ` · <span title="${esc(when)}">${esc(ago(c.time))}</span>` : ''}${c.merge ? ' · fusion' : ''}</span>
        ${c.body ? `<details><summary>Message complet</summary><pre>${esc(c.body)}</pre></details>` : ''}`;
    }
    stepHead.innerHTML = `${nav}<div class="vw-step-info">${info}</div>`;
  }

  function drawList() {
    drawSteps();
    const items = visible();
    const all = entries();
    if (st.scope === 'all') {
      $('.vw-sum').textContent = st.all ? `${plural(all.length, 'fichier', 'fichiers')}${st.all.truncated ? ' (liste coupée)' : ''}` : '';
    } else if (st.data) {
      const { add, del } = sumOf(all);
      const since = st.scope === 'branch' ? (st.data.baseFound ? `depuis ${st.data.base}` : `depuis le dernier commit (branche ${st.data.base} introuvable)`)
        : st.step === LOCAL ? 'non commités' : 'dans ce commit';
      $('.vw-sum').textContent = all.length ? `${plural(all.length, 'fichier changé', 'fichiers changés')} ${since} · +${add} −${del}${st.data.truncated ? ' (liste coupée)' : ''}` : '';
    }
    const empty = st.filter ? 'Aucun fichier ne correspond.'
      : st.scope === 'all' ? 'Aucun fichier.'
        : st.scope === 'branch' ? 'Aucun changement pour l’instant.'
          : !st.step ? 'Ni commit ni changement en cours pour l’instant.'
            : st.data?.commit?.merge ? 'Fusion sans retouche à la main : les changements fusionnés sont dans leurs propres commits.'
              : 'Aucun fichier changé.';
    list.innerHTML = items.length ? items.map((e) => `<li role="option" data-path="${esc(e.path)}" aria-selected="${e.path === st.sel}" class="${e.path === st.sel ? 'sel' : ''}" title="${esc(e.orig ? `${e.orig} → ${e.path}` : e.path)}">${changeItemHtml(e)}${byFile.has(e.path) ? `<span class="vw-fnd" title="Remarques du relecteur">▲${byFile.get(e.path).filter((f) => !f.dismissed).length}</span>` : ''}</li>`).join('') : `<li class="vw-empty">${empty}</li>`;
    const n = st.scope === 'branch' ? st.data?.commitCount || 0 : 0;
    $('.vw-commits').innerHTML = n ? `<p class="muted small">Dont ${plural(n, 'commit', 'commits')} de la tâche. <button type="button" class="btn small-btn" data-act="by-commit">Voir commit par commit</button></p>` : '';
    list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  }

  async function load(keepSel = true) {
    const seq = ++st.seq;
    try {
      if (st.scope === 'all') st.all = await api.files();
      else if (st.scope === 'branch') st.data = await api.changes('branch');
      else {
        const [log, local] = await Promise.all([api.commits(), api.changes('local')]);
        if (seq !== st.seq) return;
        st.log = log;
        st.local = local;
        const all = steps();
        st.step = pickStep(all, st.step, st.follow);
        st.follow = !all.length || st.step === all[all.length - 1].id;
        st.data = await stepData(st.step);
      }
    } catch (e) {
      if (seq !== st.seq) return;
      list.innerHTML = `<li class="vw-empty error">${esc(e?.message || String(e))}</li>`;
      return;
    }
    if (seq !== st.seq) return;
    const items = entries();
    const prev = st.view;
    if (!keepSel || !items.some((e) => e.path === st.sel)) st.sel = items[0]?.path || null;
    drawList();
    const cur = items.find((e) => e.path === st.sel);
    // À l'actualisation, un fichier dont rien n'a changé n'est pas relu (le défilement reste en place).
    if (keepSel && prev && cur && prev.path === cur.path && prev.sig === sig(cur) && prev.scope === st.scope && prev.step === stepKey()) return;
    showFile();
  }
  const sig = (e) => JSON.stringify([e.code, e.add, e.del, e.orig]);
  const stepKey = () => (st.scope === 'commits' ? st.step : null);

  // Une autre étape : ses fichiers, en gardant le fichier affiché s'il en fait partie (pour le suivre de commit en commit).
  async function selectStep(id) {
    if (!id || id === st.step) return;
    const all = steps();
    if (!all.some((s) => s.id === id)) return;
    st.step = id;
    st.follow = id === all[all.length - 1].id;
    const seq = ++st.seq;
    drawSteps();
    list.innerHTML = '<li class="vw-empty">Chargement…</li>';
    try {
      st.data = await stepData(id);
    } catch (e) {
      if (seq !== st.seq) return;
      st.data = null;
      list.innerHTML = `<li class="vw-empty error">${esc(e?.message || String(e))}</li>`;
      return;
    }
    if (seq !== st.seq) return;
    const items = entries();
    if (!items.some((e) => e.path === st.sel)) st.sel = items[0]?.path || null;
    drawList();
    showFile();
  }
  function stepBy(d) {
    const all = steps();
    const i = all.findIndex((s) => s.id === st.step);
    if (i < 0) return;
    selectStep(all[Math.max(0, Math.min(all.length - 1, i + d))]?.id);
  }

  async function showFile() {
    const e = entries().find((x) => x.path === st.sel);
    const seq = ++st.fileSeq;
    if (!e) {
      head.innerHTML = '';
      const why = st.scope === 'all' ? 'Choisis un fichier à gauche.'
        : st.scope === 'commits' && st.data?.commit?.merge && !entries().length ? 'Fusion sans retouche à la main : rien à montrer pour ce commit.'
          : 'Rien à montrer ici.';
      code.innerHTML = `<p class="vw-note">${why}</p>`;
      st.view = null;
      return;
    }
    const mode = st.scope === 'all' || e.code === 'D' ? (st.scope === 'all' ? 'file' : 'diff') : st.mode;
    const at = where();
    const step = stepKey();
    const lang = languageOf(e.path);
    // « Mettre en forme » : en fichier entier, pour les langages que js-beautify (ou JSON) sait remettre en forme.
    const prettyBtn = mode === 'file' && canBeautify(lang)
      ? '<button type="button" class="btn ghost small-btn" data-act="pretty" aria-pressed="false" title="Remettre le code en forme pour le lire (indentation, une instruction par ligne). Le fichier n’est pas modifié.">Mettre en forme</button>' : '';
    const fileLabel = at.scope === 'commit' ? 'Le fichier tel qu’il était après ce commit' : 'Le fichier tel qu’il est dans le worktree';
    head.innerHTML = `<code class="vw-name">${esc(e.path)}</code>${e.orig ? `<span class="muted small">depuis ${esc(e.orig)}</span>` : ''}${e.code ? `<span class="vw-b ${e.code}">${LABELS[e.code] || e.code}</span>` : ''}
      <span class="vw-grow"></span>${st.scope === 'all' || e.code === 'D' ? '' : `<div class="vw-mode" role="group" aria-label="Affichage"><button type="button" data-mode="diff" aria-pressed="${mode === 'diff'}">Modifications</button><button type="button" data-mode="file" aria-pressed="${mode === 'file'}" title="${fileLabel}">Fichier entier</button></div>`}
      ${prettyBtn}<button type="button" class="btn ghost small-btn" data-act="wrap" aria-pressed="${st.wrap}" title="Couper les lignes longues">Retour à la ligne</button>`;
    code.classList.toggle('wrap', st.wrap);
    code.innerHTML = '<p class="vw-note">Chargement…</p>';
    try {
      const [res, diff] = await Promise.all([
        api.file(e.path, { ...at, mode, orig: e.orig || null, untracked: !!e.untracked }),
        // Fichier entier d'un fichier changé : ses lignes ajoutées sont mises en évidence.
        mode === 'file' && e.code && e.code !== 'N' ? api.file(e.path, { ...at, mode: 'diff', orig: e.orig || null }).catch(() => null) : null,
      ]);
      if (seq !== st.fileSeq) return;
      let html;
      if (res.binary) html = '<p class="vw-note">Fichier binaire : il ne s’affiche pas ici.</p>';
      else if (mode === 'diff') {
        const rows = await colorDiff(diffRows(res.diff), lang);
        if (seq !== st.fileSeq) return;
        html = rows.length ? rowsHtml(rows) : '<p class="vw-note">Aucune différence de contenu (changement de droits ou de fin de ligne).</p>';
      } else if (res.content === '') html = '<p class="vw-note">Fichier vide.</p>';
      else {
        // Mise en forme : choisie par le chef pour ce fichier, sinon d'office pour un code compacté (minifié).
        let text = res.content, note = '';
        const pretty = canBeautify(lang) && (st.pretty.get(e.path) ?? looksMinified(text));
        if (pretty) {
          try {
            text = await beautify(text, lang);
            note = '<p class="vw-note">Code mis en forme pour la lecture : le fichier n’est pas modifié, et ses numéros de ligne ne sont pas ceux du fichier.</p>';
          } catch (err) { note = `<p class="vw-note error">Mise en forme impossible : ${esc(err?.message || String(err))}</p>`; }
        }
        const formatted = text !== res.content;
        // Les lignes ajoutées par le membre restent surlignées, sauf dans un code remis en forme (les lignes ont bougé).
        const added = new Set(!formatted && diff?.diff ? diffRows(diff.diff).filter((r) => r.kind === 'add').map((r) => r.n) : []);
        if (!formatted && e.code === 'N') text.split('\n').forEach((_, i) => added.add(i + 1));
        const rows = await fileRows(text, added, lang);
        if (seq !== st.fileSeq) return;
        html = note + rowsHtml(rows);
        head.querySelector('[data-act=pretty]')?.setAttribute('aria-pressed', String(formatted));
      }
      if (res.truncated) html += '<p class="vw-note">Fichier coupé : il est trop gros pour être affiché en entier ici. Ouvre-le dans VS Code.</p>';
      if (res.deleted) html = `<p class="vw-note">Fichier supprimé : voici sa dernière version.</p>${html}`;
      const mine = byFile.get(e.path);
      code.innerHTML = (mine ? findingsHtml(mine) : '') + html;
      code.scrollTop = 0;
      code.scrollLeft = 0;
      if (mine) markFindings(mine);
      st.view = { path: e.path, sig: sig(e), scope: st.scope, step };
    } catch (err) {
      if (seq !== st.fileSeq) return;
      code.innerHTML = `<p class="vw-note error">${esc(err?.message || String(err))}</p>`;
      st.view = null;
    }
  }

  // Les lignes du fichier visées par une remarque : marquées, et la première demandée (start.line) mise sous les yeux.
  function rowAt(line) {
    for (const tr of code.querySelectorAll('tr')) {
      const n = tr.children[1]?.textContent || tr.children[0]?.textContent;
      if (n === String(line)) return tr;
    }
    return null;
  }
  function markFindings(list) {
    for (const f of list) {
      const tr = f.line ? rowAt(f.line) : null;
      if (!tr) continue;
      tr.classList.add('fnd');
      tr.title = `${SEV[f.severity] || f.severity} : ${f.title}`;
    }
    if (st.goLine) {
      rowAt(st.goLine)?.scrollIntoView({ block: 'center' });
      st.goLine = null;
    }
  }

  function select(p) {
    if (!p || p === st.sel) return;
    st.sel = p;
    list.querySelectorAll('li[data-path]').forEach((li) => { const on = li.dataset.path === p; li.classList.toggle('sel', on); li.setAttribute('aria-selected', String(on)); });
    list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    showFile();
  }
  function step(d) {
    const items = visible();
    if (!items.length) return;
    const i = items.findIndex((e) => e.path === st.sel);
    select(items[Math.max(0, Math.min(items.length - 1, (i < 0 ? -1 : i) + d))].path);
  }
  function setScope(scope) {
    if (scope === st.scope) return;
    st.scope = scope;
    st.filter = '';
    $('.vw-filter').value = '';
    drawTabs();
    drawSteps();
    list.innerHTML = '<li class="vw-empty">Chargement…</li>';
    load(false);
  }

  card.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-path]');
    if (li) { select(li.dataset.path); return; }
    const fl = e.target.closest('.vw-fline');
    if (fl) { rowAt(fl.dataset.line)?.scrollIntoView({ block: 'center' }); return; }
    const s = e.target.closest('li[data-step]');
    if (s) { selectStep(s.dataset.step); return; }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.scope) setScope(b.dataset.scope);
    else if (b.dataset.mode && b.dataset.mode !== st.mode) { st.mode = b.dataset.mode; showFile(); }
    else if (b.dataset.act === 'pretty') { st.pretty.set(st.sel, b.getAttribute('aria-pressed') !== 'true'); showFile(); }
    else if (b.dataset.act === 'wrap') { st.wrap = !st.wrap; code.classList.toggle('wrap', st.wrap); b.setAttribute('aria-pressed', String(st.wrap)); }
    else if (b.dataset.act === 'prev-step') stepBy(-1);
    else if (b.dataset.act === 'next-step') stepBy(1);
    else if (b.dataset.act === 'by-commit') setScope('commits');
    else if (b.dataset.act === 'refresh') load(true);
    else if (b.dataset.act === 'vscode') onVsCode?.();
    else if (b.dataset.act === 'close') onClose?.();
  });
  $('.vw-filter').addEventListener('input', (e) => { st.filter = e.target.value; drawList(); });
  // ↑ ↓ (ou K J) : fichier précédent ou suivant ; ← → : commit précédent ou suivant. Hors du champ de filtre et du code.
  card.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const inFilter = e.target.matches?.('.vw-filter');
    const inCode = !!e.target.closest?.('.vw-code');
    if ((e.key === 'ArrowDown' || (!inFilter && e.key === 'j')) && !inCode) { e.preventDefault(); step(1); }
    else if ((e.key === 'ArrowUp' || (!inFilter && e.key === 'k')) && !inCode) { e.preventDefault(); step(-1); }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && st.scope === 'commits' && !inFilter && !inCode) {
      e.preventDefault();
      stepBy(e.key === 'ArrowLeft' ? -1 : 1);
    }
  });

  drawTabs();
  // Ouverte sur un fichier : il reste choisi s'il fait partie des changements.
  load(!!start?.file);
  $('#vw-title').focus();

  // Le membre travaille : la liste se relit (le fichier affiché aussi, s'il a changé). Pas pendant le parcours du projet.
  let timer = null;
  return {
    refresh() {
      if (st.scope === 'all') return;
      clearTimeout(timer);
      timer = setTimeout(() => { if (card.isConnected) load(true); }, 1500);
    },
  };
}
