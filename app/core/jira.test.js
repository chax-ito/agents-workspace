// Client Jira Cloud : adresse du site, requêtes (méthode, chemin, corps), erreurs en français sans jamais
// le jeton, tickets normalisés, transitions, JQL par période, client de démonstration. Aucun réseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSite, createJiraClient, normalizeIssue, transitionChoices, periodJql, demoClient, DEFAULT_FIELDS } from './jira.js';
import { maskTicket } from './masque.js';
import { imageType } from './attachments.js';

const SITE = 'https://exemple.atlassian.net';
const TOKEN = 'ATATT3xFfGF0-jeton-secret-1234567890';
const AUTH = `Basic ${Buffer.from(`moi@example.com:${TOKEN}`).toString('base64')}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const json = (status, data, headers = {}) => new Response(data === undefined ? null : JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });
// fetch simulé : garde chaque appel et répond avec handler(url, init, n).
function fake(handler) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body === undefined ? undefined : JSON.parse(init.body), redirect: init.redirect });
    return handler(url, init, calls.length);
  };
  return { calls, client: createJiraClient({ site: SITE, email: 'moi@example.com', token: TOKEN, fetchImpl, timeoutMs: 50 }) };
}
// L'erreur attendue, et jamais le jeton ni l'en-tête d'authentification dedans.
async function rejects(promise, re, status) {
  let err;
  try { await promise; } catch (e) { err = e; }
  assert.ok(err, 'une erreur était attendue');
  assert.match(err.message, re);
  if (status !== undefined) assert.equal(err.status, status);
  assert.ok(!err.message.includes(TOKEN) && !err.message.includes(AUTH.slice(6)), 'le jeton ne sort jamais');
  assert.ok(!String(err.stack).includes(TOKEN));
  return err;
}

test('adresse du site : https ajouté, chemin et barre finale retirés, erreurs claires', () => {
  assert.equal(normalizeSite('exemple.atlassian.net'), SITE);
  assert.equal(normalizeSite(' https://exemple.atlassian.net/ '), SITE);
  assert.equal(normalizeSite('HTTPS://Exemple.Atlassian.net/jira/your-work?x=1#y'), SITE);
  assert.equal(normalizeSite('exemple.atlassian.net:8443/'), 'https://exemple.atlassian.net:8443');
  assert.throws(() => normalizeSite('http://exemple.atlassian.net'), /doit commencer par https:\/\//);
  assert.throws(() => normalizeSite('ftp://exemple.atlassian.net'), /https/);
  assert.throws(() => normalizeSite(''), /Indique l’adresse de ton site Jira/);
  assert.throws(() => normalizeSite('pas une adresse'), /n’est pas une adresse de site Jira valide/);
  assert.throws(() => normalizeSite('exemple'), /n’est pas une adresse de site Jira valide/);
  assert.throws(() => normalizeSite('https://moi:mdp@exemple.atlassian.net'), /n’est pas une adresse/);
  assert.throws(() => createJiraClient({ site: SITE, email: '', token: TOKEN }), /adresse e-mail/);
  assert.throws(() => createJiraClient({ site: SITE, email: 'moi@example.com', token: ' ' }), /jeton d’API/);
});

test('connexion : authentification Basic, en-têtes JSON, compte courant', async () => {
  const { calls, client } = fake(() => json(200, { accountId: 'abc', displayName: 'Moi', emailAddress: 'moi@example.com', active: true }));
  assert.equal(client.site, SITE);
  assert.deepEqual(await client.myself(), { accountId: 'abc', displayName: 'Moi', email: 'moi@example.com' });
  assert.equal(calls[0].url, `${SITE}/rest/api/3/myself`);
  assert.equal(calls[0].method, 'GET');
  assert.deepEqual(calls[0].headers, { Authorization: AUTH, Accept: 'application/json', 'Content-Type': 'application/json' });
});

test('recherche JQL : POST /search/jql, corps attendu, pages enchaînées jusqu’au maximum', async () => {
  const { calls, client } = fake((url, init, n) => json(200, n === 1
    ? { issues: [{ key: 'SUP-1' }, { key: 'SUP-2' }], nextPageToken: 'page-2', isLast: false }
    : { issues: [{ key: 'SUP-3' }], isLast: true }));
  const page = await client.search({ jql: 'project = SUP', fields: ['summary', 'status'], maxResults: 25, nextPageToken: 'abc' });
  assert.deepEqual(page, { issues: [{ key: 'SUP-1' }, { key: 'SUP-2' }], nextPageToken: 'page-2', isLast: false });
  assert.equal(calls[0].url, `${SITE}/rest/api/3/search/jql`);
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body, { jql: 'project = SUP', fields: ['summary', 'status'], maxResults: 25, nextPageToken: 'abc' });

  const all = await client.searchAll({ jql: 'project = SUP' });
  assert.deepEqual(all.map((i) => i.key), ['SUP-3'], 'la 2e réponse simulée dit isLast');
  assert.deepEqual(calls[1].body, { jql: 'project = SUP', fields: DEFAULT_FIELDS, maxResults: 100 }, 'champs par défaut, pas de jeton de page au départ');

  const paged = fake((url, init, n) => json(200, { issues: [{ key: `SUP-${2 * n - 1}` }, { key: `SUP-${2 * n}` }], nextPageToken: `p${n + 1}`, isLast: false }));
  const three = await paged.client.searchAll({ jql: 'project = SUP', fields: ['summary'], max: 3 });
  assert.deepEqual(three.map((i) => i.key), ['SUP-1', 'SUP-2', 'SUP-3']);
  assert.deepEqual(paged.calls.map((c) => [c.body.maxResults, c.body.nextPageToken]), [[3, undefined], [1, 'p2']]);

  await rejects(client.search({ jql: '  ' }), /Indique une requête JQL/, 0);
});

test('ticket, transitions et changement de statut : chemins, corps, vérifications avant toute requête', async () => {
  const { calls, client } = fake((url, init) => {
    if (init.method === 'POST') return new Response(null, { status: 204 });
    if (url.includes('/transitions')) return json(200, { transitions: [{ id: '21', name: 'Prendre en charge' }] });
    return json(200, { key: 'SUP-101', fields: { summary: 'Colis' } });
  });
  assert.equal((await client.issue('SUP-101', { fields: ['summary', 'status'] })).key, 'SUP-101');
  assert.equal(calls[0].url, `${SITE}/rest/api/3/issue/SUP-101?fields=summary,status`);
  await client.issue('SUP-101');
  assert.equal(calls[1].url, `${SITE}/rest/api/3/issue/SUP-101?fields=${DEFAULT_FIELDS.join(',')}`);
  assert.ok(DEFAULT_FIELDS.includes('description') && DEFAULT_FIELDS.includes('comment') && DEFAULT_FIELDS.includes('attachment'));

  assert.deepEqual(await client.transitions('SUP-101'), [{ id: '21', name: 'Prendre en charge' }]);
  assert.equal(calls[2].url, `${SITE}/rest/api/3/issue/SUP-101/transitions?expand=transitions.fields`);

  assert.equal(await client.transition('SUP-101', '31'), true);
  assert.equal(calls[3].url, `${SITE}/rest/api/3/issue/SUP-101/transitions`);
  assert.equal(calls[3].method, 'POST');
  assert.deepEqual(calls[3].body, { transition: { id: '31' } });

  const before = calls.length;
  for (const key of ['sup-101', 'SUP-', '../SUP-1', 'SUP-1/../../x', '', null, '1SUP-2']) await rejects(client.issue(key), /n’est pas une clé de ticket Jira/, 0);
  await rejects(client.transitions('SUP 1'), /clé de ticket/);
  await rejects(client.transition('SUP-1', 'abc'), /Identifiant de transition invalide/, 0);
  await rejects(client.transition('SUP-1', '3/../1'), /Identifiant de transition invalide/);
  await rejects(client.attachment('../10001'), /Identifiant de pièce jointe invalide/, 0);
  assert.equal(calls.length, before, 'aucune requête partie');
});

test('pièce jointe : contenu suivi par redirection, type, base64, taille ; trop lourde refusée', async () => {
  const { calls, client } = fake(() => new Response(PNG, { status: 200, headers: { 'content-type': 'image/png; charset=binary' } }));
  const a = await client.attachment('10071');
  assert.deepEqual(a, { type: 'image/png', base64: PNG.toString('base64'), size: PNG.length });
  assert.equal(calls[0].url, `${SITE}/rest/api/3/attachment/content/10071`);
  assert.equal(calls[0].redirect, 'follow');
  assert.equal(calls[0].headers.Accept, '*/*');
  const big = await rejects(client.attachment(10071, { maxBytes: 10 }), /Pièce jointe trop lourde \(plus de \d+ o\) : 10 o au plus\./, 413);
  assert.equal(big.status, 413);
  const announced = fake(() => new Response('x', { status: 200, headers: { 'content-length': String(9 * 1024 * 1024) } }));
  await rejects(announced.client.attachment('1'), /trop lourde \(9,0 Mo\) : 5,0 Mo au plus/, 413);
  const missing = fake(() => json(404, { errorMessages: ['Not found'] }));
  await rejects(missing.client.attachment('1'), /^Pièce jointe introuvable, ou invisible pour ce compte\.$/, 404);
});

test('erreurs HTTP en français, avec leur status, sans jamais le jeton', async () => {
  const cases = [
    [401, { errorMessages: [] }, /^Jira refuse la connexion : vérifie l’adresse e-mail et le jeton d’API\.$/],
    [403, {}, /^Ce compte Jira n’a pas le droit de faire ça\.$/],
    [404, { errorMessages: ['Issue does not exist or you do not have permission to see it.'] }, /^Ticket introuvable, ou invisible pour ce compte\.$/],
    [429, {}, /^Jira limite les requêtes : réessaie dans un instant\.$/],
    [500, {}, /^Jira ne répond pas correctement \(erreur 500\) : réessaie plus tard\.$/],
    [503, undefined, /^Jira ne répond pas correctement \(erreur 503\) : réessaie plus tard\.$/],
    [409, { errorMessages: ['Conflit'] }, /^Jira refuse la demande \(erreur 409\) : Conflit$/],
  ];
  for (const [status, body, re] of cases) {
    const { client } = fake(() => json(status, body, status === 429 ? { 'retry-after': '30' } : {}));
    const e = await rejects(client.issue('SUP-1'), re, status);
    if (status === 429) assert.equal(e.retryAfter, 30);
  }
  // JQL invalide : on reprend les messages de Jira.
  const bad = fake(() => json(400, { errorMessages: ["Error in the JQL Query: Expecting operator but got 'SUP'."], errors: { jql: 'Champ inconnu.' } }));
  await rejects(bad.client.search({ jql: 'project SUP' }), /^Requête JQL invalide : Error in the JQL Query: Expecting operator but got 'SUP'\. Champ inconnu\.$/, 400);
  const bare400 = fake(() => json(400, {}));
  await rejects(bare400.client.transition('SUP-1', '31'), /^Jira refuse ce changement de statut\.$/, 400);
  // Filet de sécurité : même recopié par Jira, le jeton n'apparaît pas.
  const echo = fake(() => json(400, { errorMessages: [`Jeton ${TOKEN} refusé (${AUTH})`] }));
  await rejects(echo.client.search({ jql: 'x' }), /Jeton ••• refusé \(Basic •••\)/, 400);
  // Réseau coupé, délai dépassé, réponse illisible.
  const down = fake(() => { throw new TypeError(`fetch failed ${SITE} ${TOKEN}`); });
  await rejects(down.client.myself(), /^Jira est injoignable : vérifie l’adresse du site et ta connexion\.$/, 0);
  const slow = fake((url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))));
  await rejects(slow.client.myself(), /^Jira est injoignable/, 0);
  const html = fake(() => new Response('<html>Connexion</html>', { status: 200 }));
  await rejects(html.client.myself(), /réponse illisible/, 200);
  const siteless = fake(() => json(404, {}));
  await rejects(siteless.client.myself(), /Jira introuvable à cette adresse/, 404);
});

test('ticket normalisé : dates, statut, priorité urgente, description en texte, pièces jointes de signature', () => {
  const raw = {
    key: 'SUP-7',
    self: `${SITE}/rest/api/3/issue/10007`,
    fields: {
      summary: 'TR: Colis abîmé',
      status: { name: 'En cours', statusCategory: { id: 4, key: 'indeterminate' } },
      priority: { id: '3', name: 'Critique' },
      issuetype: { name: 'Réclamation' },
      created: '2026-12-01T10:12:00.000+0100',
      updated: '2026-12-01T11:00:00.000+0000',
      reporter: { displayName: 'Camille Roux (Service client)', emailAddress: 'camille.roux@example.com' },
      assignee: { displayName: 'Hugo Lefèvre' },
      components: [{ name: 'Livraison' }, {}],
      labels: ['colis', 3],
      description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bonjour' }, { type: 'hardBreak' }, { type: 'text', text: 'Colis abîmé.' }] }] },
      comment: { comments: [{ author: { displayName: 'Hugo Lefèvre' }, created: '2026-12-01T12:00:00.000+0000', body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Vu.' }] }] } }] },
      attachment: [
        { id: 10001, filename: 'image001.png', mimeType: 'image/png', size: 52_000, created: '2026-12-01T10:12:00.000+0000' },
        { id: 10002, filename: 'capture.png', mimeType: 'image/png', size: 300_000 },
        { id: 10003, filename: 'logo.gif', mimeType: 'image/gif', size: 2_000 },
        { id: 10004, filename: 'facture.pdf', mimeType: 'application/pdf', size: 2_000 },
      ],
    },
  };
  const t = normalizeIssue(raw, `${SITE}/`);
  assert.deepEqual(t, {
    key: 'SUP-7',
    url: `${SITE}/browse/SUP-7`,
    summary: 'TR: Colis abîmé',
    status: { name: 'En cours', category: 'indeterminate' },
    priority: { id: '3', name: 'Critique', urgent: true },
    type: 'Réclamation',
    created: Date.UTC(2026, 11, 1, 9, 12),
    updated: Date.UTC(2026, 11, 1, 11, 0),
    reporter: { name: 'Camille Roux (Service client)', email: 'camille.roux@example.com' },
    assignee: 'Hugo Lefèvre',
    components: ['Livraison'],
    labels: ['colis'],
    description: 'Bonjour\nColis abîmé.',
    comments: [{ author: 'Hugo Lefèvre', created: Date.UTC(2026, 11, 1, 12, 0), body: 'Vu.' }],
    attachments: [
      { id: '10001', name: 'image001.png', size: 52_000, type: 'image/png', created: Date.UTC(2026, 11, 1, 10, 12), image: true, signature: true },
      { id: '10002', name: 'capture.png', size: 300_000, type: 'image/png', created: null, image: true, signature: false },
      { id: '10003', name: 'logo.gif', size: 2_000, type: 'image/gif', created: null, image: true, signature: true },
      { id: '10004', name: 'facture.pdf', size: 2_000, type: 'application/pdf', created: null, image: false, signature: false },
    ],
  });
  // Sans site : l'adresse vient du champ self. Ticket presque vide : tout est toléré.
  assert.equal(normalizeIssue(raw).url, `${SITE}/browse/SUP-7`);
  assert.deepEqual(normalizeIssue({ key: 'SUP-8' }, SITE), {
    key: 'SUP-8', url: `${SITE}/browse/SUP-8`, summary: '', status: { name: '', category: 'new' }, priority: { id: null, name: '', urgent: false },
    type: '', created: null, updated: null, reporter: null, assignee: null, components: [], labels: [], description: '', comments: [], attachments: [],
  });
  const urgent = (priority) => normalizeIssue({ fields: { priority } }).priority.urgent;
  assert.ok(urgent({ id: '1', name: 'Highest' }) && urgent({ id: '2', name: 'High' }));
  for (const name of ['Haute', 'La plus haute', 'Urgente', 'Bloquant', 'MAJEUR', 'Critique']) assert.ok(urgent({ id: '10', name }), name);
  for (const name of ['Moyenne', 'Basse', 'Medium', 'Low']) assert.ok(!urgent({ id: '3', name }), name);
  assert.equal(normalizeIssue({ fields: { status: { name: 'Fini', statusCategory: { id: 3 } } } }).status.category, 'done');
});

test('transitions : simples, ou avec des champs obligatoires sans valeur par défaut', () => {
  assert.deepEqual(transitionChoices([
    { id: '11', name: 'Remettre à traiter', to: { name: 'À traiter' } },
    { id: 21, name: 'Prendre en charge', to: { name: 'En cours' }, fields: { assignee: { required: true, hasDefaultValue: true, name: 'Responsable' } } },
    { id: '31', name: 'Résoudre', to: { name: 'Résolu' }, fields: { resolution: { required: true, hasDefaultValue: false, name: 'Résolution' }, comment: { required: false, name: 'Commentaire' }, customfield_1: { required: true } } },
  ]), [
    { id: '11', name: 'Remettre à traiter', to: 'À traiter', simple: true, required: [] },
    { id: '21', name: 'Prendre en charge', to: 'En cours', simple: true, required: [] },
    { id: '31', name: 'Résoudre', to: 'Résolu', simple: false, required: ['Résolution', 'customfield_1'] },
  ]);
  assert.deepEqual(transitionChoices(null), []);
});

test('JQL par période : périodes, dates choisies, tickets ouverts, texte échappé, ORDER BY retiré', () => {
  assert.equal(periodJql('project = SUP'), '(project = SUP) AND created >= -7d ORDER BY created DESC');
  assert.equal(periodJql('project = SUP', { period: 'today' }), '(project = SUP) AND created >= startOfDay() ORDER BY created DESC');
  for (const n of [1, 30, 90]) assert.equal(periodJql('project = SUP', { period: `${n}d` }), `(project = SUP) AND created >= -${n}d ORDER BY created DESC`);
  assert.equal(periodJql('project = SUP', { period: 'custom', from: '2026-11-01', to: '2026-11-07' }), '(project = SUP) AND created >= "2026-11-01" AND created < "2026-11-08" ORDER BY created DESC');
  assert.equal(periodJql('project = SUP', { period: 'custom', from: '2026-11-30', to: '2026-12-31' }), '(project = SUP) AND created >= "2026-11-30" AND created < "2027-01-01" ORDER BY created DESC');
  assert.equal(periodJql('project = SUP', { period: 'custom', to: '2026-02-28' }), '(project = SUP) AND created < "2026-03-01" ORDER BY created DESC');
  assert.throws(() => periodJql('project = SUP', { period: 'custom', from: '2026-02-30' }), /Date de début invalide/);
  assert.throws(() => periodJql('project = SUP', { period: 'custom', from: '01/11/2026' }), /AAAA-MM-JJ/);
  assert.throws(() => periodJql('project = SUP', { period: 'custom', from: '2026-11-08', to: '2026-11-01' }), /début doit précéder/);
  assert.throws(() => periodJql('project = SUP', { period: 'custom' }), /au moins une date/);
  assert.throws(() => periodJql('project = SUP', { period: 'hier' }), /Période inconnue/);
  assert.equal(periodJql('project = SUP', { period: '30d', open: true, text: '  code   "NOEL15" \\ refusé ' }), '(project = SUP) AND created >= -30d AND statusCategory != Done AND text ~ "code \\"NOEL15\\" \\\\ refusé" ORDER BY created DESC');
  const long = periodJql('project = SUP', { text: 'é'.repeat(300) });
  assert.ok(long.includes(`text ~ "${'é'.repeat(200)}"`));
  assert.equal(periodJql('project = SUP ORDER BY priority DESC, created ASC'), '(project = SUP) AND created >= -7d ORDER BY created DESC');
  assert.equal(periodJql('(project = SUP)\norder      by   created'), '((project = SUP)) AND created >= -7d ORDER BY created DESC');
  assert.equal(periodJql('summary ~ "order by" and project = SUP order by created'), '(summary ~ "order by" and project = SUP) AND created >= -7d ORDER BY created DESC');
  assert.equal(periodJql('project = SUP', { period: 'all' }), '(project = SUP) ORDER BY created DESC');
  assert.throws(() => periodJql(''), /requête JQL de base/);
  assert.throws(() => periodJql('ORDER BY created'), /requête JQL de base/);
});

test('démonstration : tickets inventés, filtres, ticket, transitions, pièce jointe', async () => {
  const now = Date.now();
  const demo = demoClient();
  assert.equal(demo.demo, true);
  assert.equal((await demo.myself()).accountId, 'demo');
  const all = await demo.searchAll({ jql: periodJql('project = SUP', { period: '30d' }) });
  assert.equal(all.length, 12);
  assert.deepEqual(all.map((i) => i.key).sort(), Array.from({ length: 12 }, (_, i) => `SUP-${101 + i}`));
  const tickets = all.map((raw) => normalizeIssue(raw, demo.site));
  assert.ok(tickets.every((t, i) => !i || t.created <= tickets[i - 1].created), 'du plus récent au plus ancien');
  assert.ok(tickets.every((t) => t.created > now - 20 * 24 * 3600 * 1000 && t.created <= now), 'sur les 20 derniers jours');
  assert.deepEqual([...new Set(tickets.map((t) => t.status.name))].sort(), ['En cours', 'Résolu', 'À traiter']);
  assert.ok(tickets.every((t) => /\(Service client\)$/.test(t.reporter.name)), 'le reporter est toujours un collègue');
  const emails = tickets.flatMap((t) => `${t.description}\n${t.comments.map((c) => c.body).join('\n')}`.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || []);
  assert.ok(emails.length > 10 && emails.every((e) => /@example\.(fr|com)$/.test(e)), 'domaines inventés seulement');
  assert.ok(tickets.find((t) => t.key === 'SUP-107').attachments.some((a) => a.name === 'image001.png' && a.signature));
  assert.ok(tickets.find((t) => t.key === 'SUP-107').attachments.some((a) => !a.signature));

  // Filtres compris par la démo : période, tickets ouverts, texte.
  const week = await demo.search({ jql: periodJql('project = SUP', { period: '7d' }) });
  assert.ok(week.issues.length > 0 && week.issues.length < 12);
  const open = await demo.searchAll({ jql: periodJql('project = SUP', { period: '30d', open: true }) });
  assert.ok(open.length < 12 && open.every((i) => i.fields.status.statusCategory.key !== 'done'));
  const promo = await demo.searchAll({ jql: periodJql('project = SUP', { period: '30d', text: 'code promo' }) });
  assert.deepEqual(promo.map((i) => i.key).sort(), ['SUP-102', 'SUP-103'], 'les deux tickets du même bug');
  assert.deepEqual((await demo.search({ jql: 'project = AUTRE' })).issues, []);
  const page = await demo.search({ jql: 'project = SUP', maxResults: 5 });
  assert.equal(page.issues.length, 5);
  assert.equal((await demo.search({ jql: 'project = SUP', maxResults: 5, nextPageToken: page.nextPageToken })).issues[0].key, all[5].key);

  // Ticket écrit par le collègue, réponse automatique, ticket inconnu.
  const direct = normalizeIssue(await demo.issue('SUP-105'), demo.site);
  assert.match(direct.description, /^Le client M\. Dupont, commande 4821733,/);
  assert.match(normalizeIssue(await demo.issue('SUP-106')).summary, /Absent du bureau/);
  await rejects(demo.issue('SUP-999'), /^Ticket introuvable/, 404);
  await rejects(demo.issue('sup-1'), /clé de ticket/, 0);

  // Transitions : trois, dont une qui exige la résolution ; le statut change en mémoire.
  const choices = transitionChoices(await demo.transitions('SUP-101'));
  assert.equal(choices.length, 3);
  assert.deepEqual(choices.filter((c) => !c.simple).map((c) => c.required), [['Résolution']]);
  assert.equal(await demo.transition('SUP-101', '21'), true);
  assert.equal((await demo.issue('SUP-101')).fields.status.name, 'En cours');
  await demo.transition('SUP-101', choices.find((c) => c.to === 'Résolu').id);
  assert.equal(normalizeIssue(await demo.issue('SUP-101')).status.category, 'done');
  await rejects(demo.transition('SUP-101', '99'), /transition inconnue/, 400);
  assert.equal((await demoClient().issue('SUP-101')).fields.status.name, 'À traiter', 'chaque démo a sa propre mémoire');

  // Pièce jointe : une vraie image PNG.
  const img = await demo.attachment('10072');
  assert.equal(img.type, 'image/png');
  assert.equal(imageType(Buffer.from(img.base64, 'base64')), 'image/png');
  assert.equal(img.size, Buffer.from(img.base64, 'base64').length);
  await rejects(demo.attachment('42'), /Pièce jointe introuvable/, 404);
});

test('démonstration masquée : aucune coordonnée de client ne part chez l’agent, les collègues restent', async () => {
  const demo = demoClient();
  const raws = await demo.searchAll({ jql: 'project = SUP' });
  for (const raw of raws) {
    const t = normalizeIssue(raw, demo.site);
    const r = maskTicket({ ...t, fields: {} }, { patterns: [{ label: 'Commande', regex: '\\b\\d{7}\\b' }] });
    const leaks = r.text.match(/[\w.+-]+@example\.fr|06[ .]?39|01 99 00|FR76|4111|\+44|\b\d{5} \p{Lu}|\b\d{7}\b/gu);
    assert.equal(leaks, null, `${t.key} : ${leaks}`);
    if (r.sender) {
      for (const part of [r.sender.name, r.sender.email].filter(Boolean)) assert.ok(!r.text.includes(part), `${t.key} : ${part}`);
      assert.match(r.text, /De : \[CLIENT_1\] <\[EMAIL_1\]>/);
    }
    assert.ok(!/Cordialement|Envoyé de mon iPhone|confidenti|environnement/i.test(r.text), `${t.key} : signature ou mention restée`);
  }
  const t = normalizeIssue(raws.find((x) => x.key === 'SUP-101'), demo.site);
  const r = maskTicket(t);
  assert.ok(r.text.includes('## Hugo Lefèvre (Service client)'));
  assert.deepEqual(r.dropped, { quoted: 0, signatures: 2, disclaimers: 1 });
});
