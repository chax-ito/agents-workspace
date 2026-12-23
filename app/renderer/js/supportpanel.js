// La console du Commissariat : les tickets de support venus de Jira, et ce qu'on en fait.
//
// Pensée pour une routine : en haut, la période (les 7 derniers jours, ou ta permanence si tu en as une) ; à gauche, les tickets, un
// point de couleur pour leur état et des onglets d'état pour les trier (à analyser, à décider, en traitement,
// réglés) ; à droite, le ticket choisi, avec une seule carte « prochaine étape » qui ne montre que ce qui sert
// maintenant : l'analyser, choisir la suite (lancer un dev, débloquer à la main, rien à faire), puis le marquer
// réglé. Sous la carte, le message du client et ce que lit l'enquêteur (la version masquée, repères surlignés ; un
// passage oublié se masque d'un geste). Le statut Jira ne change que par « Statut Jira ▾ ». Les commentaires se font
// dans Jira : « Copier », puis « Ouvrir dans Jira ».
// Au clavier, dans la liste : ↑ ↓ pour changer de ticket, A analyser, D lancer un dev, M débloquer à la main,
// O ouvrir dans Jira.
import { ago } from './branches.js';
import { noms, upperFirst } from './univers/index.js';

// Le nom du service du support dans l'univers (Mégapole : le Commissariat ; Les Alizés : le poste de secours).
const SVC = noms.services;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const PERIODS = { window: 'Permanence', today: 'Aujourd’hui', '7d': '7 derniers jours', '30d': '30 derniers jours', '90d': '3 derniers mois', all: 'Tout', custom: 'Entre deux dates' };
// Les périodes proposées : la permanence seulement si elle est réglée.
const periodsFor = (st) => Object.entries(PERIODS).filter(([k]) => k !== 'window' || st?.window);
// Le réglage d'une permanence, pré-rempli : la semaine de travail.
const WINDOW_PREFILL = { startDay: 1, startTime: '09:00', endDay: 5, endTime: '18:00' };
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
// « jeudi 26 nov., 12:00 »
const when = (ms) => new Date(ms).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
// Les heures proposées pour la permanence : toutes les demi-heures.
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
// Les états au Bureau, regroupés comme on les traite : à analyser, en analyse, à décider, en traitement, réglés.
const GROUPS = [['all', 'Tous'], ['todo', 'À analyser'], ['running', 'En analyse'], ['ready', 'À décider'], ['doing', 'En traitement'], ['done', 'Réglés']];
const groupOf = (local) => ({ analyse: 'running', analyse_ok: 'ready', dev: 'doing', manuel: 'doing', regle: 'done', rien: 'done' }[local?.state] || 'todo');
const STATE_TEXT = { todo: 'À analyser', running: 'Analyse en cours', ready: 'À décider', doing: 'En traitement', done: 'Réglé' };
const RECO = { dev: 'Lancer un dev', manuel: 'Débloquer à la main', rien: 'Rien à faire' };
const NATURE = { bug: 'Bug du code', donnee: 'Donnée à corriger', configuration: 'Configuration', utilisation: 'Mauvaise utilisation', doublon: 'Doublon', autre: 'Autre' };
const KINDS = { CLIENT: 'nom', EMAIL: 'e-mail', TEL: 'téléphone', ADRESSE: 'adresse', IBAN: 'IBAN', CARTE: 'carte', MASQUE: 'masqué à la main' };
const TOKEN_URL = 'https://id.atlassian.com/manage-profile/security/api-tokens';
// L'objet d'un mail sans ses « TR : », « Fwd: », « RE : » (lisible dans la liste ; le détail garde l'objet entier).
const subject = (s) => String(s || '').replace(/^\s*((tr|fwd?|fw|re|réf)\s*:\s*)+/i, '').trim() || String(s || '');
// Ce qu'on propose d'exclure depuis un ticket : le début de son résumé, avant « : » ou un tiret long (« ALERTE - CPU »).
const exclusionFor = (s) => { const x = subject(s); return (x.split(/\s*:\s+|\s+[–—]\s+/)[0] || x).slice(0, 60).trim(); };
// Les filtres rapides, sur les tickets déjà lus : le type, la priorité, la personne assignée.
const FACETS = [['type', 'Type', (t) => t.type || 'Sans type'], ['priority', 'Priorité', (t) => t.priority?.name || 'Sans priorité'], ['assignee', 'Assigné', (t) => t.assignee || 'Non assigné']];
const isProgress = (c) => c.simple && /cours|progress|traitement/i.test(`${c.to} ${c.name}`);

// Le texte masqué, ses repères surlignés.
function maskedHtml(text, spans) {
  let out = '', i = 0;
  for (const s of [...(spans || [])].sort((a, b) => a.start - b.start)) {
    if (s.start < i) continue;
    out += esc(text.slice(i, s.start)) + `<mark class="msk">${esc(text.slice(s.start, s.end))}</mark>`;
    i = s.end;
  }
  return out + esc(text.slice(i));
}

