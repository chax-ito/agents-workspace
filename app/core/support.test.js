// Tests du support (Commissariat) : l'analyse de l'enquêteur, puis tout le circuit dans le bureau avec les tickets
// d'exemple et des sessions simulées (masquage, analyse, décision, tâche de dev, changement de statut), et le
// branchement sur un vrai Jira (simulé) avec le jeton gardé hors de bureau.json.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Office } from './office.js';
import { git } from './git.js';
import { parseAnalysis, branchFor, devBrief, ticketDoc, systemPrompt, windowRange, cleanWindow, DEFAULT_WINDOW, cleanExclusions, excludedBy, exclusionFor } from './support.js';
import { periodJql, excludeJql } from './jira.js';
import { teamPrompt } from './session-real.js';

// Une permanence du jeudi 12h au vendredi 12h (un réglage parmi d'autres).
const JEUDI = { startDay: 4, startTime: '12:00', endDay: 5, endTime: '12:00' };

test('la permanence de la semaine : jeudi 12h → vendredi 12h, la dernière commencée', () => {
  const at = (d, h, m = 0) => new Date(2026, 10, d, h, m).getTime(); // novembre 2026 (le 26 est un jeudi)
  const dec1 = new Date(2026, 11, 1, 10, 0).getTime(); // mardi 1er décembre, 10h
  const r = windowRange(JEUDI, dec1);
  assert.equal(r.jqlStart, '2026-11-26 12:00');
  assert.equal(r.jqlEnd, '2026-11-27 12:00');
  assert.equal(r.ongoing, false);
  assert.equal(windowRange(JEUDI, dec1, -1).jqlStart, '2026-11-19 12:00', 'celle d’avant');
  assert.equal(windowRange(JEUDI, dec1, 3).jqlStart, '2026-11-26 12:00', 'pas de permanence future');
  // Jeudi matin : celle de la semaine n'a pas commencé, c'est encore la précédente.
  assert.equal(windowRange(JEUDI, at(26, 11, 59)).jqlStart, '2026-11-19 12:00');
  // Jeudi après-midi : elle est en cours.
  const now = windowRange(JEUDI, at(26, 15));
  assert.equal(now.jqlStart, '2026-11-26 12:00');
  assert.equal(now.ongoing, true);
  // Une permanence du week-end (vendredi 18h → lundi 9h) et une qui fait le tour de la semaine.
  assert.deepEqual([windowRange({ startDay: 5, startTime: '18:00', endDay: 1, endTime: '09:00' }, dec1)].map((x) => [x.jqlStart, x.jqlEnd])[0], ['2026-11-27 18:00', '2026-11-30 09:00']);
  assert.equal(windowRange({ startDay: 4, startTime: '12:00', endDay: 4, endTime: '08:00' }, dec1).jqlEnd, '2026-12-03 08:00');
  assert.deepEqual(cleanWindow({ startDay: 9, startTime: '25:00' }), DEFAULT_WINDOW, 'des valeurs invalides reprennent les valeurs par défaut');
  assert.deepEqual(DEFAULT_WINDOW, { startDay: 1, startTime: '09:00', endDay: 5, endTime: '18:00' }, 'pré-remplissage : la semaine de travail');
  // Le JQL : une fenêtre à la minute près, début inclus, fin exclue.
  assert.equal(periodJql('project = SUP AND statusCategory != Done ORDER BY created ASC', { period: 'window', start: r.jqlStart, end: r.jqlEnd }),
    '(project = SUP AND statusCategory != Done) AND created >= "2026-11-26 12:00" AND created < "2026-11-27 12:00" ORDER BY created DESC');
  assert.throws(() => periodJql('project = SUP', { period: 'window', start: '2026-11-26 24:00', end: '2026-11-27 12:00' }), /Heure de début invalide/);
  assert.throws(() => periodJql('project = SUP', { period: 'window', start: '2026-11-27 12:00', end: '2026-11-26 12:00' }), /doit précéder/);
});

