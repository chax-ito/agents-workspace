// Tests des notifications du bureau : quand en montrer une, et ce qu'elle dit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signature, notificationFor } from './notifications.js';

const lea = (o) => ({ id: 'a1', name: 'Léa', state: 'working', action: 'Écrit les tests', ...o });
const where = 'Refonte du panier';

test('notification : seulement en arrivant à « attend », « bloqué » ou à une question en fin de tour', () => {
  const working = signature(lea());
  const q = { question: 'On garde les arrondis ?' };
  assert.equal(notificationFor(working, lea()), null, 'toujours au travail');
  assert.equal(notificationFor(signature(lea({ state: 'done' })), lea({ state: 'idle' })), null, 'mis en pause');
  assert.equal(notificationFor(null, lea({ state: 'done' }), q), null, 'membre découvert au démarrage ou recruté');
  assert.equal(notificationFor(signature(lea({ state: 'done' })), lea({ state: 'done', summary: 'autre résumé' }), q), null, 'déjà terminé');
  for (const state of ['waiting', 'error']) assert.ok(notificationFor(working, lea({ state })), state);
  // Une simple fin de tour va dans « À lire » ; avec une question, elle est « à toi ».
  assert.equal(notificationFor(working, lea({ state: 'done' })), null);
  assert.ok(notificationFor(working, lea({ state: 'done' }), q));
  // Déjà lue d'office (fin de tour d'une recrue, son référent en fera la synthèse) : rien.
  assert.equal(notificationFor(working, lea({ state: 'error', news: 3, seenNews: 3 })), null);
  assert.ok(notificationFor(working, lea({ state: 'error', news: 3, seenNews: 2 })));
  assert.ok(notificationFor(working, lea({ state: 'waiting', news: 3, seenNews: 3 })), 'une demande attend toujours une réponse');
  // Toujours en attente, mais d'une autre demande : c'est du nouveau.
  const r1 = { id: 'r1', tool: 'Commande', detail: 'npm test' };
  const r2 = { id: 'r2', tool: 'Commande', detail: 'npm run build' };
  assert.equal(notificationFor(signature(lea({ state: 'waiting', request: r1 })), lea({ state: 'waiting', request: r1 })), null);
  assert.match(notificationFor(signature(lea({ state: 'waiting', request: r1 })), lea({ state: 'waiting', request: r2 })).body, /npm run build/);
});

test('notification : ce qu’elle dit selon le cas', () => {
  const was = signature(lea());
  const say = (o, extra) => notificationFor(was, lea(o), { where, ...extra });
  assert.deepEqual(say({ state: 'waiting', request: { id: 'r', tool: 'Commande', detail: 'npm test' } }),
    { id: 'a1', title: 'Léa attend ta réponse', body: 'Refonte du panier\nVeut lancer une commande : npm test' });
  assert.deepEqual([say({ state: 'waiting', request: { id: 'q', tool: 'Question', detail: 'x', questions: [{ question: 'Quelle base ?' }] } }).title, say({ state: 'waiting', request: { id: 'q', tool: 'Question', detail: 'x', questions: [{ question: 'Quelle base ?' }] } }).body],
    ['Léa te pose une question', 'Refonte du panier\nQuelle base ?']);
  assert.equal(say({ state: 'waiting', request: { id: 'p', tool: 'Plan', detail: '…' } }).title, 'Léa propose un plan');
  assert.equal(say({ state: 'done', summary: 'Tests ajoutés, tout passe' }), null, 'une fin de tour sans question va dans « À lire »');
  assert.equal(say({ state: 'done', summary: 's' }, { question: 'On garde les arrondis ?' }).title, 'Léa te pose une question');
  assert.deepEqual(say({ state: 'error', action: 'Limite d’utilisation atteinte' }), { id: 'a1', title: 'Léa ne peut plus avancer', body: 'Refonte du panier\nLimite d’utilisation atteinte' });
  // Un texte trop long est coupé ; sans tâche connue, pas de ligne vide.
  const long = notificationFor(was, lea({ state: 'error', action: 'x'.repeat(500) }));
  assert.equal(long.body.length, 180);
  assert.ok(long.body.endsWith('…'));
});
