// Client Jira Cloud (API REST v3) pour l'espace de support : recherche des tickets, lecture, transitions,
// pièces jointes. Sans dépendance : fetch est injectable, les tests ne touchent jamais au réseau.
// Le jeton d'API ne quitte jamais l'en-tête d'authentification : aucun message d'erreur ne le contient.
// demoClient() sert des tickets inventés, au même format, pour essayer l'espace sans compte Jira.
import { adfToText } from './masque.js';
import { sizeLabel } from './attachments.js';

export const DEFAULT_FIELDS = ['summary', 'description', 'status', 'priority', 'created', 'updated', 'reporter', 'assignee', 'issuetype', 'components', 'labels', 'attachment', 'comment'];
const KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
const ID = /^\d+$/;
const DAY = 24 * 60 * 60 * 1000;
const UNREACHABLE = 'Jira est injoignable : vérifie l’adresse du site et ta connexion.';
const NOT_FOUND = {
  ticket: 'Ticket introuvable, ou invisible pour ce compte.',
  attachment: 'Pièce jointe introuvable, ou invisible pour ce compte.',
  site: 'Jira introuvable à cette adresse : vérifie l’adresse du site.',
};

// Erreur pour l'utilisateur : message en français, status HTTP (0 si Jira n'a pas répondu).
class JiraError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
const fail = (message, status = 0) => new JiraError(message, status);

// « exemple.atlassian.net/jira/your-work » → « https://exemple.atlassian.net ».
export function normalizeSite(site) {
  const raw = String(site ?? '').trim();
  if (!raw) throw fail('Indique l’adresse de ton site Jira, par exemple https://exemple.atlassian.net.');
  const bad = () => fail(`« ${raw.slice(0, 80)} » n’est pas une adresse de site Jira valide : écris par exemple https://exemple.atlassian.net.`);
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw bad(); }
  if (u.protocol !== 'https:') throw fail('L’adresse du site Jira doit commencer par https://.');
  if (!u.hostname.includes('.') || u.username || u.password) throw bad();
  return u.origin;
}

const checkKey = (key) => {
  const k = String(key ?? '').trim();
  if (!KEY.test(k)) throw fail(`« ${k.slice(0, 40)} » n’est pas une clé de ticket Jira (par exemple SUP-123).`);
  return k;
};
const checkId = (id, what) => {
  const s = String(id ?? '').trim();
  if (!ID.test(s)) throw fail(`Identifiant de ${what} invalide : « ${s.slice(0, 40)} ».`);
  return s;
};
const fieldList = (fields) => (Array.isArray(fields) ? fields : typeof fields === 'string' ? fields.split(',') : DEFAULT_FIELDS).map((f) => String(f).trim()).filter(Boolean);
const pageSize = (n) => Math.min(100, Math.max(1, Math.floor(Number(n)) || 50));

async function httpError(res, what, bad, scrub) {
  let data = null;
  try { data = JSON.parse(await res.text()); } catch { data = null; }
  const msgs = [
    ...(Array.isArray(data?.errorMessages) ? data.errorMessages : []),
    ...(data?.errors && typeof data.errors === 'object' ? Object.values(data.errors) : []),
  ].filter((m) => typeof m === 'string' && m.trim()).map((m) => m.trim());
  const detail = msgs.join(' ').slice(0, 400);
  const s = res.status;
  let msg;
  if (s === 401) msg = 'Jira refuse la connexion : vérifie l’adresse e-mail et le jeton d’API.';
  else if (s === 403) msg = 'Ce compte Jira n’a pas le droit de faire ça.';
  else if (s === 404) msg = NOT_FOUND[what] || NOT_FOUND.ticket;
  else if (s === 400) msg = detail ? `${bad} : ${detail}` : `${bad}.`;
  else if (s === 429) msg = 'Jira limite les requêtes : réessaie dans un instant.';
  else if (s >= 500) msg = `Jira ne répond pas correctement (erreur ${s}) : réessaie plus tard.`;
  else msg = detail ? `Jira refuse la demande (erreur ${s}) : ${detail}` : `Jira refuse la demande (erreur ${s}).`;
  // Nettoyé avant de créer l'erreur : la pile, qui recopie le message, ne voit jamais le jeton.
  const e = fail(scrub(msg), s);
  const wait = Number(res.headers?.get?.('retry-after'));
  if (s === 429 && wait > 0) e.retryAfter = wait;
  return e;
}

const tooBig = (size, max, partial) => fail(`Pièce jointe trop lourde (${partial ? 'plus de ' : ''}${sizeLabel(size)}) : ${sizeLabel(max)} au plus.`, 413);

