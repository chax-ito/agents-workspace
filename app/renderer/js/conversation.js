// Fil de la conversation avec un membre (sa fiche) et son avancement : ce que le chef lui a
// écrit, ses messages (en Markdown), ses étapes de travail regroupées, ses demandes et la décision prise, la fin de
// chaque tour. Le fil est découpé en blocs : seuls ceux qui changent sont redessinés (la sélection de texte et les
// groupes dépliés restent en place pendant qu'il travaille).
import { STATES, stateIcon } from './data.js';
import { markdown } from './markdown.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hhmm = (t) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
export const KEEP = 600;

// Le fil est recalculé à chaque mise à jour du membre : le rendu Markdown de chaque texte est gardé en mémoire.
const rendered = new Map();
function md(text) {
  let html = rendered.get(text);
  if (html === undefined) {
    html = markdown(text);
    rendered.set(text, html);
    if (rendered.size > 1500) rendered.delete(rendered.keys().next().value);
  }
  return html;
}

// « 14:32 », « hier 14:32 » ou « 12 nov. 14:32 ».
export function timeLabel(t, now = Date.now()) {
  const d = new Date(t);
  if (d.toDateString() === new Date(now).toDateString()) return hhmm(t);
  if (d.toDateString() === new Date(now - 86400000).toDateString()) return `hier ${hhmm(t)}`;
  return `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} ${hhmm(t)}`;
}
// « 40 s », « 8 min », « 1 h 05 ».
export function duration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

// Ajoute des entrées reçues à celles déjà connues, sans doublon (une entrée peut arriver par l'événement et par la lecture).
export function mergeEntries(list, more) {
  const seen = new Set(list.map((e) => e.id));
  const out = [...list, ...more.filter((e) => e && e.id && !seen.has(e.id) && seen.add(e.id))];
  return out.length > KEEP ? out.slice(-KEEP) : out;
}

// Le tour en cours (ou le dernier) : depuis le dernier message du chef, nombre d'actions, fin éventuelle.
export function turnStats(entries) {
  let i = entries.length - 1;
  while (i >= 0 && entries[i].kind !== 'chef') i--;
  const turn = entries.slice(i + 1);
  const end = turn.filter((e) => e.kind === 'end').pop() || null;
  return { start: i >= 0 ? entries[i].t : null, steps: turn.filter((e) => e.kind === 'step').length, end };
}

const VIA = { mission: 'Mission', consigne: 'Consigne', reponse: 'Réponse à sa demande', equipe: 'Message à toute l’équipe', relance: 'Relance', reprise: 'Reprise', referent: 'Consigne du référent', bureau: 'Nouvelles de son équipe' };
const ASK = { Commande: 'lancer une commande', Modification: 'modifier un fichier', Lecture: 'lire un fichier', Recherche: 'chercher dans des fichiers', Web: 'consulter le web', Plan: 'faire valider son plan', Chrome: 'agir dans ton navigateur', Recrutement: 'recruter un membre' };
// Qui a écrit un message venu d'ailleurs que du chef : le Bureau (nouvelles de l'équipe d'un référent) ou le référent.
const sender = (e) => (e.via === 'bureau' ? 'Le Bureau' : e.from || 'Toi');
const DECIDED = {
  approve: ['ok', '✓ Autorisé'], always: ['ok', '✓ Autorisé jusqu’à la fin de sa session'], deny: ['no', '✕ Refusé'],
  answered: ['info', 'Mis de côté : tu as répondu par une consigne'], cancelled: ['muted', 'Annulée'],
  reply: ['ok', '✓ Tu as répondu'], free: ['info', 'Tu l’as laissé choisir'],
};

