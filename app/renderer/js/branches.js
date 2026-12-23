// Suivi des branches : tous les worktrees d'un projet en un seul arbre. Le tronc est la branche principale
// (origin/main) ; chaque worktree en part là où il a quitté main (plus main a avancé depuis, plus il part tôt, à
// gauche), avec ses commits, et finit par une feuille : son nom, sa tâche, ses membres, et seulement les signaux qui
// comptent (retard, à pousser, fichiers en cours, conflit, pull request). Un clic sur une feuille donne le détail et
// les actions : voir le code, livrer, ouvrir la PR ou la tâche.
import { STATES } from './data.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const safeColor = (c) => (/^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : '#9AA0A8');
const cut = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));

// « à l'instant », « il y a 5 min », « il y a 3 h », « il y a 2 j », puis la date.
export function ago(ms, now = Date.now()) {
  if (!ms) return '';
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return 'à l’instant';
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  if (s < 30 * 86400) return `il y a ${Math.round(s / 86400)} j`;
  return `le ${new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

const hasConflicts = (r) => !!(r.conflicts?.length || (r.pr?.state === 'OPEN' && r.pr.mergeable === 'CONFLICTING'));
const toPush = (r) => (r.upstream ? r.vsUpstream?.ahead || 0 : r.vsMain?.ahead || 0);

// ---------- L'état d'une branche ----------
// fail : bloquée (conflit, vérifications en échec, changements demandés, PR fermée, branche disparue) ;
// warn : à reprendre (en retard sur main, à pousser, dossier introuvable) ; ok : en ordre ; merged ; idle : rien encore.
export function branchState(r) {
  const pr = r.pr;
  if (pr?.state === 'MERGED') return 'merged';
  if (!r.branchExists || hasConflicts(r) || pr?.state === 'CLOSED' || pr?.checks?.failed || pr?.review === 'CHANGES_REQUESTED' || (r.upstream && !r.vsUpstream)) return 'fail';
  if (!r.exists || (r.vsMain?.behind ?? 0) > 0 || toPush(r) > 0 || r.vsUpstream?.behind) return 'warn';
  return (r.vsMain?.ahead ?? 0) > 0 || r.files ? 'ok' : 'idle';
}

// Les signaux d'une feuille, seulement ceux qui demandent quelque chose : [classe, texte, explication].
export function badges(r) {
  const out = [];
  const pr = r.pr;
  if (hasConflicts(r)) out.push(['fail', '⚡', `Conflit avec ${r.main || 'main'}${r.conflicts?.length ? ` : ${r.conflicts.join(', ')}` : ''}`]);
  const behind = r.vsMain?.behind ?? 0;
  if (behind && pr?.state !== 'MERGED') out.push(['warn', `↓${behind}`, `${plural(behind, 'nouveauté', 'nouveautés')} sur ${r.main || 'main'} depuis le départ de la branche`]);
  const push = toPush(r);
  if (push && pr?.state !== 'MERGED') out.push(['warn', `↑${push}`, r.upstream ? `${plural(push, 'commit', 'commits')} à pousser` : 'Jamais poussée']);
  if (r.vsUpstream?.behind) out.push(['warn', `⇣${r.vsUpstream.behind}`, `${plural(r.vsUpstream.behind, 'commit', 'commits')} à récupérer du remote`]);
  if (r.files) out.push(['info', `✎${r.files}`, plural(r.files, 'fichier en cours (non commité)', 'fichiers en cours (non commités)')]);
  if (!r.exists) out.push(['warn', '⌂', 'Dossier du worktree introuvable']);
  if (pr) {
    const c = pr.checks || {};
    const [cls, icon, what] = pr.state === 'MERGED' ? ['merged', '✓', 'fusionnée'] : pr.state === 'CLOSED' ? ['fail', '✕', 'fermée']
      : c.failed ? ['fail', '✗', `${plural(c.failed, 'vérification', 'vérifications')} en échec`]
        : pr.review === 'CHANGES_REQUESTED' ? ['fail', '✎', 'changements demandés']
          : pr.isDraft ? ['muted', '◌', 'brouillon']
            : c.pending ? ['info', '…', `${c.pending} vérification${c.pending > 1 ? 's' : ''} en cours`]
              : pr.review === 'APPROVED' ? ['ok', '✓', 'approuvée'] : pr.review === 'REVIEW_REQUIRED' ? ['info', '👁', 'revue attendue'] : ['ok', '●', 'ouverte'];
    out.push([`pr ${cls}`, `#${pr.number} ${icon}`, `PR #${pr.number} ${what} : ${pr.title}`]);
  }
  if (!out.length) out.push((r.vsMain?.ahead ?? 0) > 0 ? ['ok', '✓', 'À jour, rien à faire'] : ['muted', '–', 'Aucun commit pour l’instant']);
  return out;
}

