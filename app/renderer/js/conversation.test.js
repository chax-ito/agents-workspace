// Tests des fonctions pures du fil de conversation (sans navigateur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickReplies, threadBlocks, mergeEntries, turnStats } from './conversation.js';

const labels = (t) => quickReplies(t).map((r) => r.label);

test('réponses rapides : les choix proposés après la question, ou avant si elle invite à choisir', () => {
  assert.deepEqual(labels('J’ai fini la route.\n\nQuelle approche préfères-tu ?\n1. **Pagination côté serveur** — plus rapide\n2. **Tout charger** — plus simple'), ['Pagination côté serveur', 'Tout charger']);
  assert.deepEqual(labels('Deux options :\n- Garder `moment`\n- Passer à `date-fns` : plus léger\n\nLaquelle choisis-tu ?'), ['Garder moment', 'Passer à date-fns']);
  // Une liste de ce qui a été fait, suivie d'une question fermée : Oui / Non, pas les éléments de la liste.
  assert.deepEqual(labels('## Fait\n- a.js\n- b.js\n\nTu veux que je crée la pull request ?'), ['Oui', 'Non']);
  assert.deepEqual(labels('Je supprime aussi l’ancien fichier ?'), ['Oui', 'Non']);
  assert.deepEqual(labels('Should I also update the docs?'), ['Oui', 'Non']);
});

test('réponses rapides : rien pour une question ouverte, une alternative en phrase ou un « ? » dans du code', () => {
  assert.deepEqual(labels('Quel nom veux-tu pour la table ?'), []);
  assert.deepEqual(labels('Tu préfères du CSV ou du JSON ?'), []);
  assert.deepEqual(labels('Voici le code :\n```js\nconst a = b ? c : d;\n```\nC’est fini.'), []);
  assert.deepEqual(labels(''), []);
});

test('fil : une question de Claude affiche ses options et la réponse choisie', () => {
  const q = { question: 'Quel format ?', header: 'Format', multiSelect: false, options: [{ label: 'CSV', description: 'tableur' }, { label: 'JSON', description: '' }] };
  const entries = mergeEntries([], [
    { id: '1', t: 1, kind: 'chef', via: 'mission', text: 'Exporter' },
    { id: '2', t: 2, kind: 'ask', requestId: 'r', tool: 'Question', detail: q.question, questions: [q] },
    { id: '3', t: 3, kind: 'decision', requestId: 'r', decision: 'reply', answers: { 'Quel format ?': 'JSON' } },
    { id: '4', t: 4, kind: 'step', text: 'Écrit export.js' },
  ]);
  const html = threadBlocks(entries, { name: 'Léa', state: 'working', action: 'Écrit export.js' }).map((b) => b.html).join('');
  assert.match(html, /<li class="chosen">✓ JSON<\/li>/);
  assert.match(html, /✓ Tu as répondu/);
  assert.match(html, /cv-live/);
  assert.equal(turnStats(entries).steps, 1);
  // Réponse libre : affichée telle quelle.
  entries[2] = { ...entries[2], answers: { 'Quel format ?': 'Les deux' } };
  assert.match(threadBlocks(entries, { name: 'Léa', state: 'done' }).map((b) => b.html).join(''), /Ta réponse : Les deux/);
});
