// La fatigue d'un membre : le remplissage de son contexte (ce que montre /context dans Claude Code), lu par le cœur
// après chaque tour sans requête au modèle. Plus sa conversation est longue, moins il travaille bien et plus chaque
// tour consomme de ta limite. Sa jauge, dans la fiche, propose toujours une pause café (/compact, il résume sa
// conversation) et de repartir à neuf (sa prochaine consigne ouvre une nouvelle conversation) ; elle se déplie d'elle-même
// à partir de TIRED_FROM.
// Dans la scène, il s'affaisse sur sa chaise, bâille, puis pique du nez, et les gobelets s'accumulent sur son
// bureau ; pendant la pause café, il boit le sien. Logique sans 3D (fatigue.test.js) ; la 3D est dans people.js.

export const TIRED_FROM = 50;

// Les paliers : son humeur et le nombre de gobelets vides sur son bureau.
export const LEVELS = [
  { from: 0, key: 'fresh', label: 'Frais', cups: 0 },
  { from: 30, key: 'fine', label: 'En forme', cups: 1 },
  { from: TIRED_FROM, key: 'tired', label: 'Fatigué', cups: 2 },
  { from: 70, key: 'worn', label: 'Épuisé', cups: 3 },
  { from: 85, key: 'spent', label: 'À bout', cups: 4 },
];

// Sa fatigue, de 0 (rien à voir) à 1 (il pique du nez) : elle commence à 30 % et culmine vers 90 %.
export const fatigueOf = (pct) => Math.min(1, Math.max(0, (pct - 30) / 60));

const kilo = (n) => `${Math.round(n / 1000)} k`;

// Ce que l'interface et la scène montrent de son contexte, ou null s'il n'a jamais été mesuré (nouvelle conversation,
// session d'avant cette version).
export function contextOf(a) {
  const pct = a?.context?.pct;
  if (!Number.isFinite(pct)) return null;
  const level = [...LEVELS].reverse().find((l) => pct >= l.from);
  const { tokens, max } = a.context;
  return {
    pct: Math.round(pct), level: level.key, label: level.label, cups: level.cups, fatigue: fatigueOf(pct),
    tokens: Number.isFinite(tokens) && Number.isFinite(max) && max > 0 ? `${kilo(tokens)} / ${kilo(max)} tokens` : null,
    tired: pct >= TIRED_FROM,
  };
}

// Peut-il souffler maintenant ? Seulement au repos : ni tour en cours, ni demande, ni pause café déjà commencée.
export const canRest = (a) => !!a && a.state !== 'working' && a.state !== 'waiting' && !a.compacting;

// A-t-il une conversation à résumer ou à fermer ? Pas avant sa première consigne, ni quand il repart déjà à neuf.
export const hasConversation = (a) => !!a && !a.handoff && !!(a.sessionId || a.context);

// Le cache de sa conversation chez Claude : il dure une heure après son dernier appel au modèle (la fin de son dernier
// tour, quand son contexte a été mesuré : context.at). Tant qu'il est chaud, chaque action relit la conversation à un
// dixième du prix. Passé ce délai, le message suivant la réécrit en entier au prix fort (le double) : autant qu'une
// vingtaine de ses actions ordinaires. C'est le moment le moins cher pour une pause café, et le plus cher pour lui
// écrire sans repartir à neuf.
export const CACHE_TTL = 60 * 60000;
// En deçà, recharger sa conversation coûte peu : rien à signaler avant de lui écrire.
export const RELOAD_FROM = 100000;

// 'warm' : cache encore chaud ; 'cold' : expiré ; null : on ne sait pas (jamais mesuré, ou il travaille).
export function cacheState(a, now = Date.now()) {
  const at = a?.context?.at;
  if (!Number.isFinite(at) || !canRest(a) || !hasConversation(a)) return null;
  return now - at < CACHE_TTL ? 'warm' : 'cold';
}
// Minutes de cache chaud qui lui restent (au moins 1 tant qu'il est chaud).
export const warmLeft = (a, now = Date.now()) => (cacheState(a, now) === 'warm' ? Math.max(1, Math.ceil((a.context.at + CACHE_TTL - now) / 60000)) : 0);

// « 40 min », « 1 h 20 », « 3 h », « 2 jours ».
export function since(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), rest = m % 60;
  if (h < 24) return h < 3 && rest >= 5 ? `${h} h ${String(rest).padStart(2, '0')}` : `${h} h`;
  const d = Math.floor(h / 24);
  return `${d} jour${d > 1 ? 's' : ''}`;
}