// Une question de Claude (outil AskUserQuestion) : ses options, et la réponse du chef mise en évidence.
function questionBlock(e, decision, pending, now) {
  const key = `ask-${e.id}`;
  const answers = decision?.answers || {};
  const qs = (e.questions || []).map((q) => {
    const ans = answers[q.question];
    const chosen = new Set(String(ans || '').split(/,\s*/).filter(Boolean));
    const known = q.options.some((o) => chosen.has(o.label));
    return `<div class="cv-q">${q.header ? `<span class="cv-tag">${esc(q.header)}</span> ` : ''}<strong>${esc(q.question)}</strong>
      <ul class="cv-opts">${q.options.map((o) => `<li class="${chosen.has(o.label) ? 'chosen' : ''}">${chosen.has(o.label) ? '✓ ' : ''}${esc(o.label)}${o.description ? `<span class="cv-why"> — ${esc(o.description)}</span>` : ''}</li>`).join('')}</ul>
      ${ans && !known ? `<p class="cv-answer">Ta réponse : ${esc(ans)}</p>` : ''}</div>`;
  }).join('');
  const [cls, text] = decision ? DECIDED[decision.decision] || ['muted', decision.decision] : pending ? ['wait', 'Attend ta réponse'] : ['muted', 'Sans réponse (session interrompue)'];
  return {
    key,
    html: `<div class="cv-ask question ${cls}" data-key="${key}">
      <div class="cv-ask-head"><span class="cv-ico" aria-hidden="true">❓</span><span>${(e.questions || []).length > 1 ? 'Ses questions' : 'Sa question'}</span><span class="cv-time">${timeLabel(e.t, now)}</span></div>
      ${qs}<p class="cv-decision">${esc(text)}${decision?.t ? ` <span class="cv-time">${hhmm(decision.t)}</span>` : ''}</p></div>`,
  };
}