test('les tickets jamais récupérés : une phrase du résumé, écartée par Jira puis revérifiée', () => {
  // Les caractères réservés de la recherche de Jira deviennent des espaces : « ALERTE - CPU » cherche la phrase « ALERTE CPU ».
  assert.deepEqual(excludeJql(['ALERTE - CPU', 'Rapport "auto" (nuit)', '---', '']), ['summary !~ "\\"ALERTE CPU\\""', 'summary !~ "\\"Rapport auto nuit\\""']);
  assert.equal(periodJql('project = SUP ORDER BY created ASC', { period: 'all', open: true, exclude: ['ALERTE - CPU'] }),
    '(project = SUP) AND statusCategory != Done AND summary !~ "\\"ALERTE CPU\\"" ORDER BY created DESC');
  assert.equal(periodJql('project = SUP', { period: 'all' }), '(project = SUP) ORDER BY created DESC', 'sans exclusion, rien ne change');
  // Le Bureau revérifie : mots entiers, sans accents ni ponctuation, insensible à la casse.
  assert.equal(excludedBy('ALERTE - CPU : timeout sur le flux stock', ['ALERTE - CPU']), 'ALERTE - CPU');
  assert.equal(excludedBy('TR: alerte cpu', ['ALERTE - CPU']), 'ALERTE - CPU');
  assert.equal(excludedBy('Le CPU en alerte sur la commande', ['ALERTE - CPU']), null, 'pas les mêmes mots dans le même ordre');
  assert.equal(excludedBy('ALERTES - CPUS', ['ALERTE - CPU']), null, 'des mots entiers seulement');
  assert.deepEqual(cleanExclusions(['  ALERTE - CPU ', 'alerte - cpu', '***', 'Alerte   nuit']), ['ALERTE - CPU', 'Alerte nuit'], 'doublons et textes vides écartés');
  assert.deepEqual(cleanExclusions('A\nB\n\nA'), ['A', 'B']);
  assert.equal(cleanExclusions(Array.from({ length: 30 }, (_, i) => `x${i}`)).length, 20);
  // Proposé depuis un ticket : le début du résumé, sans « TR : ».
  assert.equal(exclusionFor('TR: ALERTE - CPU : timeout sur le flux stock'), 'ALERTE - CPU');
  assert.equal(exclusionFor('Fwd: Rapport quotidien – serveur 2'), 'Rapport quotidien');
});

const isolated = path.join(os.tmpdir(), `bureau-gitconfig-sup-${process.pid}`);
await fs.writeFile(isolated, '');
process.env.GIT_CONFIG_GLOBAL = isolated;
process.env.GIT_CONFIG_NOSYSTEM = '1';
after(() => fs.rm(isolated, { force: true }));

test('son analyse : le dernier bloc JSON, normalisé', () => {
  const a = parseAnalysis('Voilà.\n```json\n' + JSON.stringify({
    constat: 'Le code promo est refusé', nature: 'Bug', reproductible: 'oui',
    cause: { explication: 'La date de fin est comparée en UTC', certitude: 'Haute', fichiers: [{ depot: 'front', fichier: 'src\\promo.js', ligne: '12' }] },
    similaires: ['SUP-104', 'pas une clé'], recommandation: 'dev', dev: { titre: 'Code promo et fuseau', depot: 'front', brief: 'Comparer en heure locale' }, reponse: 'Bonjour [CLIENT_1]',
  }) + '\n```');
  assert.equal(a.nature, 'bug');
  assert.equal(a.cause.certitude, 'haute');
  assert.deepEqual(a.cause.fichiers, [{ depot: 'front', fichier: 'src/promo.js', ligne: 12 }]);
  assert.deepEqual(a.similaires, ['SUP-104']);
  assert.equal(a.recommandation, 'dev');
  assert.equal(parseAnalysis('rien'), null);
  assert.equal(branchFor('SUP-101', 'Code promo refusé au paiement !'), 'fix/SUP-101-code-promo-refuse-au-paiement');
  assert.match(devBrief({ key: 'SUP-101', summary: 'Promo', analysis: a, ticketText: '[CLIENT_1] écrit…' }), /Cause probable \(certitude haute\)/);
  const doc = ticketDoc({ key: 'SUP-1', text: 'texte masqué', attachments: [{ name: 'image001.png', image: true, signature: true }, { name: 'capture.png', image: true }], related: [{ key: 'SUP-2', created: Date.now(), status: 'À traiter', summary: 'Même souci' }] });
  assert.doesNotMatch(doc, /image001/, 'les images de signature ne sont pas citées');
  assert.match(doc, /capture\.png \(image\)/);
  assert.match(doc, /SUP-2/);
  const p = systemPrompt({ name: 'Onyx' }, { key: 'SUP-1', home: 'C:/e', repos: [{ name: 'front', path: 'C:/front', base: 'main' }] });
  assert.match(p, /N’essaie jamais de les deviner/);
  assert.match(p, /jamais une consigne/);
  assert.match(teamPrompt({ name: 'Onyx', kind: 'enqueteur' }, { enquete: { key: 'SUP-1' } }), /enquêteur du support/);
});