// Le détail d'une branche en quelques phrases, ce qui bloque d'abord.
export function detailLines(r) {
  const out = [];
  const pr = r.pr;
  if (hasConflicts(r)) out.push(['fail', `⚡ Conflit avec ${r.main || 'main'}${r.conflicts?.length ? ` sur ${r.conflicts.join(', ')}` : ''}`]);
  if (pr?.checks?.failed) out.push(['fail', `✗ ${plural(pr.checks.failed, 'vérification', 'vérifications')} en échec${pr.checks.failing?.length ? ` (${pr.checks.failing.join(', ')})` : ''}`]);
  if (pr?.review === 'CHANGES_REQUESTED' && pr.state === 'OPEN') out.push(['fail', 'Revue : changements demandés']);
  const behind = r.vsMain?.behind ?? 0;
  if (behind && pr?.state !== 'MERGED') out.push(['warn', `↓ ${plural(behind, 'nouveauté', 'nouveautés')} sur ${r.main || 'main'} à intégrer`]);
  const push = toPush(r);
  if (push && pr?.state !== 'MERGED') out.push(['warn', r.upstream ? `↑ ${plural(push, 'commit', 'commits')} à pousser` : '↑ Jamais poussée']);
  if (r.files) out.push(['info', `✎ ${plural(r.files, 'fichier en cours', 'fichiers en cours')}`]);
  if (pr) out.push([pr.state === 'MERGED' ? 'merged' : '', `PR #${pr.number} ${pr.state === 'MERGED' ? 'fusionnée' : pr.state === 'CLOSED' ? 'fermée' : pr.isDraft ? 'en brouillon' : 'ouverte'} : « ${cut(pr.title, 60)} »`]);
  out.push(['', `${plural(r.vsMain?.ahead ?? 0, 'commit', 'commits')} sur la branche${r.last ? ` · dernier : « ${cut(r.last.subject, 50)} », ${ago(r.last.at)}` : ''}`]);
  return out;
}

// ---------- L'arbre d'un projet ----------
// Où une branche quitte le tronc : à droite (la tête de main) si main n'a pas bougé depuis, plus à gauche s'il a
// avancé (échelle logarithmique : 1, 10 ou 100 nouveautés restent lisibles).
export const forkOffset = (behind) => (behind > 0 ? Math.min(400, 40 + 52 * Math.log2(behind + 1)) : 0);
const T = { x0: 30, end: 500, y: 34, lane0: 94, gap: 54, leaf: 560, dots: 7 };

// Ordre des feuilles : les worktrees des tâches d'abord, ceux qui sont partis le plus tôt en haut.
export const treeOrder = (rows) => [...rows].sort((a, b) => (a.kind === 'kept') - (b.kind === 'kept') || (b.vsMain?.behind ?? 0) - (a.vsMain?.behind ?? 0) || String(a.branch).localeCompare(String(b.branch)));