// Lit un fichier sans dépasser maxBytes, même si Jira n'annonce pas sa taille.
async function readBinary(res, maxBytes) {
  const announced = Number(res.headers?.get?.('content-length'));
  if (announced > maxBytes) {
    try { await res.body?.cancel?.(); } catch { /* rien à libérer */ }
    throw tooBig(announced, maxBytes);
  }
  let buf;
  if (res.body?.getReader) {
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        try { await reader.cancel(); } catch { /* déjà fermé */ }
        throw tooBig(size, maxBytes, true);
      }
      chunks.push(value);
    }
    buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  } else {
    buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw tooBig(buf.length, maxBytes);
  }
  const type = String(res.headers?.get?.('content-type') || 'application/octet-stream').split(';')[0].trim();
  return { type, base64: buf.toString('base64'), size: buf.length };
}

// Client Jira Cloud authentifié par e-mail + jeton d'API (Basic).
export function createJiraClient({ site, email, token, fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  const origin = normalizeSite(site);
  const user = String(email ?? '').trim();
  const secret = String(token ?? '').trim();
  if (!user) throw fail('Indique l’adresse e-mail de ton compte Jira.');
  if (!secret) throw fail('Indique ton jeton d’API Jira.');
  if (typeof fetchImpl !== 'function') throw fail('Impossible d’appeler Jira ici : fetch est absent.');
  const basic = Buffer.from(`${user}:${secret}`).toString('base64');
  const headers = { Authorization: `Basic ${basic}`, Accept: 'application/json', 'Content-Type': 'application/json' };
  // Filet de sécurité : même si Jira recopiait le jeton dans sa réponse, il ne sortirait pas d'ici.
  const scrub = (s) => [secret, basic].reduce((acc, x) => (x.length >= 8 ? acc.split(x).join('•••') : acc), String(s));

  async function request(path, { method = 'GET', body, accept, what = 'site', bad = 'Jira refuse la demande', binary } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      let res;
      try {
        res = await fetchImpl(`${origin}${path}`, {
          method,
          headers: accept ? { ...headers, Accept: accept } : headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: ctrl.signal,
          redirect: 'follow',
        });
      } catch {
        throw fail(UNREACHABLE);
      }
      if (!res || typeof res.status !== 'number') throw fail(UNREACHABLE);
      if (res.status < 200 || res.status >= 300) throw await httpError(res, what, bad, scrub);
      if (binary) return await readBinary(res, binary.maxBytes);
      if (res.status === 204) return null;
      const txt = await res.text();
      if (!txt.trim()) return null;
      try { return JSON.parse(txt); } catch { throw fail('Jira a renvoyé une réponse illisible : vérifie l’adresse du site.', res.status); }
    } catch (e) {
      // Nos erreurs ont des messages fixes, ou déjà nettoyés ; le reste (délai dépassé pendant la
      // lecture, flux coupé…) n'est jamais recopié.
      if (e instanceof JiraError) throw e;
      throw fail(UNREACHABLE);
    } finally {
      clearTimeout(timer);
    }
  }

  async function myself() {
    const d = await request('/rest/api/3/myself');
    return { accountId: d?.accountId || null, displayName: d?.displayName || '', email: d?.emailAddress || null };
  }

  async function search({ jql, fields, maxResults = 50, nextPageToken } = {}) {
    const q = String(jql ?? '').trim();
    if (!q) throw fail('Indique une requête JQL.');
    const body = { jql: q, fields: fieldList(fields), maxResults: pageSize(maxResults), ...(nextPageToken ? { nextPageToken: String(nextPageToken) } : {}) };
    const d = await request('/rest/api/3/search/jql', { method: 'POST', body, bad: 'Requête JQL invalide' });
    return {
      issues: Array.isArray(d?.issues) ? d.issues : [],
      nextPageToken: d?.nextPageToken || null,
      isLast: typeof d?.isLast === 'boolean' ? d.isLast : !d?.nextPageToken,
    };
  }

  async function searchAll({ jql, fields, max = 200 } = {}) {
    const limit = Math.max(1, Math.floor(Number(max)) || 200);
    const out = [];
    const seen = new Set();
    let token;
    for (;;) {
      const page = await search({ jql, fields, maxResults: Math.min(100, limit - out.length), nextPageToken: token });
      out.push(...page.issues);
      if (out.length >= limit || page.isLast || !page.nextPageToken || !page.issues.length || seen.has(page.nextPageToken)) break;
      seen.add(page.nextPageToken);
      token = page.nextPageToken;
    }
    return out.slice(0, limit);
  }

  async function issue(key, { fields } = {}) {
    const k = checkKey(key);
    return request(`/rest/api/3/issue/${k}?fields=${fieldList(fields).map(encodeURIComponent).join(',')}`, { what: 'ticket' });
  }

  async function transitions(key) {
    const k = checkKey(key);
    const d = await request(`/rest/api/3/issue/${k}/transitions?expand=transitions.fields`, { what: 'ticket' });
    return Array.isArray(d?.transitions) ? d.transitions : [];
  }

  async function transition(key, id) {
    const k = checkKey(key);
    const t = checkId(id, 'transition');
    await request(`/rest/api/3/issue/${k}/transitions`, { method: 'POST', body: { transition: { id: t } }, what: 'ticket', bad: 'Jira refuse ce changement de statut' });
    return true;
  }

  // Le contenu est servi par une redirection vers le stockage d'Atlassian : fetch la suit.
  async function attachment(id, { maxBytes = 5 * 1024 * 1024 } = {}) {
    const a = checkId(id, 'pièce jointe');
    return request(`/rest/api/3/attachment/content/${a}`, { accept: '*/*', what: 'attachment', binary: { maxBytes } });
  }

  return { site: origin, demo: false, myself, search, searchAll, issue, transitions, transition, attachment };
}