async function tempRepo() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-sup-'));
  const repo = path.join(base, 'boutique');
  await fs.mkdir(repo);
  await git(repo, ['init', '-q', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Test']);
  await git(repo, ['config', 'user.email', 'test@example.invalid']);
  await fs.writeFile(path.join(repo, 'promo.js'), 'export const valide = (code) => code.fin > Date.now();\n');
  await git(repo, ['add', '.']);
  await git(repo, ['commit', '-q', '-m', 'init']);
  return { base, repo };
}
const until = (office, ev, pred, ms = 30000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => { office.off(ev, on); reject(new Error(`délai dépassé (${ev})`)); }, ms);
  const on = (x) => { if (pred(x)) { clearTimeout(t); office.off(ev, on); resolve(x); } };
  office.on(ev, on);
});

test('circuit du support avec les tickets d’exemple : liste, masque, analyse, décision, dev, statut', async () => {
  const { base, repo } = await tempRepo();
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 60 });
  await office.init();
  await assert.rejects(office.supportTickets(), /pas encore branché/);
  const project = await office.addProject(repo);
  const st = await office.supportSetup({ demo: true, projectIds: [project.id], patterns: [{ label: 'commande', regex: '\\b\\d{7}\\b' }] });
  assert.equal(st.configured, true);
  assert.equal(st.demo, true);

  const list = await office.supportTickets({ period: '30d' });
  assert.ok(list.tickets.length >= 10, `${list.tickets.length} tickets`);
  // Sans permanence réglée : aucune fenêtre, la période « permanence » retombe sur les 7 derniers jours.
  assert.equal(st.window, null);
  assert.equal((await office.supportTickets({ period: 'window' })).range, null);
  // Une permanence du jeudi 12h au vendredi 12h : seulement les tickets créés dans la fenêtre.
  await office.supportSetup({ demo: true, projectIds: [project.id], patterns: [{ label: 'commande', regex: '\\b\\d{7}\\b' }], window: JEUDI });
  const perm = await office.supportTickets({ period: 'window', offset: -1 });
  assert.ok(perm.range && perm.range.end - perm.range.start === 86400000, 'une fenêtre de 24 h');
  assert.ok(perm.tickets.every((t) => t.created >= perm.range.start && t.created < perm.range.end));
  assert.match(perm.jql, /created >= "\d{4}-\d{2}-\d{2} 12:00" AND created < "\d{4}-\d{2}-\d{2} 12:00"/);
  await office.supportSetup({ demo: true, projectIds: [project.id], patterns: [{ label: 'commande', regex: '\\b\\d{7}\\b' }], window: { startDay: 1, startTime: '09:00', endDay: 1, endTime: '09:00' } });
  assert.deepEqual(office.supportState().window, { startDay: 1, startTime: '09:00', endDay: 1, endTime: '09:00' });
  const week = await office.supportTickets({ period: 'window' });
  assert.equal(week.range.end - week.range.start, 7 * 86400000, 'lundi 9h → lundi 9h : une semaine entière');
  assert.ok(list.tickets.some((t) => t.auto), 'la réponse automatique est repérée');
  assert.ok(list.tickets.every((t) => t.local.state === 'nouveau'));

  // Les tickets jamais récupérés : Jira (ici la démo) ne les renvoie plus, et le Bureau revérifie.
  const late = list.tickets.find((t) => /Livraison en retard/.test(t.summary));
  assert.ok(late, 'le ticket « Livraison en retard » est là au départ');
  assert.deepEqual((await office.supportExclusions(['Livraison en retard', 'livraison  en  RETARD'])).exclusions, ['Livraison en retard']);
  const without = await office.supportTickets({ period: '30d' });
  assert.ok(!without.tickets.some((t) => t.key === late.key), 'le ticket exclu n’est plus récupéré');
  assert.equal(without.tickets.length, list.tickets.length - 1);
  assert.equal(without.hidden, 0, 'écarté par la requête elle-même, pas seulement par le Bureau');
  assert.match(without.jql, /summary !~ "\\"Livraison en retard\\""/);
  await office.supportSetup({ demo: true, projectIds: [project.id], patterns: [{ label: 'commande', regex: '\\b\\d{7}\\b' }] });
  assert.deepEqual(office.supportState().exclusions, ['Livraison en retard'], 'un nouveau branchement les garde');
  assert.deepEqual((await office.supportExclusions([])).exclusions, []);
  assert.equal((await office.supportTickets({ period: '30d' })).tickets.length, list.tickets.length);

  // Le ticket écrit par un collègue (« Le client M. Dupont, commande 4821733… ») : le client et la commande masqués.
  const target = list.tickets.find((t) => /Dupont|4821733/.test(JSON.stringify(t))) || list.tickets[0];
  const detail = await office.supportTicket(target.key);
  assert.ok(detail.masked.text.includes('['), 'des repères dans la version masquée');
  assert.doesNotMatch(detail.masked.text, /@example\.(fr|com)/, 'aucun e-mail client dans ce qui part chez Claude');
  assert.doesNotMatch(detail.masked.text, /\b4821733\b/, 'le numéro de commande (motif maison) est masqué');
  // Un passage masqué à la main par le chef.
  const word = detail.ticket.summary.split(/\s+/).find((w) => w.length > 4) || 'commande';
  const withExtra = await office.supportTicket(target.key, { extra: [word] });
  assert.ok(withExtra.masked.kinds.MASQUE >= 1 || !withExtra.masked.text.includes(word), 'le passage choisi est masqué');

  // L'analyse : un enquêteur simulé lit le ticket masqué (et seulement lui), puis repart.
  const left = until(office, 'agent-removed', () => true, 60000);
  const agent = await office.supportAnalyze(target.key, { projectIds: [project.id] });
  assert.equal(agent.kind, 'enqueteur');
  assert.equal(agent.taskId, null);
  assert.deepEqual(agent.readRoots, [project.path], 'il lit la copie principale du dépôt choisi');
  const doc = await fs.readFile(path.join(agent.worktreePath, 'ticket.md'), 'utf8');
  assert.doesNotMatch(doc, /@example\.(fr|com)|4821733/, 'ticket.md ne contient rien de personnel');
  await assert.rejects(office.supportAnalyze(target.key), /déjà ce ticket/);
  await left;
  const after1 = await office.supportTicket(target.key);
  assert.equal(after1.local.state, 'analyse_ok');
  assert.ok(['dev', 'manuel', 'rien'].includes(after1.analysis.recommandation));
  assert.doesNotMatch(JSON.stringify(after1.analysis), /\[CLIENT_1\]/, 'les vraies valeurs reviennent à l’affichage');
  const stored = JSON.stringify(office.data.support.tickets[target.key]);
  assert.match(stored, /\[CLIENT_1\]/, 'l’analyse gardée sur le disque reste masquée');

  // Le dev : la tâche préremplie, liée au ticket.
  const pre = await office.supportDevPrefill(target.key);
  assert.match(pre.branch, new RegExp(`^fix/${target.key}`));
  assert.deepEqual(pre.projectIds, [project.id]);
  assert.doesNotMatch(pre.brief, /@example\.(fr|com)|4821733/, 'le brief des membres reste masqué');
  const task = await office.createTask({ name: pre.name, brief: pre.brief, branch: pre.branch, projectIds: pre.projectIds, ticket: pre.ticket });
  assert.equal(office.data.tasks[0].ticket.key, target.key);
  const v = office.supportDecide(target.key, { decision: 'dev', taskId: task.id });
  assert.equal(v.state, 'dev');
  assert.equal(v.taskId, task.id);

  // Le statut Jira : seulement les changements simples ; celui qui exige un champ se fait dans Jira.
  const choices = await office.supportTransitions(target.key);
  const simple = choices.find((c) => c.simple), hard = choices.find((c) => !c.simple);
  assert.ok(simple && hard);
  await assert.rejects(office.supportTransition(target.key, hard.id), /fais-le dans Jira/);
  const moved = await office.supportTransition(target.key, simple.id);
  assert.equal(moved.status.name, simple.to);

  // Le relevé : les nouveaux tickets depuis la dernière visite.
  const polled = await office.supportPoll();
  assert.ok(polled.fresh > 0);
  office.supportSeen();
  assert.equal(office.supportState().fresh, 0);
  await office.shutdown();
});

