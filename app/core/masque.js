// Masque des données personnelles des clients dans les tickets de support, avant de les confier à un
// agent Claude ; le chef, lui, revoit les vraies valeurs à l'affichage (unmask).
// Le contenu d'un ticket est le corps d'un mail, souvent transféré par un collègue : on le convertit
// (ADF de Jira → texte), on le découpe (note du collègue, message du client, historique cité), on retire
// signatures et mentions légales, puis on remplace noms, e-mails, téléphones, adresses… par des repères
// stables ([CLIENT_1], [EMAIL_1]…). Module pur : ni disque, ni réseau.

// ---------- ADF (Atlassian Document Format) → texte ----------

const ATTACHMENT = '[pièce jointe]';
const trimBlock = (s) => s.replace(/^\n+/, '').replace(/\s+$/, '');

function listText(node) {
  const ordered = node.type === 'orderedList';
  let n = Number.isInteger(Number(node.attrs?.order)) && Number(node.attrs.order) > 0 ? Number(node.attrs.order) : 1;
  const out = [];
  for (const item of node.content || []) {
    const marker = ordered ? `${n++}. ` : '- ';
    // Les paragraphes d'un élément restent serrés ; une sous-liste est décalée sous son parent.
    const body = trimBlock(render(item?.content)).replace(/\n{2,}/g, '\n');
    const [first = '', ...rest] = body.split('\n');
    out.push(marker + first, ...rest.map((l) => (l ? ' '.repeat(marker.length) + l : l)));
  }
  return out.length ? `${out.join('\n')}\n\n` : '';
}

function tableText(node) {
  const rows = (node.content || [])
    .map((row) => (row?.content || []).map((cell) => trimBlock(render(cell?.content)).replace(/\s*\n\s*/g, ' ')).join(' | '))
    .filter((r) => r.replace(/[|\s]/g, ''));
  return rows.length ? `${rows.join('\n')}\n\n` : '';
}

function mediaText(node) {
  const parts = (node.content || []).map((c) => (c?.type === 'media' || c?.type === 'mediaInline' ? ATTACHMENT : trimBlock(render(c)))).filter(Boolean);
  return `${(parts.length ? parts : [ATTACHMENT]).join('\n')}\n\n`;
}

function render(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(render).join('');
  if (typeof node !== 'object') return '';
  const a = node.attrs || {};
  const kids = () => render(node.content);
  switch (node.type) {
    case 'text': return typeof node.text === 'string' ? node.text : '';
    case 'hardBreak': return '\n';
    case 'mention': return `@${String(a.text ?? a.displayName ?? a.id ?? '').replace(/^@+/, '')}`;
    case 'emoji': return a.text || a.shortName || '';
    case 'inlineCard': return a.url || '';
    case 'blockCard':
    case 'embedCard': return a.url ? `${a.url}\n\n` : '';
    case 'status': return a.text || '';
    case 'media':
    case 'mediaInline': return ATTACHMENT;
    case 'mediaSingle':
    case 'mediaGroup': return mediaText(node);
    case 'paragraph': return `${kids()}\n\n`;
    case 'heading': return `${kids()}\n`;
    case 'codeBlock': return `${kids()}\n\n`;
    case 'rule': return '\n';
    case 'blockquote': {
      const inner = trimBlock(kids());
      return inner ? `${inner.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')}\n\n` : '';
    }
    case 'bulletList':
    case 'orderedList': return listText(node);
    case 'table': return tableText(node);
    default: return kids();
  }
}

// Texte brut d'une description ou d'un commentaire Jira (ADF). Une chaîne est renvoyée telle quelle.
export function adfToText(adf) {
  if (adf == null) return '';
  if (typeof adf === 'string') return adf;
  return render(adf).replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{4,}/g, '\n\n\n').trim();
}

// ---------- Découpage d'un mail transféré ----------

const clean = (s) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[\u00a0\u202f\u2007]/g, ' ').replace(/[\u200b-\u200d\ufeff]/g, '');
const tidy = (s) => s.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