// Lui écrire maintenant rechargerait-il une longue conversation dont le cache a expiré ? { tokens, idle } ou null.
export function reloadOf(a, now = Date.now()) {
  const tokens = a?.context?.tokens;
  if (cacheState(a, now) !== 'cold' || !Number.isFinite(tokens) || tokens < RELOAD_FROM) return null;
  return { tokens, idle: now - a.context.at };
}

// Le texte d'attente de sa zone de réponse quand lui écrire rechargerait sa conversation, ou ''.
export function reloadHint(a, now = Date.now()) {
  const r = reloadOf(a, now);
  return r ? `Inactif depuis ${since(r.idle)} : ton message rechargera toute sa conversation (${kilo(r.tokens)} tokens)…` : '';
}

// L'avertissement, au premier envoi : repartir à neuf avec ce message (rien n'est rechargé), l'envoyer quand même
// (Entrée une seconde fois), ou revenir au brouillon.
export function reloadHtml(a, r) {
  if (!r) return '';
  return `<div class="dock reload" role="alert" aria-label="Avant d’envoyer"><p class="ask"><strong>Inactif depuis ${since(r.idle)}</strong> : le cache de sa conversation a expiré. Ce message la rechargerait en entier (${kilo(r.tokens)} tokens), autant qu’une vingtaine de ses actions ordinaires.</p>
    <div class="person-actions"><button type="button" class="btn small-btn ok" data-act="reload-fresh" title="${FRESH_SEND_HINT}">↻ Repartir à neuf avec ce message</button><button type="button" class="btn small-btn" data-act="reload-send">Envoyer quand même</button><button type="button" class="btn small-btn ghost" data-act="reload-cancel">Annuler</button></div>
    <p class="muted small">Entrée : envoyer quand même</p></div>`;
}

// À la fin d'un tour : il vient de passer le seuil de fatigue, il est au repos et son cache est chaud. Le moment le moins
// cher pour une pause café : le Bureau le propose une fois (jusqu'à ce que sa conversation raccourcisse).
// prev : son contexte avant la mise à jour.
export function restNudge(prev, a, now = Date.now()) {
  const c = contextOf(a);
  if (!c?.tired || prev?.at === a.context.at || cacheState(a, now) !== 'warm') return '';
  if (Number.isFinite(prev?.pct) && prev.pct >= TIRED_FROM) return '';
  const size = Number.isFinite(a.context.tokens) ? `${kilo(a.context.tokens)} tokens` : `${c.pct} % de son contexte`;
  return `${a.name} a une longue conversation (${size}) : chaque action consomme davantage de ta limite. Une pause café dans l’heure coûte peu (jauge Contexte de sa fiche).`;
}

const COMPACT_HINT = 'Il résume sa conversation (/compact) pour libérer son contexte. Un tour de résumé, sans rien changer à son travail ni à son compte rendu.';
const FRESH_HINT = 'Ferme sa conversation. Ta prochaine consigne en ouvrira une nouvelle, qui commencera par son dernier compte rendu et sa liste de tâches. Rien n’est consommé d’ici là.';
const FRESH_SEND_HINT = 'Ferme sa conversation et ouvre-en une nouvelle avec ce message, qui commencera par son dernier compte rendu et sa liste de tâches. Rien n’est rechargé.';
const BUSY_HINT = 'Possible quand il a fini son tour, ou une fois arrêté.';
const COMPACTING_NOTE = '☕ Pause café : il résume sa conversation pour libérer de la place…';

