import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { openVault } from './coffre.js';

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'bureau-coffre-'));
// Un faux coffre du système : réversible, et qui refuse ce qu'il n'a pas protégé.
const fake = {
  protect: async (b64) => `scelle:${b64}`,
  unprotect: async (s) => { if (!s.startsWith('scelle:')) throw new Error('pas à moi'); return s.slice(7); },
};

test('le coffre chiffre et relit un secret, même après réouverture', async () => {
  const dir = await tmp();
  const v = await openVault({ dataDir: dir, protector: fake });
  assert.equal(v.available, true);
  const sealed = v.encrypt('jeton-très-secret');
  assert.ok(!sealed.includes('jeton'));
  assert.equal(v.decrypt(sealed), 'jeton-très-secret');
  assert.notEqual(v.encrypt('jeton-très-secret'), sealed); // un vecteur neuf à chaque fois
  const again = await openVault({ dataDir: dir, protector: fake });
  assert.equal(again.decrypt(sealed), 'jeton-très-secret');
  const saved = JSON.parse(await fs.readFile(path.join(dir, 'coffre.json'), 'utf8'));
  assert.match(saved.key, /^scelle:/); // la clé n'est jamais écrite en clair
});

test('un secret abîmé ou d’un autre coffre est refusé avec un message clair', async () => {
  const v = await openVault({ dataDir: await tmp(), protector: fake });
  const other = await openVault({ dataDir: await tmp(), protector: fake });
  assert.throws(() => v.decrypt(other.encrypt('x')), /ne se relit plus/);
  assert.throws(() => v.decrypt('pas-un-secret'), /pas été chiffré par ce coffre/);
  const sealed = v.encrypt('abc');
  assert.throws(() => v.decrypt(`${sealed.slice(0, -4)}AAAA`), /ne se relit plus|illisible/);
});

test('sans coffre du système, ou avec une clé qui ne se relit plus, il est indisponible', async () => {
  const none = await openVault({ dataDir: await tmp(), platform: 'linux' });
  assert.equal(none.available, false);
  assert.match(none.reason, /pas encore pris en charge/);
  assert.throws(() => none.encrypt('x'));
  const dir = await tmp();
  await fs.writeFile(path.join(dir, 'coffre.json'), JSON.stringify({ v: 1, key: 'autre-compte' }));
  const lost = await openVault({ dataDir: dir, protector: fake });
  assert.equal(lost.available, false);
  assert.match(lost.reason, /ne se relit pas/);
  // La clé d'origine n'est pas écrasée.
  assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'coffre.json'), 'utf8')).key, 'autre-compte');
});

test('sous Windows, le vrai coffre (DPAPI) protège la clé', { skip: process.platform !== 'win32' }, async () => {
  const dir = await tmp();
  const v = await openVault({ dataDir: dir });
  assert.equal(v.available, true, v.reason);
  const sealed = v.encrypt('jeton');
  const again = await openVault({ dataDir: dir });
  assert.equal(again.decrypt(sealed), 'jeton');
});
