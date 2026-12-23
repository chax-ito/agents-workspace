import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { claudeOfClaudeCode } from './lancer.js';

test('le lanceur reprend le claude de Claude Code, pas node ni un chemin absent', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-lanceur-'));
  const exe = path.join(dir, process.platform === 'win32' ? 'claude.exe' : 'claude');
  await fs.writeFile(exe, '');
  assert.equal(claudeOfClaudeCode({ CLAUDE_CODE_EXECPATH: exe }), exe);
  assert.equal(claudeOfClaudeCode({ CLAUDE_CODE_EXECPATH: process.execPath }), null, 'une ancienne installation npm : c’est node');
  assert.equal(claudeOfClaudeCode({ CLAUDE_CODE_EXECPATH: path.join(dir, 'absent', 'claude.exe') }), null);
  assert.equal(claudeOfClaudeCode({}), null);
});
