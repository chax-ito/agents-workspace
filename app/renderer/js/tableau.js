// Le tableau : toutes les tâches du monde en 2D, sur un seul écran, par-dessus la ville. Pour chacune : où elle en
// est (un état, un bouton pour la suite), la ligne « où j'en suis » du chef, ses dépôts et leurs pull requests,
// ce qui tourne, et ses membres (un clic ouvre leur fiche ; 💤 : en veille, sans session ouverte). Une tâche peut être
// mise en attente (ce qu'elle attend, un rappel) : ses membres s'endorment et elle se range en bas.
//
// api : data() → { tasks, agents, projects } (les listes vivantes de l'interface) ; procCount(task) → nombre de
// processus qui tournent dans ses worktrees ; openMember(id), openTask(tid, { close }) ; setNote(tid, note),
// setWait(tid, { reason, remindAt }), endWait(tid) → promesses ; close(). Renvoie { update } : le panneau se redessine
// quand l'équipe change (sauf pendant une saisie).
import { stateIcon, STATES } from './data.js';
import { ago } from './branches.js';
import { boardOf, TASK_STATUS, isMine, unread, inboxOf, remindChoices } from './inbox.js';
import { noms } from './univers/index.js';

// Le nom du service du support dans l'univers (Mégapole : le Commissariat).
const SVC = noms.services;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const safeColor = (c) => (/^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : '#9AA0A8');
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const whenShort = (ms) => new Date(ms).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const PR_WORD = { OPEN: 'ouverte', MERGED: 'fusionnée', CLOSED: 'fermée' };

// Ce qu'attend une tâche mise de côté, en une ligne (tableau, panneau de la tâche, boîte « À lire ») : la raison,
// depuis quand, le rappel prévu ; une fois « à reprendre », ce qui l'a réveillée (PR fusionnée) ou le rappel.
export function waitText(w, now = Date.now()) {
  if (!w) return '';
  if (w.due) return `${w.event || 'Rappel'} · attendait « ${w.reason} » (${ago(w.since, now)})`;
  return `Attend « ${w.reason} » · ${ago(w.since, now)}${w.remindAt ? ` · rappel ${whenShort(w.remindAt)}` : ''}`;
}

// Le résumé en tête : ce qui attend le chef, puis l'équipe.
export function summaryText(agents, tasks) {
  const { mine, toRead } = inboxOf(agents, tasks);
  const working = agents.filter((a) => a.state === 'working').length;
  const sleeping = agents.filter((a) => a.sleeping).length;
  return [
    mine.length && `${mine.length} à toi`, toRead.length && `${toRead.length} à lire`,
    working && `${working} au travail`, sleeping && `${sleeping} en veille`,
  ].filter(Boolean).join(' · ') || 'Personne pour l’instant';
}

function memberChip(a) {
  const tip = `${a.name} : ${STATES[a.state]?.label || a.state}${a.sleeping ? ', en veille (sa session est fermée)' : ''}${a.action ? ` — ${a.action}` : ''}`;
  const role = a.kind === 'relecteur' ? ' <span class="muted">inspecteur</span>' : a.referent ? ' <span class="tb-lead" aria-hidden="true">★</span>' : '';
  return `<button type="button" class="tb-m ${a.state}${isMine(a) ? ' mine' : unread(a) ? ' new' : ''}" data-act="member" data-id="${esc(a.id)}" title="${esc(tip)}">`
    + `${stateIcon(a.state, 14)}<span>${esc(a.name)}</span>${role}${a.sleeping ? '<span class="tb-zz" aria-label="en veille">💤</span>' : ''}</button>`;
}

function repoChips(task, projects) {
  return (task.worktrees || []).map((w) => {
    const p = projects.find((x) => x.id === w.projectId);
    const pr = w.pr?.number ? ` · PR #${esc(w.pr.number)}${PR_WORD[w.pr.state] ? ` ${PR_WORD[w.pr.state]}` : ''}` : '';
    return `<span class="wt-chip-sm" style="--p:${safeColor(p?.color)}">${esc(p?.name || 'dépôt')}${pr}</span>`;
  }).join('');
}

