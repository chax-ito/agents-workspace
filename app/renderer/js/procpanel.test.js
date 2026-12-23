// Tests des adresses montrées par le panneau des processus (fonctions pures, sans navigateur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { urlsOf, urlsByPlace } from './procpanel.js';

test('adresses d’un processus : celle annoncée d’abord, puis ses autres ports', () => {
  assert.deepEqual(urlsOf({ url: 'http://localhost:5173/', ports: [{ port: 5173 }, { port: 24678 }] }), ['http://localhost:5173/', 'http://localhost:24678']);
  assert.deepEqual(urlsOf({ ports: [{ port: 3000 }] }), ['http://localhost:3000']);
  assert.deepEqual(urlsOf({}), []);
});

test('adresses par lieu : processus en cours seulement', () => {
  const managed = [{ placeKey: 'w:1', status: 'running', url: 'http://localhost:5173/' }, { placeKey: 'w:1', status: 'exited', url: 'http://localhost:9999/' }];
  const discovered = [{ placeKey: 'w:1', ports: [{ port: 3000 }] }, { placeKey: 'p:1', ports: [{ port: 8080 }] }];
  const map = urlsByPlace(managed, discovered);
  assert.deepEqual(map.get('w:1'), ['http://localhost:5173/', 'http://localhost:3000']);
  assert.deepEqual(map.get('p:1'), ['http://localhost:8080']);
});