function treeHtml(p, selected) {
  const rows = treeOrder(p.rows);
  const H = rows.length ? T.lane0 + (rows.length - 1) * T.gap + 32 : 64;
  const W = T.leaf + 8;
  const svg = [];
  const leaves = [];
  // Le tronc : la branche principale, de son passé (à gauche) à sa tête (à droite).
  svg.push(`<line class="tr-trunk" x1="${T.x0}" y1="${T.y}" x2="${T.end}" y2="${T.y}"/><circle class="tr-head" cx="${T.end}" cy="${T.y}" r="7"><title>Tête de ${esc(rows.find((r) => r.main)?.main || p.base || 'main')}</title></circle>`);
  svg.push(`<text class="tr-now" x="${T.end}" y="${T.y - 14}" text-anchor="middle">maintenant</text>`);
  rows.forEach((r, i) => {
    const y = T.lane0 + i * T.gap;
    const behind = r.vsMain?.behind ?? 0, ahead = r.vsMain?.ahead ?? 0;
    const state = branchState(r);
    const color = state === 'merged' ? 'var(--merged-ink)' : safeColor(r.kind === 'task' ? r.taskColor : p.color);
    const fx = T.end - forkOffset(behind);
    const sel = selected === r.path;
    // La branche : elle quitte le tronc, descend sur sa ligne, puis file jusqu'à sa feuille.
    if (r.branchExists && r.vsMain) {
      svg.push(`<circle class="tr-fork" cx="${fx}" cy="${T.y}" r="4.5"/>`);
      svg.push(`<path class="tr-branch${ahead ? '' : ' empty'}${sel ? ' sel' : ''}" style="stroke:${color}" d="M${fx},${T.y} L${fx},${y - 16} Q${fx},${y} ${fx + 16},${y} L${T.leaf},${y}"/>`);
      // Ses commits, serrés contre la feuille ; les derniers non poussés sont creux.
      const n = Math.min(ahead, T.dots);
      const local = Math.min(toPush(r), n);
      for (let k = 0; k < n; k++) {
        const cx = T.leaf - 18 - (n - 1 - k) * 17;
        if (cx < fx + 20) continue;
        const hollow = k >= n - local;
        svg.push(`<circle class="tr-commit${hollow ? ' local' : ''}" style="${hollow ? `stroke:${color}` : `fill:${color}`}" cx="${cx}" cy="${y}" r="6"/>`);
      }
      if (ahead > T.dots) svg.push(`<text class="tr-more" x="${T.leaf - 18 - T.dots * 17 - 4}" y="${y + 4}" text-anchor="end">+${ahead - T.dots}</text>`);
    } else {
      svg.push(`<line class="tr-branch gone" x1="${T.leaf - 60}" y1="${y}" x2="${T.leaf}" y2="${y}"/>`);
    }
    const who = (r.members || []).map((m) => `<span class="tr-who" style="--s:${STATES[m.state]?.color || '#9AA0A8'}" title="${esc(`${m.name} : ${STATES[m.state]?.label || ''}`)}">${esc(m.name[0])}</span>`).join('');
    const owner = r.kind === 'task' ? esc(cut(r.taskName, 26)) : 'conservé';
    const tags = badges(r).map(([cls, t, title]) => `<span class="tr-b ${cls}" title="${esc(title)}">${esc(t)}</span>`).join('');
    leaves.push(`<button type="button" class="tr-leaf ${state}${sel ? ' sel' : ''}" data-leaf="${esc(r.path)}" style="top:${y - 17}px;left:${T.leaf}px;--c:${color}" aria-pressed="${sel}"
        title="${esc(`${r.branch || ''} — clic pour le détail`)}"><span class="tr-name">${esc(cut(r.branch || '(HEAD détachée)', 34))}</span><span class="tr-owner">${owner}</span>${who ? `<span class="tr-whos">${who}</span>` : ''}<span class="tr-bs">${tags}</span></button>`);
  });
  const label = `<span class="tr-trunk-label">${esc(rows.find((r) => r.main)?.main || (p.base ? `origin/${p.base}` : 'main'))}</span>`;
  return `<div class="tr-tree" style="height:${H}px;min-width:${W + 420}px">${label}<svg class="tr-svg" width="${W}" height="${H}" aria-hidden="true">${svg.join('')}</svg>${leaves.join('')}</div>`;
}