// ---------- Tickets normalisés ----------

// Jira écrit « 2026-12-01T10:12:00.000+0100 » : on ajoute les deux-points du décalage.
function ms(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = Date.parse(String(v).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isFinite(t) ? t : null;
}
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const URGENT = /highest|high|haute|urgent|critique|critical|bloquant|blocker|majeur|elevee/;
const CATEGORY_IDS = { 2: 'new', 4: 'indeterminate', 3: 'done' };
const originOf = (url) => { try { return new URL(url).origin; } catch { return ''; } };

function categoryOf(status) {
  const k = status?.statusCategory?.key;
  if (k === 'new' || k === 'indeterminate' || k === 'done') return k;
  return CATEGORY_IDS[status?.statusCategory?.id] || 'new';
}

// Image probablement collée dans une signature de mail : image001.png, ou toute petite.
const isSignatureImage = (name, size, image) => image && (/^image0\d{2}\.(?:png|jpe?g|gif)$/i.test(name) || (size > 0 && size < 15 * 1024));

// Ticket brut de l'API → ce dont l'espace de support a besoin. Champs absents tolérés partout.
export function normalizeIssue(raw, site) {
  const f = raw?.fields || {};
  const key = String(raw?.key ?? '');
  const base = site ? String(site).replace(/\/+$/, '') : originOf(raw?.self);
  const prio = f.priority || null;
  const prioId = prio?.id != null ? String(prio.id) : null;
  const comments = Array.isArray(f.comment?.comments) ? f.comment.comments : Array.isArray(f.comment) ? f.comment : [];
  return {
    key,
    url: `${base}/browse/${key}`,
    summary: String(f.summary ?? ''),
    status: { name: String(f.status?.name ?? ''), category: categoryOf(f.status) },
    priority: { id: prioId, name: String(prio?.name ?? ''), urgent: prioId === '1' || prioId === '2' || URGENT.test(fold(prio?.name)) },
    type: String(f.issuetype?.name ?? ''),
    created: ms(f.created),
    updated: ms(f.updated),
    reporter: f.reporter ? { name: String(f.reporter.displayName ?? ''), email: f.reporter.emailAddress || null } : null,
    assignee: f.assignee?.displayName || null,
    components: (Array.isArray(f.components) ? f.components : []).map((c) => c?.name).filter(Boolean),
    labels: (Array.isArray(f.labels) ? f.labels : []).filter((l) => typeof l === 'string'),
    description: adfToText(f.description),
    comments: comments.map((c) => ({ author: String(c?.author?.displayName ?? ''), created: ms(c?.created), body: adfToText(c?.body) })),
    attachments: (Array.isArray(f.attachment) ? f.attachment : []).map((a) => {
      const name = String(a?.filename ?? a?.name ?? '');
      const type = String(a?.mimeType ?? '');
      const size = Number(a?.size) || 0;
      const image = /^image\//i.test(type) || /\.(?:png|jpe?g|gif|webp|bmp)$/i.test(name);
      return { id: String(a?.id ?? ''), name, size, type, created: ms(a?.created), image, signature: isSignatureImage(name, size, image) };
    }),
  };
}

// Transitions possibles d'un ticket. simple : rien à remplir (aucun champ obligatoire sans valeur par défaut).
export function transitionChoices(list) {
  return (Array.isArray(list) ? list : []).map((t) => {
    const required = Object.entries(t?.fields && typeof t.fields === 'object' ? t.fields : {})
      .filter(([, f]) => f?.required && !f?.hasDefaultValue)
      .map(([id, f]) => String(f?.name || id));
    return { id: String(t?.id ?? ''), name: String(t?.name ?? ''), to: String(t?.to?.name ?? ''), simple: !required.length, required };
  });
}

// ---------- Requêtes JQL par période ----------

// Coupe un ORDER BY final, hors des chaînes entre guillemets.
function withoutOrderBy(jql) {
  let quote = null;
  for (let i = 0; i < jql.length; i++) {
    const c = jql[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if ((i === 0 || /[\s)]/.test(jql[i - 1])) && /^order\s+by\b/i.test(jql.slice(i))) return jql.slice(0, i);
  }
  return jql;
}

function checkDate(s, label) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? '').trim());
  const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  if (!d || d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
    throw fail(`Date ${label} invalide : écris-la au format AAAA-MM-JJ.`);
  }
  return d;
}