// ---------- Réponses rapides à une question posée en texte ----------
// Les choix qu'il propose (une liste juste après sa question, ou juste avant si la question invite à choisir),
// sinon Oui / Non pour une question fermée. Renvoie [{ label, text }] : text est ce qui sera envoyé.
const ITEM_RE = /^\s*(?:[-*+•]|\d{1,2}[.)]|[A-Da-d][.)])\s+(.*\S)\s*$/;
const OPEN_RE = /^(qu['’]est-ce|quel(le)?s?\b|comment|pourquoi|o[uù]\b|quand|combien|lequel|laquelle|lesquel(le)?s|que\b|qu['’]|qui\b|quoi|what|which|how|why|where|when|who)/i;
const CHOICE_RE = /lequel|laquelle|lesquel|quel(le)?s? (option|approche|solution|choix|variante|piste)|préf[eè]res|choisis|option|which/i;
const strip = (s) => String(s).replace(/`([^`]*)`/g, '$1').replace(/\*\*|__|[*_~]/g, '').replace(/\s+/g, ' ').trim();
function optionOf(item) {
  const bold = /^\s*\*\*(.+?)\*\*/.exec(item);
  let label = strip(bold ? bold[1] : item).replace(/[:.]$/, '');
  if (!bold) { const head = label.split(/\s+[—–-]\s+|\s*:\s+/)[0]; if (head && head.length <= 60) label = head; }
  return label.length > 80 ? `${label.slice(0, 79)}…` : label;
}
export function quickReplies(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  let fence = false;
  const kept = lines.map((l) => { if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return ''; } return fence ? '' : l; });
  let qi = -1;
  kept.forEach((l, i) => { if (l.includes('?')) qi = i; });
  if (qi < 0) return [];
  const listAt = (from, step) => {
    const out = [];
    let i = from;
    while (i >= 0 && i < kept.length && !kept[i].trim()) i += step;
    while (i >= 0 && i < kept.length && ITEM_RE.test(kept[i])) { out.push(ITEM_RE.exec(kept[i])[1]); i += step; }
    return step < 0 ? out.reverse() : out;
  };
  const line = kept[qi];
  const sentence = strip(line.slice(0, line.lastIndexOf('?')).split(/[.!:]\s+/).pop().replace(/^\s*(?:[-*+•]|\d{1,2}[.)])\s+/, ''));
  let items = ITEM_RE.test(line) ? [] : listAt(qi + 1, 1);
  if (items.length < 2 && CHOICE_RE.test(sentence)) items = listAt(qi - 1, -1);
  if (items.length >= 2 && items.length <= 6) {
    const opts = [...new Set(items.map(optionOf).filter(Boolean))];
    if (opts.length >= 2) return opts.map((o) => ({ label: o, text: o }));
  }
  // Question fermée : ni mot interrogatif, ni alternative « … ou … ».
  if (sentence && !OPEN_RE.test(sentence) && !/\sou\s|\sor\s/i.test(sentence)) return [{ label: 'Oui', text: 'Oui' }, { label: 'Non', text: 'Non' }];
  return [];
}
const fileChips = (files) => (files?.length ? `<ul class="cv-files">${files.map((f) => `<li title="Pièce jointe">📎 ${esc(f)}</li>`).join('')}</ul>` : '');

function stepsBlock(group, open) {
  const key = `steps-${group[0].id}`;
  const steps = group.filter((e) => e.kind === 'step').length;
  const notes = group.length - steps;
  const last = group[group.length - 1];
  const label = [steps && plural(steps, 'action', 'actions'), notes && plural(notes, 'incident', 'incidents')].filter(Boolean).join(' · ');
  const items = group.map((e) => `<li class="${e.kind === 'note' ? 'note' : ''}"><span class="cv-time">${hhmm(e.t)}</span><span>${esc(e.text)}</span></li>`).join('');
  return {
    key,
    html: `<details class="cv-steps${notes ? ' has-notes' : ''}" data-key="${key}"${open.has(key) ? ' open' : ''}>
      <summary><span class="cv-steps-n">${label}</span><span class="cv-steps-last">${esc(last.text)}</span><span class="cv-time">${hhmm(last.t)}</span></summary>
      <ol>${items}</ol></details>`,
  };
}

function askBlock(e, decision, pending, open, now) {
  const tool = ASK[e.tool] || (e.title ? null : `utiliser l’outil ${e.tool || ''}`);
  const what = tool ? `Demande à ${tool}` : esc(e.title);
  const [cls, text] = decision ? DECIDED[decision.decision] || ['muted', decision.decision]
    : pending ? ['wait', 'Attend ta réponse'] : ['muted', 'Sans réponse (session interrompue)'];
  const key = `ask-${e.id}`;
  const plan = e.tool === 'Plan' && e.full;
  const full = e.full && !plan ? `<details class="cv-more" data-key="${key}-full"${open.has(`${key}-full`) ? ' open' : ''}><summary>Voir le détail</summary><pre>${esc(e.full)}</pre></details>` : '';
  return {
    key,
    html: `<div class="cv-ask ${cls}" data-key="${key}">
      <div class="cv-ask-head"><span class="cv-ico" aria-hidden="true">🔒</span><span>${tool ? esc(what) : what}</span><span class="cv-time">${timeLabel(e.t, now)}</span></div>
      ${plan ? `<div class="md">${md(e.full)}</div>` : `<code class="cv-detail">${esc(e.detail)}</code>`}
      ${e.why ? `<p class="cv-why">Pourquoi : ${esc(e.why)}</p>` : ''}${e.outside ? '<p class="cv-warn">Hors de son worktree</p>' : ''}${full}
      <p class="cv-decision">${esc(text)}${decision && decision.t ? ` <span class="cv-time">${hhmm(decision.t)}</span>` : ''}</p></div>`,
  };
}

function sayBlock(key, text, t, now, { name, question = false, final = false } = {}) {
  const tag = question ? '<span class="cv-tag q">Question pour toi</span>' : final ? '<span class="cv-tag">Compte rendu</span>' : '';
  return {
    key,
    html: `<div class="cv-msg them${question ? ' question' : ''}${final ? ' final' : ''}" data-key="${key}">
      <div class="cv-meta"><strong>${esc(name)}</strong>${tag}<span class="cv-time">${timeLabel(t, now)}</span></div>
      <div class="md">${md(text)}</div></div>`,
  };
}

// Blocs du fil. agent : le membre (nom, état, demande en cours, activité) ; question : son dernier message pose
// une question ; open : groupes dépliés par le chef (par clé).
export function threadBlocks(entries, agent, { question = false, open = new Set(), now = Date.now() } = {}) {
  const decisions = new Map(entries.filter((e) => e.kind === 'decision').map((e) => [e.requestId, e]));
  const pendingIds = new Set((agent.requests || (agent.request ? [agent.request] : [])).map((r) => r.id));
  // Dernier message du membre : la question à laquelle répondre (le détail d'une erreur n'en est pas un).
  let lastSay = -1;
  entries.forEach((e, i) => { if (e.kind === 'say' || (e.kind === 'end' && e.report && e.outcome !== 'error')) lastSay = i; });
  const blocks = [];
  let group = [];
  const flush = () => { if (group.length) blocks.push(stepsBlock(group, open)); group = []; };
  // Statistiques de chaque tour, pour la ligne de fin.
  let turnStart = null, turnSteps = 0;
  const asked = new Set(entries.filter((e) => e.kind === 'ask').map((e) => e.requestId));
  entries.forEach((e, i) => {
    if (e.kind === 'step' || e.kind === 'note') {
      group.push(e);
      if (e.kind === 'step') turnSteps++;
      return;
    }
    // Une décision s'affiche dans sa demande : elle ne coupe pas le groupe d'actions qui l'entoure.
    if (e.kind === 'decision' && asked.has(e.requestId)) return;
    flush();
    // Son dernier message pose une question ; sinon, le message qui clôt un tour réussi est son compte rendu.
    const asks = question && i === lastSay;
    switch (e.kind) {
      case 'chef':
        turnStart = e.t;
        turnSteps = 0;
        blocks.push({
          key: e.id,
          html: `<div class="cv-msg me${e.from || e.via === 'bureau' ? ' relay' : ''}" data-key="${e.id}"><div class="cv-meta"><strong>${esc(sender(e))}</strong><span class="cv-tag">${esc(e.via === 'mission' && e.from ? 'Mission confiée par le référent' : VIA[e.via] || 'Message')}</span><span class="cv-time">${timeLabel(e.t, now)}</span></div>
            ${e.text ? `<div class="md">${md(e.text)}</div>` : ''}${fileChips(e.files)}</div>`,
        });
        break;
      case 'say': {
        const next = entries.slice(i + 1).find((x) => x.kind !== 'step' && x.kind !== 'note');
        blocks.push(sayBlock(e.id, e.text, e.t, now, { name: agent.name, question: asks, final: !asks && next?.kind === 'end' && next.outcome === 'done' }));
        break;
      }
      case 'ask':
        blocks.push(e.tool === 'Question' && e.questions?.length
          ? questionBlock(e, decisions.get(e.requestId), pendingIds.has(e.requestId), now)
          : askBlock(e, decisions.get(e.requestId), pendingIds.has(e.requestId), open, now));
        break;
      case 'decision':
        // Décision sans demande connue (historique tronqué) : affichée à part.
        blocks.push({ key: e.id, html: `<p class="cv-info" data-key="${e.id}">${esc((DECIDED[e.decision] || ['', e.decision])[1])}${e.text ? ` : ${esc(e.text)}` : ''}</p>` });
        break;
      case 'end': {
        if (e.report && e.outcome !== 'error') blocks.push(sayBlock(`${e.id}-r`, e.report, e.t, now, { name: agent.name, question: asks, final: !asks && e.outcome === 'done' }));
        const took = turnStart ? ` · ${duration(e.t - turnStart)}` : '';
        const acts = turnSteps ? ` · ${plural(turnSteps, 'action', 'actions')}` : '';
        const key = `${e.id}-end`;
        if (e.outcome === 'done') {
          blocks.push({ key, html: `<div class="cv-end done" data-key="${key}"><span>✓ Tour terminé${took}${acts}</span><span class="cv-time">${timeLabel(e.t, now)}</span></div>` });
        } else if (e.outcome === 'paused') {
          blocks.push({ key, html: `<div class="cv-end paused" data-key="${key}"><span>⏸ ${esc(e.text || 'Interrompu')}</span><span class="cv-time">${timeLabel(e.t, now)}</span></div>` });
        } else {
          // Le détail d'une erreur est une sortie technique : texte brut, replié.
          const more = e.report && e.report.trim() !== String(e.text || '').trim()
            ? `<details class="cv-more" data-key="${key}-r"${open.has(`${key}-r`) ? ' open' : ''}><summary>Détail de l’erreur</summary><pre>${esc(e.report)}</pre></details>` : '';
          blocks.push({ key, html: `<div class="cv-end error" data-key="${key}"><div class="cv-end-row"><span>⚠ Bloqué : ${esc(e.text || 'erreur')}</span><span class="cv-time">${timeLabel(e.t, now)}</span></div>${more}</div>` });
        }
        turnStart = null;
        turnSteps = 0;
        break;
      }
      case 'info':
        blocks.push({ key: e.id, html: `<p class="cv-info" data-key="${e.id}">${esc(e.text)} <span class="cv-time">${timeLabel(e.t, now)}</span></p>` });
        break;
      default:
    }
  });
  flush();
  // Il travaille : ce qu'il fait en ce moment, en bas du fil.
  if (agent.state === 'working') {
    blocks.push({ key: 'live', html: `<div class="cv-live" data-key="live"><span class="cv-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>${esc(agent.action || 'Au travail')}</span></div>` });
  }
  if (!blocks.length) blocks.push({ key: 'empty', html: '<p class="cv-info" data-key="empty">Pas encore d’échange.</p>' });
  return blocks;
}

