import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseFolder, pickerCommand } from './selecteur.js';

const answer = (r) => async () => ({ ok: true, code: 0, missing: false, stdout: '', stderr: '', ...r });

test('le dossier choisi revient sans barre finale, une racine reste entière', async () => {
  assert.deepEqual(await chooseFolder({ platform: 'win32', run: answer({ stdout: 'C:\\Dev\\mon-projet\r\n' }) }), { path: 'C:\\Dev\\mon-projet' });
  assert.deepEqual(await chooseFolder({ platform: 'darwin', run: answer({ stdout: '/Users/moi/projet/\n' }) }), { path: '/Users/moi/projet' });
  assert.deepEqual(await chooseFolder({ platform: 'win32', run: answer({ stdout: 'D:\\' }) }), { path: 'D:\\' });
});

test('fermer la fenêtre, c’est annuler ; un sélecteur absent ou en échec est signalé', async () => {
  assert.deepEqual(await chooseFolder({ platform: 'win32', run: answer({ stdout: '' }) }), { canceled: true });
  assert.deepEqual(await chooseFolder({ platform: 'darwin', run: answer({ ok: false, code: 1, stderr: 'execution error: User canceled. (-128)' }) }), { canceled: true });
  assert.deepEqual(await chooseFolder({ platform: 'linux', run: answer({ ok: false, code: 1 }) }), { canceled: true });
  const missing = await chooseFolder({ platform: 'linux', run: answer({ ok: false, code: null, missing: true }) });
  assert.equal(missing.unavailable, true);
  assert.match(missing.reason, /zenity est introuvable/);
  const failed = await chooseFolder({ platform: 'win32', run: answer({ ok: false, code: 1, stderr: 'Add-Type : erreur\nsuite' }) });
  assert.deepEqual(failed, { unavailable: true, reason: 'Add-Type : erreur' });
});

test('le titre et le dossier de départ passent par l’environnement, jamais dans le script', async () => {
  let seen = null;
  await chooseFolder({ platform: 'win32', title: 'Choisir "; rm -rf', start: 'C:\\Dev', run: async (cmd, env) => { seen = { cmd, env }; return { ok: true, code: 0, stdout: '' }; } });
  assert.deepEqual(seen.env, { BUREAU_TITRE: 'Choisir "; rm -rf', BUREAU_DEPART: 'C:\\Dev' });
  const script = Buffer.from(seen.cmd.args.at(-1), 'base64').toString('utf16le');
  assert.match(script, /FolderBrowserDialog/);
  assert.ok(!script.includes('rm -rf'));
  assert.equal(pickerCommand('darwin').cmd, 'osascript');
});

test('sous Windows, le script du sélecteur est du PowerShell valide', { skip: process.platform !== 'win32' }, async () => {
  const { execFileSync } = await import('node:child_process');
  const script = Buffer.from(pickerCommand('win32').args.at(-1), 'base64').toString('utf16le');
  const check = '$e = $null; [void][System.Management.Automation.Language.Parser]::ParseInput([Console]::In.ReadToEnd(), [ref]$null, [ref]$e); [Console]::Out.Write($e.Count)';
  const errors = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', check], { input: script, windowsHide: true }).toString().trim();
  assert.equal(errors, '0');
});