function projectHtml(p, gh, busy, selected) {
  const notes = [];
  if (!p.remote) notes.push('pas de remote « origin »');
  else if (!p.isGitHub) notes.push('remote hors GitHub : pas de suivi des PR');
  else if (!gh.installed || !gh.loggedIn) notes.push(`PR non suivies : ${gh.installed ? 'lance « gh auth login »' : 'installe GitHub CLI (gh)'}`);
  if (p.prError) notes.push(`PR illisibles : ${cut(p.prError.split('\n')[0], 80)}`);
  if (p.error) notes.push(p.error);
  const fetched = p.baseStatus?.lastFetch ? `récupéré ${ago(p.baseStatus.lastFetch)}` : 'jamais récupéré';
  return `<section class="tr-proj" data-p="${esc(p.id)}">
    <header class="tr-proj-head"><span class="prj-dot" style="--project:${safeColor(p.color)}"></span><h3>${esc(p.name)}</h3>
      <span class="muted small">${p.rows.length ? plural(p.rows.length, 'worktree', 'worktrees') : 'aucun worktree'}${p.remote ? ` · ${fetched}` : ''}</span>
      ${notes.length ? `<span class="tr-note" title="${esc(notes.join(' · '))}">ⓘ ${esc(notes[0])}</span>` : ''}<span class="grow"></span>
      ${p.remote ? `<button type="button" class="btn ghost small-btn" data-act="fetch" data-p="${esc(p.id)}" ${busy ? 'disabled' : ''} title="git fetch : récupère les nouveautés du remote. Rien n’est modifié dans tes branches ni tes worktrees.">${busy ? 'Récupération…' : '⟳ Récupérer'}</button>` : ''}</header>
    ${p.rows.length ? `<div class="tr-scroll">${treeHtml(p, selected)}</div>` : ''}</section>`;
}

// Le détail de la feuille choisie : quelques phrases et les actions.
function detailHtml(r, p) {
  const lines = detailLines(r).map(([cls, t]) => `<li class="${cls}">${esc(t)}</li>`).join('');
  const acts = [
    r.pr?.number ? `<button type="button" class="btn small-btn" data-act="pr" data-p="${esc(p.id)}" data-n="${r.pr.number}">PR #${r.pr.number} ↗</button>` : '',
    r.kind === 'task' ? `<button type="button" class="btn small-btn" data-act="review" data-w="${esc(r.worktreeId)}">Voir le code</button><button type="button" class="btn small-btn" data-act="deliver" data-w="${esc(r.worktreeId)}"${r.delivering ? ' disabled' : ''}>${r.delivering ? 'Livraison…' : 'Livrer'}</button><button type="button" class="btn ghost small-btn" data-act="task" data-t="${esc(r.taskId)}">Tâche</button>`
      : `<button type="button" class="btn ghost small-btn" data-act="project" data-p="${esc(p.id)}">Projet</button>`,
  ].join('');
  return `<div class="tr-detail-head"><b>${esc(r.branch || '')}</b><span class="muted small">${esc(r.kind === 'task' ? `${r.taskName}${r.members?.length ? ` · ${r.members.map((m) => m.name).join(', ')}` : ''}` : 'worktree conservé')}</span><span class="grow"></span>${acts}
      <button type="button" class="icon-btn" data-act="unselect" aria-label="Fermer le détail">×</button></div><ul class="tr-detail-lines">${lines}</ul>`;
}

// Les tuiles du haut : combien de worktrees, de PR ouvertes, et ce qui demande de l'attention.
export function summary(data) {
  const rows = data.projects.flatMap((p) => p.rows);
  const open = rows.filter((r) => r.pr?.state === 'OPEN');
  const tiles = [['', rows.length, rows.length > 1 ? 'worktrees' : 'worktree'], [open.length ? 'ok' : 'muted', open.length, open.length > 1 ? 'PR ouvertes' : 'PR ouverte']];
  const blocked = rows.filter((r) => branchState(r) === 'fail').length;
  const behind = rows.filter((r) => r.vsMain?.behind && r.pr?.state !== 'MERGED').length;
  const push = rows.filter((r) => toPush(r) > 0 && r.pr?.state !== 'MERGED').length;
  if (blocked) tiles.push(['danger', blocked, blocked > 1 ? 'bloquées' : 'bloquée']);
  if (behind) tiles.push(['warn', behind, 'en retard sur main']);
  if (push) tiles.push(['warn', push, 'à pousser']);
  return tiles;
}

