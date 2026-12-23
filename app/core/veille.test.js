// Tests du suivi du chef : ce qu'il a lu (tenu par le cœur), les nouvelles regroupées pour le référent, la veille des
// sessions au repos et les tâches en attente. Mode simulé, sessions factices : rien n'est lancé, rien n'est consommé.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { Office, SLEEP_AFTER, endsWithQuestion } from './office.js';

async function office(dataDir) {
  dataDir ??= await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-veille-'));
  const o = new Office({ dataDir, forceMode: 'simulated' });
  await o.init();
  return { o, dataDir };
}
const base = { projectId: 'p', taskId: 't', worktreeId: 'w', branch: 'feat/x', worktreePath: os.tmpdir(), role: 'poly', autonomy: 'ask', state: 'working', action: '…', request: null, requests: [], cost: 0, sessionId: null, mode: 'simulated', mission: 'm' };
// Une session factice : closeTree note sa fermeture ; active / pending : un tour ou une demande en cours.
const fake = (closed, id, { active = false, pending = [] } = {}) => ({ closeTree: async () => { closed.push(id); }, close() {}, isTurnActive: () => active, pendingIds: () => pending });
async function done(o, dataDir) {
  for (const t of o.leadTimers.values()) clearTimeout(t);
  await o.shutdown();
  if (dataDir) await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
}

test('endsWithQuestion : son dernier paragraphe finit par une question', () => {
  assert.equal(endsWithQuestion('Fait.\n\nJe garde le format CSV ?'), true);
  assert.equal(endsWithQuestion('Je garde le format CSV ? **'), true);
  assert.equal(endsWithQuestion('Une question ?\n\nC’est fait.'), false);
  assert.equal(endsWithQuestion(null), false);
});

test('ce que le chef a lu : tenu par le cœur, la fin de tour d’une recrue lue d’office, rien ne revient au redémarrage', async () => {
  const { o, dataDir } = await office();
  o.data.agents.push({ ...base, id: 'lead', name: 'Léa', slot: 6, referent: true });
  o.data.agents.push({ ...base, id: 'r1', name: 'Hugo', slot: 0, leadId: 'lead' });
  o.data.agents.push({ ...base, id: 'solo', name: 'Inès', slot: 1 });
  o.instruct = async () => {};
  const [lead, r1, solo] = o.data.agents;
  o.onSessionEvent('solo', { type: 'done', summary: 'Doc faite', report: 'Doc faite.' });
  assert.deepEqual([solo.news, solo.seenNews || 0, solo.question], [1, 0, false], 'à lire');
  // La recrue d'un référent : sa simple fin de tour est lue d'office (le référent en fera la synthèse), pas sa question.
  o.onSessionEvent('r1', { type: 'done', summary: 'Tests écrits', report: 'Tests écrits.' });
  assert.equal(r1.seenNews, r1.news);
  o.onSessionEvent('r1', { type: 'done', summary: 'Format ?', report: 'Tout passe.\n\nJe garde le format CSV ?' });
  assert.equal(r1.question, true);
  assert.ok(r1.news > r1.seenNews);
  // Une fin de tour suivie d'autres consignes n'est pas une nouvelle ; une demande en est une.
  const before = solo.news;
  o.onSessionEvent('solo', { type: 'done', summary: 'x', report: 'x', more: true });
  assert.equal(solo.news, before);
  o.onSessionEvent('lead', { type: 'waiting', request: { id: 'q', tool: 'Commande', detail: 'npm test' } });
  assert.equal(lead.news, 1);
  // Le chef lit : le cœur le garde et renvoie les membres concernés.
  const emitted = [];
  o.on('agent', (a) => emitted.push(a.id));
  assert.equal(o.markRead(['solo', 'r1', 'inconnu']), 2);
  assert.deepEqual(emitted.sort(), ['r1', 'solo']);
  assert.equal(o.markRead('solo'), 0, 'déjà lu : rien ne change');
  // Un membre d'avant cette version (sans compteur) : ce qu'il avait à dire est considéré comme lu.
  o.data.agents.push({ ...base, id: 'old', name: 'Tom', slot: 2, state: 'done' });
  await o.flush();
  await done(o);
  const { o: o2 } = await office(dataDir);
  const get = (id) => o2.data.agents.find((a) => a.id === id);
  assert.deepEqual([get('solo').news, get('solo').seenNews], [1, 1], 'lu avant le redémarrage, lu après');
  assert.deepEqual([get('old').news, get('old').seenNews], [0, 0]);
  assert.equal(o2.publicAgent(get('old')).sleeping, true, 'aucune session après le redémarrage');
  await done(o2, dataDir);
});