// Redessine seulement les blocs qui ont changé (en pratique, la fin du fil). Garde le fil en bas s'il y était.
export function patchThread(box, blocks, { force = false } = {}) {
  const prev = force ? [] : box._blocks || [];
  const atBottom = !box._blocks || box.scrollHeight - box.scrollTop - box.clientHeight < 48;
  let i = 0;
  while (i < blocks.length && i < prev.length && prev[i].key === blocks[i].key && prev[i].html === blocks[i].html) i++;
  if (force) box.innerHTML = '';
  else [...box.children].slice(i).forEach((c) => c.remove());
  if (i < blocks.length) box.insertAdjacentHTML('beforeend', blocks.slice(i).map((b) => b.html).join(''));
  box._blocks = blocks;
  if (atBottom) box.scrollTop = box.scrollHeight;
  return i < blocks.length || prev.length !== blocks.length;
}

// Garde la trace des groupes dépliés (clé data-key) pour qu'ils le restent quand ils sont redessinés.
export function trackOpen(box, open) {
  box.addEventListener('toggle', (e) => {
    const k = e.target?.dataset?.key;
    if (!k) return;
    if (e.target.open) open.add(k); else open.delete(k);
  }, true);
}

// ---------- Avancement ----------
const TODO_ICON = { completed: '✓', in_progress: '◉', pending: '○' };