// api : state(), load(filters), ticket(key, extra), attachment(key, id), analyze(key, opts), decide(key, opts), note(key, texte),
// transitions(key), transition(key, id), devPrefill(key), startDev(key, prefill, alsoMove), setup(opts), forget(), exclusions(list),
// seen(), openUrl(url), member(id), agents() (les enquêteurs), projects (dépôts de la surface), plainSecret, close(),
// open (clé d'un ticket à ouvrir d'emblée).
export function createSupportPanel(m, api) {
  const ui = {
    // La permanence de la semaine d'abord, si elle est réglée (offset : 0 la dernière, -1 celle d'avant…) ; sinon les 7 derniers jours.
    view: 'list', st: api.state || {}, filters: { period: api.state?.window ? 'window' : '7d', offset: 0, open: true, text: '', hideAuto: true, group: 'all', from: '', to: '', facets: { type: '', priority: '', assignee: '' } },
    excluding: null, // le texte à exclure qu'on est en train d'écrire (null : pas d'ajout en cours)
    data: null, error: '', sel: api.open || null, detail: null, detailError: '', checked: new Set(), tab: 'ticket', trans: null, transOpen: false,
    preview: new Map(), sendImages: new Set(), busy: false, note: null, moveToo: false, repos: null, role: 'poly', reanalyze: false, change: false,
  };
  let seq = 0, dseq = 0, toastTimer = null;
  if (!ui.st.configured) ui.view = 'setup';

  const facetOk = (t) => FACETS.every(([k, , get]) => !ui.filters.facets[k] || get(t) === ui.filters.facets[k]);
  const tickets = () => (ui.data?.tickets || []).filter((t) => (!ui.filters.hideAuto || !t.auto) && facetOk(t));
  const visible = () => tickets().filter((t) => ui.filters.group === 'all' || groupOf(t.local) === ui.filters.group);

  // markSeen : le chef regarde la liste (ouverture, « Actualiser ») ; un relevé venu du cœur ne la marque pas vue
  // (sinon chaque relecture redéclencherait un relevé).
  async function load({ markSeen = false } = {}) {
    const n = ++seq;
    try {
      const d = await api.load({ period: ui.filters.period, offset: ui.filters.offset, open: ui.filters.open, text: ui.filters.text, from: ui.filters.from || undefined, to: ui.filters.to || undefined });
      if (n !== seq) return;
      ui.data = d;
      ui.st = d.state || ui.st;
      // La permanence a été retirée des réglages : la période revient aux 7 derniers jours.
      if (!ui.st.window && ui.filters.period === 'window') ui.filters.period = '7d';
      ui.error = '';
      if (markSeen) api.seen?.();
    } catch (e) {
      // Une interface plus récente que le cœur (fenêtre rechargée, Bureau pas relancé) : on le dit simplement.
      const msg = e?.message || String(e);
      if (n === seq) ui.error = /Période inconnue/.test(msg) ? 'Le Bureau tourne encore avec une version d’avant cette période : ferme-le complètement et relance-le (npm start).' : msg;
    }
    if (ui.view === 'list') draw();
    if (!ui.sel && visible()[0]) select(visible()[0].key);
  }

  async function select(key) {
    if (!key) return;
    if (ui.sel !== key) Object.assign(ui, { trans: null, transOpen: false, sendImages: new Set(), preview: new Map(), note: null, moveToo: false, repos: null, reanalyze: false, change: false, tab: 'ticket' }, ui.excludeFrom === 'ticket' ? { excluding: null } : {});
    ui.sel = key;
    const n = ++dseq;
    ui.detailError = '';
    if (ui.detail?.ticket?.key !== key) ui.detail = null;
    draw();
    try {
      const d = await api.ticket(key);
      if (n !== dseq) return;
      ui.detail = d;
    } catch (e) { if (n === dseq) ui.detailError = e?.message || String(e); }
    draw();
  }

  // Un message bref, en bas de la console, qui s'efface tout seul.
  function toast(text) {
    clearTimeout(toastTimer);
    m.querySelector('.sp-toast')?.remove();
    if (!text) return;
    const el = document.createElement('div');
    el.className = 'sp-toast';
    el.setAttribute('role', 'status');
    el.textContent = text;
    m.querySelector('.sp')?.appendChild(el);
    toastTimer = setTimeout(() => el.remove(), 4500);
  }

  // ---------- Le branchement sur Jira ----------
  function setupHtml() {
    const s = ui.st;
    const projects = api.projects || [];
    const chosen = new Set(s.projectIds || []);
    const pats = s.patterns || [];
    const win = s.window || WINDOW_PREFILL;
    const daySel = (name, v, label) => `<select name="${name}" aria-label="${label}">${DAYS.map((d, i) => `<option value="${i}" ${v === i ? 'selected' : ''}>${d}</option>`).join('')}</select>`;
    const timeSel = (name, v, label) => `<select name="${name}" aria-label="${label}">${TIMES.map((t) => `<option ${v === t ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
    return `<form class="sp-setup">
      ${s.configured ? '' : `<div class="sp-card sp-demo"><div><strong>Pas encore de Jira sous la main ?</strong><p class="sp-hint">Douze tickets inventés (les réclamations d’une boutique en ligne), pour découvrir la console sans rien brancher.</p></div><button type="button" class="btn" data-act="demo">Essayer avec des tickets d’exemple</button></div>`}
      <section class="sp-card"><h4><span class="sp-n">1</span>Connexion à Jira Cloud</h4>
        <div class="sp-grid">
          <label>Adresse du site<input name="site" placeholder="ton-entreprise.atlassian.net" value="${esc(s.demo ? '' : s.site)}" autocomplete="off"></label>
          <label>E-mail du compte Atlassian<input name="email" type="email" value="${esc(s.email || '')}" autocomplete="off"></label>
          <label class="sp-span">Jeton d’API<input name="token" type="password" placeholder="${s.configured && !s.demo ? 'Déjà enregistré : laisse vide pour le garder' : 'Colle ici ton jeton'}" autocomplete="off"></label>
        </div>
        <p class="sp-hint">Le jeton se crée dans ton compte Atlassian <button type="button" class="sp-link" data-url="${TOKEN_URL}">(créer un jeton d’API ↗)</button>. ${api.plainSecret ? '<span class="warn">Le coffre du système n’est pas disponible ici : il sera gardé en clair dans le dossier des données.</span>' : 'Il est chiffré par le coffre du système.'}</p></section>
      <section class="sp-card"><h4><span class="sp-n">2</span>Les tickets à suivre</h4>
        <label>Filtre JQL, sans dates<input name="jql" placeholder="project = SUP AND statusCategory != Done" value="${esc(s.demo ? '' : s.jql || '')}" autocomplete="off"></label>
        <p class="sp-hint">N’importe quel filtre : un projet, des types, des étiquettes, une file de Jira Service Management (ouvre-la dans la recherche, icône ↗ à côté de « Tri », et copie son JQL). La période se choisit dans la console.</p>
        <label>Ne jamais récupérer les tickets dont le résumé contient <span class="sp-hint">(un texte par ligne)</span><textarea name="exclusions" rows="3" placeholder="ALERTE - CPU" spellcheck="false">${esc((s.exclusions || []).join('\n'))}</textarea></label>
        <div class="sp-win"><label class="sp-chip-check"><input type="checkbox" name="hasWin" ${s.window ? 'checked' : ''}><span>Une permanence chaque semaine :</span></label><span>du</span>${daySel('wsd', win.startDay, 'Jour de début')}${timeSel('wst', win.startTime, 'Heure de début')}<span>au</span>${daySel('wed', win.endDay, 'Jour de fin')}${timeSel('wet', win.endTime, 'Heure de fin')}</div>
        <p class="sp-hint">Si tu traites le support à heures fixes : la console s’ouvre alors sur les tickets créés pendant ta dernière permanence. Sinon, sur les 7 derniers jours.</p>
        <label class="sp-inline">Nouveaux tickets relevés toutes les<select name="poll">${[1, 3, 5, 10, 30].map((n) => `<option value="${n}" ${(s.pollMinutes || 3) === n ? 'selected' : ''}>${n} min</option>`).join('')}</select></label></section>
      <section class="sp-card"><h4><span class="sp-n">3</span>Le code que lisent les enquêteurs</h4>
        <div class="sp-chips">${projects.length ? projects.map((p) => `<label class="sp-chip-check"><input type="checkbox" name="repo" value="${esc(p.id)}" ${chosen.has(p.id) || (!chosen.size && projects.length === 1) ? 'checked' : ''}><span>${esc(p.name)}</span></label>`).join('') : '<p class="sp-hint">Aucun dépôt branché à la surface : les enquêteurs n’analyseront que le ticket.</p>'}</div>
        <p class="sp-hint">En lecture seule, sur la copie principale de chaque dépôt.</p></section>
      <section class="sp-card"><h4><span class="sp-n">4</span>Les données client à masquer</h4>
        <p class="sp-hint">Toujours masqués : les noms (l’expéditeur d’un mail transféré, après une civilité), e-mails, téléphones, adresses, IBAN et cartes. Ajoute tes propres formats (numéros de commande, de client, de contrat…) :</p>
        <div class="sp-pats"><div class="sp-pat sp-pat-head"><span>Repère</span><span>Expression régulière</span></div>${pats.map((p) => `<div class="sp-pat"><input name="plabel" value="${esc(p.label)}" placeholder="COMMANDE" aria-label="Nom du repère"><input name="pregex" value="${esc(p.regex)}" placeholder="\\bCMD-\\d{6}\\b" aria-label="Expression régulière"></div>`).join('')}
          <div class="sp-pat"><input name="plabel" placeholder="COMMANDE" aria-label="Nom du repère"><input name="pregex" placeholder="\\bCMD-\\d{6}\\b" aria-label="Expression régulière"></div>
          <div class="sp-pat"><input name="plabel" placeholder="CLIENT_ID" aria-label="Nom du repère"><input name="pregex" placeholder="\\bC\\d{6}\\b" aria-label="Expression régulière"></div></div>
        <label>Champs Jira à masquer en entier <span class="sp-hint">(libellés séparés par des virgules)</span><input name="fields" value="${esc((s.maskFields || []).join(', '))}" placeholder="Client, E-mail client" autocomplete="off"></label>
        <label class="sp-chip-check sp-wide"><input type="checkbox" name="keep" ${s.keepReporter === true ? 'checked' : ''}><span>Le demandeur Jira est un collègue (il transmet le mail du client) : ne pas masquer son nom</span></label></section>
      <div class="sp-setup-actions">${s.configured ? `<button type="button" class="btn ghost danger" data-act="forget">Débrancher</button>${s.demo ? '' : '<button type="button" class="btn ghost" data-act="demo">Tickets d’exemple</button>'}` : ''}<span class="grow"></span>
        ${s.configured ? '<button type="button" class="btn" data-act="back">Annuler</button>' : ''}${s.demo ? '<button type="button" class="btn" data-act="save-demo" title="Garder les tickets d’exemple avec ces réglages">Enregistrer</button>' : ''}<button type="submit" class="btn primary">Brancher sur Jira</button></div>
    </form>`;
  }
  function readSetup(f, demo = false) {
    const labels = [...f.querySelectorAll('input[name=plabel]')].map((x) => x.value.trim());
    const regexes = [...f.querySelectorAll('input[name=pregex]')].map((x) => x.value.trim());
    return {
      demo, site: f.site.value.trim(), email: f.email.value.trim(), token: f.token.value.trim(), jql: f.jql.value.trim(),
      projectIds: [...f.querySelectorAll('input[name=repo]:checked')].map((x) => x.value),
      patterns: labels.map((label, i) => ({ label, regex: regexes[i] })).filter((p) => p.label && p.regex),
      maskFields: f.fields.value.split(',').map((x) => x.trim()).filter(Boolean), keepReporter: f.keep.checked, pollMinutes: Number(f.poll.value),
      window: f.hasWin.checked ? { startDay: Number(f.wsd.value), startTime: f.wst.value, endDay: Number(f.wed.value), endTime: f.wet.value } : null,
      exclusions: f.exclusions.value.split('\n').map((x) => x.trim()).filter(Boolean),
    };
  }

  // ---------- La période (en haut) ----------
  function periodHtml() {
    const f = ui.filters, r = ui.data?.range;
    const all = tickets();
    const count = (g) => all.filter((t) => groupOf(t.local) === g).length;
    const urgent = all.filter((t) => t.priority?.urgent && groupOf(t.local) !== 'done').length;
    const stats = ui.data ? [plural(all.length, 'ticket', 'tickets'), count('todo') && `${count('todo')} à analyser`, count('ready') && `${count('ready')} à décider`, urgent && `<span class="sp-urg">${plural(urgent, 'urgent', 'urgents')}</span>`].filter(Boolean).join(' · ') : 'Lecture de Jira…';
    const main = f.period === 'window'
      ? `<button type="button" class="sp-arrow" data-week="-1" title="La permanence d’avant" aria-label="Permanence précédente">‹</button>
        <div class="sp-period-text"><span class="sp-eyebrow">Permanence${r?.ongoing ? ' · en cours' : f.offset < 0 ? ` · il y a ${plural(-f.offset, 'semaine', 'semaines')}` : ''}</span>
          <strong>${r ? `${esc(when(r.start))} → ${esc(when(r.end))}` : '…'}</strong></div>
        <button type="button" class="sp-arrow" data-week="1" title="La permanence suivante" aria-label="Permanence suivante" ${f.offset >= 0 ? 'disabled' : ''}>›</button>`
      : `<div class="sp-period-text"><span class="sp-eyebrow">Période</span><strong>${esc(PERIODS[f.period])}</strong></div>
        ${f.period === 'custom' ? `<input type="date" name="from" value="${esc(f.from)}" aria-label="Du"><span class="muted">au</span><input type="date" name="to" value="${esc(f.to)}" aria-label="Au">` : ''}`;
    return `<div class="sp-period">
      <div class="sp-period-main">${main}</div>
      <div class="sp-period-stats">${stats}</div>
      <label class="sp-period-pick"><span class="sr-only">Période</span><select name="period">${periodsFor(ui.st).map(([k, v]) => `<option value="${k}" ${k === f.period ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    </div>`;
  }

  // ---------- La liste ----------
  function rowHtml(t) {
    const g = groupOf(t.local);
    const reco = g === 'ready' && t.local.recommandation ? ` · ${RECO[t.local.recommandation].toLowerCase()} conseillé` : '';
    return `<li class="sp-row st-${g}${t.key === ui.sel ? ' sel' : ''}" data-key="${esc(t.key)}" role="option" aria-selected="${t.key === ui.sel}">
      <span class="sp-dot" aria-hidden="true"></span>
      <div class="sp-row-main">
        <div class="sp-row-top"><span class="sp-key">${esc(t.key)}</span>${t.fresh ? '<span class="sp-fresh" title="Arrivé depuis ta dernière visite">nouveau</span>' : ''}<span class="sp-age">${esc(ago(t.created))}</span></div>
        <div class="sp-row-title">${esc(subject(t.summary))}</div>
        <div class="sp-row-sub">${esc(STATE_TEXT[g])}${esc(reco)}${t.priority?.urgent && g !== 'done' ? ' · <span class="sp-urg">urgent</span>' : ''}</div>
      </div>
      <input type="checkbox" class="sp-pick" data-check="${esc(t.key)}" ${ui.checked.has(t.key) ? 'checked' : ''} title="Choisir pour une analyse groupée" aria-label="Choisir ${esc(t.key)}">
    </li>`;
  }
  function listHtml() {
    const all = tickets();
    const list = visible();
    const pills = GROUPS.map(([g, label]) => {
      const n = g === 'all' ? all.length : all.filter((t) => groupOf(t.local) === g).length;
      if (g === 'running' && !n && ui.filters.group !== g) return '';
      return `<button type="button" class="sp-pill${ui.filters.group === g ? ' on' : ''}" data-group="${g}">${label}<span>${n}</span></button>`;
    }).join('');
    const empty = !ui.data ? '<li class="sp-none">Lecture de Jira…</li>'
      : !all.length ? `<li class="sp-none"><strong>Aucun ticket</strong><span>${ui.filters.period === 'window' ? 'dans cette permanence' : 'sur cette période'}${ui.filters.open ? ', parmi les tickets ouverts' : ''}.</span></li>`
        : '<li class="sp-none"><span>Aucun ticket dans cet état.</span></li>';
    // Les filtres rapides : un menu par critère qui a au moins deux valeurs parmi les tickets lus (ou déjà choisi).
    const raw = (ui.data?.tickets || []).filter((t) => !ui.filters.hideAuto || !t.auto);
    const facets = FACETS.map(([k, label, get]) => {
      const values = [...new Set(raw.map(get))].sort((a, b) => a.localeCompare(b, 'fr'));
      const cur = ui.filters.facets[k];
      if (values.length < 2 && !cur) return '';
      return `<label class="sp-facet${cur ? ' on' : ''}"><span class="sr-only">${label}</span><select data-facet="${k}" title="${label}"><option value="">${label}</option>${values.map((v) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
    }).join('');
    const anyFacet = Object.values(ui.filters.facets).some(Boolean);
    const ex = ui.st.exclusions || [];
    return `<section class="sp-left">
      <form class="sp-search" role="search"><input type="search" name="text" value="${esc(ui.filters.text)}" placeholder="Rechercher dans les tickets…" autocomplete="off" aria-label="Rechercher dans Jira"></form>
      ${facets ? `<div class="sp-facets">${facets}${anyFacet ? '<button type="button" class="sp-link" data-act="facets-x">effacer</button>' : ''}</div>` : ''}
      <div class="sp-pills" role="tablist" aria-label="État au Bureau">${pills}</div>
      ${ui.checked.size ? `<div class="sp-batch"><span>${plural(ui.checked.size, 'ticket choisi', 'tickets choisis')}</span><button type="button" class="btn small-btn primary" data-act="analyze-many">🔍 Analyser</button><button type="button" class="btn small-btn ghost" data-act="uncheck">Annuler</button></div>` : ''}
      <ul class="sp-list" role="listbox" tabindex="0" aria-label="Tickets" title="↑ ↓ changer de ticket · A analyser · D lancer un dev · M débloquer à la main · O ouvrir dans Jira">${list.map(rowHtml).join('') || empty}</ul>
      <div class="sp-list-foot">
        <label class="sp-toggle"><input type="checkbox" name="open" ${ui.filters.open ? 'checked' : ''}><span>Ouverts seulement</span></label>
        <label class="sp-toggle"><input type="checkbox" name="auto" ${ui.filters.hideAuto ? 'checked' : ''}><span>Sans réponses automatiques</span></label>
        <div class="sp-excl">${ex.length ? '<span class="sp-excl-label" title="Les tickets dont le résumé contient l’un de ces textes ne sont jamais récupérés">Jamais récupérés :</span>' : ''}
          ${ex.map((x, i) => `<span class="sp-excl-chip">${esc(x)}<button type="button" data-unexclude="${i}" aria-label="Récupérer à nouveau les tickets « ${esc(x)} »" title="Récupérer à nouveau">×</button></span>`).join('')}
          ${ui.excluding === null ? `<button type="button" class="sp-link" data-act="exclude-new" title="Par exemple les alertes automatiques « ALERTE - CPU »">${ex.length ? '+ ajouter' : 'Ne jamais récupérer certains tickets…'}</button>` : ''}</div>
        ${ui.excluding !== null && ui.excludeFrom === 'list' ? excludeFormHtml() : ''}
        ${ui.data?.jql ? `<details class="sp-jql"><summary>Requête Jira</summary><code>${esc(ui.data.jql)}</code><p class="sp-hint">À coller dans la recherche avancée de Jira pour comparer.</p></details>` : ''}
      </div>
    </section>`;
  }

  // Ajouter une exclusion : le texte du résumé (prérempli depuis un ticket), modifiable avant de valider.
  function excludeFormHtml() {
    return `<form class="sp-excl-form"><label class="sp-hint" for="sp-excl-in">Ne plus récupérer les tickets dont le résumé contient :</label>
      <div><input id="sp-excl-in" name="excl" value="${esc(ui.excluding)}" placeholder="ALERTE - CPU" autocomplete="off" maxlength="100"><button type="submit" class="btn small-btn primary">Exclure</button><button type="button" class="sp-link" data-act="exclude-cancel">annuler</button></div></form>`;
  }

  // ---------- Le ticket choisi ----------
  // La carte « prochaine étape » : ce qui sert maintenant, et rien d'autre.
  function analyzeForm(d, again = false) {
    const all = api.projects || [];
    const defaults = d.projects?.length ? d.projects.map((p) => p.id) : (ui.st.projectIds || []);
    const repos = ui.repos || new Set(defaults);
    return `<div class="sp-opts">
        ${all.length ? `<div class="sp-opt"><span class="sp-opt-label">Code lu</span><div class="sp-chips">${all.map((p) => `<label class="sp-chip-check"><input type="checkbox" data-repo="${esc(p.id)}" ${repos.has(p.id) ? 'checked' : ''}><span>${esc(p.name)}</span></label>`).join('')}</div></div>` : ''}
        <div class="sp-opt"><span class="sp-opt-label">Profil</span><div class="sp-seg" role="radiogroup">${[['poly', 'Sonnet'], ['senior', 'Opus']].map(([v, l]) => `<button type="button" role="radio" aria-checked="${ui.role === v}" class="${ui.role === v ? 'on' : ''}" data-role="${v}">${l}</button>`).join('')}</div></div>
      </div>
      <div class="sp-actions"><button type="button" class="btn primary" data-act="analyze">🔍 ${again ? 'Analyser à nouveau' : 'Analyser'}</button>
        <span class="sp-hint">Il lit la version masquée${ui.sendImages.size ? ` et ${plural(ui.sendImages.size, 'capture', 'captures')}` : ''} et le code, sans rien modifier.</span></div>`;
  }
  function decisionsHtml(d, { compact = false } = {}) {
    const reco = d.analysis?.recommandation;
    const progress = (ui.trans || []).find(isProgress);
    const btn = (k, label, title) => `<button type="button" class="btn${reco === k ? ' primary' : compact ? ' ghost' : ''}" data-act="${k}" title="${esc(title)}">${label}</button>`;
    return `<div class="sp-actions sp-decide">
        ${btn('dev', 'Lancer un dev', 'Une tâche préremplie (branche, brief masqué, dépôt), liée au ticket (D)')}
        ${btn('manuel', 'Débloquer à la main', 'Tu fais la manipulation toi-même (M)')}
        ${btn('rien', 'Rien à faire', 'Pas un bug, ou un doublon')}</div>
      ${progress ? `<label class="sp-toggle sp-move"><input type="checkbox" name="move" ${ui.moveToo ? 'checked' : ''}><span>En lançant le dev, passer aussi le ticket à « ${esc(progress.to || progress.name)} » dans Jira</span></label>` : ''}`;
  }
  function replyHtml(a) {
    if (!a?.reponse) return '';
    return `<div class="sp-sub"><div class="sp-sub-head"><h5>Brouillon de réponse</h5><button type="button" class="btn small-btn" data-copy="reply">Copier</button><button type="button" class="sp-link" data-act="jira">Ouvrir dans Jira ↗</button></div>
      <p class="sp-reply-text">${esc(a.reponse)}</p></div>`;
  }
  function stepsHtml(a) {
    return a?.manuel?.etapes?.length ? `<div class="sp-sub"><h5>Pour débloquer à la main</h5><ol class="sp-steps">${a.manuel.etapes.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>` : '';
  }
  function nextStepHtml(d) {
    const a = d.analysis;
    const g = groupOf(d.local);
    if (g === 'running') {
      const who = (api.agents?.() || []).find((x) => x.id === d.local.agentId);
      return `<section class="sp-card sp-next running"><div class="sp-running"><span class="rl-scan" aria-hidden="true"></span>
        <div><h4>${esc(who?.name || 'Un enquêteur')} enquête sur ce ticket</h4><p class="sp-hint">Son analyse s’affichera ici. Ses demandes éventuelles arrivent dans « À traiter ».</p></div>
        ${who ? '<button type="button" class="btn small-btn" data-act="agent">Voir sa fiche</button>' : ''}</div></section>`;
    }
    if (g === 'done') {
      return `<section class="sp-card sp-next done"><div class="sp-card-head"><h4>✓ ${d.local.state === 'rien' ? 'Rien à faire' : 'Réglé'}</h4><span class="grow"></span><button type="button" class="sp-link" data-act="reopen">Rouvrir</button></div>
        ${d.local.state === 'rien' ? replyHtml(a) : '<p class="sp-hint">Son statut Jira ne change pas tout seul : « Statut Jira ▾ » en haut.</p>'}</section>`;
    }
    if (g === 'doing') {
      const dev = d.local.state === 'dev';
      return `<section class="sp-card sp-next doing"><div class="sp-card-head"><h4>${dev ? 'Dev lancé' : 'Déblocage à la main'}</h4><span class="grow"></span><button type="button" class="sp-link" data-act="change">Changer de suite</button></div>
        ${dev ? `<p class="sp-hint">${d.local.taskId ? 'Une tâche de dev est ouverte, liée au ticket : elle rejoindra ses archives.' : 'La tâche de dev est close ou n’a pas été créée.'}</p>` : stepsHtml(a)}
        ${replyHtml(a)}
        ${ui.change ? decisionsHtml(d, { compact: true }) : ''}
        <div class="sp-actions"><button type="button" class="btn primary" data-act="regle">✓ Marquer réglé</button></div></section>`;
    }
    if (!a || ui.reanalyze) {
      return `<section class="sp-card sp-next"><div class="sp-card-head"><h4>${a ? 'Analyser à nouveau' : 'Analyser ce ticket'}</h4>${a ? '<span class="grow"></span><button type="button" class="sp-link" data-act="reanalyze-cancel">Annuler</button>' : ''}</div>
        <p class="sp-hint">Un enquêteur lit le ticket masqué et le code, puis te propose une suite. Ça prend quelques minutes.</p>
        ${analyzeForm(d, !!a)}
        ${a ? '' : `<div class="sp-or"><span>ou, sans analyse :</span>${decisionsHtml(d, { compact: true })}</div>`}</section>`;
    }
    const files = (a.cause?.fichiers || []).map((f) => `<code>${esc(f.depot ? `${f.depot}/` : '')}${esc(f.fichier)}${f.ligne ? `:${f.ligne}` : ''}</code>`).join(' ');
    return `<section class="sp-card sp-next ready">
      <div class="sp-card-head"><h4>Analyse</h4><span class="sp-hint">${d.by ? `par ${esc(d.by)} · ` : ''}${esc(ago(d.analyzedAt))}</span><span class="grow"></span><button type="button" class="sp-link" data-act="reanalyze">Analyser à nouveau</button></div>
      <p class="sp-constat">${esc(a.constat)}</p>
      <dl class="sp-facts">
        <dt>Nature</dt><dd>${esc(NATURE[a.nature] || a.nature)}${a.reproductible !== 'inconnu' ? ` · reproductible : ${esc(a.reproductible)}` : ''}</dd>
        ${a.cause?.explication ? `<dt>Cause probable</dt><dd>${esc(a.cause.explication)} <span class="sp-hint">(certitude ${esc(a.cause.certitude)})</span></dd>` : ''}
        ${files ? `<dt>Où</dt><dd>${files}</dd>` : ''}
        ${a.similaires?.length ? `<dt>Même cause que</dt><dd>${a.similaires.map((k) => `<button type="button" class="sp-link" data-goto="${esc(k)}">${esc(k)}</button>`).join(', ')}</dd>` : ''}
        ${a.recommandation === 'dev' && a.dev?.brief ? `<dt>À corriger</dt><dd>${esc(a.dev.brief)}</dd>` : ''}
      </dl>
      <div class="sp-reco"><span>Il conseille :</span> <strong>${esc(RECO[a.recommandation])}</strong></div>
      ${decisionsHtml(d)}
      ${stepsHtml(a)}${replyHtml(a)}</section>`;
  }

  function ticketTab(d) {
    const t = d.ticket;
    const att = (t.attachments || []).filter((a) => !a.signature);
    return `<div class="sp-mail">${esc(t.description || '(pas de description)')}</div>
      ${(t.comments || []).length ? `<h5 class="sp-sec">Commentaires</h5>${t.comments.map((c) => `<div class="sp-comment"><div class="sp-comment-head"><strong>${esc(c.author || '')}</strong><span class="sp-hint">${esc(ago(c.created))}</span></div><div class="sp-mail">${esc(c.body)}</div></div>`).join('')}` : ''}
      ${att.length ? `<h5 class="sp-sec">Pièces jointes</h5><ul class="sp-att">${att.map((a) => `<li><span class="sp-att-name">${esc(a.name)}</span>${a.image ? `<button type="button" class="sp-link" data-img="${esc(a.id)}">${ui.preview.has(a.id) ? 'masquer' : 'voir'}</button>
          <label class="sp-toggle"><input type="checkbox" data-send="${esc(a.id)}" ${ui.sendImages.has(a.id) ? 'checked' : ''} ${ui.preview.has(a.id) ? '' : 'disabled title="Regarde-la d’abord"'}><span>la montrer à l’enquêteur</span></label>` : '<span class="sp-hint">à ouvrir dans Jira</span>'}
          ${ui.preview.get(a.id) ? `<img class="sp-img" alt="${esc(a.name)}" src="data:${esc(ui.preview.get(a.id).type)};base64,${ui.preview.get(a.id).data}">` : ''}</li>`).join('')}</ul>
          <p class="sp-hint">Une capture peut contenir des données client : elle ne part chez l’enquêteur que si tu la coches, après l’avoir regardée.</p>` : ''}`;
  }
  function maskTab(d) {
    const k = Object.entries(d.masked.kinds || {}).map(([kind, n]) => `${n} ${KINDS[kind] || kind.toLowerCase()}`).join(', ');
    return `<div class="sp-mask-info"><p>${k ? `Remplacés par des repères : <strong>${esc(k)}</strong>.` : 'Aucune donnée personnelle repérée.'}${d.masked.dropped?.quoted ? ` ${plural(d.masked.dropped.quoted, 'ancien message cité retiré', 'anciens messages cités retirés')}.` : ''}${d.masked.dropped?.signatures ? ' Signatures retirées.' : ''}</p>
        <p class="sp-hint">C’est exactement ce que lit l’enquêteur. Un nom ou un numéro a échappé au masque ? Sélectionne-le dans le texte, puis :</p>
        <button type="button" class="btn small-btn" data-act="mask-sel">Masquer la sélection</button></div>
      ${d.extra?.length ? `<p class="sp-hint">Masqués à la main (jusqu’à la fermeture du Bureau) : ${d.extra.map((x, i) => `<span class="sp-extra">${esc(x)}<button type="button" data-unmask="${i}" aria-label="Ne plus masquer ${esc(x)}">×</button></span>`).join(' ')}</p>` : ''}
      <div class="sp-mail sp-masked" tabindex="0">${maskedHtml(d.masked.text, d.masked.spans)}</div>`;
  }
  function statusHtml(d) {
    const t = d.ticket;
    if (!ui.transOpen) return `<button type="button" class="sp-jstatus" data-act="trans-open" title="Changer le statut dans Jira">${esc(t.status?.name || 'Statut')} <span aria-hidden="true">▾</span></button>`;
    if (ui.trans === null) return '<span class="sp-hint">Lecture des statuts…</span>';
    if (!ui.trans.length) return '<span class="sp-hint">Aucun changement de statut possible.</span> <button type="button" class="sp-link" data-act="trans-close">fermer</button>';
    return `<span class="sp-trans"><select name="trans" aria-label="Nouveau statut">${ui.trans.map((c) => `<option value="${esc(c.id)}" ${c.simple ? '' : 'data-hard="1"'}>${esc(c.to || c.name)}${c.simple ? '' : ' (à faire dans Jira)'}</option>`).join('')}</select>
      <button type="button" class="btn small-btn primary" data-act="trans-go">Passer</button><button type="button" class="sp-link" data-act="trans-close">annuler</button></span>`;
  }
  function detailHtml() {
    if (!ui.sel) return '<div class="sp-empty"><p>Choisis un ticket dans la liste.</p></div>';
    if (ui.detailError) return `<div class="sp-empty"><p class="error">${esc(ui.detailError)}</p></div>`;
    const d = ui.detail;
    if (!d) return '<div class="sp-empty"><p>Lecture du ticket…</p></div>';
    const t = d.ticket;
    const n = Object.values(d.masked.kinds || {}).reduce((x, y) => x + y, 0);
    const note = ui.note ?? d.local.note ?? '';
    return `<div class="sp-d-top"><button type="button" class="sp-keylink" data-act="jira" title="Ouvrir le ticket dans Jira (O)">${esc(t.key)} ↗</button><span class="grow"></span><span class="sp-hint">Statut Jira</span>${statusHtml(d)}</div>
      <h3 class="sp-d-title" title="${esc(t.summary)}">${esc(subject(t.summary))}</h3>
      <p class="sp-d-meta">${[t.reporter?.name && esc(t.reporter.name), esc(ago(t.created)), t.priority?.name && `priorité ${esc(t.priority.name.toLowerCase())}`, t.assignee && `assigné à ${esc(t.assignee)}`].filter(Boolean).join(' · ')}${t.priority?.urgent ? ' <span class="sp-urg">urgent</span>' : ''}
        ${ui.excluding === null ? '<button type="button" class="sp-link sp-d-excl" data-act="exclude-this" title="Par exemple les alertes automatiques « ALERTE - CPU »">Ne plus récupérer ce genre de ticket</button>' : ''}</p>
      ${ui.excluding !== null && ui.excludeFrom === 'ticket' ? `<div class="sp-card sp-excl-card">${excludeFormHtml()}</div>` : ''}
      ${nextStepHtml(d)}
      <div class="sp-tabs" role="tablist">${[['ticket', 'Message du client'], ['masque', `Ce que lit l’enquêteur${n ? ` <span>${n} masqué${n > 1 ? 's' : ''}</span>` : ''}`]].map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${ui.tab === k}">${l}</button>`).join('')}</div>
      <div class="sp-tab-body">${ui.tab === 'masque' ? maskTab(d) : ticketTab(d)}</div>
      <details class="sp-note" ${note ? 'open' : ''}><summary>Ta note${note ? '' : ' (gardée au Bureau)'}</summary><textarea name="note" rows="3" placeholder="Ce que tu as fait, à qui tu as répondu…">${esc(note)}</textarea></details>`;
  }

  function draw() {
    if (!m.isConnected) return;
    const listFocus = !!document.activeElement?.closest?.('.sp-list');
    const s = ui.st;
    const head = (sub, tools) => `<header class="sp-top"><div class="sp-brand"><span class="sp-badge" aria-hidden="true">🛡</span><div><h2 id="sp-title" tabindex="-1">${esc(SVC.commissariat.name)}</h2><span class="sp-hint">${sub}</span></div></div>
      <div class="sp-tools">${tools}<button type="button" class="sp-icon" data-act="close" aria-label="Fermer" title="Fermer">×</button></div></header>`;
    if (ui.view === 'setup') {
      m.innerHTML = `<div class="modal-card sp sp-setup-card" role="dialog" aria-modal="true" aria-labelledby="sp-title">
        ${head('Brancher le support sur Jira', '')}<div class="sp-scroll">${ui.error ? `<p class="sp-error" role="alert">${esc(ui.error)}</p>` : ''}${setupHtml()}</div></div>`;
      wire();
      return;
    }
    const sub = [s.demo ? 'Tickets d’exemple (inventés)' : esc(String(s.site || '').replace(/^https:\/\//, '')), s.account && esc(s.account), s.lastPoll && `relevé ${esc(ago(s.lastPoll))}`].filter(Boolean).join(' · ');
    m.innerHTML = `<div class="modal-card sp" role="dialog" aria-modal="true" aria-labelledby="sp-title">
      ${head(sub, '<button type="button" class="sp-icon" data-act="refresh" title="Relire Jira" aria-label="Actualiser">↻</button><button type="button" class="sp-icon" data-act="settings" title="Réglages" aria-label="Réglages">⚙</button>')}
      ${ui.error ? `<p class="sp-error" role="alert">${esc(ui.error)}<button type="button" data-act="err-x" aria-label="Fermer le message">×</button></p>` : ''}
      ${periodHtml()}
      <div class="sp-cols">${listHtml()}<section class="sp-right">${detailHtml()}</section></div>
    </div>`;
    wire();
    if (listFocus) m.querySelector('.sp-list')?.focus();
    m.querySelector('.sp-row.sel')?.scrollIntoView({ block: 'nearest' });
  }

  async function act(fn, notice) {
    if (ui.busy) return;
    ui.busy = true;
    ui.error = '';
    let ok = false;
    try { await fn(); ok = true; } catch (e) { ui.error = e?.message || String(e); }
    ui.busy = false;
    draw();
    if (ok && notice) toast(notice);
  }
  const refreshDetail = () => (ui.sel ? select(ui.sel) : null);

  async function decide(decision) {
    const key = ui.sel;
    if (!key) return;
    if (decision === 'dev') {
      try {
        const pre = await api.devPrefill(key);
        const move = ui.moveToo ? (ui.trans || []).find(isProgress) : null;
        api.startDev(key, pre, move?.id || null);
      } catch (e) { ui.error = e?.message || String(e); draw(); }
      return;
    }
    await act(async () => { await api.decide(key, { decision }); ui.change = false; await load(); await refreshDetail(); },
      decision === 'manuel' ? 'Noté : tu débloques à la main.' : decision === 'regle' ? 'Ticket réglé au Bureau.' : decision === 'nouveau' ? 'Ticket rouvert.' : 'Noté.');
  }

  function wire() {
    const card = m.querySelector('.modal-card');
    card.querySelectorAll('[data-act=close]').forEach((b) => b.addEventListener('click', () => api.close()));
    card.querySelectorAll('[data-url]').forEach((b) => b.addEventListener('click', () => api.openUrl(b.dataset.url)));
    // Le branchement.
    const sf = card.querySelector('form.sp-setup');
    if (sf) {
      const go = (demo, notice) => act(async () => { ui.st = await api.setup(readSetup(sf, demo)); ui.filters.period = ui.st.window ? 'window' : ui.filters.period === 'window' ? '7d' : ui.filters.period; ui.filters.offset = 0; ui.view = 'list'; ui.data = null; ui.sel = null; await load({ markSeen: true }); }, notice || (demo ? 'Douze réclamations inventées sont chargées.' : `${upperFirst(SVC.commissariat.the)} branché sur Jira.`));
      sf.addEventListener('submit', (e) => { e.preventDefault(); go(false); });
      sf.querySelectorAll('[data-act=demo]').forEach((b) => b.addEventListener('click', () => go(true)));
      sf.querySelector('[data-act=save-demo]')?.addEventListener('click', () => go(true, 'Réglages enregistrés (tickets d’exemple).'));
      sf.querySelector('[data-act=back]')?.addEventListener('click', () => { ui.view = 'list'; ui.error = ''; draw(); });
      sf.querySelector('[data-act=forget]')?.addEventListener('click', () => act(async () => { ui.st = await api.forget(); ui.data = null; ui.sel = null; }, `${upperFirst(SVC.commissariat.the)} débranché : la configuration et le jeton sont effacés.`));
      setTimeout(() => (sf.site || sf.jql)?.focus(), 30);
      return;
    }
    card.querySelector('[data-act=settings]')?.addEventListener('click', () => { ui.view = 'setup'; ui.error = ''; draw(); });
    card.querySelector('[data-act=refresh]')?.addEventListener('click', () => { ui.data = null; draw(); load({ markSeen: true }); });
    card.querySelector('[data-act=err-x]')?.addEventListener('click', () => { ui.error = ''; draw(); });
    // La période.
    card.querySelector('select[name=period]')?.addEventListener('change', (e) => { Object.assign(ui.filters, { period: e.target.value, offset: 0 }); ui.data = null; draw(); if (ui.filters.period !== 'custom') load(); });
    card.querySelectorAll('[data-week]').forEach((b) => b.addEventListener('click', () => {
      ui.filters.offset = Math.min(0, ui.filters.offset + Number(b.dataset.week));
      Object.assign(ui, { sel: null, detail: null });
      if (ui.data) ui.data = { ...ui.data, range: null };
      draw();
      load();
    }));
    const from = card.querySelector('input[name=from]'), to = card.querySelector('input[name=to]');
    from?.addEventListener('change', () => { ui.filters.from = from.value; if (ui.filters.from && ui.filters.to) load(); });
    to?.addEventListener('change', () => { ui.filters.to = to.value; if (ui.filters.from && ui.filters.to) load(); });
    // La recherche relit Jira ; les onglets d'état et les réponses automatiques filtrent ici.
    const search = card.querySelector('form.sp-search');
    let timer = null;
    search?.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(timer); load(); });
    search?.text.addEventListener('input', () => { ui.filters.text = search.text.value; clearTimeout(timer); timer = setTimeout(load, 500); });
    card.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { ui.filters.group = b.dataset.group; draw(); }));
    card.querySelector('input[name=open]')?.addEventListener('change', (e) => { ui.filters.open = e.target.checked; load(); });
    card.querySelector('input[name=auto]')?.addEventListener('change', (e) => { ui.filters.hideAuto = e.target.checked; draw(); });
    // Les filtres rapides (type, priorité, assigné) : sur les tickets déjà lus, sans relire Jira.
    const refocus = () => { const keys = visible().map((t) => t.key); if (keys.length && !keys.includes(ui.sel)) select(keys[0]); else draw(); };
    card.querySelectorAll('select[data-facet]').forEach((s) => s.addEventListener('change', () => { ui.filters.facets[s.dataset.facet] = s.value; refocus(); }));
    card.querySelector('[data-act=facets-x]')?.addEventListener('click', () => { for (const k of Object.keys(ui.filters.facets)) ui.filters.facets[k] = ''; refocus(); });
    // Les exclusions : des tickets que Jira ne renvoie plus du tout (alertes automatiques…).
    const startExcluding = (text, from) => {
      Object.assign(ui, { excluding: text, excludeFrom: from });
      draw();
      const input = card.ownerDocument.getElementById('sp-excl-in');
      input?.focus();
      input?.select();
    };
    card.querySelector('[data-act=exclude-new]')?.addEventListener('click', () => startExcluding('', 'list'));
    card.querySelector('[data-act=exclude-this]')?.addEventListener('click', () => startExcluding(exclusionFor(ui.detail?.ticket?.summary), 'ticket'));
    card.querySelector('[data-act=exclude-cancel]')?.addEventListener('click', () => { ui.excluding = null; draw(); });
    const xf = card.querySelector('form.sp-excl-form');
    xf?.excl.addEventListener('input', () => { ui.excluding = xf.excl.value; });
    xf?.excl.addEventListener('keydown',(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ui.excluding = null; draw(); } });
    xf?.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = xf.excl.value.trim();
      if (!text) return;
      act(async () => {
        ui.st = await api.exclusions([...(ui.st.exclusions || []), text]);
        ui.excluding = null;
        await load();
        if (!visible().some((t) => t.key === ui.sel)) { Object.assign(ui, { sel: null, detail: null }); if (visible()[0]) select(visible()[0].key); }
      }, `Les tickets « ${text} » ne seront plus récupérés.`);
    });
    card.querySelectorAll('[data-unexclude]').forEach((b) => b.addEventListener('click', () => {
      const list = [...(ui.st.exclusions || [])];
      const [gone] = list.splice(Number(b.dataset.unexclude), 1);
      act(async () => { ui.st = await api.exclusions(list); await load(); }, `Les tickets « ${gone} » sont de nouveau récupérés.`);
    }));
    // La liste.
    const listEl = card.querySelector('.sp-list');
    listEl?.addEventListener('click', (e) => {
      const c = e.target.closest('[data-check]');
      if (c) { if (c.checked) ui.checked.add(c.dataset.check); else ui.checked.delete(c.dataset.check); draw(); return; }
      const row = e.target.closest('.sp-row');
      if (row) select(row.dataset.key);
    });
    listEl?.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const keys = visible().map((t) => t.key);
      const i = keys.indexOf(ui.sel);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const k = keys[Math.max(0, Math.min(keys.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (k) select(k); }
      else if (e.key === 'a' || e.key === 'A') { e.preventDefault(); const b = card.querySelector('[data-act=analyze]'); if (b) b.click(); else { ui.reanalyze = true; draw(); } }
      else if (e.key === 'd' || e.key === 'D') { e.preventDefault(); decide('dev'); }
      else if (e.key === 'm' || e.key === 'M') { e.preventDefault(); decide('manuel'); }
      else if (e.key === 'o' || e.key === 'O') { e.preventDefault(); if (ui.detail?.ticket?.url) api.openUrl(ui.detail.ticket.url); }
    });
    card.querySelector('[data-act=uncheck]')?.addEventListener('click', () => { ui.checked.clear(); draw(); });
    card.querySelector('[data-act=analyze-many]')?.addEventListener('click', () => act(async () => {
      const keys = [...ui.checked];
      const done = [];
      for (const k of keys) { try { await api.analyze(k, { role: ui.role }); done.push(k); } catch (e) { ui.error = `${k} : ${e?.message || e}`; break; } }
      ui.checked = new Set(keys.filter((k) => !done.includes(k)));
      await load();
    }, 'Les enquêteurs prennent les tickets choisis (quatre bureaux au plus).'));
    // Le ticket choisi.
    card.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.tab; draw(); }));
    card.querySelectorAll('[data-act=jira]').forEach((b) => b.addEventListener('click', () => ui.detail?.ticket?.url && api.openUrl(ui.detail.ticket.url)));
    card.querySelector('[data-act=trans-open]')?.addEventListener('click', () => { ui.transOpen = true; draw(); });
    card.querySelector('[data-act=trans-close]')?.addEventListener('click', () => { ui.transOpen = false; draw(); });
    card.querySelector('[data-act=trans-go]')?.addEventListener('click', () => {
      const sel = card.querySelector('select[name=trans]');
      if (!sel) return;
      if (sel.selectedOptions[0]?.dataset.hard) { ui.error = 'Ce statut demande de remplir des champs : fais-le dans Jira (clic sur la clé du ticket).'; draw(); return; }
      act(async () => { await api.transition(ui.sel, sel.value); Object.assign(ui, { trans: null, transOpen: false }); await load(); await refreshDetail(); }, 'Statut changé dans Jira.');
    });
    card.querySelectorAll('[data-img]').forEach((b) => b.addEventListener('click', () => act(async () => {
      const id = b.dataset.img;
      if (ui.preview.has(id)) { ui.preview.delete(id); ui.sendImages.delete(id); return; }
      ui.preview.set(id, await api.attachment(ui.sel, id));
    })));
    card.querySelectorAll('[data-send]').forEach((x) => x.addEventListener('change', () => { if (x.checked) ui.sendImages.add(x.dataset.send); else ui.sendImages.delete(x.dataset.send); }));
    // Masquer un passage oublié (sélectionné dans la version masquée) ; ne plus masquer un passage.
    const masked = card.querySelector('.sp-masked');
    card.querySelector('[data-act=mask-sel]')?.addEventListener('click', () => {
      const sel = String(window.getSelection?.() || '').trim();
      if (!sel || sel.length < 2 || !masked?.contains(window.getSelection().anchorNode)) { ui.error = 'Sélectionne d’abord, dans le texte ci-dessous, le passage à masquer.'; draw(); return; }
      act(async () => { ui.detail = await api.ticket(ui.sel, [...(ui.detail.extra || []), sel]); }, `« ${sel.slice(0, 40)} » sera masqué pour l’enquêteur.`);
    });
    card.querySelectorAll('[data-unmask]').forEach((b) => b.addEventListener('click', () => act(async () => {
      const extra = (ui.detail.extra || []).filter((_, i) => i !== Number(b.dataset.unmask));
      ui.detail = await api.ticket(ui.sel, extra);
    })));
    // L'analyse : le code lu, le profil, et c'est parti.
    card.querySelectorAll('[data-repo]').forEach((x) => x.addEventListener('change', () => {
      ui.repos = new Set([...card.querySelectorAll('[data-repo]')].filter((y) => y.checked).map((y) => y.dataset.repo));
    }));
    card.querySelectorAll('[data-role]').forEach((b) => b.addEventListener('click', () => { ui.role = b.dataset.role; draw(); }));
    card.querySelectorAll('[data-act=analyze]').forEach((b) => b.addEventListener('click', () => act(async () => {
      await api.analyze(ui.sel, { projectIds: ui.repos ? [...ui.repos] : undefined, role: ui.role, images: [...ui.sendImages] });
      ui.reanalyze = false;
      await load();
      await refreshDetail();
    }, 'Un enquêteur prend le ticket.')));
    card.querySelector('[data-act=reanalyze]')?.addEventListener('click', () => { ui.reanalyze = true; draw(); });
    card.querySelector('[data-act=reanalyze-cancel]')?.addEventListener('click', () => { ui.reanalyze = false; draw(); });
    card.querySelector('[data-act=change]')?.addEventListener('click', () => { ui.change = !ui.change; draw(); });
    card.querySelector('[data-act=reopen]')?.addEventListener('click', () => decide('nouveau'));
    card.querySelector('[data-act=agent]')?.addEventListener('click', () => api.member(ui.detail.local.agentId));
    card.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => select(b.dataset.goto)));
    card.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(ui.detail.analysis.reponse); b.textContent = 'Copié ✓'; } catch { ui.error = 'Copie impossible : sélectionne le texte et copie-le (Ctrl+C).'; draw(); }
    }));
    for (const k of ['dev', 'manuel', 'rien', 'regle']) card.querySelectorAll(`[data-act=${k}]`).forEach((b) => b.addEventListener('click', () => decide(k)));
    card.querySelector('input[name=move]')?.addEventListener('change', (e) => { ui.moveToo = e.target.checked; });
    // Les statuts possibles se lisent dès que le ticket s'affiche (« Statut Jira ▾ », « passer aussi à En cours »).
    if (ui.detail && ui.trans === null && !ui.transLoading) {
      ui.transLoading = true;
      const key = ui.sel;
      api.transitions(key).then((tr) => { if (ui.sel === key) ui.trans = tr; }).catch(() => { if (ui.sel === key) ui.trans = []; }).finally(() => { ui.transLoading = false; if (ui.detail && ui.sel === key) draw(); });
    }
    const note = card.querySelector('textarea[name=note]');
    note?.addEventListener('input', () => { ui.note = note.value; });
    note?.addEventListener('change', () => api.note(ui.sel, note.value).catch(() => {}));
  }

  draw();
  if (ui.view === 'list') load({ markSeen: true });
  setTimeout(() => m.querySelector('#sp-title')?.focus(), 30);
  return {
    // Le support a des nouvelles : la liste se relit (pas pendant une saisie), et le ticket ouvert aussi.
    reload() {
      if (ui.view !== 'list' || ui.busy || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
      // Seulement si quelque chose a changé : de nouveaux tickets, un enquêteur qui avance.
      const st = api.state || {};
      const sig = `${st.fresh}|${st.urgent}|${st.lastPoll}|${(api.agents?.() || []).map((a) => `${a.id}:${a.state}`).join(',')}`;
      if (sig === ui.lastSig) return;
      ui.lastSig = sig;
      load();
      if (ui.sel && ui.detail?.local?.state === 'analyse') refreshDetail();
    },
  };
}
