// La relecture d'une tâche (le relecteur du Bureau de contrôle) et le Bureau de contrôle lui-même.
//
// Le panneau d'une relecture : la lancer (profondeur, profil, autonomie, « relire avant chaque livraison »), la suivre
// pendant que l'inspecteur travaille, puis lire son verdict et ses remarques. L'inspecteur relit toute la tâche, tous
// ses dépôts ensemble : chaque remarque dit son dépôt et cite un fichier et une ligne (un clic l'ouvre dans la
// visionneuse) ; le chef coche celles à envoyer (chacune part aux membres de son dépôt, ou à un membre choisi), ou en
// écarte une avec sa raison (elle devient une règle de son projet, relue aux prochaines relectures).
// Le Bureau de contrôle : toutes les relectures du monde, et par projet ses règles et ce que le chef a fait des
// remarques (retenues, écartées), pour voir si le relecteur devient pertinent.
import { ago } from './branches.js';
import { noms } from './univers/index.js';

// Le nom du service de la relecture dans l'univers (Mégapole : le Bureau de contrôle ; Les Alizés : le phare).
const SVC = noms.services;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const safeColor = (c) => (/^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : '#9AA0A8');
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const andList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}` : xs[0] || '');

export const SEVERITY = { bloquant: 'Bloquant', a_voir: 'À voir', detail: 'Détail' };
const AXIS = { conformite: 'Conformité', bug: 'Ce qui peut casser', coherence: 'Cohérence', securite: 'Sécurité', tests: 'Tests', conventions: 'Conventions' };
const DEPTH = { rapide: 'Rapide', approfondie: 'Approfondie' };
const DEPTH_HINT = { rapide: 'Rapide : l’essentiel, sans longues vérifications.', approfondie: 'Approfondie : il lance les vérifications utiles, puis essaie de réfuter ses propres remarques importantes (un tour de plus).' };
const CHECK = { ok: '✓ réussi', echec: '✗ en échec', non_lance: '– non lancé' };

// Le tampon du verdict (enseignes, livraison, panneaux).
export function stampHtml(review, { small = false } = {}) {
  if (!review) return '';
  if (review.status === 'running' || review.status === 'verifying') return `<span class="stamp run${small ? ' sm' : ''}" title="Relecture en cours">🔍 ${review.status === 'verifying' ? 'Vérification' : 'Contrôle en cours'}</span>`;
  if (review.status !== 'done' || !review.verdict) return '';
  const c = review.counts || {};
  return review.verdict === 'conforme'
    ? `<span class="stamp ok${small ? ' sm' : ''}" title="Relecture : aucune remarque bloquante">✔ Conforme</span>`
    : `<span class="stamp ko${small ? ' sm' : ''}" title="Relecture : ${plural(c.bloquant || 0, 'remarque bloquante', 'remarques bloquantes')}">✖ À reprendre${c.bloquant ? ` · ${c.bloquant}` : ''}</span>`;
}

// L'état d'un dépôt de la tâche vis-à-vis de la relecture (r : la relecture, pour les fichiers qu'elle n'a pas lus).
function partState(p, r) {
  if (p.covered) {
    if (p.upToDate === false) return ['stale', 'changé depuis'];
    const n = (r?.parts || []).find((x) => x.worktreeId === p.worktreeId)?.missing?.length || 0;
    return n ? ['stale', `relu, ${plural(n, 'fichier non lu', 'fichiers non lus')}`] : ['ok', 'relu'];
  }
  return p.upToDate === false ? ['todo', 'pas relu'] : ['none', 'sans changement'];
}
function partsHtml(info) {
  const parts = info.parts || [];
  if (!parts.length) return '';
  const r = info.review;
  const running = ['running', 'verifying'].includes(r?.status);
  const comp = r?.complement?.status === 'running' ? r.complement : null;
  const reading = (p) => (comp ? (comp.parts || []).some((x) => x.worktreeId === p.worktreeId) : p.covered);
  return `<p class="rl-parts small">${parts.map((p) => {
    const [k, label] = p.baseFound === false ? ['todo', `base ${p.base} introuvable`] : running && reading(p) ? ['run', 'en relecture']
      : r ? partState(p, r) : p.upToDate === false ? ['todo', 'à relire'] : ['none', 'sans changement'];
    return `<span class="rl-part ${k}"><span class="proj-dot" style="--p:${safeColor(p.color)}"></span>${esc(p.project)} <span class="muted">· ${esc(label)}</span></span>`;
  }).join('')}</p>`;
}

// Un dépôt dont la branche de base est introuvable : la relecture ne verrait pas les commits de la tâche. Le chef en
// choisit une (celles trouvées dans le dépôt sont proposées).
function baseHtml(info) {
  return (info.parts || []).filter((p) => p.baseFound === false).map((p) => `<div class="rl-base warn small" data-project="${esc(p.projectId)}">
    <p>La branche de base <code>${esc(p.base)}</code> de <strong>${esc(p.project)}</strong> ${p.baseIssue === 'unrelated' ? 'n’a aucun ancêtre commun avec la branche de la tâche' : 'est introuvable dans ce dépôt (ni en local, ni sur origin)'} : une relecture ne verrait que le non commité, pas les commits de la tâche.</p>
    <div class="rl-base-row"><label>Branche de base de ${esc(p.project)}<input name="base" value="${esc(p.candidates?.[0] || '')}" list="rl-base-${esc(p.worktreeId)}" placeholder="main, master, develop…" autocomplete="off" spellcheck="false"></label>
      <datalist id="rl-base-${esc(p.worktreeId)}">${(p.candidates || []).map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      <button type="button" class="btn small-btn" data-act="base">Utiliser</button></div>
    <p class="muted small">${p.candidates?.length ? `Trouvée${p.candidates.length > 1 ? 's' : ''} dans le dépôt : ${esc(andList(p.candidates))}. ` : ''}C’est aussi la branche visée par ses livraisons.</p>
  </div>`).join('');
}

// Ce que l'inspecteur a lu, comparé aux fichiers changés : ceux qui manquent peuvent être relus à part (complément).
function coverageHtml(r) {
  const parts = (r.parts || []).filter((p) => p.total != null);
  const c = r.complement;
  const compLine = !c ? '' : c.status === 'stopped' ? `<p class="warn small">Le complément de ${esc(c.by)} a été arrêté avant la fin.</p>`
    : c.status === 'unparsed' ? `<p class="warn small">${esc(c.by)} a fini le complément, mais ses remarques ne sont pas au format attendu.</p>`
      : c.status === 'done' ? `<p class="muted small">Complément de ${esc(c.by)} ${esc(ago(c.at))} : ${c.added ? plural(c.added, 'remarque de plus', 'remarques de plus') : 'rien de plus à signaler'}.</p>` : '';
  if (!parts.length) return compLine; // une relecture d'avant ce décompte
  if (parts.some((p) => !Array.isArray(p.missing))) return `<p class="muted small rl-cov">${esc(r.by)} n’a pas dit quels fichiers il a lus : impossible de vérifier qu’il a tout relu.</p>${compLine}`;
  const many = (r.parts || []).length > 1;
  const total = parts.reduce((n, p) => n + p.total, 0);
  const skipped = parts.reduce((n, p) => n + (p.skipped || 0), 0);
  const skip = skipped ? ` <span class="muted">(${plural(skipped, 'fichier non compté', 'fichiers non comptés')} : binaires, générés ou secrets non recopiés)</span>` : '';
  const missing = parts.flatMap((p) => p.missing.map((f) => (many ? `${p.project} › ${f}` : f)));
  if (!missing.length) return `<p class="rl-cov ok small">✓ ${total === 1 ? 'Le fichier changé a été lu' : `Les ${total} fichiers changés ont été lus`}.${skip}</p>${compLine}`;
  const shown = missing.slice(0, 6).map((f) => `<code>${esc(f)}</code>`);
  const list = missing.length > 6 ? `${shown.join(', ')} et ${missing.length - 6} autres` : andList(shown);
  const read = total - missing.length;
  return `<div class="rl-cov warn small"><p>${plural(total, 'fichier changé', 'fichiers changés')}, ${read} lu${read > 1 ? 's' : ''} : ${list} ${missing.length > 1 ? 'n’ont pas été relus' : 'n’a pas été relu'}.${skip}</p>
    <div class="modal-actions"><button type="button" class="btn small-btn" data-act="complete" title="Un inspecteur relit seulement ${missing.length > 1 ? 'ces fichiers' : 'ce fichier'} ; ses remarques s’ajoutent à celles-ci">🔍 Faire relire ${missing.length > 1 ? `ces ${missing.length} fichiers` : 'ce fichier'}</button></div></div>${compLine}`;
}

// La méthode de la relecture : celle du Bureau, ou un skill importé (par défaut, celle choisie au Bureau de contrôle).
// Sans skill importé, rien à choisir : le formulaire n'en parle pas.
function methodField(info, keep = {}) {
  const list = info.methods?.list || [];
  if (!list.length) return '';
  const chosen = keep.method || info.methods.default || 'bureau';
  return `<label>Méthode<select name="method"><option value="bureau" ${chosen === 'bureau' ? 'selected' : ''}>${esc(`Celle ${SVC.controle.of}`)}</option>${list.map((s) => `<option value="${esc(s.id)}" ${chosen === s.id ? 'selected' : ''}>Skill « ${esc(s.name)} »</option>`).join('')}</select></label>`;
}

// Le formulaire qui lance une relecture (au premier passage, ou « Relire à nouveau »).
function startForm(info, keep = {}) {
  const projects = info.projects || [];
  const required = keep.required ?? (projects.length > 0 && projects.every((p) => p.reviewBeforeDelivery));
  const many = (info.parts || []).length > 1;
  const lost = (info.parts || []).some((p) => p.baseFound === false);
  return `<form class="rl-start">
    <div class="rl-grid">
      <label>Profondeur<select name="depth">${Object.entries(DEPTH).map(([k, v]) => `<option value="${k}" ${k === (keep.depth || 'rapide') ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label>Profil<select name="role"><option value="senior" ${(keep.role || 'senior') === 'senior' ? 'selected' : ''}>Senior · Opus</option><option value="poly" ${keep.role === 'poly' ? 'selected' : ''}>Polyvalent · Sonnet</option></select></label>
      <label>Autonomie<select name="autonomy"><option value="auto" ${(keep.autonomy || 'auto') === 'auto' ? 'selected' : ''}>Mode auto</option><option value="ask" ${keep.autonomy === 'ask' ? 'selected' : ''}>Demande avant chaque commande</option></select></label>
      ${methodField(info, keep)}
    </div>
    <p class="muted small rl-hint">${esc(DEPTH_HINT[keep.depth || 'rapide'])} Senior (Opus) donne le regard le plus sûr ; en mode auto, il ne te demande qu’en cas de doute, et ne peut de toute façon rien modifier.</p>
    <label class="check"><input type="checkbox" name="required" ${required ? 'checked' : ''}> Relire avant chaque livraison de ${esc(andList(projects.map((p) => p.name)) || 'ces dépôts')}</label>
    <p class="muted small">La livraison le rappellera tant que la relecture n’est pas à jour.</p>
    <p class="muted small">Il relit tout le travail de la tâche${many ? ', tous ses dépôts ensemble (et vérifie qu’ils s’accordent)' : ''} : chaque branche par rapport à sa base, non commité et fichiers nouveaux compris, et le code autour. Il ne modifie rien et ne voit pas la conversation des membres, seulement leur travail. Chaque remarque doit citer un dépôt, un fichier, une ligne et un scénario concret ; à la fin, il dit quels fichiers il a lus.</p>
    <div class="modal-actions"><button type="submit" class="btn primary" ${lost ? 'disabled title="Choisis d’abord la branche de base du dépôt signalé"' : ''}>🔍 Faire relire la tâche</button></div>
  </form>`;
}

function findingHtml(f, ui, info) {
  const open = ui.dismissing === f.id;
  const where = `${f.file || '?'}${f.line ? `:${f.line}` : ''}`;
  const many = (info.parts || []).length > 1;
  const color = (info.parts || []).find((p) => p.worktreeId === f.worktreeId)?.color;
  const tags = [
    `<span class="rl-sev ${esc(f.severity)}">${esc(SEVERITY[f.severity] || f.severity)}</span>`,
    f.axis && `<span class="rl-axis">${esc(AXIS[f.axis] || f.axis)}</span>`,
    many && `<span class="rl-repo" title="${f.worktreeId ? 'Le dépôt de cette remarque' : 'Dépôt inconnu : elle partira à toute l’équipe'}"><span class="proj-dot" style="--p:${safeColor(color)}"></span>${esc(f.project || 'dépôt ?')}</span>`,
    f.sent && '<span class="rl-tag sent">envoyée</span>',
    f.dismissed && `<span class="rl-tag off" title="${esc(f.dismissed.reason || '')}">écartée</span>`,
  ].filter(Boolean).join('');
  return `<li class="rl-f${f.dismissed ? ' off' : ''}" data-f="${esc(f.id)}">
    <div class="rl-f-head">${f.dismissed ? '' : `<input type="checkbox" name="pick" value="${esc(f.id)}" ${ui.picked.has(f.id) ? 'checked' : ''} aria-label="Envoyer cette remarque">`}
      ${tags}<button type="button" class="rl-file" data-act="file" ${f.worktreeId ? 'title="Ouvrir dans la visionneuse"' : 'disabled title="Dépôt inconnu"'}>${esc(where)}</button></div>
    <p class="rl-title">${esc(f.title)}</p>
    ${f.scenario ? `<p class="small"><span class="muted">Scénario :</span> ${esc(f.scenario)}</p>` : ''}
    ${f.suggestion ? `<p class="small"><span class="muted">Correction attendue :</span> ${esc(f.suggestion)}</p>` : ''}
    ${f.dismissed?.reason ? `<p class="small muted">Écartée : ${esc(f.dismissed.reason)}</p>` : ''}
    <div class="rl-f-acts">${f.dismissed ? '<button type="button" class="btn ghost small-btn" data-act="restore">Rétablir</button>'
      : open ? `<input name="reason" placeholder="Pourquoi ? (ex. : comportement voulu, déjà couvert par…)" autocomplete="off"><button type="button" class="btn small-btn" data-act="dismiss-go">Écarter</button><button type="button" class="btn ghost small-btn" data-act="dismiss-cancel">Annuler</button>`
        : '<button type="button" class="btn ghost small-btn" data-act="dismiss" title="Elle ne sera plus comptée, et sa raison devient une règle de son projet">Écarter…</button>'}</div>
  </li>`;
}

// Le panneau de la relecture d'une tâche. api : refresh(), start(opts), complete(), dismiss(id, reason), restore(id),
// send(ids, { to, note }), rules(projectId, text?), setBase(projectId, base), openFile(worktreeId, file, line, findings),
// member(id), recruit(worktreeId, mission), toast(text), close().
export function createRelecture(m, firstInfo, api) {
  let info = firstInfo;
  const ui = { picked: new Set(), dismissing: null, restart: false, error: '', notice: '', to: '', note: '', rulesOpen: new Set(), busy: false, keep: {} };
  const defaults = () => {
    ui.picked = new Set((info.review?.findings || []).filter((f) => !f.dismissed && !f.sent && f.severity !== 'detail').map((f) => f.id));
  };
  defaults();
  draw();

  function sendLabel(n) {
    return (info.members || []).length ? `Envoyer ${plural(n, 'remarque', 'remarques')}` : `Recruter pour corriger (${n})`;
  }

  function draw() {
    const r = info.review;
    const running = r && (r.status === 'running' || r.status === 'verifying');
    const many = (info.parts || []).length > 1;
    const head = `<div class="prj-head"><span class="prj-dot" style="--project:${safeColor(info.color)}" aria-hidden="true"></span><h2 id="rl-title" tabindex="-1">Relecture · ${esc(info.taskName)}</h2>
      <button type="button" class="icon-btn" data-act="close" aria-label="Fermer">×</button></div>
      <p class="muted small">${info.branch ? `Branche <code>${esc(info.branch)}</code>` : 'Tâche'}${r?.by ? ` · inspecteur ${esc(r.by)}` : ''}${r?.depth ? ` · ${r.depth === 'approfondie' ? 'approfondie' : 'rapide'}` : ''}${r?.method ? ` · méthode « ${esc(r.method.name)} »` : r?.by ? ` · méthode ${esc(SVC.controle.of)}` : ''}</p>
      ${partsHtml(info)}
      ${running ? '' : baseHtml(info)}`;
    let body = '';
    const comp = r?.complement?.status === 'running' ? r.complement : null;
    if (!r || ui.restart || r.status === 'stopped') {
      body = `${r?.status === 'stopped' ? '<p class="warn small">La relecture précédente a été arrêtée avant la fin.</p>' : ''}
        ${!r ? '<p>Aucune relecture de cette tâche pour l’instant.</p>' : ''}${startForm(info, ui.keep)}`;
    } else if (running) {
      const what = r.status === 'verifying' ? `vérifie ses ${plural(r.firstCount || 0, 'remarque', 'remarques')} : il essaie de réfuter les plus importantes.`
        : comp ? `relit ${comp.count > 1 ? `les ${comp.count} fichiers` : 'le fichier'} que ${esc(r.by)} n’avait pas lu${comp.count > 1 ? 's' : ''}. Ses remarques s’ajouteront aux autres.`
          : `relit ${many ? `les ${(r.parts || []).length} dépôts de la tâche` : 'la tâche'}.`;
      body = `<div class="rl-running"><span class="rl-scan" aria-hidden="true"></span><div><p><strong>${esc(comp ? comp.by : r.by)}</strong> ${what}</p>
        <p class="muted small">Commencé${comp ? '' : 'e'} ${esc(ago(comp ? comp.startedAt : r.startedAt))}. Ses demandes éventuelles arrivent dans « À traiter ».</p></div></div>
        ${info.reviewer ? '<div class="modal-actions"><button type="button" class="btn small-btn" data-act="reviewer">Voir sa fiche</button></div>' : ''}`;
    } else if (r.status === 'unparsed') {
      body = `<p class="warn small">${esc(r.by)} a fini, mais ses remarques ne sont pas au format attendu. Son compte rendu :</p><pre class="req-full">${esc(r.report || '')}</pre>
        <div class="modal-actions"><button type="button" class="btn small-btn" data-act="restart">Relire à nouveau</button></div>`;
    } else {
      const fs = r.findings || [];
      const live = fs.filter((f) => !f.dismissed);
      const order = ['bloquant', 'a_voir', 'detail'];
      const groups = order.map((s) => [s, fs.filter((f) => f.severity === s)]).filter(([, l]) => l.length);
      const members = info.members || [];
      const n = [...ui.picked].filter((id) => live.some((f) => f.id === id)).length;
      const changed = (info.parts || []).filter((p) => p.upToDate === false && p.covered).map((p) => p.project);
      const unread = (info.parts || []).filter((p) => p.upToDate === false && !p.covered).map((p) => p.project);
      const staleText = [changed.length && `${andList(changed)} ${changed.length > 1 ? 'ont' : 'a'} changé depuis`, unread.length && `${andList(unread)} n’${unread.length > 1 ? 'ont' : 'a'} pas été relu${unread.length > 1 ? 's' : ''}`].filter(Boolean).join(', et ');
      const everyone = many ? 'Aux membres de chaque dépôt' : 'Tous les membres';
      body = `<div class="rl-verdict">${stampHtml(r)}<div><p>${esc(r.summary || (live.length ? '' : 'Rien à signaler : le travail est sain.'))}</p>
        <p class="muted small">Relu ${esc(ago(r.at))}${r.refuted ? ` · ${plural(r.refuted, 'remarque retirée', 'remarques retirées')} à la vérification` : ''}</p></div></div>
        ${coverageHtml(r)}
        ${staleText ? `<p class="warn small">${esc(staleText)} : cette relecture ne porte plus sur tout le travail actuel de la tâche. <button type="button" class="btn ghost small-btn" data-act="restart">Relire à nouveau</button></p>` : ''}
        ${(r.checks || []).length ? `<ul class="rl-checks">${r.checks.map((c) => `<li><code>${esc(c.command)}</code> <span class="rl-check ${esc(c.result)}">${esc(CHECK[c.result] || c.result)}</span>${c.detail ? ` <span class="muted small">${esc(c.detail)}</span>` : ''}</li>`).join('')}</ul>` : ''}
        ${groups.length ? groups.map(([s, l]) => `<section><h3>${esc(SEVERITY[s])} (${l.filter((f) => !f.dismissed).length})</h3><ul class="rl-list">${l.map((f) => findingHtml(f, ui, info)).join('')}</ul></section>`).join('') : ''}
        ${live.length ? `<section class="rl-send"><h3>Faire corriger</h3>
          <div class="rl-send-row">${members.length ? `<label class="rl-to">Envoyer à<select name="to">${members.length > 1 || many ? `<option value="">${esc(everyone)}</option>` : ''}${members.map((a) => `<option value="${esc(a.id)}" ${ui.to === a.id ? 'selected' : ''}>${esc(a.name)}${many && a.project ? ` (${esc(a.project)})` : ''}</option>`).join('')}</select></label>` : '<p class="muted small">Personne ne travaille sur cette tâche : les remarques deviendront la mission d’une recrue.</p>'}
            <label class="grow">Précision <span class="muted small">(facultatif)</span><input name="note" value="${esc(ui.note)}" placeholder="Commence par le bloquant" autocomplete="off"></label></div>
          ${many && members.length ? '<p class="muted small">Un dépôt où personne ne travaille : ses remarques deviennent la mission d’une recrue.</p>' : ''}
          <div class="modal-actions"><button type="button" class="btn ghost small-btn" data-act="restart">Relire à nouveau</button><span class="grow"></span><button type="button" class="btn primary" data-act="send" ${n ? '' : 'disabled'}>${sendLabel(n)}</button></div></section>`
          : '<div class="modal-actions"><button type="button" class="btn small-btn" data-act="restart">Relire à nouveau</button></div>'}`;
    }
    const rules = (info.projects || []).map((p) => {
      const st = p.reviewStats || { kept: 0, dismissed: 0 };
      return `<details class="rl-rules" data-project="${esc(p.id)}" ${ui.rulesOpen.has(p.id) ? 'open' : ''}><summary>Règles de relecture de ${esc(p.name)} · ${plural(st.kept, 'remarque retenue', 'remarques retenues')}, ${plural(st.dismissed, 'écartée', 'écartées')}</summary>
        <p class="muted small">Ce que tu as écarté devient une règle : le relecteur la lit avant chaque relecture. Tu peux en écrire d’autres (« les noms courts sont acceptés dans les tests »…).</p>
        <textarea name="rules" rows="6" placeholder="Aucune règle pour l’instant.">${esc(p.rules || '')}</textarea>
        <div class="modal-actions"><button type="button" class="btn small-btn" data-act="rules-save">Enregistrer les règles</button></div></details>`;
    }).join('');
    const history = (info.history || []).length ? `<details class="rl-hist"><summary>Relectures précédentes (${info.history.length})</summary><ul>${info.history.map((h) => `<li>${stampHtml(h, { small: true })} <span class="muted small">${esc(ago(h.at))} · ${esc(h.by || '')}${h.project ? ` · ${esc(h.project)}` : ''} · ${plural(h.counts?.total || 0, 'remarque', 'remarques')}</span></li>`).join('')}</ul></details>` : '';
    m.innerHTML = `<div class="modal-card wide prj rl" role="dialog" aria-modal="true" aria-labelledby="rl-title">
      ${head}
      ${ui.notice ? `<div class="dlv-result" role="status"><p class="ok-line">${esc(ui.notice)}</p></div>` : ''}
      ${body}
      ${rules}
      ${history}
      <p class="error" role="alert" ${ui.error ? '' : 'hidden'}>${esc(ui.error)}</p>
      <div class="modal-actions"><button type="button" class="btn" data-act="close">Fermer</button></div>
    </div>`;
    wire();
  }

  async function act(fn, notice) {
    if (ui.busy) return;
    ui.busy = true;
    ui.error = '';
    m.querySelectorAll('button, input, select, textarea').forEach((x) => { x.disabled = true; });
    try {
      const out = await fn();
      ui.notice = typeof out === 'string' ? out : notice || '';
      const fresh = await api.refresh().catch(() => null);
      if (fresh) info = fresh;
    } catch (e) {
      ui.error = e?.message || String(e);
    } finally {
      ui.busy = false;
      if (m.isConnected && m.querySelector('.rl')) draw();
    }
  }

  function wire() {
    const card = m.querySelector('.modal-card');
    card.querySelectorAll('[data-act=close]').forEach((b) => b.addEventListener('click', () => api.close()));
    card.querySelectorAll('details.rl-rules').forEach((d) => d.addEventListener('toggle', () => { if (d.open) ui.rulesOpen.add(d.dataset.project); else ui.rulesOpen.delete(d.dataset.project); }));
    const form = card.querySelector('form.rl-start');
    form?.depth.addEventListener('change', () => { ui.keep = { ...ui.keep, depth: form.depth.value }; const h = form.querySelector('.rl-hint'); if (h) h.firstChild.textContent = `${DEPTH_HINT[form.depth.value]} `; });
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const opts = { depth: form.depth.value, role: form.role.value, autonomy: form.autonomy.value, beforeDelivery: form.required.checked, ...(form.method ? { method: form.method.value } : {}) };
      ui.keep = { ...opts, required: opts.beforeDelivery };
      act(async () => { await api.start(opts); ui.restart = false; }, `L’inspecteur part ${SVC.controle.of}.`);
    });
    card.querySelectorAll('input[name=pick]').forEach((x) => x.addEventListener('change', () => {
      if (x.checked) ui.picked.add(x.value); else ui.picked.delete(x.value);
      const b = card.querySelector('[data-act=send]');
      if (b) { b.disabled = !ui.picked.size; b.textContent = sendLabel(ui.picked.size); }
    }));
    card.querySelector('select[name=to]')?.addEventListener('change', (e) => { ui.to = e.target.value; });
    card.querySelector('input[name=note]')?.addEventListener('input', (e) => { ui.note = e.target.value; });
    card.querySelectorAll('.rl-f').forEach((li) => {
      const id = li.dataset.f;
      const f = (info.review?.findings || []).find((x) => x.id === id);
      li.querySelector('[data-act=file]')?.addEventListener('click', () => { if (f?.worktreeId) api.openFile(f.worktreeId, f.file, f.line, info.review?.findings || []); });
      li.querySelector('[data-act=dismiss]')?.addEventListener('click', () => { ui.dismissing = id; draw(); m.querySelector(`.rl-f[data-f="${CSS.escape(id)}"] input[name=reason]`)?.focus(); });
      li.querySelector('[data-act=dismiss-cancel]')?.addEventListener('click', () => { ui.dismissing = null; draw(); });
      const go = () => { const reason = li.querySelector('input[name=reason]')?.value || ''; ui.dismissing = null; ui.picked.delete(id); act(() => api.dismiss(id, reason), 'Remarque écartée : sa raison rejoint les règles de son projet.'); };
      li.querySelector('[data-act=dismiss-go]')?.addEventListener('click', go);
      li.querySelector('input[name=reason]')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      li.querySelector('[data-act=restore]')?.addEventListener('click', () => act(() => api.restore(id), 'Remarque rétablie.'));
    });
    card.querySelectorAll('[data-act=restart]').forEach((b) => b.addEventListener('click', () => { ui.restart = true; ui.notice = ''; draw(); }));
    card.querySelector('[data-act=complete]')?.addEventListener('click', () => act(() => api.complete(), 'Un inspecteur part relire les fichiers qui manquaient.'));
    card.querySelectorAll('.rl-base').forEach((d) => {
      const input = d.querySelector('input[name=base]');
      const go = () => {
        const base = input.value.trim();
        if (!base) { input.focus(); return; }
        act(async () => { await api.setBase(d.dataset.project, base); return `Branche de base : ${base}. Tu peux lancer la relecture.`; });
      };
      d.querySelector('[data-act=base]').addEventListener('click', go);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    });
    card.querySelector('[data-act=reviewer]')?.addEventListener('click', () => api.member(info.reviewer.id));
    card.querySelectorAll('details.rl-rules').forEach((d) => d.querySelector('[data-act=rules-save]')?.addEventListener('click', () => {
      const text = d.querySelector('textarea[name=rules]').value;
      act(() => api.rules(d.dataset.project, text), 'Règles enregistrées : le relecteur les lira à la prochaine relecture.');
    }));
    card.querySelector('[data-act=send]')?.addEventListener('click', () => {
      const ids = [...ui.picked];
      act(async () => {
        const res = await api.send(ids, { to: ui.to || null, note: ui.note });
        ui.note = '';
        const missions = res?.missions || (res?.mission ? [{ worktreeId: null, mission: res.mission }] : []);
        const sent = res?.sent || [];
        const told = sent.length ? `Remarques envoyées à ${andList(sent)}.` : '';
        if (missions.length) {
          // Un dépôt sans personne : la recrue reçoit ses remarques en mission (une à la fois).
          const rest = missions.slice(1).map((x) => x.project).filter(Boolean);
          const extra = [told, missions[0].project ? `Personne ne travaille dans ${missions[0].project} : ses remarques deviennent la mission d’une recrue.` : '', rest.length ? `Les remarques de ${andList(rest)} attendent aussi un membre.` : ''].filter(Boolean).join(' ');
          if (extra) api.toast?.(extra);
          api.recruit(missions[0].worktreeId, missions[0].mission);
          return '';
        }
        return told;
      });
    });
    setTimeout(() => { if (!m.contains(document.activeElement)) m.querySelector('#rl-title')?.focus(); }, 30);
  }

  return {
    // La relecture a bougé (événement de la tâche) : le panneau se relit, sauf pendant une saisie.
    reload() {
      if (ui.busy || ui.dismissing || m.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
      api.refresh().then((fresh) => {
        if (!fresh || !m.querySelector('.rl')) return;
        const was = info.review?.status;
        info = fresh;
        if (was !== info.review?.status) ui.notice = '';
        if (was !== 'done' && info.review?.status === 'done') defaults();
        draw();
      }).catch(() => {});
    },
  };
}

// Le Bureau de contrôle : la relecture de chaque tâche du monde, et les réglages par projet.
// api : load(), open(taskId), required(projectId, on), methods(), setMethod(id | null), importSkill(), manageSkills(),
// close().
export function createControle(m, api) {
  let data = null;
  let methods = null; // { list: [{ id, name, description }], review } : les skills du monde, et la méthode par défaut
  let error = '';
  const draw = () => {
    const rows = data?.rows || [];
    const running = rows.filter((r) => r.status === 'running' || r.status === 'verifying').length;
    m.innerHTML = `<div class="modal-card wide prj ctl" role="dialog" aria-modal="true" aria-labelledby="ctl-title">
      <div class="prj-head"><h2 id="ctl-title" tabindex="-1">${esc(SVC.controle.name)}</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fermer">×</button></div>
      <p class="muted">Les inspecteurs relisent tout le travail d’une tâche, tous ses dépôts ensemble, avant sa livraison, en lecture seule. ${running ? `<strong>${plural(running, 'relecture en cours', 'relectures en cours')}.</strong>` : ''}</p>
      ${!data ? '<p class="muted small">Chargement…</p>' : rows.length ? `<ul class="prj-list ctl-list">${rows.map((r) => `<li><span class="prj-main"><span class="proj-dot" style="--p:${safeColor(r.color)}"></span><strong>${esc(r.taskName)}</strong>
          ${(r.repos || []).map((x) => `<span class="wt-chip-sm" style="--p:${safeColor(x.color)}">${esc(x.name)}</span>`).join('')}${r.branch ? ` <code>${esc(r.branch)}</code>` : ''}
          <span class="muted small prj-st">${r.review ? `${stampHtml(r.review, { small: true })} ${r.review.at ? esc(ago(r.review.at)) : ''}${r.review.counts ? ` · ${plural(r.review.counts.total, 'remarque', 'remarques')}` : ''}` : 'Jamais relue'}</span></span>
          <button type="button" class="btn small-btn" data-open="${esc(r.taskId)}">${r.review ? 'Voir' : 'Faire relire'}</button></li>`).join('')}</ul>` : '<p class="muted small">Aucune tâche ouverte : rien à relire.</p>'}
      ${data?.projects?.length ? `<section><h3>Par projet</h3><ul class="prj-list">${data.projects.map((p) => `<li><span class="prj-main"><span class="proj-dot" style="--p:${safeColor(p.color)}"></span><strong>${esc(p.name)}</strong>
          <span class="muted small prj-st">${plural(p.stats.kept, 'remarque retenue', 'remarques retenues')} · ${plural(p.stats.dismissed, 'écartée', 'écartées')}${p.stats.kept + p.stats.dismissed ? ` · pertinence ${Math.round((100 * p.stats.kept) / (p.stats.kept + p.stats.dismissed))} %` : ''} · ${p.rules ? plural(p.rules.split('\n').filter((l) => l.trim()).length, 'règle', 'règles') : 'aucune règle'}</span></span>
          <label class="check"><input type="checkbox" data-req="${esc(p.id)}" ${p.reviewBeforeDelivery ? 'checked' : ''}> Relire avant chaque livraison</label></li>`).join('')}</ul></section>` : ''}
      ${methodSection()}
      <p class="error" role="alert" ${error ? '' : 'hidden'}>${esc(error)}</p>
      <div class="modal-actions"><button type="button" class="btn" data-act="close">Fermer</button></div></div>`;
    m.querySelectorAll('[data-act=close]').forEach((b) => b.addEventListener('click', () => api.close()));
    m.querySelectorAll('input[name=ctl-method]').forEach((x) => x.addEventListener('change', () => {
      api.setMethod(x.value === 'bureau' ? null : x.value).then((st) => { methods = st; error = ''; draw(); }).catch((e) => { error = e?.message || String(e); draw(); });
    }));
    m.querySelector('[data-act=skill-import]')?.addEventListener('click', () => api.importSkill());
    m.querySelector('[data-act=skill-manage]')?.addEventListener('click', () => api.manageSkills());
    m.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => api.open(b.dataset.open)));
    m.querySelectorAll('[data-req]').forEach((x) => x.addEventListener('change', () => {
      api.required(x.dataset.req, x.checked).then(load).catch((e) => { error = e?.message || String(e); draw(); });
    }));
  };
  // La méthode de relecture par défaut : celle du Bureau, ou l'un des skills importés (menu ⋯ › Skills).
  function methodSection() {
    if (!methods) return '';
    const current = methods.review || 'bureau';
    const option = (value, label, hint) => `<label class="check"><input type="radio" name="ctl-method" value="${esc(value)}" ${current === value ? 'checked' : ''}> ${label}</label>${hint ? `<span class="muted small">${esc(hint)}</span>` : ''}`;
    return `<section><h3>Méthode de relecture</h3>
      <div class="ctl-method">${option('bureau', `Celle ${esc(SVC.controle.of)}`, 'Conformité, ce qui peut casser, cohérence entre dépôts, sécurité, tests, conventions.')}
        ${methods.list.map((s) => option(s.id, `Skill « ${esc(s.name)} »`, s.description)).join('')}</div>
      <p class="muted small">L’inspecteur la suit pour savoir quoi chercher ; le cadre reste le même (lecture seule, preuves, verdict). Elle se change aussi au lancement de chaque relecture.</p>
      <p><button type="button" class="btn small-btn" data-act="skill-import">+ Importer un skill…</button> <button type="button" class="btn ghost small-btn" data-act="skill-manage">Gérer les skills</button></p></section>`;
  }
  const load = () => Promise.all([
    api.load().then((d) => { data = d; error = ''; }),
    api.methods ? api.methods().then((st) => { methods = st; }).catch(() => {}) : null,
  ]).then(() => { if (m.querySelector('.ctl') || !data) draw(); }).catch((e) => { error = e?.message || String(e); draw(); });
  draw();
  load();
  setTimeout(() => m.querySelector('#ctl-title')?.focus(), 30);
  return { reload: load };
}