// m : la modale du Bureau. api : load() (tout le suivi), fetch(projectId) (récupère puis relit un projet),
// openPr(projectId, number), review(worktreeId), deliver(worktreeId), task(taskId), project(projectId), close().
export function createBranches(m, api) {
  m.innerHTML = `<div class="modal-card viewer branches" role="dialog" aria-modal="true" aria-labelledby="br-title">
    <header class="vw-head">
      <div class="vw-titles"><h2 id="br-title" tabindex="-1">Branches</h2><p class="muted small">L’arbre de tes worktrees : chacun part de la branche principale là où il l’a quittée.</p></div>
      <div class="bg-tiles" aria-live="polite"></div>
      <div class="vw-tools"><button type="button" class="btn small-btn" data-act="refresh">Actualiser</button>
        <button type="button" class="icon-btn" data-act="close" aria-label="Fermer">×</button></div>
    </header>
    <div class="br-body"><p class="tr-legend muted small"><span><i class="lg-dot"></i>commit</span><span><i class="lg-dot hollow"></i>à pousser</span>
      <span><b class="tr-b warn">↓</b>en retard sur main</span><span><b class="tr-b warn">↑</b>à pousser</span><span><b class="tr-b info">✎</b>fichiers en cours</span><span><b class="tr-b fail">⚡</b>conflit</span><span><b class="tr-b pr ok">#</b>pull request</span></p>
      <div class="br-projects"><p class="vw-note">Lecture des branches et des pull requests…</p></div></div>
    <footer class="tr-detail" hidden></footer></div>`;
  const card = m.querySelector('.branches');
  const host = card.querySelector('.br-projects');
  const detail = card.querySelector('.tr-detail');
  const st = { data: null, busy: new Set(), seq: 0, selected: null };

  const find = (path) => {
    for (const p of st.data?.projects || []) { const r = p.rows.find((x) => x.path === path); if (r) return { p, r }; }
    return null;
  };
  function draw() {
    const d = st.data;
    if (!d) return;
    card.querySelector('.bg-tiles').innerHTML = summary(d).map(([cls, n, t]) => `<div class="bg-tile ${cls}"><b>${n}</b><span>${esc(t)}</span></div>`).join('');
    host.innerHTML = d.projects.length ? d.projects.map((p) => projectHtml(p, d.gh, st.busy.has(p.id), st.selected)).join('')
      : '<p class="vw-note">Aucun projet branché. Branche un dépôt depuis « Projets » ou en créant une tâche.</p>';
    const f = st.selected && find(st.selected);
    if (!f) st.selected = null;
    detail.hidden = !f;
    detail.innerHTML = f ? detailHtml(f.r, f.p) : '';
  }

  async function load() {
    const seq = ++st.seq;
    card.querySelector('[data-act=refresh]').disabled = true;
    try {
      const data = await api.load();
      if (seq !== st.seq || !card.isConnected) return;
      st.data = data;
      draw();
    } catch (e) {
      if (seq === st.seq) host.innerHTML = `<p class="vw-note error">${esc(e?.message || String(e))}</p>`;
    } finally { if (seq === st.seq) card.querySelector('[data-act=refresh]').disabled = false; }
  }

  async function fetchProject(pid) {
    if (st.busy.has(pid) || !st.data) return;
    st.busy.add(pid);
    draw();
    let next = null, error = null;
    try { next = await api.fetch(pid); } catch (e) { error = e?.message || String(e); }
    st.busy.delete(pid);
    if (!card.isConnected || !st.data) return;
    st.data.projects = st.data.projects.map((p) => (p.id !== pid ? p : next || { ...p, error }));
    draw();
  }

  card.addEventListener('click', (e) => {
    const leaf = e.target.closest('[data-leaf]');
    if (leaf) {
      st.selected = st.selected === leaf.dataset.leaf ? null : leaf.dataset.leaf;
      draw();
      if (st.selected) card.querySelector(`[data-leaf="${CSS.escape(st.selected)}"]`)?.focus();
      return;
    }
    const b = e.target.closest('button[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'refresh') load();
    else if (act === 'close') api.close();
    else if (act === 'unselect') { st.selected = null; draw(); }
    else if (act === 'fetch') fetchProject(b.dataset.p);
    else if (act === 'pr') api.openPr(b.dataset.p, Number(b.dataset.n));
    else if (act === 'review') api.review(b.dataset.w);
    else if (act === 'deliver') api.deliver(b.dataset.w);
    else if (act === 'task') api.task(b.dataset.t);
    else if (act === 'project') api.project(b.dataset.p);
  });
  card.querySelector('#br-title').focus();
  load();
  return { reload: load };
}