test('référent : une fin de tour attend que toutes ses recrues aient fini ; un blocage part tout de suite ; la consigne du chef emporte le reste', async () => {
  const { o, dataDir } = await office();
  o.data.agents.push({ ...base, id: 'lead', name: 'Léa', slot: 6, referent: true, state: 'done' });
  o.data.agents.push({ ...base, id: 'r1', name: 'Hugo', slot: 0, leadId: 'lead' });
  o.data.agents.push({ ...base, id: 'r2', name: 'Inès', slot: 1, leadId: 'lead' });
  const [, r1, r2] = o.data.agents;
  const sent = [];
  o.instruct = async (id, text, opts) => { sent.push({ id, text, opts }); };
  o.onSessionEvent('r1', { type: 'done', summary: 'Tests écrits', report: 'ok' });
  await o.flushLead('lead');
  assert.equal(sent.length, 0, 'Inès travaille encore : un seul tour du référent par vague');
  assert.equal(o.leadNews.get('lead').length, 1);
  o.onSessionEvent('r2', { type: 'done', summary: 'Doc faite', report: 'ok' });
  await o.flushLead('lead');
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /Hugo a terminé : Tests écrits.*\n- Inès a terminé : Doc faite/s);
  assert.equal(sent[0].opts.logText, `Hugo a terminé : Tests écrits. Son compte rendu complet : compte_rendu("Hugo").\nInès a terminé : Doc faite. Son compte rendu complet : compte_rendu("Inès").`);
  // Un blocage est urgent : il part même si une recrue travaille encore.
  r1.state = 'working'; r2.state = 'working';
  o.onSessionEvent('r1', { type: 'error', message: 'Build cassé' });
  await o.flushLead('lead');
  assert.equal(sent.length, 2);
  assert.match(sent[1].text, /Hugo est bloqué : Build cassé/);
  // Une fin de tour attend Inès… sauf si le chef écrit au référent : les nouvelles suivent sa consigne.
  o.onSessionEvent('r1', { type: 'done', summary: 'Réparé', report: 'ok' });
  await o.flushLead('lead');
  assert.equal(sent.length, 2);
  await o.flushLead('lead', { force: true });
  assert.equal(sent.length, 3);
  assert.match(sent[2].text, /Hugo a terminé : Réparé/);
  // Une recrue mise en pause ne bloque plus les nouvelles : son arrêt relance l'envoi.
  o.onSessionEvent('r1', { type: 'done', summary: 'Encore', report: 'ok' });
  assert.ok(o.leadTimers.has('lead'));
  o.onSessionEvent('r2', { type: 'idle', action: 'En pause' });
  await o.flushLead('lead');
  assert.equal(sent.length, 4);
  await done(o, dataDir);
});

test('la veille : une session au repos depuis une heure se ferme avec ce qu’elle a lancé ; jamais pendant un tour, une demande ou une pause café', async () => {
  const { o, dataDir } = await office();
  const now = Date.now();
  const old = now - SLEEP_AFTER - 1000;
  const mk = (id, extra = {}) => ({ ...base, id, name: id, slot: 0, state: 'done', stoppedAt: old, turnAt: old - 5000, ...extra });
  o.data.agents.push(mk('vieux'), mk('recent', { stoppedAt: now - 60000 }), mk('tour', { state: 'working', stoppedAt: null }), mk('demande'), mk('cafe', { compacting: true }),
    mk('cache', { context: { pct: 40, tokens: 1, max: 2, at: now - 120000 } }), mk('bloque', { state: 'error' }));
  const closed = [];
  for (const id of ['vieux', 'recent', 'cafe', 'cache', 'bloque']) o.sessions.set(id, fake(closed, id));
  o.sessions.set('tour', fake(closed, 'tour', { active: true }));
  o.sessions.set('demande', fake(closed, 'demande', { pending: ['r1'] }));
  const emitted = [];
  o.on('agent', (a) => emitted.push(a));
  assert.deepEqual((await o.sleepIdle(now)).sort(), ['bloque', 'vieux']);
  assert.deepEqual(closed.sort(), ['bloque', 'vieux']);
  assert.ok(!o.sessions.has('vieux') && o.sessions.has('recent') && o.sessions.has('cache'), 'un tour récent (cache encore chaud) garde sa session');
  assert.equal(emitted.find((a) => a.id === 'vieux').sleeping, true);
  assert.equal(o.publicAgent(o.data.agents.find((a) => a.id === 'recent')).sleeping, false);
  await o.journal.idle();
  const log = await o.conversation('vieux');
  assert.match(log.at(-1).text, /Mis en veille après une heure sans activité : sa session est fermée/);
  // Personne à endormir : rien ne change.
  assert.deepEqual(await o.sleepIdle(now), []);
  await done(o, dataDir);
});

