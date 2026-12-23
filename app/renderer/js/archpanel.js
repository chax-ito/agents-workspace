// Les archives : ce qui reste des tâches closes. Une liste à filtrer (texte, aussi dans les conversations, période,
// projet, livrées seulement), la fiche d'une tâche (brief, dépôts et pull requests, fichiers changés, relecture,
// membres et leurs comptes rendus, conversations), « Rouvrir » (une nouvelle tâche sur la même branche), et les
// réglages de la place qu'elles prennent (conversations gardées ou non, plafond).
import { markdown } from './markdown.js';
import { ago } from './branches.js';
import { stampHtml } from './relpanel.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const safeColor = (c) => (/^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : '#9AA0A8');
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const size = (b) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} Ko` : `${(b / 1048576).toFixed(1).replace('.', ',')} Mo`);
const money = (v) => `≈ ${(Number(v) || 0).toFixed(2).replace('.', ',')} $`;
const dateOf = (ms) => (ms ? new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const KIND = { referent: 'référent', relecteur: 'relecteur', membre: '' };
const ROLE = { senior: 'Opus', poly: 'Sonnet', junior: 'Haiku' };
const PERIODS = { all: 'Toutes les dates', '7d': '7 derniers jours', '30d': '30 derniers jours', '90d': '3 derniers mois', '365d': '12 derniers mois' };

const prChip = (pr) => (pr?.url ? `<button type="button" class="btn ghost small-btn" data-url="${esc(pr.url)}" title="Ouvrir la pull request">PR #${esc(pr.number || '')}${pr.state === 'MERGED' ? ' ✓ fusionnée' : pr.state === 'CLOSED' ? ' fermée' : ''}</button>` : '');