// Sa jauge dans la fiche : le remplissage, son humeur, et ce que tu peux y faire. Repliée, c'est une ligne ; dépliée,
// ses tokens, une explication, « ☕ Pause café » et « ↻ Repartir à neuf ». open : null la déplie d'office quand il
// fatigue et peut souffler (le chef peut la replier), true ou false suit son choix. armed : voir restHtml.
// Quand il fatigue, le conseil suit son cache : chaud, la pause café coûte peu ; expiré, repartir à neuf ne recharge rien.
export function contextHtml(a, { open = null, armed = false, now = Date.now() } = {}) {
  if (a?.handoff && !a.context) {
    return '<div class="ctx-gauge"><p class="ctx-note first">↻ Il repart à neuf : ta prochaine consigne ouvrira une nouvelle conversation, avec son dernier compte rendu et sa liste de tâches.</p></div>';
  }
  const c = contextOf(a);
  // Conversation d'avant cette version, ou session qui n'a pas encore fini de tour : la mesure viendra.
  if (!c && !a?.compacting && !hasConversation(a)) return '';
  const lvl = c ? ` lvl-${c.level}` : '';
  const line = c
    ? `<span class="pg-title">Contexte</span><span class="pg-count">${c.pct} %</span><span class="pg-bar ctx-bar" role="progressbar" aria-label="Remplissage de son contexte" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, c.pct)}"><i style="width:${Math.min(100, c.pct)}%"></i></span><span class="ctx-mood">${c.cups ? `<span class="ctx-cups" aria-hidden="true">${'☕'.repeat(c.cups)}</span>` : ''}${c.label}</span>`
    : '<span class="pg-title">Contexte</span><span class="ctx-mood">mesuré à la fin de son prochain tour</span>';
  // Pendant la pause café, rien à décider : la jauge et la note.
  if (a.compacting) return `<div class="ctx-gauge${lvl}">${c ? `<div class="ctx-line">${line}</div>` : ''}<p class="ctx-note${c ? '' : ' first'}">${COMPACTING_NOTE}</p></div>`;
  const urge = !!c?.tired && canRest(a);
  const shown = open ?? urge;
  const head = `<button type="button" class="pg-toggle ctx-line" data-act="ctx" aria-expanded="${shown}" title="Remplissage de son contexte : pause café, repartir à neuf">${line}<span class="pg-chev" aria-hidden="true">${shown ? '▾' : '▸'}</span></button>`;
  if (!shown) return `<div class="ctx-gauge${lvl}">${head}</div>`;
  const cache = cacheState(a, now);
  const help = urge && cache === 'warm' ? `Sa conversation est longue : il travaille moins bien, et chaque action consomme davantage de ta limite. C’est le moment d’une pause café : son cache est encore chaud pendant ${warmLeft(a, now)} min, elle coûte peu. Après, elle rechargerait d’abord toute sa conversation.`
    : urge && cache === 'cold' ? `Sa conversation est longue, et son cache a expiré (dernier tour il y a ${since(now - a.context.at)}) : une pause café la rechargerait d’abord en entier. Repartir à neuf ne recharge rien : ta prochaine consigne ouvrira une nouvelle conversation, avec son dernier compte rendu.`
      : urge ? 'Sa conversation est longue : il travaille moins bien, et chaque tour consomme davantage de ta limite. Une pause café ou repartir à neuf ?'
        : canRest(a) ? 'Plus sa conversation s’allonge, moins il travaille bien. La pause café la résume ; repartir à neuf en ouvre une nouvelle à ta prochaine consigne.'
          : BUSY_HINT;
  return `<div class="ctx-gauge${lvl}">${head}<p class="ctx-help">${c?.tokens ? `<span class="ctx-tokens">${c.tokens}</span> · ` : ''}${help}</p>
    <div class="person-actions ctx-acts">${restHtml(a, { armed, now })}</div></div>`;
}

// « ☕ Pause café » et « Repartir à neuf », dans la jauge dépliée : là dès qu'il a une conversation, quel que soit
// son contexte ; grisés pendant son tour. Quand il fatigue, la pause café est mise en avant tant que son cache est
// chaud, repartir à neuf une fois qu'il a expiré (les deux si on ne sait pas). armed : « Repartir à neuf » attend un
// second clic pour confirmer.
export function restHtml(a, { armed = false, now = Date.now() } = {}) {
  if (a?.compacting) return '<button type="button" class="btn small-btn" disabled>☕ Pause café…</button>';
  if (!hasConversation(a)) return '';
  const busy = !canRest(a);
  const tired = !busy && !!contextOf(a)?.tired;
  const cache = cacheState(a, now);
  const urge = (on) => (tired && on ? ' ctx-urge' : '');
  const arm = armed && !busy;
  const attrs = (hint) => (busy ? ` disabled title="${BUSY_HINT}"` : ` title="${hint}"`);
  return `<button type="button" class="btn small-btn${urge(cache !== 'cold')}" data-act="compact"${attrs(COMPACT_HINT)}>☕ Pause café</button>
    <button type="button" class="btn small-btn${urge(cache !== 'warm')}${arm ? ' armed' : ''}" data-act="fresh"${attrs(FRESH_HINT)}>${arm ? 'Confirmer : repartir à neuf' : '↻ Repartir à neuf'}</button>`;
}