// Une date et une heure au format de JQL (AAAA-MM-JJ HH:mm), vérifiées.
function checkDateTime(s, label) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(s ?? '').trim());
  if (!m || +m[4] > 23 || +m[5] > 59) throw fail(`Heure ${label} invalide : écris-la au format AAAA-MM-JJ HH:mm.`);
  checkDate(`${m[1]}-${m[2]}-${m[3]}`, label);
  return m[0];
}

// (base) AND created >= … [AND statusCategory != Done] [AND text ~ "…"] ORDER BY created DESC.
// period : 'today', '1d', '7d', '30d', '90d' (ou tout « Nd »), 'custom' (from / to au format AAAA-MM-JJ), 'all',
// ou 'window' : une fenêtre à la minute près (start inclus, end exclu, au format AAAA-MM-JJ HH:mm, dans le fuseau
// du profil Jira), comme une permanence du lundi 9h au vendredi 18h.
// Les tickets à ne pas récupérer : summary !~ "\"texte\"" pour chaque texte (recherche de phrase de Jira). Les
// caractères réservés de la recherche de Jira (+ - & | ! ( ) { } [ ] ^ " ~ * ? \ / :) deviennent des espaces : Jira
// les ignore de toute façon entre les mots, « ALERTE - CPU » cherche donc la phrase « ALERTE CPU ».
export function excludeJql(list) {
  return (Array.isArray(list) ? list : []).map((s) => String(s ?? '').replace(/[+\-&|!(){}[\]^"~*?\\/:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100))
    .filter((s) => /[\p{L}\p{N}]/u.test(s)).slice(0, 20).map((s) => `summary !~ "\\"${s}\\""`);
}

export function periodJql(base, { period = '7d', from, to, open = false, text, start: winStart, end: winEnd, exclude = [] } = {}) {
  const b = withoutOrderBy(String(base ?? '').trim()).trim();
  if (!b) throw fail('Indique la requête JQL de base, par exemple project = SUP.');
  const parts = [`(${b})`];
  const p = String(period ?? '7d').trim();
  let m;
  if (p === 'today') parts.push('created >= startOfDay()');
  else if ((m = /^(\d{1,4})d$/.exec(p)) && +m[1] > 0) parts.push(`created >= -${+m[1]}d`);
  else if (p === 'custom') {
    if (!from && !to) throw fail('Choisis au moins une date de début ou de fin.');
    const start = from ? checkDate(from, 'de début') : null;
    const end = to ? checkDate(to, 'de fin') : null;
    if (start && end && start > end) throw fail('La date de début doit précéder la date de fin.');
    if (start) parts.push(`created >= "${start.toISOString().slice(0, 10)}"`);
    if (end) parts.push(`created < "${new Date(end.getTime() + DAY).toISOString().slice(0, 10)}"`);
  } else if (p === 'window') {
    const a = checkDateTime(winStart, 'de début'), z = checkDateTime(winEnd, 'de fin');
    if (a >= z) throw fail('Le début de la fenêtre doit précéder sa fin.');
    parts.push(`created >= "${a}"`, `created < "${z}"`);
  } else if (p !== 'all') throw fail(`Période inconnue : « ${p.slice(0, 20)} ».`);
  if (open) parts.push('statusCategory != Done');
  parts.push(...excludeJql(exclude));
  const words = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (words) parts.push(`text ~ "${words.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);
  return `${parts.join(' AND ')} ORDER BY created DESC`;
}

// ---------- Démonstration ----------

const DEMO_SITE = 'https://jira.example.com';
// Plus petite image PNG valide (1 × 1 pixel).
const DEMO_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const DEMO_STATUS = {
  todo: { id: '10000', name: 'À traiter', statusCategory: { id: 2, key: 'new', name: 'À faire' } },
  doing: { id: '3', name: 'En cours', statusCategory: { id: 4, key: 'indeterminate', name: 'En cours' } },
  done: { id: '10001', name: 'Résolu', statusCategory: { id: 3, key: 'done', name: 'Terminé' } },
};
const DEMO_PRIORITY = { haute: { id: '2', name: 'Haute' }, moyenne: { id: '3', name: 'Moyenne' }, basse: { id: '4', name: 'Basse' } };
const DEMO_PEOPLE = {
  camille: { accountId: 'demo-camille', displayName: 'Camille Roux (Service client)', emailAddress: 'camille.roux@example.com' },
  hugo: { accountId: 'demo-hugo', displayName: 'Hugo Lefèvre (Service client)', emailAddress: 'hugo.lefevre@example.com' },
  ines: { accountId: 'demo-ines', displayName: 'Inès Moreau (Service client)', emailAddress: 'ines.moreau@example.com' },
};
const DEMO_TRANSITIONS = [
  { id: '11', name: 'Remettre à traiter', to: 'todo' },
  { id: '21', name: 'Prendre en charge', to: 'doing' },
  { id: '31', name: 'Résoudre', to: 'done', fields: { resolution: { required: true, hasDefaultValue: false, name: 'Résolution', key: 'resolution', operations: ['set'] } } },
];

const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');

// Les dates d'envoi des mails, dans le format de chaque messagerie.
function mailDates(t) {
  const d = new Date(t);
  const hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  const h12 = d.getHours() % 12 || 12;
  return {
    outlook: `${JOURS[d.getDay()]} ${d.getDate()} ${MOIS[d.getMonth()]} ${d.getFullYear()} ${hm}`,
    gmail: `${JOURS[d.getDay()].slice(0, 3)}. ${d.getDate()} ${MOIS_COURTS[d.getMonth()]} ${d.getFullYear()} à ${hm}`,
    slash: `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${hm}`,
    en: `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} at ${h12}:${p2(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`,
  };
}
const jiraDate = (t) => new Date(t).toISOString().replace('Z', '+0000');

// Texte → ADF : un paragraphe par bloc, les lignes « > » en citation, « [[image]] » en image collée.
function demoAdf(text) {
  const blocks = text.trim().split(/\n{2,}/);
  const content = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    if (lines.every((l) => l.startsWith('>'))) {
      content.push({ type: 'blockquote', content: demoAdf(lines.map((l) => l.replace(/^> ?/, '')).join('\n')).content });
      continue;
    }
    const inline = [];
    lines.forEach((l, i) => {
      if (l === '[[image]]') {
        if (inline.length) { content.push({ type: 'paragraph', content: inline.splice(0) }); }
        content.push({ type: 'mediaSingle', attrs: { layout: 'center' }, content: [{ type: 'media', attrs: { type: 'file', id: 'demo-media', collection: '' } }] });
        return;
      }
      if (i && inline.length) inline.push({ type: 'hardBreak' });
      if (l) inline.push({ type: 'text', text: l });
    });
    if (inline.length) content.push({ type: 'paragraph', content: inline });
  }
  return { type: 'doc', version: 1, content };
}

// Douze réclamations inventées d'un site de vente en ligne, transférées par le service client.
// Noms, adresses et numéros sont fictifs (numéros réservés à la fiction, domaines example.fr / example.com).
const DEMO_TICKETS = [
  {
    key: 'SUP-101', days: 0.3, status: 'todo', priority: 'haute', type: 'Réclamation', reporter: 'camille',
    summary: 'TR: Commande 5139027 jamais reçue',
    text: `Bonjour,

Je vous transfère la réclamation de cette cliente, elle a déjà relancé deux fois.

Bonne journée,
Camille Roux
Service client — Boutique Exemple

________________________________
De : Jeanne Martin <jeanne.martin@example.fr>
Envoyé : {outlook}
À : Service client <service-client@example.com>
Objet : Commande 5139027 jamais reçue

Bonjour,

J'ai passé la commande 5139027 il y a deux semaines et je n'ai toujours rien reçu. Le suivi indique « livré » depuis plusieurs jours mais il n'y avait rien dans ma boîte aux lettres.
Mon adresse : 14 rue des Lilas, 33000 Bordeaux.
Vous pouvez me joindre au 06 39 98 12 34 en journée.

Merci de me rembourser ou de renvoyer le colis.

Cordialement,
Jeanne Martin
06 39 98 12 34

Ce message et toutes les pièces jointes sont confidentiels et établis à l'intention exclusive de ses destinataires. Toute utilisation non autorisée est interdite.`,
    comments: [{ who: 'hugo', hours: 2, text: 'J’ai ouvert une enquête auprès du transporteur, réponse sous 48 h.' }],
  },
  {
    key: 'SUP-102', days: 1.1, status: 'todo', priority: 'haute', type: 'Bug', reporter: 'ines',
    summary: 'Fwd: Code promo NOEL15 refusé au paiement',
    text: `Le client n'arrive pas à utiliser son code promo, il a fait trois essais. Capture jointe.

---------- Message transféré ---------
De : Paul Garnier <paul.garnier@example.fr>
Date: {gmail}
Subject: Code promo refusé
To: <service-client@example.com>

Bonjour,

Au moment de payer mon panier (total 149,90 €), le code NOEL15 affiche « Code invalide ou expiré ». Pourtant votre mail dit qu'il est valable jusqu'au 31 décembre.
J'ai essayé sur ordinateur et sur téléphone, même résultat.

Pouvez-vous m'aider ? Mon numéro : +33 6 39 98 45 61.

Bien cordialement,
Paul Garnier`,
    attachments: [{ id: '10021', name: 'capture-paiement.png', mime: 'image/png', size: 186_412 }],
    comments: [{ who: 'ines', hours: 1, text: 'Même souci signalé par téléphone par deux autres clients ce matin.' }],
  },
  {
    key: 'SUP-103', days: 2.4, status: 'doing', priority: 'haute', type: 'Bug', reporter: 'camille',
    summary: 'TR: code de réduction qui ne marche pas',
    text: `Encore un client avec le code promo refusé au paiement, sans doute le même souci que SUP-102.

-----Original Message-----
From: Sophie Lambert <sophie.lambert@example.fr>
Sent: {en}
To: service-client@example.com
Subject: code de réduction qui ne marche pas

Bonjour, le code NOEL15 est refusé quand je valide le paiement, message « code invalide ». Du coup ma commande n'est pas passée. Je suis Mme Lambert, 7 avenue Jean Jaurès, 69007 Lyon.

Envoyé de mon iPhone`,
    comments: [{ who: 'camille', hours: 3, text: `Lien avec SUP-102 ? Le code NOEL15 semble refusé dès que le panier contient un article soldé.

Bonne journée,
Camille Roux
Service client` }],
  },
  {
    key: 'SUP-104', days: 3.2, status: 'todo', priority: 'moyenne', type: 'Réclamation', reporter: 'hugo',
    summary: 'Re: Colis abîmé à la livraison',
    text: `Pour info, la cliente a répondu : elle veut un remboursement plutôt qu'un échange.

---------- Forwarded message ---------
From: Lucie Fabre <lucie.fabre@example.fr>
Date: {gmail}
Subject: Re: Colis abîmé à la livraison
To: Service client <service-client@example.com>

Bonjour,

Je préfère un remboursement. Voici mon IBAN : FR76 3000 6000 0112 3456 7890 189.

Lucie Fabre

Le {slash}, Service client <service-client@example.com> a écrit :
> Bonjour Madame Fabre,
>
> Nous sommes désolés pour le colis abîmé (commande 6620481). Souhaitez-vous un échange ou un remboursement ?
>
> Bien cordialement,
> Le service client`,
  },
  {
    key: 'SUP-105', days: 4.5, status: 'doing', priority: 'moyenne', type: 'Réclamation', reporter: 'camille',
    summary: 'Remboursement non reçu – M. Dupont',
    text: `Le client M. Dupont, commande 4821733, a appelé ce matin : il a renvoyé l'article (chaussures, taille 42) il y a trois semaines et n'a toujours pas été remboursé de 89,99 €. Le retour apparaît bien comme réceptionné à l'entrepôt.

Il demande à être rappelé au 01 99 00 27 15 ou par mail à marc.dupont@example.fr.

Camille`,
  },
  {
    key: 'SUP-106', days: 6.0, status: 'done', priority: 'basse', type: 'Réclamation', reporter: 'hugo',
    summary: 'TR: Réponse automatique : Absent du bureau',
    text: `Reçu en réponse à notre mail de relance, rien à faire je pense.

-------- Message transféré --------
Sujet : \tRéponse automatique : Absent du bureau
Date : \t{slash}
De : \tThomas Girard <thomas.girard@example.fr>
Pour : \tservice-client@example.com

Bonjour,

Je suis absent du bureau jusqu'à la semaine prochaine, avec un accès limité à mes messages. En cas d'urgence, appelez le 06 39 98 77 02.

Thomas Girard`,
  },
  {
    key: 'SUP-107', days: 7.3, status: 'todo', priority: 'moyenne', type: 'Réclamation', reporter: 'ines',
    summary: 'TR: Mauvaise couleur reçue',
    text: `Voir photo jointe : la cliente a reçu un pull bleu au lieu du vert.

De : Nadia Haddad <nadia.haddad@example.fr>
Envoyé : {outlook}
À : Service client <service-client@example.com>
Objet : Mauvaise couleur reçue

Bonjour,

Commande 7304519 : j'ai commandé le pull en laine coloris vert sapin, taille M, et j'ai reçu un pull bleu marine. Je vous joins une photo.
Je souhaite un échange. Adresse de livraison : 3 bis allée des Tilleuls, 44000 Nantes.

Très cordialement,
Nadia Haddad
[[image]]
Tél. 06 39 98 30 88

Pensez à l'environnement avant d'imprimer ce message.`,
    attachments: [
      { id: '10071', name: 'image001.png', mime: 'image/png', size: 4_208 },
      { id: '10072', name: 'photo-pull.jpg', mime: 'image/jpeg', size: 842_310 },
    ],
  },
  {
    key: 'SUP-108', days: 8.6, status: 'doing', priority: 'haute', type: 'Réclamation', reporter: 'hugo',
    summary: 'TR: Débité deux fois',
    text: `Client mécontent, il menace de faire opposition. Je lui ai dit qu'on regardait en priorité.

Début du message réexpédié :

De: Karim Benali <karim.benali@example.fr>
Objet: Débité deux fois !!!
Date: {outlook}
À: service-client@example.com

Bonjour,
J'ai été débité deux fois de 64,50 € pour la commande 3391846 (carte 4111 1111 1111 1111). Je veux être remboursé du doublon immédiatement.
M. Benali`,
    comments: [{ who: 'hugo', hours: 20, text: 'Remboursement du doublon lancé, le client est prévenu.' }],
  },
  {
    key: 'SUP-109', days: 11, status: 'done', priority: 'moyenne', type: 'Réclamation', reporter: 'ines',
    summary: 'Fwd: Refund still not received',
    text: `Begin forwarded message:

From: "WRIGHT Emily" <emily.wright@example.com>
Subject: Refund still not received
Date: {en}
To: service-client@example.com

Hello,

I returned order 2280934 three weeks ago and I still haven't received my refund. Please call me on +44 7700 900123.

Kind regards,
Emily Wright`,
    comments: [{ who: 'ines', hours: 26, text: 'Refund issued, client informed by email.' }],
  },
  {
    key: 'SUP-110', days: 13.5, status: 'todo', priority: 'basse', type: 'Réclamation', reporter: 'camille',
    summary: 'Fwd: Échange taille',
    text: `---------- Forwarded message ---------
De : Élodie Perrin <elodie.perrin@example.fr>
Date: {gmail}
Subject: Échange taille
To: <service-client@example.com>

Bonjour,

Je voudrais échanger le jean de la commande 5502718 (taille 38) contre un 40. Faut-il que je renvoie d'abord l'article ?
Je suis joignable au 06.39.98.51.17.

Bonne journée
Élodie Perrin
Résidence Les Pins, bât. B
8 chemin du Moulin
31000 Toulouse

This e-mail and any attachments are confidential and intended solely for the addressee.`,
  },
  {
    key: 'SUP-111', days: 16.7, status: 'done', priority: 'moyenne', type: 'Réclamation', reporter: 'hugo',
    summary: 'TR: Livraison en retard',
    text: `Bonjour à tous,
Cliente à rappeler, voir ci-dessous.
Hugo

-----Message d'origine-----
De : MARTIN-DURAND Chloé [mailto:chloe.martin-durand@example.fr]
Envoyé : {outlook}
À : Service client
Objet : Livraison en retard

Madame, Monsieur,

Ma commande 1187360 devait arriver il y a une semaine, je n'ai rien reçu. Je pars bientôt en vacances, merci de faire le nécessaire rapidement.
Adresse : 27 boulevard Victor Hugo, 06000 Nice. Téléphone : 06 39 98 64 20.

Sincères salutations,
Chloé Martin-Durand`,
  },
  {
    key: 'SUP-112', days: 19.5, status: 'done', priority: 'basse', type: 'Réclamation', reporter: 'ines',
    summary: 'Demande de suppression de compte',
    text: `La cliente demande la suppression de son compte et de ses données. Fait le jour même, ticket gardé pour trace.

On {en} Julie Mercier <julie.mercier@example.fr> wrote:
> Bonjour,
> Merci de supprimer mon compte client (julie.mercier@example.fr) ainsi que toutes mes données personnelles.
> Cordialement,
> Julie Mercier`,
  },
];

function demoIssues(now) {
  return DEMO_TICKETS.map((d, n) => {
    const created = now - d.days * DAY;
    const dates = mailDates(created - 3 * 60 * 60 * 1000);
    const text = d.text.replace(/\{(outlook|gmail|slash|en)\}/g, (_, k) => dates[k]);
    const comments = (d.comments || []).map((c, i) => ({
      id: String(20000 + n * 10 + i),
      author: DEMO_PEOPLE[c.who],
      body: demoAdf(c.text),
      created: jiraDate(created + c.hours * 60 * 60 * 1000),
      updated: jiraDate(created + c.hours * 60 * 60 * 1000),
    }));
    const lastComment = comments.length ? ms(comments[comments.length - 1].created) : created;
    return {
      id: String(10101 + n),
      key: d.key,
      self: `${DEMO_SITE}/rest/api/3/issue/${10101 + n}`,
      fields: {
        summary: d.summary,
        description: demoAdf(text),
        status: structuredClone(DEMO_STATUS[d.status]),
        priority: structuredClone(DEMO_PRIORITY[d.priority]),
        issuetype: { id: d.type === 'Bug' ? '10004' : '10010', name: d.type },
        created: jiraDate(created),
        updated: jiraDate(Math.min(now, lastComment)),
        reporter: structuredClone(DEMO_PEOPLE[d.reporter]),
        assignee: d.status === 'todo' ? null : structuredClone(DEMO_PEOPLE[d.reporter === 'hugo' ? 'camille' : 'hugo']),
        components: [{ name: d.type === 'Bug' ? 'Paiement' : 'Service client' }],
        labels: d.type === 'Bug' ? ['code-promo'] : [],
        resolution: d.status === 'done' ? { name: 'Terminé' } : null,
        attachment: (d.attachments || []).map((a) => ({
          id: a.id, filename: a.name, mimeType: a.mime, size: a.size, created: jiraDate(created),
          author: structuredClone(DEMO_PEOPLE[d.reporter]), content: `${DEMO_SITE}/rest/api/3/attachment/content/${a.id}`,
        })),
        comment: { comments, total: comments.length, maxResults: comments.length, startAt: 0 },
      },
    };
  });
}

// Filtre de démonstration : comprend les requêtes produites par periodJql (et « project = SUP »).
function demoMatch(issue, jql, now) {
  const q = String(jql);
  const f = issue.fields;
  const created = ms(f.created);
  const localDay = (y, mo, d, h = 0, mi = 0) => new Date(+y, +mo - 1, +d, +h || 0, +mi || 0).getTime();
  let m;
  if ((m = /\bproject\s*=\s*"?([A-Za-z][A-Za-z0-9_]*)"?/i.exec(q)) && m[1].toUpperCase() !== 'SUP') return false;
  if ((m = /created\s*>=\s*-(\d+)d/i.exec(q)) && created < now - +m[1] * DAY) return false;
  if (/created\s*>=\s*startOfDay\(\)/i.test(q)) { const d = new Date(now); d.setHours(0, 0, 0, 0); if (created < d.getTime()) return false; }
  if ((m = /created\s*>=\s*"(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?"/.exec(q)) && created < localDay(m[1], m[2], m[3], m[4], m[5])) return false;
  if ((m = /created\s*<\s*"(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?"/.exec(q)) && created >= localDay(m[1], m[2], m[3], m[4], m[5])) return false;
  if (/statusCategory\s*!=\s*"?Done"?/i.test(q) && f.status.statusCategory.key === 'done') return false;
  // Les exclusions (summary !~ "\"phrase\"") : la phrase, mots dans l'ordre, sans accents ni ponctuation.
  const words = (s) => ` ${fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ')} `;
  for (const x of q.matchAll(/summary\s*!~\s*"\\"((?:[^"\\]|\\.)*?)\\""/gi)) if (words(f.summary).includes(words(x[1]))) return false;
  if ((m = /\btext\s*~\s*"((?:[^"\\]|\\.)*)"/i.exec(q))) {
    const hay = fold([f.summary, adfToText(f.description), ...f.comment.comments.map((c) => adfToText(c.body))].join('\n'));
    const words = fold(m[1].replace(/\\(.)/g, '$1')).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);
    if (!words.every((w) => hay.includes(w))) return false;
  }
  return true;
}

// Même interface que createJiraClient, avec des tickets inventés gardés en mémoire.
export function demoClient({ now = Date.now() } = {}) {
  const issues = demoIssues(now);
  const find = (key) => {
    const k = checkKey(key);
    const it = issues.find((x) => x.key === k);
    if (!it) throw fail(NOT_FOUND.ticket, 404);
    return it;
  };
  async function search({ jql, maxResults = 50, nextPageToken } = {}) {
    if (!String(jql ?? '').trim()) throw fail('Indique une requête JQL.');
    const all = issues.filter((x) => demoMatch(x, jql, now)).sort((a, b) => ms(b.fields.created) - ms(a.fields.created));
    const start = Math.max(0, Number(nextPageToken) || 0);
    const end = start + pageSize(maxResults);
    return { issues: structuredClone(all.slice(start, end)), nextPageToken: end < all.length ? String(end) : null, isLast: end >= all.length };
  }
  async function searchAll({ jql, max = 200 } = {}) {
    const limit = Math.max(1, Math.floor(Number(max)) || 200);
    const out = [];
    let token;
    for (;;) {
      const page = await search({ jql, maxResults: Math.min(100, limit - out.length), nextPageToken: token });
      out.push(...page.issues);
      if (out.length >= limit || page.isLast) return out.slice(0, limit);
      token = page.nextPageToken;
    }
  }
  return {
    site: DEMO_SITE,
    demo: true,
    async myself() { return { accountId: 'demo', displayName: 'Compte de démonstration', email: 'demo@example.com' }; },
    search,
    searchAll,
    async issue(key) { return structuredClone(find(key)); },
    async transitions(key) {
      find(key);
      return DEMO_TRANSITIONS.map((t) => ({ id: t.id, name: t.name, to: structuredClone(DEMO_STATUS[t.to]), hasScreen: !!t.fields, fields: structuredClone(t.fields || {}) }));
    },
    async transition(key, id) {
      const it = find(key);
      const t = DEMO_TRANSITIONS.find((x) => x.id === checkId(id, 'transition'));
      if (!t) throw fail('Jira refuse ce changement de statut : transition inconnue pour ce ticket.', 400);
      it.fields.status = structuredClone(DEMO_STATUS[t.to]);
      it.fields.resolution = t.to === 'done' ? { name: 'Terminé' } : null;
      it.fields.updated = jiraDate(Date.now());
      return true;
    },
    async attachment(id, { maxBytes = 5 * 1024 * 1024 } = {}) {
      const a = checkId(id, 'pièce jointe');
      if (!issues.some((x) => x.fields.attachment.some((y) => y.id === a))) throw fail(NOT_FOUND.attachment, 404);
      const size = Buffer.from(DEMO_PNG, 'base64').length;
      if (size > maxBytes) throw tooBig(size, maxBytes);
      return { type: 'image/png', base64: DEMO_PNG, size };
    },
  };
}
