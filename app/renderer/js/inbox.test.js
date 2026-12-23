// Tests de la boîte « À toi / À lire » et du tableau des tâches : ce qui y entre, ce qui en sort, dans quel ordre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unread, isMine, isToRead, inboxOf, taskStatus, boardOf, remindChoices, STATUS_ORDER, TASK_STATUS } from './inbox.js';

const m = (o) => ({ id: o.id || o.name, name: 'Léa', state: 'done', action: 'Fini', report: 'Tout est fait.', news: 1, seenNews: 0, ...o });

test('une demande reste « à toi » tant qu’elle n’a pas de réponse, même lue', () => {
  const waiting = m({ state: 'waiting', request: { id: 'r', tool: 'Commande' }, news: 2, seenNews: 2 });
  assert.equal(unread(waiting), false);
  assert.equal(isMine(waiting), true);
  assert.equal(isToRead(waiting), false);
});

test('un blocage ou une question en fin de tour : « à toi » tant que pas lu, puis hors de la boîte', () => {
  for (const a of [m({ state: 'error', action: 'Erreur' }), m({ report: 'Je garde les arrondis ?' }), m({ question: true })]) {
    assert.equal(isMine(a), true, a.state);
    assert.equal(isToRead(a), false);
    a.seenNews = a.news;
    assert.equal(isMine(a), false, 'lu : il quitte la boîte');
  }
});

test('une fin de tour : « à lire » une fois, puis plus jamais (pas de retour au redémarrage)', () => {
  const a = m({});
  assert.equal(isToRead(a), true);
  assert.equal(isMine(a), false);
  a.seenNews = 1;
  assert.equal(isToRead(a), false);
  // Ancien membre sans compteur : rien à lire.
  assert.equal(isToRead(m({ news: undefined, seenNews: undefined })), false);
  // Au travail, en pause : jamais dans la boîte.
  assert.equal(isToRead(m({ state: 'working' })), false);
  assert.equal(isMine(m({ state: 'idle' })), false);
});

test('inboxOf : décisions d’abord (la plus ancienne en tête), lectures de la plus récente à la plus ancienne, rappels', () => {
  const agents = [
    m({ id: 'd1', stoppedAt: 10 }), m({ id: 'd2', stoppedAt: 30 }),
    m({ id: 'e', state: 'error', stoppedAt: 5 }),
    m({ id: 'w2', state: 'waiting', stoppedAt: 20 }), m({ id: 'w1', state: 'waiting', stoppedAt: 15 }),
    m({ id: 'lu', stoppedAt: 50, seenNews: 1 }),
  ];
  const tasks = [{ id: 't1', wait: { reason: 'review', due: true } }, { id: 't2', wait: { reason: 'client', due: false } }, { id: 't3' }];
  const { mine, toRead, reminders } = inboxOf(agents, tasks);
  assert.deepEqual(mine.map((a) => a.id), ['w1', 'w2', 'e']);
  assert.deepEqual(toRead.map((a) => a.id), ['d2', 'd1']);
  assert.deepEqual(reminders.map((t) => t.id), ['t1']);
});

test('taskStatus : un état par tâche, dans l’ordre de ce qui demande le chef', () => {
  const t = (o = {}) => ({ id: 't', worktrees: [], ...o });
  assert.equal(taskStatus(t({ wait: { reason: 'x' } }), [m({ state: 'waiting' })]), 'wait', 'en attente avant tout');
  assert.equal(taskStatus(t({ wait: { reason: 'x', due: true } }), []), 'due');
  assert.equal(taskStatus(t(), [m({ state: 'working' }), m({ state: 'waiting' })]), 'mine');
  assert.equal(taskStatus(t(), [m({ state: 'error', seenNews: 1 }), m({ state: 'working' })]), 'error', 'un blocage déjà lu reste visible');
  assert.equal(taskStatus(t(), [m({ state: 'working' }), m({ seenNews: 1 })]), 'working');
  const pr = (state) => ({ id: state, pr: { number: 1, state } });
  assert.equal(taskStatus(t({ worktrees: [pr('OPEN')] }), [m({ seenNews: 1 })]), 'pr');
  assert.equal(taskStatus(t({ worktrees: [pr('MERGED'), pr('MERGED')] }), [m({ seenNews: 1 })]), 'merged');
  assert.equal(taskStatus(t({ worktrees: [pr('MERGED'), pr('OPEN')] }), [m({ seenNews: 1 })]), 'pr', 'une PR encore ouverte');
  assert.equal(taskStatus(t({ worktrees: [pr('CLOSED')] }), [m({ seenNews: 1 })]), 'rest', 'fermée sans fusion');
  assert.equal(taskStatus(t(), [m({ seenNews: 1 })]), 'rest');
  assert.equal(taskStatus(t(), []), 'empty');
  for (const k of STATUS_ORDER) assert.ok(TASK_STATUS[k]?.label && TASK_STATUS[k].actLabel, k);
});

test('boardOf : ce qui demande le chef en haut, les tâches en attente en bas, sinon l’ordre des tâches', () => {
  const tasks = [{ id: 'a', worktrees: [] }, { id: 'b', worktrees: [], wait: { reason: 'x' } }, { id: 'c', worktrees: [] }, { id: 'd', worktrees: [] }];
  const agents = [m({ id: '1', task: 'a', state: 'working' }), m({ id: '2', task: 'b', seenNews: 1 }), m({ id: '3', task: 'c', state: 'waiting' }), m({ id: '4', task: 'd', state: 'working' })];
  assert.deepEqual(boardOf(tasks, agents).map((r) => `${r.task.id}:${r.status}`), ['c:mine', 'a:working', 'd:working', 'b:wait']);
});

test('remindChoices : demain, dans 3 jours, lundi et dans une semaine, toujours à 9 h', () => {
  const now = new Date(2026, 11, 4, 15, 30).getTime(); // un vendredi
  const c = Object.fromEntries(remindChoices(now).map((x) => [x.key, x.at]));
  assert.equal(c.none, null);
  const d = (k) => new Date(c[k]);
  assert.deepEqual([d('tomorrow').getDate(), d('tomorrow').getHours(), d('tomorrow').getMinutes()], [5, 9, 0]);
  assert.equal(d('3d').getDate(), 7);
  assert.deepEqual([d('monday').getDay(), d('monday').getDate()], [1, 7]);
  assert.equal(d('week').getDate(), 11);
  // Un lundi : « lundi » veut dire le suivant.
  const monday = new Date(2026, 11, 7, 8, 0).getTime();
  assert.equal(new Date(remindChoices(monday).find((x) => x.key === 'monday').at).getDate(), 14);
});
