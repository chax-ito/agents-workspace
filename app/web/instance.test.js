import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { accessKey, clearInfo, isAlive, pageAddress, ping, readAccess, readInfo, running, writeInfo } from './instance.js';
import { openVault } from '../core/coffre.js';

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'bureau-instance-'));

// Un faux Bureau qui répond au ping avec ce pid.
async function fakeServer(pid) {
  const server = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ bureau: true, pid })); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { port: server.address().port, close: () => new Promise((r) => server.close(r)) };
}

test('le fichier de l’instance se relit, et un fichier abîmé ou incomplet est ignoré', async () => {
  const dir = await tmp();
  assert.equal(await readInfo(dir), null);
  await writeInfo(dir, { pid: 12, port: 4330, token: 'abc' });
  assert.deepEqual(await readInfo(dir), { pid: 12, port: 4330, token: 'abc' });
  await fs.writeFile(path.join(dir, 'serveur.json'), '{ pas du json');
  assert.equal(await readInfo(dir), null);
  await fs.writeFile(path.join(dir, 'serveur.json'), JSON.stringify({ pid: 12 }));
  assert.equal(await readInfo(dir), null);
  assert.equal(pageAddress(4331, { token: 'a b' }), 'http://localhost:4331/?token=a%20b');
  assert.equal(pageAddress(4331, { ticket: 't1' }), 'http://localhost:4331/?ticket=t1');
  assert.equal(pageAddress(4331), 'http://localhost:4331/');
});

test('un serveur n’efface que son propre fichier', async () => {
  const dir = await tmp();
  await writeInfo(dir, { pid: 12, port: 4330, token: 'abc' });
  clearInfo(dir, 13);
  assert.ok(await readInfo(dir));
  clearInfo(dir, 12);
  assert.equal(await readInfo(dir), null);
  clearInfo(dir, 12); // plus rien à effacer : pas d'erreur
});

test('un Bureau en cours répond au ping avec son pid ; un fichier laissé par un mort est ignoré', async () => {
  assert.equal(isAlive(process.pid), true);
  assert.equal(isAlive(-1), false);
  const fake = await fakeServer(process.pid);
  try {
    const dir = await tmp();
    await writeInfo(dir, { pid: process.pid, port: fake.port, token: 't' });
    assert.equal((await running(dir))?.port, fake.port);
    assert.equal(await ping({ pid: process.pid + 1, port: fake.port }), false, 'un autre Bureau sur ce port');
    await writeInfo(dir, { pid: 2 ** 22 + 7, port: fake.port, token: 't' }); // pid qui ne vit pas
    assert.equal(await running(dir), null);
  } finally { await fake.close(); }
  assert.equal(await ping({ pid: process.pid, port: fake.port }, { timeout: 500 }), false, 'plus personne sur ce port');
});

// Un faux coffre du système, réversible.
const fakeProtector = { protect: async (b) => `s:${b}`, unprotect: async (s) => s.slice(2) };

test('la clé du Bureau reste la même d’un lancement à l’autre, chiffrée quand le coffre est là', async () => {
  const dir = await tmp();
  const vault = await openVault({ dataDir: dir, protector: fakeProtector });
  const key = await accessKey(dir, vault);
  assert.match(key, /^[0-9a-f]{32}$/);
  assert.equal(await accessKey(dir, vault), key);
  const saved = await fs.readFile(path.join(dir, 'acces.json'), 'utf8');
  assert.ok(!saved.includes(key), 'jamais en clair sur le disque');
  assert.equal(await readAccess(dir, vault), key);
  assert.equal(await readAccess(dir, null), null, 'sans le coffre, la clé chiffrée ne se relit pas');
  // Sans coffre, elle est gardée en clair (et le serveur le dit).
  const plainDir = await tmp();
  const none = await openVault({ dataDir: plainDir, platform: 'linux' });
  const plain = await accessKey(plainDir, none);
  assert.equal(await readAccess(plainDir, none), plain);
  assert.equal(await readAccess(await tmp(), vault), null);
});