const EMAIL_FIND = /[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/u;
// En-têtes d'un message transféré (Outlook, Gmail, Apple Mail, Thunderbird), éventuellement en gras.
const HEADER = /^[ \t]*[*_]{0,2}[ \t]*(de|from|exp[ée]diteur|envoy[ée](?:[ \t]+le)?|sent|date|[àa]|to|pour|destinataires?|cc|cci|bcc|copie(?:[ \t]+[àa])?|objet|subject|sujet|r[ée]pondre[ \t]+[àa]|reply-to|importance|pi[èe]ces?[ \t]+jointes?|attachments?)[ \t]*[*_]{0,2}[ \t]*:[ \t]*[*_]{0,2}[ \t]*(.*)$/iu;
const SEPARATOR = /^(?:forwarded message|message transf[ée]r[ée]|message original|message d['’]origine|original message|d[ée]but du message r[ée]exp[ée]di[ée]|begin forwarded message|message r[ée]exp[ée]di[ée])$/iu;
const UNDERSCORES = /^[ \t]*_{5,}[ \t]*$/;
const QUOTED = /^[ \t]*>/;
const INTRO_START = /^[ \t]*(?:le|on)[ \t]/iu;
const INTRO = /^[ \t]*(?:le|on)[ \t]+(.{3,250}?)[ \t]*(?:a[ \t]+[ée]crit|wrote)[ \t]*:[ \t]*$/iu;

function fieldOf(key) {
  const k = key.toLowerCase().replace(/\s+/g, ' ');
  if (k === 'de' || k === 'from' || k.startsWith('exp')) return 'from';
  if (k.startsWith('envoy') || k === 'sent' || k === 'date') return 'sent';
  if (k === 'objet' || k === 'subject' || k === 'sujet') return 'subject';
  if (['à', 'a', 'to', 'pour'].includes(k) || k.startsWith('destinataire')) return 'to';
  if (['cc', 'cci', 'bcc'].includes(k) || k.startsWith('copie')) return 'cc';
  return 'other';
}

// Suite de lignes d'en-tête à partir de i : { end, count, found: { from, sent, subject, … } }.
function headerRun(lines, i) {
  const found = {};
  let count = 0;
  let last = null;
  let j = i;
  while (j < lines.length) {
    const m = HEADER.exec(lines[j]);
    if (m) {
      const f = fieldOf(m[1]);
      count++;
      if (!(f in found)) found[f] = m[2].replace(/^[*_]+|[*_]+$/g, '').trim();
      last = f;
      j++;
      continue;
    }
    // Une liste de destinataires trop longue continue sur la ligne suivante.
    if ((last === 'to' || last === 'cc') && lines[j].trim() && /@|;/.test(lines[j]) && lines[j].length < 300) { j++; continue; }
    break;
  }
  return { end: j, count, found };
}

// « Jeanne Martin <jeanne@x.fr> », « "MARTIN Jeanne" <…> », « jeanne@x.fr », « Jeanne Martin [mailto:jeanne@x.fr] ».
export function parseAddress(raw) {
  const s = clean(raw).replace(/\*+/g, '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const em = EMAIL_FIND.exec(s);
  const email = em ? em[0].toLowerCase() : null;
  let name = s;
  if (em) name = s.replace(/\[\s*mailto:[^\]]*\]|\(\s*mailto:[^)]*\)|<[^>]*>/gi, ' ').split(em[0]).join(' ');
  name = name.replace(/^[\s"'“”‘’«»,;:<>]+|[\s"'“”‘’«»,;:<>]+$/g, '').replace(/\s+/g, ' ').trim();
  if (!name || name.toLowerCase() === email || name.length > 120) name = null;
  return name || email ? { name, email } : null;
}

// « lun. 3 déc. 2026 à 10:12, Jeanne Martin <jeanne@x.fr> » → expéditeur et date.
function parseIntro(inner) {
  const s = inner.replace(/\s+/g, ' ').trim();
  const em = EMAIL_FIND.exec(s);
  const email = em ? em[0].toLowerCase() : null;
  const before = em ? s.slice(0, em.index).replace(/[<[(]\s*(?:mailto:)?\s*$/i, '') : s;
  // Le nom suit la dernière virgule ou l'heure : « …, Jeanne Martin », « … at 10:12 AM Jeanne ».
  let cut = 0;
  for (const m of before.matchAll(/,[ ]*|(?<!\d)\d{1,2}[:h.]\d{2}(?::\d{2})?(?:[ ]?[AaPp]\.?[Mm]\.?)?[ ]*/g)) cut = Math.max(cut, m.index + m[0].length);
  let name = before.slice(cut).replace(/^[\s"'“”‘’«»]+|[\s"'“”‘’«»,]+$/g, '').trim();
  if (!name || /\d/.test(name) || name.length > 80) name = null;
  const sent = before.slice(0, cut).replace(/[\s,]+$/, '').trim() || null;
  return { from: name || email ? { name, email } : null, sent };
}

// Introduction d'une réponse citée, sur une à trois lignes (Gmail coupe les lignes longues).
function introAt(lines, i) {
  if (!INTRO_START.test(lines[i])) return null;
  let s = '';
  for (let k = 0; k < 3 && i + k < lines.length; k++) {
    if (k && !lines[i + k].trim()) break;
    s = k ? `${s} ${lines[i + k].trim()}` : lines[i].trim();
    const m = INTRO.exec(s);
    if (m && /\d/.test(m[1])) return { lines: k + 1, ...parseIntro(m[1]) };
  }
  return null;
}

const nextFilled = (lines, i) => { let k = i; while (k < lines.length && !lines[k].trim()) k++; return k; };

function findBoundary(lines) {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    if (SEPARATOR.test(line.replace(/^[\s\-_=*]+|[\s\-_=*:]+$/g, ''))) {
      const run = headerRun(lines, nextFilled(lines, i + 1));
      return run.count ? { kind: 'forward', start: i, head: run.found, bodyStart: run.end } : { kind: 'forward', start: i, head: {}, bodyStart: i + 1 };
    }
    if (UNDERSCORES.test(line)) {
      const run = headerRun(lines, nextFilled(lines, i + 1));
      if (run.count >= 2 && 'from' in run.found) return { kind: 'forward', start: i, head: run.found, bodyStart: run.end };
      continue;
    }
    if (HEADER.test(line)) {
      const run = headerRun(lines, i);
      if (run.count >= 2 && 'from' in run.found) return { kind: 'forward', start: i, head: run.found, bodyStart: run.end };
    }
    const intro = introAt(lines, i);
    if (intro) return { kind: 'quote', start: i, quoteStart: i + intro.lines, from: intro.from, sent: intro.sent };
    if (QUOTED.test(line)) return { kind: 'quote', start: i, quoteStart: i, from: null, sent: null };
  }
  return null;
}

function parseMail(lines, depth) {
  const b = depth < 40 ? findBoundary(lines) : null;
  if (!b) return { note: tidy(lines.join('\n')), messages: [] };
  const before = lines.slice(0, b.start);
  if (b.kind === 'forward') {
    const sub = parseMail(lines.slice(b.bodyStart), depth + 1);
    const msg = { from: parseAddress(b.head.from), sent: b.head.sent || null, subject: b.head.subject || null, body: sub.note };
    return { note: tidy(before.join('\n')), messages: [msg, ...sub.messages] };
  }
  // Réponse citée : les lignes « > » qui suivent, ou tout le reste si la citation a perdu ses chevrons.
  let j = b.quoteStart;
  let last = -1;
  while (j < lines.length && (QUOTED.test(lines[j]) || !lines[j].trim())) { if (QUOTED.test(lines[j])) last = j; j++; }
  const quoted = last < 0 ? lines.slice(b.quoteStart) : lines.slice(b.quoteStart, last + 1).map((l) => l.replace(/^[ \t]*> ?/, ''));
  const sub = parseMail(quoted, depth + 1);
  // Ce qui suit la citation (réponse en dessous) reste le texte de celui qui écrit.
  const rest = last < 0 ? { note: '', messages: [] } : parseMail(lines.slice(last + 1), depth + 1);
  let messages = [];
  if (b.from || b.sent || sub.note) messages = [{ from: b.from, sent: b.sent, subject: null, body: sub.note }, ...sub.messages];
  else messages = sub.messages;
  return { note: tidy([...before, '', rest.note].join('\n')), messages: [...messages, ...rest.messages] };
}

// Corps d'un mail transféré ou d'une réponse → { note, messages, dropped }.
// note : ce que le collègue a écrit avant le premier message transféré ou cité ;
// messages : du plus récent au plus ancien, { from: { name, email } | null, sent, subject, body }.
export function splitEmail(text) {
  const src = typeof text === 'string' ? text : adfToText(text);
  const { note, messages } = parseMail(clean(src).split('\n'), 0);
  return { note, messages, dropped: { quoted: Math.max(0, messages.length - 1) } };
}

// ---------- Signatures et mentions légales ----------

const CLOSING = new RegExp(`^[ \\t]*(?:${[
  '(?:bien|tr[èe]s|tr[èe]s[ \\t]+bien)[ \\t]+cordialement', 'cordialement', 'cdlt', 'cdt',
  'bien[ \\t]+[àa][ \\t]+(?:vous|toi)',
  '(?:(?:mes[ \\t]+)?(?:sinc[èe]res|meilleures|cordiales)[ \\t]+)?salutations(?:[ \\t]+distingu[ée]es)?',
  '(?:best|kind|warm|warmest)[ \\t]+regards', 'regards',
  '(?:merci[ \\t]*(?:,|et)?[ \\t]*)?(?:bonne|excellente|tr[èe]s[ \\t]+bonne)[ \\t]+(?:journ[ée]e|soir[ée]e|fin[ \\t]+de[ \\t]+journ[ée]e|semaine)(?:[ \\t]+[àa][ \\t]+(?:vous|toi|tous))?',
].join('|')})[ \\t]*[,.!;…]*`, 'iu');
// La formule seule sur sa ligne, ou suivie d'un nom : « Cordialement, Jeanne Martin » (vraies majuscules).
const SIGNER = /^(?:[ \t]+\p{Lu}[\p{L}'’.-]*){0,4}[ \t]*$/u;
const isClosing = (line) => { const m = CLOSING.exec(line); return !!m && SIGNER.test(line.slice(m[0].length)); };
const DASHES = /^--[ \t]*$/;
const DEVICE = /^[ \t]*(?:envoy[ée]e?[ \t]+(?:de|depuis|[àa][ \t]+partir[ \t]+de|avec|via)|sent[ \t]+(?:from|with|via)|get|obtenir|t[ée]l[ée]chargez)[ \t]+(?:(?:mon|ma|my|the|l['’]app(?:lication)?)[ \t]+)?(?:\p{L}+[ \t]+)?(?:iphone|ipad|android|samsung|galaxy|outlook|mail|mobile|smartphone|portable|tablette|windows|huawei|xiaomi|pixel|appareil|device|yahoo|gmail|orange|t[ée]l[ée]phone)(?!\p{L}).{0,40}$/iu;
const ENVIRONMENT = /pensez[ \t]+[àa][ \t]+l['’]environnement|avant[ \t]+d['’]imprimer|think[ \t]+before[ \t]+(?:you[ \t]+)?print|consider[ \t]+the[ \t]+environment/iu;
// Indices d'une mention légale : un seul suffit sous une signature, il en faut deux ailleurs.
const LEGAL = [
  /confidenti(?:el|al)/iu,
  /(?:ce|le[ \t]+pr[ée]sent|this)[ \t]+(?:message|courriel|e-?mail|mail)[ \t]+(?:et|and)[ \t]+(?:toutes?[ \t]+|l['’]ensemble[ \t]+de[ \t]+|any[ \t]+)?(?:les[ \t]+|ses[ \t]+)?(?:pi[èe]ces?[ \t]+jointes?|fichiers?[ \t]+joints?|attachments?)/iu,
  /destinataires?[ \t]+exclusifs?|intention[ \t]+exclusive|usage[ \t]+exclusif|intended[ \t]+(?:solely|only|exclusively)|sole[ \t]+use/iu,
  /par[ \t]+erreur|in[ \t]+error|by[ \t]+mistake/iu,
  /\binterdite?s?\b|prohib[ée]e?s?|prohibited/iu,
  /(?:avertir|informer|pr[ée]venir|aviser|notify)[ \t]+(?:imm[ée]diatement[ \t]+)?(?:l['’][ \t]*exp[ée]diteur|the[ \t]+sender)/iu,
  /ne[ \t]+(?:saurait|peut)[ \t]+[êe]tre[ \t]+tenue?[ \t]+(?:pour[ \t]+)?responsable|d[ée]cline[ \t]+toute[ \t]+responsabilit[ée]|not[ \t]+(?:be[ \t]+)?liable/iu,
  ENVIRONMENT,
];
const legalScore = (s) => LEGAL.reduce((n, re) => n + (re.test(s) ? 1 : 0), 0);

// Coupe la signature (« -- », formule de politesse suivie de quelques lignes courtes, « Envoyé de mon
// iPhone ») et les mentions légales. → { body, signature, disclaimer } (textes retirés, '' si rien).
export function stripSignature(body) {
  const sig = [];
  const disc = [];
  const kept = [];
  for (const l of clean(typeof body === 'string' ? body : adfToText(body)).split('\n')) {
    if (DEVICE.test(l) && l.trim().length < 90) sig.push(l.trim());
    else if (ENVIRONMENT.test(l) && l.trim().length < 160) disc.push(l.trim());
    else kept.push(l);
  }
  // Paragraphes (lignes non vides consécutives) et leur score de mention légale.
  const para = kept.map(() => -1);
  const texts = [];
  for (let i = 0; i < kept.length; i++) {
    if (!kept[i].trim()) continue;
    if (i === 0 || !kept[i - 1].trim()) texts.push('');
    para[i] = texts.length - 1;
    texts[para[i]] += `${kept[i]} `;
  }
  const scores = texts.map(legalScore);
  const legalLine = (i) => para[i] >= 0 && scores[para[i]] >= 1 && (kept[i].trim().length >= 50 || legalScore(kept[i]) >= 1);

  // Début de signature : la première formule (ou « -- ») qui n'est suivie que de lignes courtes.
  let cut = -1;
  for (let k = 0; k < kept.length && cut < 0; k++) {
    const dash = DASHES.test(kept[k]);
    if (!dash && !isClosing(kept[k])) continue;
    const max = dash ? 30 : 10;
    let n = 0;
    let ok = true;
    for (let i = k + 1; i < kept.length && ok; i++) {
      if (!kept[i].trim() || legalLine(i)) continue;
      n++;
      ok = n <= max && (dash || kept[i].trim().length < 80);
    }
    if (ok) cut = k;
  }
  let end = kept.length;
  if (cut >= 0) {
    end = cut;
    for (let i = cut; i < kept.length; i++) {
      const t = kept[i].trim();
      if (t && !DASHES.test(t)) (legalLine(i) ? disc : sig).push(t);
    }
  } else {
    // Sans signature : seules les mentions franches (deux indices au moins), en fin de message.
    for (let p = texts.length - 1; p >= 0 && scores[p] >= 2; p--) {
      const first = para.indexOf(p);
      disc.unshift(texts[p].trim());
      end = first;
    }
  }
  return { body: tidy(kept.slice(0, end).join('\n')), signature: sig.join('\n'), disclaimer: disc.join('\n') };
}

const formatAddress = (a) => (a.name && a.email ? `${a.name} <${a.email}>` : a.name || a.email || '');

// Texte d'un ticket prêt à être lu : la note du collègue, puis le message transféré le plus récent,
// sans signatures, mentions légales ni historique cité. → { text, sender, colleagueNote, dropped }.
export function cleanTicketText(text) {
  const { note, messages } = splitEmail(text);
  const dropped = { quoted: Math.max(0, messages.length - 1), signatures: 0, disclaimers: 0 };
  const strip = (s) => {
    const r = stripSignature(s);
    if (r.signature) dropped.signatures++;
    if (r.disclaimer) dropped.disclaimers++;
    return r.body;
  };
  const colleagueNote = strip(note);
  if (!messages.length) return { text: colleagueNote, sender: null, colleagueNote, dropped };
  const m = messages[0];
  const head = ['--- Message transféré'];
  if (m.from) head.push(`De : ${formatAddress(m.from)}`);
  if (m.sent) head.push(`Date : ${m.sent}`);
  if (m.subject) head.push(`Objet : ${m.subject}`);
  const body = strip(m.body);
  return { text: [colleagueNote, head.join('\n'), body].filter(Boolean).join('\n\n'), sender: m.from || null, colleagueNote, dropped };
}

// ---------- Masque ----------

const TOKEN = /\[[A-Z][A-Z0-9_]*_\d+\]/g;
const WORD = '[\\p{L}\\p{N}_]';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Une chaîne exacte, insensible à la casse et aux espaces, en mot entier quand elle commence ou finit par une lettre.
// Pour un nom, le trait d'union compte comme une lettre : « Martin » n'est pas masqué dans « Martin-Durand ».
function literal(s, word = WORD) {
  const t = s.trim();
  return `${/^[\p{L}\p{N}_]/u.test(t) ? `(?<!${word})` : ''}${t.split(/\s+/).map(esc).join('\\s+')}${/[\p{L}\p{N}_]$/u.test(t) ? `(?!${word})` : ''}`;
}
const NAME_EDGE = '[\\p{L}\\p{N}_-]';
const findAll = (source, flags, text) => { try { return [...text.matchAll(new RegExp(source, flags))]; } catch { return []; } };
const norm = (s) => String(s).normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
const strings = (list) => (Array.isArray(list) ? list : list == null ? [] : [list]).filter((x) => typeof x === 'string' && x.trim().length >= 2);

// Clé de comparaison : même valeur, même repère.
function keyOf(kind, value) {
  const v = String(value);
  if (kind === 'TEL') {
    let d = v.replace(/\D/g, '');
    if (/^\s*(?:\+|00)33/.test(v)) { d = d.replace(/^(?:00)?33/, ''); if (!d.startsWith('0')) d = `0${d}`; }
    return `TEL|${d}`;
  }
  if (kind === 'CARTE') return `CARTE|${v.replace(/\D/g, '')}`;
  if (kind === 'IBAN') return `IBAN|${v.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}`;
  return `${kind}|${norm(v)}`;
}

function luhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

function ibanOk(raw) {
  const s = raw.replace(/[ -]/g, '').toUpperCase();
  if (s.length < 15 || s.length > 34 || !/^[A-Z]{2}\d{2}/.test(s)) return false;
  const digits = (s.slice(4).match(/\d/g) || []).length;
  if (digits < 8) return false;
  let r = 0;
  for (const c of s.slice(4) + s.slice(0, 4)) r = Number(`${r}${/\d/.test(c) ? c : c.charCodeAt(0) - 55}`) % 97;
  // Un IBAN mal recopié reste une donnée personnelle : on le masque s'il est presque tout en chiffres.
  return r === 1 || digits >= 10;
}

// Libellé d'un motif personnalisé : majuscules sans accents, lettres, chiffres et _ seulement.
export function labelOf(label) {
  const s = String(label ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  if (!s) return 'MOTIF';
  return /^[A-Z]/.test(s) ? s : `MOTIF_${s}`;
}

// Nom de famille d'une identité : les mots en capitales (« MARTIN Jeanne »), sinon le dernier mot.
function familyOf(words) {
  if (words.length < 2) return null;
  const caps = words.filter((w) => /\p{L}{2}/u.test(w) && w === w.toUpperCase());
  return caps.length && caps.length < words.length ? caps.join(' ') : words[words.length - 1];
}

const cleanName = (s) => String(s ?? '').replace(/\([^)]*\)/g, ' ').replace(/["“”«»,;]/g, ' ').replace(/\s+/g, ' ').trim();

// Expressions des détecteurs. Les noms et villes demandent une vraie majuscule : pas de drapeau i.
const ci = (w) => w.replace(/\p{L}/gu, (c) => (c.toLowerCase() === c.toUpperCase() ? c : `[${c.toLowerCase()}${c.toUpperCase()}]`));
const EMAIL = /(?<![\p{L}\p{N}._%+'-])[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(?![\p{L}\p{N}-])/gu;
const IBAN = /(?<![\p{L}\p{N}])[A-Za-z]{2}\d{2}(?:[ -]?[A-Za-z0-9]{4}){2,7}(?:[ -]?[A-Za-z0-9]{1,3})?(?![\p{L}\p{N}])/gu;
const CARD = /(?<![\p{L}\p{N}])(?:(?:\d{4}[ -]?){3}\d{1,7}|\d{4}[ -]?\d{6}[ -]?\d{4,5})(?![\p{L}\p{N}])/gu;
// Même séparateur partout (\1) : « 03.12.2026 10:12 » n'est pas un numéro.
const TEL_FR = /(?<![\p{L}\p{N}+])(?:(?:\+|00)33[ .-]?(?:\(0\)[ .-]?)?[1-9]|0[1-9])([ .-]?)\d{2}(?:\1\d{2}){3}(?![\p{N}])/gu;
const TEL_INT = /(?<![\p{L}\p{N}+])(?:\+|00)[1-9]\d{0,2}(?:[ .-]?\(?\d{1,4}\)?){2,7}(?![\p{N}])/gu;
const VOIES = ['rue', 'ruelle', 'avenue', 'av\\.', 'av', 'boulevard', 'bd', 'bld', 'blvd', 'chemin', 'ch\\.', 'allée', 'allee', 'place', 'pl\\.', 'impasse', 'imp\\.', 'route', 'rte', 'quai', 'cours', 'square', 'résidence', 'residence', 'lieu-dit', 'lieu dit', 'lotissement', 'hameau', 'passage', 'faubourg', 'fbg', 'cité', 'cite', 'esplanade', 'promenade', 'rond-point', 'chaussée', 'chaussee', 'montée', 'montee', 'sentier', 'parvis', 'traverse', 'venelle', 'zac', 'za', 'zi'];
// Mots trop courants : il faut une majuscule dans le nom (« 1 place pour le concert » n'est pas une adresse).
const AMBIGUOUS = new Set(['place', 'cours', 'passage', 'square', 'promenade', 'esplanade', 'traverse', 'cité', 'cite', 'résidence', 'residence', 'parvis', 'sentier', 'montée', 'montee', 'za', 'zi', 'zac']);
const STOP_WORDS = ['Bonjour', 'Bonsoir', 'Merci', 'Cordialement', 'Commande', 'Votre', 'Vos', 'Vous', 'Nous', 'Je', 'J', 'Le', 'La', 'Les', 'Un', 'Une', 'Des', 'Et', 'Ou', 'Mais', 'Pour', 'Par', 'Avec', 'Sans', 'Suite', 'Concernant', 'Objet', 'Tél', 'Tel', 'Téléphone', 'Portable', 'Mobile', 'Email', 'E-mail', 'Mail', 'Courriel', 'Adresse', 'Numéro', 'Client', 'Cliente', 'Monsieur', 'Madame', 'Mademoiselle', 'Mme', 'Mlle', 'Mr', 'Service', 'SAV', 'Ce', 'Cette', 'Il', 'Elle', 'On', 'Ils', 'Elles', 'Mon', 'Ma', 'Mes', 'Son', 'Sa', 'Ses', 'Notre', 'Leur', 'Dans', 'En', 'Au', 'Aux', 'Si', 'Car', 'Donc', 'Bien', 'Très', 'Lors', 'Depuis', 'Après', 'Avant', 'Hello', 'Dear', 'Hi', 'Thanks', 'Thank', 'Re', 'RE', 'TR', 'Fwd', 'FW', 'Nom', 'Prénom'];
const STOP = `(?:${STOP_WORDS.join('|')})(?![\\p{L}'’])`;
const SP = '[ \\t]+';
const CONN = `(?:(?:${['de', 'du', 'des', 'la', 'le', 'les', 'à', 'au', 'aux', 'sur', 'sous', 'en', 'lès'].map(ci).join('|')})${SP}|[lLdD]['’])`;
const CITY_WORD = `(?!${STOP})\\p{Lu}[\\p{L}'’-]*`;
const POSTAL = `(?:F-)?\\d{5}[ \\t]+${CITY_WORD}(?:[ \\t]+(?:${CITY_WORD}|\\d{1,2}(?:er|e|ème)?(?![\\p{L}\\p{N}]))){0,3}`;
const STREET = new RegExp(
  `(?<![\\p{L}\\p{N}])\\d{1,4}(?:[ \\t]*(?:${ci('bis')}|${ci('ter')}|${ci('quater')}|[A-D])(?![\\p{L}]))?,?[ \\t]+`
  + `(?<voie>${[...VOIES].sort((a, b) => b.length - a.length).map(ci).join('|')})(?![\\p{L}])`
  + `(?<nom>(?:${SP}${CONN}*[\\p{L}\\p{N}][\\p{L}\\p{N}'’-]*)(?:${SP}${CONN}*(?:\\p{Lu}[\\p{L}'’-]*|\\p{N}+(?:er|e|ème)?))*)`
  + `(?:(?:,[ \\t]*|[ \\t]+)${POSTAL})?`, 'gu');
const POSTAL_RE = new RegExp(`(?<![\\p{L}\\p{N}])${POSTAL}`, 'gu');
const CIVS = ['M\\.', 'Mr\\.?', 'Mme\\.?', 'Mlle\\.?', 'Me', 'Dr\\.?', 'Pr\\.?', '[Mm]onsieur', 'MONSIEUR', '[Mm]adame', 'MADAME', '[Mm]ademoiselle', 'MADEMOISELLE'];
const LABELS = ['[Cc]liente?', 'CLIENTE?', '[Nn]om(?: et pr[ée]nom| complet| du client| de la cliente)?', 'NOM', '[Pp]r[ée]nom(?: et nom)?'];
// Les particules (de, du, DE LA…) ne comptent pas parmi les trois mots du nom.
const PART = `(?:(?:${['de', 'du', 'des', 'la', 'le', 'van', 'von', 'di', 'da', 'del', 'ben', 'el'].map(ci).join('|')})[ \\t]+|[dD]['’])`;
const NAME_WORD = `(?!${STOP})(?:\\p{Lu}[\\p{L}'’]*\\p{L}(?:-\\p{L}[\\p{L}'’]*)*|(?!M\\.)\\p{Lu}\\.)`;
const NAME = `${PART}{0,2}${NAME_WORD}(?:[ \\t]+${PART}{0,2}${NAME_WORD}){0,2}`;
const CIVILITY = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:${CIVS.join('|')})(?:[ \\t]*:)?[ \\t]+(?<name>${NAME})|(?:${LABELS.join('|')})[ \\t]*:[ \\t]*(?<label>${NAME}))`, 'gdu');

// Remplace les données personnelles par des repères stables. state ({ items: [] }) se partage entre
// plusieurs appels pour garder la même numérotation sur tout un ticket.
// → { text, items: [{ token, value, kind }], spans: [{ start, end, token }] } (positions dans text).
export function maskText(text, { identities = [], patterns = [], extra = [], keep = [] } = {}, state) {
  const st = state && typeof state === 'object' ? state : {};
  if (!Array.isArray(st.items)) st.items = [];
  const t = typeof text === 'string' ? text : text == null ? '' : String(text);
  const busy = new Uint8Array(t.length);
  const free = (s, e) => { for (let i = s; i < e; i++) if (busy[i]) return false; return true; };
  // Rien n'est masqué dans un repère déjà posé, ni dans ce qu'on doit garder.
  for (const m of t.matchAll(TOKEN)) busy.fill(1, m.index, m.index + m[0].length);
  for (const k of strings(keep)) for (const m of findAll(literal(k), 'giu', t)) busy.fill(1, m.index, m.index + m[0].length);

  const cands = [];
  const add = (start, end, kind, value, prio, key) => { if (end > start) cands.push({ start, end, kind, value, prio, key: key || keyOf(kind, value) }); };
  const each = (re, fn) => { for (const m of t.matchAll(re)) fn(m); };

  for (const s of strings(extra)) for (const m of findAll(literal(s), 'giu', t)) add(m.index, m.index + m[0].length, 'MASQUE', m[0], 0);

  for (const id of Array.isArray(identities) ? identities : []) {
    const name = cleanName(id?.name);
    if (name.length >= 2 && !name.includes('@')) {
      const key = keyOf('CLIENT', name);
      const words = name.split(' ');
      const family = familyOf(words);
      const variants = new Set([name]);
      if (family) {
        const others = words.filter((w) => !family.split(' ').includes(w)).join(' ');
        if (others) { variants.add(`${family} ${others}`); variants.add(`${others} ${family}`); }
      }
      for (const v of variants) for (const m of findAll(literal(v, NAME_EDGE), 'giu', t)) add(m.index, m.index + m[0].length, 'CLIENT', name, 1, key);
      // Le nom de famille seul, avec sa majuscule : « Mme Martin », « MARTIN ».
      if (family && (family.match(/\p{L}/gu) || []).length >= 3) {
        for (const m of findAll(literal(family, NAME_EDGE), 'giu', t)) if (/^\p{Lu}/u.test(m[0])) add(m.index, m.index + m[0].length, 'CLIENT', name, 1, key);
      }
    }
    const email = String(id?.email ?? '').trim();
    if (email.includes('@')) for (const m of findAll(literal(email), 'giu', t)) add(m.index, m.index + m[0].length, 'EMAIL', m[0], 1);
  }

  each(EMAIL, (m) => add(m.index, m.index + m[0].length, 'EMAIL', m[0], 2));
  each(IBAN, (m) => { if (ibanOk(m[0])) add(m.index, m.index + m[0].length, 'IBAN', m[0], 3); });
  each(CARD, (m) => { const d = m[0].replace(/\D/g, ''); if (d.length >= 13 && d.length <= 19 && luhn(d)) add(m.index, m.index + m[0].length, 'CARTE', m[0], 4); });
  each(TEL_FR, (m) => add(m.index, m.index + m[0].length, 'TEL', m[0], 5));
  each(TEL_INT, (m) => {
    const d = m[0].replace(/^00/, '').replace(/\D/g, '');
    if (d.length >= 8 && d.length <= 15) add(m.index, m.index + m[0].length, 'TEL', m[0], 5);
  });

  for (const p of Array.isArray(patterns) ? patterns : []) {
    if (!p || p.regex == null || p.regex === '') continue;
    const kind = labelOf(p.label);
    let re;
    try { re = new RegExp(p.regex instanceof RegExp ? p.regex.source : String(p.regex), 'gid'); } catch { continue; }
    let n = 0;
    for (let m = re.exec(t); m && n < 5000; m = re.exec(t), n++) {
      if (!m[0]) { re.lastIndex++; continue; }
      // Un groupe nommé « valeur » ne masque que lui : (?<valeur>\d{7}) dans « commande \d{7} ».
      const [s, e] = m.indices.groups?.valeur || [m.index, m.index + m[0].length];
      add(s, e, kind, t.slice(s, e), 6);
    }
  }

  each(STREET, (m) => {
    if (AMBIGUOUS.has(m.groups.voie.toLowerCase()) && !/\p{Lu}/u.test(m.groups.nom) && !/\d{5}/.test(m[0].slice(m[0].indexOf(m.groups.nom) + m.groups.nom.length))) return;
    add(m.index, m.index + m[0].length, 'ADRESSE', m[0], 7);
  });
  each(POSTAL_RE, (m) => add(m.index, m.index + m[0].length, 'ADRESSE', m[0], 7));

  each(CIVILITY, (m) => {
    const g = m.indices.groups.name || m.indices.groups.label;
    if (g) add(g[0], g[1], 'CLIENT', t.slice(g[0], g[1]), 8);
  });

  // Les détecteurs prioritaires d'abord ; à priorité égale, le premier puis le plus long.
  cands.sort((a, b) => a.prio - b.prio || a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const chosen = [];
  for (const c of cands) if (free(c.start, c.end)) { busy.fill(1, c.start, c.end); chosen.push(c); }
  chosen.sort((a, b) => a.start - b.start);

  const byKey = new Map();
  const count = {};
  for (const it of st.items) {
    byKey.set(keyOf(it.kind, it.value), it.token);
    count[it.kind] = Math.max(count[it.kind] || 0, Number(/_(\d+)\]$/.exec(it.token)?.[1]) || 0);
  }
  let out = '';
  let pos = 0;
  for (const c of chosen) {
    let token = byKey.get(c.key);
    if (!token) {
      count[c.kind] = (count[c.kind] || 0) + 1;
      token = `[${c.kind}_${count[c.kind]}]`;
      byKey.set(c.key, token);
      st.items.push({ token, value: c.value, kind: c.kind });
    }
    out += t.slice(pos, c.start) + token;
    pos = c.end;
  }
  out += t.slice(pos);
  return { text: out, items: st.items.slice(), spans: spansOf(out, st.items) };
}

// Positions des repères connus dans un texte, pour les surligner.
export function spansOf(text, items) {
  const known = new Set((items || []).map((i) => i.token));
  const spans = [];
  for (const m of String(text ?? '').matchAll(TOKEN)) if (known.has(m[0])) spans.push({ start: m.index, end: m.index + m[0].length, token: m[0] });
  return spans;
}

// Remet les vraies valeurs à la place des repères connus ; les autres restent tels quels.
export function unmask(text, items) {
  const map = new Map((Array.isArray(items) ? items : []).map((i) => [i.token, i.value]));
  return String(text ?? '').replace(TOKEN, (tok) => (map.has(tok) ? map.get(tok) : tok));
}

// ---------- Ticket complet ----------

const EMAIL_ONLY = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const domainOf = (email) => String(email ?? '').toLowerCase().split('@')[1] || '';
const textOf = (x) => (typeof x === 'string' ? x : adfToText(x));
const personOf = (x) => (x && typeof x === 'object' ? { name: x.name ?? x.displayName ?? null, email: x.email ?? x.emailAddress ?? null } : typeof x === 'string' ? { name: x, email: null } : null);

// Le document envoyé à l'agent : résumé, description nettoyée et commentaires, masqués avec une seule
// numérotation. Le reporter est un collègue (il transfère le mail) : gardé si keepReporter.
// → { summary, text, items, spans, sender, dropped }.
export function maskTicket(ticket, rules = {}) {
  const tk = ticket || {};
  const { patterns = [], maskFields = [], keepReporter = true, extra = [] } = rules || {};
  const raw = textOf(tk.description);
  const desc = cleanTicketText(raw);
  const dropped = { ...desc.dropped };
  const sender = desc.sender;
  const identities = [];
  const keep = [];
  const extras = [...strings(extra)];
  const addId = (p) => { if (p && (p.name || p.email)) identities.push({ name: p.name || null, email: p.email || null }); };

  const reporter = personOf(tk.reporter);
  // Si le « reporter » est en fait l'expéditeur du message transféré, c'est le client.
  const reporterIsClient = reporter?.email && sender?.email && reporter.email.toLowerCase() === sender.email.toLowerCase();
  if (reporter && (reporter.name || reporter.email)) {
    if (keepReporter && !reporterIsClient) keep.push(...[reporter.name, cleanName(reporter.name), reporter.email].filter(Boolean));
    else addId(reporter);
  }
  addId(sender);
  // Les autres expéditeurs de l'historique, sauf ceux de la maison (même domaine que le reporter). Sans
  // e-mail, on ne sait pas : « Service client » masqué partout gênerait plus qu'il ne protège.
  const home = domainOf(reporter?.email);
  for (const m of splitEmail(raw).messages.slice(1)) if (m.from?.email && (!home || domainOf(m.from.email) !== home)) addId(m.from);

  const addField = (v) => {
    if (v == null || v === '') return;
    if (Array.isArray(v)) { v.forEach(addField); return; }
    if (typeof v === 'object') {
      const p = personOf(v);
      if (p?.name || p?.email) addId(p);
      else if (v.value != null) addField(v.value);
      return;
    }
    const s = String(v).trim();
    if (!s) return;
    if (EMAIL_ONLY.test(s)) addId({ email: s });
    else if (/^\p{Lu}[\p{L}'’-]*(?:[ \t]+\p{Lu}[\p{L}'’-]*){1,3}$/u.test(s)) addId({ name: s });
    else extras.push(s);
  };
  for (const label of Array.isArray(maskFields) ? maskFields : []) addField(tk.fields?.[label]);

  // Commentaires : nettoyés comme la description (un client qui répond cite tout l'historique).
  const comments = (Array.isArray(tk.comments) ? tk.comments : []).map((c) => {
    const r = cleanTicketText(textOf(c?.body));
    dropped.quoted += r.dropped.quoted;
    dropped.signatures += r.dropped.signatures;
    dropped.disclaimers += r.dropped.disclaimers;
    addId(r.sender);
    return { author: personOf(c?.author)?.name || '', text: r.text };
  });
  // Les auteurs des commentaires sont des collègues Jira : leurs noms restent, sauf s'ils sont le client.
  const masked = new Set(identities.map((i) => norm(cleanName(i.name || ''))).filter(Boolean));
  for (const c of comments) if (c.author && !masked.has(norm(cleanName(c.author)))) keep.push(c.author, cleanName(c.author));

  const state = { items: [] };
  const opts = { identities, patterns, extra: extras, keep };
  const summary = maskText(String(tk.summary ?? ''), opts, state).text;
  const description = maskText(desc.text, opts, state).text;
  const parts = ['# Résumé', '', summary || '(sans résumé)', '', '# Description (mail nettoyé)', '', description || '(vide)', '', '# Commentaires', ''];
  if (!comments.length) parts.push('Aucun commentaire.');
  comments.forEach((c, i) => {
    const author = c.author ? (masked.has(norm(cleanName(c.author))) ? maskText(c.author, opts, state).text : c.author) : 'Auteur inconnu';
    if (i) parts.push('');
    parts.push(`## ${author}`, '', maskText(c.text, opts, state).text || '(vide)');
  });
  const text = parts.join('\n');
  return { summary, text, items: state.items, spans: spansOf(text, state.items), sender, dropped };
}