// Sa liste de tâches : barre d'avancement, tâche en cours, et la liste complète (dépliable).
export function planHtml(todos, { open = false, compact = false } = {}) {
  if (!todos?.length) return '';
  const done = todos.filter((t) => t.status === 'completed').length;
  const now = todos.find((t) => t.status === 'in_progress');
  const pct = Math.round((done / todos.length) * 100);
  const bar = `<span class="pg-bar" role="progressbar" aria-label="Avancement de sa liste de tâches" aria-valuemin="0" aria-valuemax="${todos.length}" aria-valuenow="${done}"><i style="width:${pct}%"></i></span>`;
  const head = `<span class="pg-count">${done}/${todos.length}</span>${bar}`;
  const current = now ? `<span class="pg-cur">${esc(now.active || now.text)}</span>` : done === todos.length ? '<span class="pg-cur ok">Tout est fait</span>' : '';
  if (compact) return `<div class="pg-plan compact">${head}${current}</div>`;
  const list = `<ol class="pg-todos">${todos.map((t) => `<li class="${t.status}"><span class="pg-ico" aria-hidden="true">${TODO_ICON[t.status] || '○'}</span><span>${esc(t.status === 'in_progress' ? t.active || t.text : t.text)}</span><span class="sr-only">${t.status === 'completed' ? '(fait)' : t.status === 'in_progress' ? '(en cours)' : '(à faire)'}</span></li>`).join('')}</ol>`;
  return `<div class="pg-plan"><button type="button" class="pg-toggle" data-act="todos" aria-expanded="${open}">
      <span class="pg-title">Sa liste de tâches</span>${head}<span class="pg-chev" aria-hidden="true">${open ? '▾' : '▸'}</span></button>
    ${current && !open ? `<p class="pg-now-todo">${current}</p>` : ''}${open ? list : ''}</div>`;
}

// État, durée du tour et nombre d'actions, et ce qu'il fait en ce moment.
export function statusHtml(a, stats, now = Date.now()) {
  const start = a.turnAt || stats?.start;
  const meta = [];
  if (['working', 'waiting'].includes(a.state) && start) meta.push(`depuis ${duration(now - start)}`);
  else if (stats?.end && stats.start) meta.push(`${stats.end.outcome === 'done' ? 'terminé' : 'arrêté'} en ${duration(stats.end.t - stats.start)}`);
  if (stats?.steps) meta.push(plural(stats.steps, 'action', 'actions'));
  const label = { done: 'Résultat', error: 'Problème', idle: 'État' }[a.state] || 'En ce moment';
  return `<div class="pg-line"><span class="chip" style="--c:${STATES[a.state].color}">${stateIcon(a.state, 16)} ${STATES[a.state].label}</span>
      ${meta.length ? `<span class="pg-meta">${esc(meta.join(' · '))}</span>` : ''}</div>
    <p class="pg-action"${String(a.action || '').length > 120 ? ` title="${esc(a.action)}"` : ''}><span class="muted">${label} :</span> <span id="p-action">${esc(a.action)}</span></p>`;
}