// api : load(filters), get(id), conversation(id), remove(id), settings(next?), reopen(entry), openUrl(url), projects
// ([{ id, name }]), close(), open (identifiant d'une fiche à ouvrir d'emblée, facultatif), view ('settings' : les
// réglages d'emblée, facultatif).
export function createArchivesPanel(m, api) {
  const ui = { view: api.open ? 'entry' : 'list', q: '', inConv: false, period: 'all', projectId: '', delivered: false, data: null, entry: null, conv: null, convOpen: false, error: '', confirmDel: false, settings: null, busy: false };
  let seq = 0;

  async function load() {
    const n = ++seq;
    try {
      const d = await api.load({ q: ui.q, inConversations: ui.inConv, period: ui.period, projectId: ui.projectId || undefined, delivered: ui.delivered });
      if (n !== seq) return;
      ui.data = d;
      ui.error = '';
    } catch (e) { if (n === seq) ui.error = e?.message || String(e); }
    if (ui.view === 'list') drawList();
  }

  async function openEntry(id) {
    ui.view = 'entry';
    ui.entry = null;
    ui.conv = null;
    ui.convOpen = false;
    ui.confirmDel = false;
    drawEntry();
    try { ui.entry = await api.get(id); ui.error = ''; } catch (e) { ui.error = e?.message || String(e); }
    drawEntry();
  }

  const frame = (title, body, actions) => {
    m.innerHTML = `<div class="modal-card wide prj arc" role="dialog" aria-modal="true" aria-labelledby="arc-title">
      <div class="prj-head">${title}<button type="button" class="icon-btn" data-act="close" aria-label="Fermer">×</button></div>
      ${body}
      <p class="error" role="alert" ${ui.error ? '' : 'hidden'}>${esc(ui.error)}</p>
      <div class="modal-actions prj-actions">${actions}</div></div>`;
    m.querySelectorAll('[data-act=close]').forEach((b) => b.addEventListener('click', () => api.close()));
    m.querySelectorAll('[data-url]').forEach((b) => b.addEventListener('click', () => api.openUrl(b.dataset.url)));
  };

  function drawList() {
    const d = ui.data;
    const rows = (d?.entries || []).map((e) => {
      const files = e.worktrees.reduce((n, w) => n + (w.files?.count || 0), 0);
      const review = e.review?.verdict ? e.review : e.worktrees.find((w) => w.review?.verdict)?.review;
      return `<li><span class="prj-main"><span class="proj-dot" style="--p:${safeColor(e.color)}"></span><strong>${esc(e.name)}</strong>
        ${e.worktrees.map((w) => `<span class="wt-chip-sm" style="--p:${safeColor(w.color)}">${esc(w.project)}</span>`).join('')}
        ${review ? stampHtml({ status: 'done', ...review }, { small: true }) : ''}${e.ticket?.key ? `<span class="arc-ticket">${esc(e.ticket.key)}</span>` : ''}
        <span class="muted small prj-st">Close ${esc(ago(e.closedAt))} · ${plural(e.members.length, 'membre', 'membres')} · ${plural(files, 'fichier changé', 'fichiers changés')}${e.cost ? ` · ${money(e.cost)}` : ''}${e.conv ? ' · conversations gardées' : ''}</span>
        ${e.match ? `<span class="small arc-match">${esc(e.match)}</span>` : ''}</span>
        ${e.worktrees.map((w) => prChip(w.pr)).join('')}<button type="button" class="btn small-btn" data-id="${esc(e.id)}">Ouvrir</button></li>`;
    }).join('');
    const st = d?.stats;
    const projects = api.projects || [];
    frame('<h2 id="arc-title" tabindex="-1">Archives</h2>', `
      <p class="muted">Ce qui reste des tâches closes : une fiche légère par tâche (le code, lui, est dans git et dans les pull requests), et leurs conversations si tu les gardes.</p>
      <form class="arc-filters" role="search">
        <input type="search" name="q" value="${esc(ui.q)}" placeholder="Chercher une tâche, une branche, un fichier, un membre…" aria-label="Chercher dans les archives" autocomplete="off">
        <select name="period" aria-label="Période">${Object.entries(PERIODS).map(([k, v]) => `<option value="${k}" ${k === ui.period ? 'selected' : ''}>${v}</option>`).join('')}</select>
        ${projects.length > 1 ? `<select name="project" aria-label="Projet"><option value="">Tous les projets</option>${projects.map((p) => `<option value="${esc(p.id)}" ${p.id === ui.projectId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}
        <label class="check"><input type="checkbox" name="conv" ${ui.inConv ? 'checked' : ''}> Aussi dans les conversations</label>
        <label class="check"><input type="checkbox" name="delivered" ${ui.delivered ? 'checked' : ''}> Livrées seulement</label>
      </form>
      ${!d ? '<p class="muted small">Chargement…</p>' : d.entries.length ? `<p class="muted small">${plural(d.total, 'tâche archivée', 'tâches archivées')}${d.total > d.entries.length ? ` (les ${d.entries.length} plus récentes)` : ''}</p><ul class="prj-list arc-list">${rows}</ul>`
        : `<p class="muted small">${ui.q || ui.period !== 'all' || ui.projectId || ui.delivered ? 'Aucune archive ne correspond.' : 'Aucune tâche archivée pour l’instant : une tâche close rejoint les archives.'}</p>`}
      ${st ? `<p class="muted small arc-space">Place occupée : ${size(st.indexBytes + st.convBytes)} (fiches ${size(st.indexBytes)}, conversations ${size(st.convBytes)} sur ${d.settings.maxMB} Mo au plus)${d.settings.keepConversations ? '' : ' · conversations non gardées'}</p>` : ''}`,
    '<button type="button" class="btn ghost small-btn" data-act="settings">Réglages des archives</button><span class="grow"></span><button type="button" class="btn" data-act="close">Fermer</button>');
    const f = m.querySelector('form.arc-filters');
    let t = null;
    f.q.addEventListener('input', () => { ui.q = f.q.value; clearTimeout(t); t = setTimeout(load, 250); });
    f.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(t); load(); });
    f.period.addEventListener('change', () => { ui.period = f.period.value; load(); });
    f.project?.addEventListener('change', () => { ui.projectId = f.project.value; load(); });
    f.conv.addEventListener('change', () => { ui.inConv = f.conv.checked; load(); });
    f.delivered.addEventListener('change', () => { ui.delivered = f.delivered.checked; load(); });
    m.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => openEntry(b.dataset.id)));
    m.querySelector('[data-act=settings]').addEventListener('click', openSettings);
    if (document.activeElement === document.body || !m.contains(document.activeElement)) setTimeout(() => f.q.focus(), 30);
  }

  function memberHtml(p) {
    const kind = KIND[p.kind] || '';
    return `<li class="arc-m"><div><strong>${esc(p.name)}</strong> <span class="muted small">${esc(ROLE[p.role] || p.role || '')}${kind ? ` · ${kind}` : ''}${p.project ? ` · ${esc(p.project)}` : ''}${p.cost ? ` · ${money(p.cost)}` : ''}</span></div>
      <p class="small">${esc(p.mission)}</p>
      ${p.report ? `<details><summary>Son dernier compte rendu${p.summary ? ` : ${esc(p.summary)}` : ''}</summary><div class="req-full md">${markdown(p.report)}</div></details>` : p.summary ? `<p class="muted small">${esc(p.summary)}</p>` : ''}</li>`;
  }

  function convHtml(members) {
    if (!members?.length) return '<p class="muted small">Aucune conversation.</p>';
    const line = (e) => {
      const when = e.t ? `<span class="muted small">${new Date(e.t).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</span> ` : '';
      if (e.kind === 'chef') return `<li class="arc-c chef">${when}<strong>Toi${e.from ? ` (via ${esc(e.from)})` : ''} :</strong><div class="md">${markdown(e.text || '')}</div></li>`;
      if (e.kind === 'say') return `<li class="arc-c say">${when}<div class="md">${markdown(e.text || '')}</div></li>`;
      if (e.kind === 'end') return `<li class="arc-c end">${when}<span class="muted small">${e.outcome === 'error' ? 'Erreur' : 'Fin du tour'} : ${esc(e.text || '')}</span></li>`;
      if (e.kind === 'ask') return `<li class="arc-c ask">${when}<span class="muted small">Demande : ${esc(e.tool || '')} ${esc(e.detail || '')}</span></li>`;
      return '';
    };
    return members.map((p) => `<details class="arc-conv"><summary><strong>${esc(p.name)}</strong> <span class="muted small">${plural((p.entries || []).length, 'entrée', 'entrées')}</span></summary><ul>${(p.entries || []).map(line).join('')}</ul></details>`).join('');
  }

  function drawEntry() {
    const e = ui.entry;
    const back = '<button type="button" class="btn ghost small-btn" data-act="back">‹ Archives</button>';
    if (!e) { frame(`${back}<h2 id="arc-title" tabindex="-1">Archive</h2>`, '<p class="muted small">Chargement…</p>', '<button type="button" class="btn" data-act="close">Fermer</button>'); wireEntry(); return; }
    const wts = (e.worktrees || []).map((w) => `<li class="prj-wt"><div class="prj-row"><span class="prj-main"><span class="proj-dot" style="--p:${safeColor(w.color)}"></span><strong>${esc(w.project)}</strong> · <code>${esc(w.branch)}</code>
        <span class="muted small prj-st">${plural(w.commits || 0, 'commit', 'commits')}${w.files ? ` · ${plural(w.files.count, 'fichier changé', 'fichiers changés')} · +${w.files.add} −${w.files.del}` : ''}</span></span>${prChip(w.pr)}${w.review?.verdict ? stampHtml({ status: 'done', ...w.review }, { small: true }) : ''}</div>
        ${w.files?.list?.length ? `<details><summary class="small">Fichiers changés</summary><ul class="arc-files">${w.files.list.map((p) => `<li><code>${esc(p)}</code></li>`).join('')}${w.files.count > w.files.list.length ? `<li class="muted small">… et ${w.files.count - w.files.list.length} autres</li>` : ''}</ul></details>` : ''}
        ${w.review?.findings?.length ? `<details><summary class="small">Remarques du relecteur (${w.review.findings.length})</summary><ul class="arc-files">${w.review.findings.map((f) => `<li class="small">${esc(f.severity === 'bloquant' ? 'Bloquant' : f.severity === 'a_voir' ? 'À voir' : 'Détail')} · <code>${esc(f.file)}${f.line ? `:${f.line}` : ''}</code> — ${esc(f.title)}${f.dismissed ? ' (écartée)' : f.sent ? ' (envoyée)' : ''}</li>`).join('')}</ul></details>` : ''}</li>`).join('');
    // La relecture de la tâche (tous ses dépôts ensemble ; une archive ancienne la garde par dépôt, ci-dessus).
    const rv = e.review?.verdict ? e.review : null;
    const sev = (x) => (x === 'bloquant' ? 'Bloquant' : x === 'a_voir' ? 'À voir' : 'Détail');
    const relHtml = rv ? `<section><h3>Relecture ${stampHtml({ status: 'done', ...rv }, { small: true })}</h3>${rv.findings?.length
      ? `<ul class="arc-files">${rv.findings.map((x) => `<li class="small">${sev(x.severity)} · ${x.project ? `${esc(x.project)} › ` : ''}<code>${esc(x.file)}${x.line ? `:${x.line}` : ''}</code> — ${esc(x.title)}${x.dismissed ? ' (écartée)' : x.sent ? ' (envoyée)' : ''}</li>`).join('')}</ul>`
      : '<p class="muted small">Aucune remarque.</p>'}</section>` : '';
    const convBlock = e.conv
      ? ui.convOpen ? (ui.conv ? convHtml(ui.conv) : '<p class="muted small">Lecture…</p>') : '<button type="button" class="btn small-btn" data-act="conv">Lire les conversations</button>'
      : `<p class="muted small">${e.convPruned ? 'Ses conversations ont été effacées pour rester sous le plafond des archives.' : 'Les conversations n’ont pas été gardées.'}</p>`;
    frame(`${back}<h2 id="arc-title" tabindex="-1">${esc(e.name)}</h2>`, `
      <p class="muted small">Ouverte le ${esc(dateOf(e.createdAt))}, close le ${esc(dateOf(e.closedAt))}${e.cost ? ` · consommation ${money(e.cost)}` : ''} · branche <code>${esc(e.branch)}</code>${e.ticket?.key ? ` · ticket ${e.ticket.url ? `<button type="button" class="btn ghost small-btn" data-url="${esc(e.ticket.url)}">${esc(e.ticket.key)}</button>` : esc(e.ticket.key)}` : ''}</p>
      ${e.brief ? `<section><h3>Brief</h3><pre class="req-full tk-brief">${esc(e.brief)}</pre></section>` : ''}
      <section><h3>Dépôts</h3><ul class="prj-list">${wts || '<li class="muted small">Aucun worktree.</li>'}</ul></section>
      ${relHtml}
      <section><h3>Membres (${(e.members || []).length})</h3><ul class="arc-members">${(e.members || []).map(memberHtml).join('') || '<li class="muted small">Personne.</li>'}</ul></section>
      <section><h3>Conversations</h3>${convBlock}</section>`,
    `${ui.confirmDel ? '<span class="warn small">Supprimer cette archive et ses conversations ?</span><button type="button" class="btn danger small-btn" data-act="del-go">Supprimer</button><button type="button" class="btn ghost small-btn" data-act="del-no">Annuler</button>'
      : '<button type="button" class="btn ghost small-btn danger" data-act="del">Supprimer l’archive</button>'}<span class="grow"></span>
      <button type="button" class="btn small-btn" data-act="reopen" title="Une nouvelle tâche sur la même branche, avec le même brief">Rouvrir une tâche</button><button type="button" class="btn" data-act="close">Fermer</button>`);
    wireEntry();
  }

  function wireEntry() {
    m.querySelector('[data-act=back]')?.addEventListener('click', () => { ui.view = 'list'; ui.error = ''; drawList(); load(); });
    m.querySelector('[data-act=conv]')?.addEventListener('click', async () => {
      ui.convOpen = true;
      drawEntry();
      try { ui.conv = await api.conversation(ui.entry.id); } catch (e) { ui.error = e?.message || String(e); ui.convOpen = false; }
      drawEntry();
    });
    m.querySelector('[data-act=del]')?.addEventListener('click', () => { ui.confirmDel = true; drawEntry(); });
    m.querySelector('[data-act=del-no]')?.addEventListener('click', () => { ui.confirmDel = false; drawEntry(); });
    m.querySelector('[data-act=del-go]')?.addEventListener('click', async () => {
      try { await api.remove(ui.entry.id); ui.view = 'list'; ui.error = ''; drawList(); load(); } catch (e) { ui.error = e?.message || String(e); drawEntry(); }
    });
    m.querySelector('[data-act=reopen]')?.addEventListener('click', () => api.reopen(ui.entry));
    setTimeout(() => { if (!m.contains(document.activeElement)) m.querySelector('#arc-title')?.focus(); }, 30);
  }

  async function openSettings() {
    ui.view = 'settings';
    try { ui.settings = await api.settings(); } catch (e) { ui.error = e?.message || String(e); }
    drawSettings();
  }
  function drawSettings() {
    const s = ui.settings?.settings || { keepConversations: true, maxMB: 50 };
    const st = ui.settings?.stats;
    frame('<button type="button" class="btn ghost small-btn" data-act="back">‹ Archives</button><h2 id="arc-title" tabindex="-1">Réglages des archives</h2>', `
      <p class="muted">Les archives sont sur ce poste, dans les données du Bureau. Une fiche pèse quelques Ko ; les conversations, compressées, une dizaine de Ko par membre.</p>
      ${st ? `<p class="small">${plural(st.count, 'tâche archivée', 'tâches archivées')} · fiches ${size(st.indexBytes)} · conversations ${size(st.convBytes)} (${plural(st.withConv, 'tâche', 'tâches')})</p>` : ''}
      <form class="arc-set">
        <label class="check"><input type="checkbox" name="keep" ${s.keepConversations ? 'checked' : ''}> Garder les conversations des membres</label>
        <label>Place maximale des conversations (Mo)<input type="number" name="max" min="5" max="2000" step="5" value="${esc(s.maxMB)}"></label>
        <p class="muted small">Au-delà, les plus anciennes conversations sont effacées ; les fiches restent toujours.</p>
      </form>`,
    '<span class="grow"></span><button type="button" class="btn primary" data-act="save">Enregistrer</button>');
    m.querySelector('[data-act=back]').addEventListener('click', () => { ui.view = 'list'; ui.error = ''; drawList(); load(); });
    m.querySelector('[data-act=save]').addEventListener('click', async () => {
      const f = m.querySelector('form.arc-set');
      try { ui.settings = await api.settings({ keepConversations: f.keep.checked, maxMB: Number(f.max.value) }); ui.error = ''; } catch (e) { ui.error = e?.message || String(e); }
      ui.view = 'list';
      drawList();
      load();
    });
  }

  if (api.open) openEntry(api.open); else if (api.view === 'settings') openSettings(); else drawList();
  load();
  return {
    // Une archive ajoutée ou supprimée ailleurs : la liste se relit.
    reload() { if (ui.view === 'list') load(); },
  };
}