test('tâche en attente : refusée si quelqu’un travaille, ses membres s’endorment, un rappel, une consigne du chef la reprend', async () => {
  const { o, dataDir } = await office();
  o.data.tasks.push({ id: 't', name: 'Panier', branch: 'feat/x', cell: 0, color: '#8E6BBF', worktrees: [{ id: 'w', projectId: 'p', branch: 'feat/x', path: os.tmpdir() }], createdAt: new Date().toISOString() });
  o.data.agents.push({ ...base, id: 'h', name: 'Hugo', slot: 0, state: 'working' });
  await assert.rejects(o.setTaskWait('t', { reason: 'review' }), /Hugo est encore au travail/);
  const h = o.data.agents[0];
  h.state = 'done';
  await assert.rejects(o.setTaskWait('t', { reason: '   ' }), /Dis en quelques mots/);
  await assert.rejects(o.setTaskWait('t', { reason: 'review', remindAt: Date.now() - 1000 }), /date de rappel à venir/);
  const closed = [];
  o.sessions.set('h', fake(closed, 'h'));
  const t = await o.setTaskWait('t', { reason: 'Relecture de la PR', remindAt: Date.now() + 3600000 });
  assert.equal(t.wait.reason, 'Relecture de la PR');
  assert.deepEqual(closed, ['h'], 'ses membres s’endorment tout de suite');
  // Changer la raison garde le début de l'attente.
  const since = o.data.tasks[0].wait.since;
  await o.setTaskWait('t', { reason: 'Retour client', remindAt: Date.now() + 3600000 });
  assert.equal(o.data.tasks[0].wait.since, since);
  // Le rappel : une fois, à l'heure dite.
  const toasts = [];
  o.on('toast', (x) => toasts.push(x));
  o.remindTasks(Date.now());
  assert.equal(toasts.length, 0);
  o.remindTasks(Date.now() + 2 * 3600000);
  o.remindTasks(Date.now() + 3 * 3600000);
  assert.equal(o.data.tasks[0].wait.due, true);
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].text, /Rappel : la tâche « Panier » attend « Retour client »/);
  // Où en est la tâche, en une ligne.
  o.updateTask('t', { note: '  Prochaine étape :\n recette   du lot E ' });
  assert.equal(o.data.tasks[0].note, 'Prochaine étape : recette du lot E');
  // Une consigne du Bureau (nouvelles au référent) ne la reprend pas ; celle du chef, si.
  o.startSession = async () => ({ talk() {}, close() {}, isTurnActive: () => true, pendingIds: () => [] });
  await o.instruct('h', 'Nouvelles', { via: 'bureau' });
  assert.ok(o.data.tasks[0].wait);
  await o.talk('h', 'Reprends la recette');
  assert.equal(o.data.tasks[0].wait, undefined);
  o.sessions.clear();
  await done(o, dataDir);
});

test('tâche en attente : sa PR fusionnée la rend « à reprendre », une fois, avec la raison ; gh en panne, rien ne bouge', async () => {
  const { o, dataDir } = await office();
  const pr = (number, state) => ({ url: `https://github.com/acme/shop/pull/${number}`, number, state, isDraft: false });
  o.data.projects.push({ id: 'p', name: 'front', path: os.tmpdir(), base: 'main', color: '#3B82F6' });
  o.data.tasks.push({ id: 't', name: 'Panier', branch: 'feat/x', cell: 0, color: '#8E6BBF', createdAt: new Date().toISOString(),
    worktrees: [{ id: 'w', projectId: 'p', branch: 'feat/x', path: os.tmpdir(), pr: pr(42, 'OPEN') }, { id: 'w2', projectId: 'p', branch: 'feat/y', path: os.tmpdir(), pr: pr(40, 'MERGED') }] });
  o.data.tasks.push({ id: 'u', name: 'Libre', branch: 'feat/z', cell: 1, color: '#8E6BBF', createdAt: new Date().toISOString(), worktrees: [{ id: 'w3', projectId: 'p', branch: 'feat/z', path: os.tmpdir(), pr: pr(43, 'OPEN') }] });
  await o.setTaskWait('t', { reason: 'Relecture de la PR' });
  const asked = [];
  let state = 'OPEN';
  const runGh = async (cmd, args) => { asked.push(args.slice(0, 3).join(' ')); return JSON.stringify({ ...pr(Number(args[2]), state), headRefName: 'feat/x' }); };
  const toasts = [];
  o.on('toast', (x) => toasts.push(x.text));
  // Toujours ouverte : rien ; seule la PR ouverte de la tâche en attente est relue (pas celle d'une tâche au travail).
  assert.deepEqual(await o.watchWaitingPrs({ runGh }), []);
  assert.deepEqual(asked, ['pr view 42']);
  assert.equal(o.data.tasks[0].wait.due, false);
  // gh en panne : rien ne bouge.
  assert.deepEqual(await o.watchWaitingPrs({ runGh: async () => { throw new Error('réseau'); } }), []);
  state = 'MERGED';
  assert.deepEqual(await o.watchWaitingPrs({ runGh }), ['Panier']);
  const t = o.data.tasks[0];
  assert.equal(t.worktrees[0].pr.state, 'MERGED', 'la PR est à jour (tableau, fiches)');
  assert.deepEqual([t.wait.due, t.wait.event, t.wait.reason], [true, 'PR #42 fusionnée', 'Relecture de la PR']);
  assert.deepEqual(toasts, ['La tâche « Panier » peut reprendre : PR #42 fusionnée.']);
  // Plus rien à surveiller : aucune requête de plus.
  asked.length = 0;
  assert.deepEqual(await o.watchWaitingPrs({ runGh }), []);
  assert.deepEqual(asked, []);
  // Remise en attente : l'événement s'efface.
  await o.setTaskWait('t', { reason: 'Recette' });
  assert.equal(o.data.tasks[0].wait.event, undefined);
  await done(o, dataDir);
});