export function createTableau(m, api) {
  const ui = { note: null, waitFor: null, waitError: '', busy: false, error: '', pending: false };
  m.innerHTML = `<div class="modal-card wide tb" role="dialog" aria-modal="true" aria-labelledby="tb-title">
    <div class="prj-head"><h2 id="tb-title">Tableau des tâches</h2><span class="tb-sum muted small"></span>
      <button type="button" class="icon-btn" data-act="close" aria-label="Fermer le tableau" title="Fermer (Échap)">×</button></div>
    <div class="tb-list"></div>
    <p class="error" role="alert" hidden></p>
    <p class="hint tb-hint">Un clic sur un membre ouvre sa fiche. 💤 : en veille, sans session ouverte ; ta prochaine consigne la rouvre. T ouvre ce tableau.</p></div>`;
  const card = m.querySelector('.tb');
  const list = card.querySelector('.tb-list');

  function rowHtml({ task, members, status }) {
    const { projects } = api.data();
    // « À toi » : répondre à une demande ou une question, ou voir un blocage (le premier de la boîte).
    const first = status === 'mine' ? members.filter(isMine).sort((x, y) => (x.state === 'error') - (y.state === 'error'))[0] : null;
    const st = first?.state === 'error' ? { ...TASK_STATUS.mine, actLabel: 'Voir le blocage' } : TASK_STATUS[status];
    const w = task.wait;
    const procs = api.procCount?.(task) || 0;
    const waitLine = w ? `<p class="tb-waitline${w.due ? ' due' : ''}">${w.due ? '⏰' : '⏸'} ${esc(waitText(w))}</p>` : '';
    const note = ui.note === task.id
      ? `<input class="tb-note-in" type="text" maxlength="200" value="${esc(task.note || '')}" placeholder="Où en est la tâche ? Prochaine étape…" aria-label="Où en est la tâche">`
      : `<button type="button" class="tb-note" data-act="note" title="Modifier : où en est la tâche, en une ligne">${task.note ? esc(task.note) : '<span class="muted">Où en es-tu ? Ajoute une ligne…</span>'}</button>`;
    const waitForm = ui.waitFor === task.id ? `<div class="tb-waitform">
        <input class="tb-reason" type="text" maxlength="120" placeholder="Ce qu’elle attend : relecture de la PR, retour client…" aria-label="Ce que la tâche attend">
        <select class="tb-remind" aria-label="Rappel">${remindChoices().map((c) => `<option value="${c.at ?? ''}">${esc(c.label)}</option>`).join('')}</select>
        <button type="button" class="btn small-btn ok" data-act="wait-ok"${ui.busy ? ' disabled' : ''}>Mettre en attente</button>
        <button type="button" class="btn ghost small-btn" data-act="wait-cancel">Annuler</button>
        <p class="small muted">Ses membres s’endorment tout de suite (sessions fermées, avec ce qu’elles avaient lancé). Une consigne à l’un d’eux la remet au travail.</p>
        ${ui.waitError ? `<p class="error small" role="alert">${esc(ui.waitError)}</p>` : ''}</div>` : '';
    return `<section class="tb-row st-${status}" data-task="${esc(task.id)}" style="--c:${safeColor(task.color)}">
      <div class="tb-top"><span class="tb-dot" aria-hidden="true"></span><strong class="tb-name">${esc(task.name)}</strong>
        <span class="tb-pill ${status}">${esc(st.label)}</span>
        <span class="tb-repos">${repoChips(task, projects)}${procs ? `<span class="tb-procs" title="Processus qui tournent dans ses worktrees">▶ ${procs}</span>` : ''}</span>
        <span class="tb-acts"><button type="button" class="btn small-btn${['answer', 'resume', 'finish'].includes(st.act) ? ' primary' : ''}" data-act="${st.act}">${esc(st.actLabel)}</button>
          ${w ? '<button type="button" class="btn ghost small-btn" data-act="open">Ouvrir</button>' : '<button type="button" class="btn ghost small-btn" data-act="wait" title="Elle attend quelque chose qui ne dépend pas de l’équipe">En attente…</button>'}</span></div>
      ${waitLine}<div class="tb-noteline">${note}</div>${waitForm}
      <div class="tb-members">${members.length ? members.map(memberChip).join('') : '<span class="muted small">Personne pour l’instant.</span>'}</div>
    </section>`;
  }

  let last = '';
  function draw() {
    const { tasks, agents } = api.data();
    const rows = boardOf(tasks, agents);
    const support = agents.filter((a) => a.kind === 'enqueteur');
    const html = (rows.length ? rows.map(rowHtml).join('') : '<p class="empty">Aucune tâche ouverte. « + Tâche » dans la barre du haut en ouvre une.</p>')
      + (support.length ? `<section class="tb-row st-support"><div class="tb-top"><strong class="tb-name">${esc(SVC.commissariat.name)} (support)</strong></div><div class="tb-members">${support.map(memberChip).join('')}</div></section>` : '');
    card.querySelector('.tb-sum').textContent = summaryText(agents, tasks);
    const err = card.querySelector('.error');
    err.hidden = !ui.error;
    err.textContent = ui.error;
    if (html === last) return;
    last = html;
    list.innerHTML = html;
    const input = list.querySelector('.tb-note-in, .tb-reason');
    if (input) { input.focus(); if (input.classList.contains('tb-note-in')) input.select(); }
  }

  // Pendant une saisie, l'équipe peut bouger : le tableau se redessinera à la fin de la saisie.
  function update() {
    if (ui.note || ui.waitFor) { ui.pending = true; return; }
    draw();
  }
  function endEdit() { ui.note = null; ui.waitFor = null; ui.waitError = ''; ui.pending = false; draw(); }

  const run = (p) => Promise.resolve(p).then(() => { ui.error = ''; }, (e) => { ui.error = e?.message || String(e); }).finally(() => draw());

  async function saveNote(tid, value) {
    ui.note = null;
    const task = api.data().tasks.find((t) => t.id === tid);
    if (task && (task.note || '') !== value.trim()) await run(api.setNote(tid, value.trim()));
    else draw();
  }

  async function submitWait(row, tid) {
    const reason = row.querySelector('.tb-reason')?.value.trim() || '';
    const at = row.querySelector('.tb-remind')?.value;
    if (!reason) { ui.waitError = 'Dis en quelques mots ce que la tâche attend.'; last = ''; draw(); return; }
    ui.busy = true;
    try {
      await api.setWait(tid, { reason, remindAt: at ? Number(at) : null });
      ui.busy = false;
      endEdit();
    } catch (e) {
      ui.busy = false;
      ui.waitError = e?.message || String(e);
      last = '';
      draw();
      const r = list.querySelector(`[data-task="${CSS.escape(tid)}"] .tb-reason`);
      if (r) r.value = reason;
    }
  }

  card.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || ui.busy) return;
    const act = b.dataset.act;
    if (act === 'close') { api.close(); return; }
    if (act === 'member') { api.openMember(b.dataset.id); return; }
    const row = b.closest('.tb-row');
    const tid = row?.dataset.task;
    if (!tid) return;
    const members = api.data().agents.filter((a) => a.task === tid);
    // « Clore la tâche » : la clôture se fait depuis le panneau de la tâche (bilan, worktrees à garder ou non).
    if (act === 'open' || act === 'finish') api.openTask(tid);
    else if (act === 'answer') { const a = members.filter(isMine).sort((x, y) => (x.state === 'error') - (y.state === 'error'))[0]; if (a) api.openMember(a.id); }
    else if (act === 'blocked') { const a = members.find((x) => x.state === 'error'); if (a) api.openMember(a.id); }
    else if (act === 'resume') run(api.endWait(tid));
    else if (act === 'note') { ui.note = tid; ui.waitFor = null; draw(); }
    else if (act === 'wait') { ui.waitFor = tid; ui.note = null; ui.waitError = ''; draw(); }
    else if (act === 'wait-cancel') endEdit();
    else if (act === 'wait-ok') submitWait(row, tid);
  });
  card.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t.classList?.contains('tb-note-in')) {
      if (e.key === 'Enter') { e.preventDefault(); saveNote(t.closest('.tb-row').dataset.task, t.value); }
      // Échap annule la saisie sans fermer le tableau.
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endEdit(); }
    } else if (t.classList?.contains('tb-reason') || t.classList?.contains('tb-remind')) {
      if (e.key === 'Enter') { e.preventDefault(); submitWait(t.closest('.tb-row'), t.closest('.tb-row').dataset.task); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endEdit(); }
    }
  });
  // Quitter le champ de la note l'enregistre (un clic ailleurs dans le tableau, par exemple).
  card.addEventListener('focusout', (e) => {
    const t = e.target;
    if (!t.classList?.contains('tb-note-in') || ui.note !== t.closest('.tb-row')?.dataset.task) return;
    saveNote(ui.note, t.value);
  });

  draw();
  card.querySelector('[data-act=close]').focus();
  return { update, reload: update };
}