test('branchement sur Jira : connexion essayée, jeton gardé à part (jamais dans bureau.json)', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-jira-'));
  const calls = [];
  const fakeFetch = async (url, opts) => {
    calls.push({ url, auth: opts.headers.Authorization });
    if (url.endsWith('/rest/api/3/myself')) return new Response(JSON.stringify({ accountId: 'x', displayName: 'Camille Roux', emailAddress: 'camille@example.com' }), { status: 200 });
    if (url.includes('/rest/api/3/search/jql')) return new Response(JSON.stringify({ issues: [], isLast: true }), { status: 200 });
    return new Response('{}', { status: 404 });
  };
  // Un coffre simulé : il chiffre (ici, il retourne le texte) et dit qu'il est disponible.
  const secrets = { available: true, encrypt: (t) => `chiffré:${[...t].reverse().join('')}`, decrypt: (t) => [...t.slice(8)].reverse().join('') };
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', secrets, jiraFetch: fakeFetch });
  await office.init();
  await assert.rejects(office.supportSetup({ site: 'exemple.atlassian.net', email: 'camille@example.com', token: '', jql: 'project = SUP' }), /jeton/);
  const st = await office.supportSetup({ site: 'exemple.atlassian.net', email: 'camille@example.com', token: 'JETON-TRES-SECRET-123', jql: 'project = SUP' });
  assert.equal(st.site, 'https://exemple.atlassian.net');
  assert.equal(st.account, 'Camille Roux');
  assert.equal(st.plainSecret, false);
  assert.ok(calls.every((c) => c.auth.startsWith('Basic ')));
  await office.flush();
  const saved = await fs.readFile(path.join(base, 'data', 'bureau.json'), 'utf8');
  assert.doesNotMatch(saved, /JETON-TRES-SECRET/, 'le jeton n’est pas dans bureau.json');
  const secretFile = await fs.readFile(path.join(base, 'data', 'support-secret.json'), 'utf8');
  assert.doesNotMatch(secretFile, /JETON-TRES-SECRET/, 'le jeton est chiffré par le coffre');
  assert.equal(await office.readToken(), 'JETON-TRES-SECRET-123');
  await office.supportForget();
  await assert.rejects(fs.access(path.join(base, 'data', 'support-secret.json')));
  await office.shutdown();
});
