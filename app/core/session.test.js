// Tests de la session réelle avec un faux SDK : aucun processus claude n'est lancé, rien n'est consommé.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { startRealSession, COMPACT_WINDOW } from './session-real.js';
import { Office } from './office.js';

// Faux query() : le test émet les messages du « CLI » et lit les consignes envoyées (avec leur uuid).
function fakeQuery() {
  const out = [];
  let wake = null, ended = false, failure = null;
  const fq = ({ prompt, options }) => {
    fq.options = options;
    (async () => { for await (const m of prompt) { fq.inputs.push(m); fq.onInput?.(m); } })();
    return {
      [Symbol.asyncIterator]() { return this; },
      async next() {
        while (!out.length && !ended && !failure) await new Promise((r) => { wake = r; });
        if (out.length) return { value: out.shift(), done: false };
        if (failure) throw failure;
        return { value: undefined, done: true };
      },
      interrupt: async (o) => { fq.interrupts.push(o); return fq.receipt ?? { still_queued: [] }; },
      // CLI plus ancien : une consigne en file se retire une par une (cancelOk dit si le CLI l'accepte).
      cancelAsyncMessage: async (u) => { fq.cancels.push(u); return !!fq.cancelOk?.(u); },
      setPermissionMode: async (mode) => { fq.modes.push(mode); fq.onSetMode?.(mode); await new Promise((r) => setTimeout(r, 15)); },
      close() { ended = true; wake?.(); },
    };
  };
  fq.inputs = [];
  fq.modes = [];
  fq.interrupts = [];
  fq.cancels = [];
  fq.emit = (m) => { out.push(m); wake?.(); };
  fq.fail = (e) => { failure = e; wake?.(); };
  fq.end = () => { ended = true; wake?.(); };
  return fq;
}
const tick = () => new Promise((r) => setTimeout(r, 15));
const agent = { id: 'a1', name: 'Hugo', role: 'junior', autonomy: 'ask', branch: 'feat/x', mission: 'Tester', worktreePath: path.join(os.tmpdir(), 'bureau-wt') };
function start(opts = {}) {
  const fq = fakeQuery();
  const events = [];
  const s = startRealSession(agent, { onEvent: (e) => events.push(e), firstPrompt: 'Ta mission', queryImpl: fq, ...opts });
  return { fq, events, s, types: () => events.map((e) => e.type) };
}
const result = (ids, extra = {}) => ({ type: 'result', subtype: 'success', is_error: false, num_turns: 2, total_cost_usd: 0.01, result: 'Fini :\n```js\ncode\n```', user_message_uuids: ids, queued_turn_count: 0, ...extra });

test('chaque consigne porte un uuid ; une consigne en file garde le membre au travail', async () => {
  const { fq, events, s } = start();
  await tick();
  const u1 = fq.inputs[0].uuid;
  assert.ok(u1);
  fq.emit({ type: 'system', subtype: 'init', session_id: 'sess-1', apiKeySource: 'none', permissionMode: 'default' });
  fq.emit({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: path.join(agent.worktreePath, 'README.md') } }] } });
  s.talk('Encore une chose');
  await tick();
  const u2 = fq.inputs[1].uuid;
  fq.emit(result([u1], { queued_turn_count: 1 }));
  await tick();
  const first = events.find((e) => e.type === 'done');
  assert.equal(first.more, true);
  assert.equal(s.isTurnActive(), true);
  assert.equal(events.find((e) => e.type === 'started').apiKeySource, 'none');
  fq.emit(result([u2]));
  await tick();
  const last = events.filter((e) => e.type === 'done').pop();
  assert.equal(last.more, false);
  assert.match(last.report, /```js/);
  assert.equal(s.isTurnActive(), false);
  s.close();
});

test('la pause interrompt le tour en cours, ignore ses derniers morceaux et laisse passer les consignes en file', async () => {
  const { fq, events, s, types } = start();
  await tick();
  const u1 = fq.inputs[0].uuid;
  s.talk('Puis ceci');
  await tick();
  const u2 = fq.inputs[1].uuid;
  fq.receipt = { still_queued: [u2] };
  const res = await s.pause();
  assert.deepEqual(res, { interrupted: true, stillQueued: 1, cancelled: 0 });
  fq.emit({ type: 'assistant', aborted: true, message: { content: [{ type: 'text', text: 'phrase coup' }] } });
  fq.emit({ type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 1, total_cost_usd: 0.02, errors: ['Interrupted'], user_message_uuids: [u1], queued_turn_count: 1 });
  await tick();
  assert.ok(!events.some((e) => e.type === 'working'), 'aucun morceau du tour interrompu ne remet le membre au travail');
  assert.deepEqual(events.filter((e) => e.type === 'paused'), [{ type: 'paused', more: true }]);
  assert.ok(!types().includes('error'));
  fq.emit(result([u2]));
  await tick();
  assert.equal(events.at(-1).type, 'done');
  s.close();
});

test('l’arrêt complet interrompt le tour et annule les consignes en file ; un résultat tardif ne remet rien en route', async () => {
  const { fq, events, s } = start();
  await tick();
  const u1 = fq.inputs[0].uuid;
  s.talk('Oups, pas ça');
  await tick();
  const u2 = fq.inputs[1].uuid;
  fq.receipt = { still_queued: [], cancelled: [u2] };
  const res = await s.pause({ all: true });
  assert.deepEqual(fq.interrupts, [{ cancelQueued: true }]);
  assert.deepEqual(res, { interrupted: true, stillQueued: 0, cancelled: 1 });
  assert.deepEqual(fq.cancels, [], 'le CLI a déjà tout annulé');
  fq.emit({ type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 1, total_cost_usd: 0.02, errors: ['Interrupted'], user_message_uuids: [u1], queued_turn_count: 0 });
  await tick();
  assert.deepEqual(events.filter((e) => e.type === 'paused'), [{ type: 'paused', more: false }]);
  assert.equal(s.isTurnActive(), false);
  fq.emit(result([u2]));
  await tick();
  assert.ok(!events.some((e) => e.type === 'done' || e.type === 'error'));
  // La consigne suivante repart normalement.
  s.talk('Voici la bonne question');
  await tick();
  fq.emit(result([fq.inputs[2].uuid]));
  await tick();
  assert.equal(events.at(-1).type, 'done');
  s.close();
});

test('arrêt complet avec un CLI plus ancien : les consignes en file sont retirées une par une', async () => {
  const { fq, s } = start();
  await tick();
  fq.emit({ type: 'assistant', message: { content: [{ type: 'text', text: 'Je commence' }] } });
  s.talk('deux');
  s.talk('trois');
  await tick();
  const [u2, u3] = [fq.inputs[1].uuid, fq.inputs[2].uuid];
  fq.receipt = { still_queued: [u2, u3] }; // cancel_queued ignoré
  fq.cancelOk = (u) => u === u2; // la troisième ne se retire plus
  assert.deepEqual(await s.pause({ all: true }), { interrupted: true, stillQueued: 1, cancelled: 1 });
  assert.deepEqual(fq.cancels, [u2, u3]);
  s.close();
});

test('arrêt complet quand tout ce qui était envoyé est annulé : plus rien n’est en cours', async () => {
  const { fq, s } = start();
  await tick();
  const u1 = fq.inputs[0].uuid;
  fq.receipt = { still_queued: [], cancelled: [u1] }; // premier tour pas encore démarré
  assert.deepEqual(await s.pause({ all: true }), { interrupted: true, stillQueued: 0, cancelled: 1 });
  assert.equal(s.isTurnActive(), false);
  s.close();
});

test('« Toujours » reste limité à la session : pas de réglages du projet, pas de dossier extérieur', async () => {
  const { fq, events, s } = start();
  await tick();
  const ctrl = new AbortController();
  const decision = fq.options.canUseTool('Bash', { command: 'npm test', description: 'Lancer les tests' }, {
    signal: ctrl.signal,
    suggestions: [
      { type: 'addRules', behavior: 'allow', rules: [{ toolName: 'Bash', ruleContent: 'npm test:*' }], destination: 'localSettings' },
      { type: 'addDirectories', directories: ['C:/ailleurs'], destination: 'session' },
      { type: 'addRules', behavior: 'allow', rules: [{ toolName: 'Bash' }], destination: 'userSettings' },
    ],
  });
  const req = events.find((e) => e.type === 'waiting').request;
  assert.equal(req.noAlways, false);
  assert.match(req.alwaysLabel, /Bash\(npm test:\*\).*session/);
  assert.equal(s.decide(req.id, 'always'), true);
  const res = await decision;
  assert.equal(res.behavior, 'allow');
  assert.deepEqual(res.updatedPermissions, [{ type: 'addRules', behavior: 'allow', rules: [{ toolName: 'Bash', ruleContent: 'npm test:*' }], destination: 'session' }]);
  // Hors du worktree : pas de « Toujours » du tout.
  fq.options.canUseTool('Edit', { file_path: path.join(os.tmpdir(), 'autre', 'x.js'), old_string: 'a', new_string: 'b' }, { signal: ctrl.signal, suggestions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }] });
  const outside = events.filter((e) => e.type === 'waiting').at(-1).request;
  assert.equal(outside.noAlways, true);
  s.close();
});

test('une consigne qui répond à une demande la met de côté sans glisser de consigne dans le résultat de l’outil', async () => {
  const { fq, events, s } = start();
  await tick();
  const decision = fq.options.canUseTool('Bash', { command: 'npm install' }, { signal: new AbortController().signal, suggestions: [] });
  const req = events.find((e) => e.type === 'waiting').request;
  assert.equal(s.isTurnActive(), true);
  s.decide(req.id, 'deny', 'lance plutôt npm ci');
  const res = await decision;
  assert.equal(res.behavior, 'deny');
  assert.doesNotMatch(res.message, /npm ci/);
  assert.match(res.message, /message qui suit/);
  s.close();
});

test('reprise refusée (conversation introuvable) : signalée, et seule cause d’oubli de la session', async () => {
  const gone = start({ resume: 'ancienne' });
  await tick();
  gone.fq.emit({ type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 0, total_cost_usd: 0, errors: ['No conversation found with session ID: ancienne'] });
  gone.fq.end();
  await tick();
  assert.equal(gone.events.find((e) => e.type === 'error').kind, 'resume-lost');
  assert.deepEqual(gone.events.at(-1), { type: 'ended', resumeRejected: true });

  // Une session reprise qui a travaillé puis plante garde sa conversation.
  const crash = start({ resume: 'ancienne' });
  await tick();
  crash.fq.emit({ type: 'assistant', message: { content: [{ type: 'text', text: 'Je regarde' }] } });
  crash.fq.emit(result([crash.fq.inputs[0].uuid]));
  await tick();
  crash.fq.fail(new Error('Claude Code process exited with code 3221225477'));
  await tick();
  assert.equal(crash.events.at(-1).type, 'ended');
  assert.equal(crash.events.at(-1).resumeRejected, false);
});

test('erreurs de compte et limites : message en français et type pour l’interface', async () => {
  const auth = start();
  await tick();
  auth.fq.emit({ type: 'assistant', error: 'authentication_failed', message: { content: [{ type: 'text', text: 'Invalid API key · Please run /login' }] } });
  auth.fq.emit({ type: 'result', subtype: 'success', is_error: true, num_turns: 1, total_cost_usd: 0, result: 'Invalid API key · Please run /login', user_message_uuids: [auth.fq.inputs[0].uuid] });
  await tick();
  const e1 = auth.events.find((e) => e.type === 'error');
  assert.equal(e1.kind, 'auth');
  assert.match(e1.message, /Vérifier la connexion/);
  auth.s.close();

  const limit = start();
  await tick();
  limit.fq.emit({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1794600000 } });
  limit.fq.emit({ type: 'result', subtype: 'success', is_error: true, num_turns: 1, total_cost_usd: 0, result: 'You\'ve hit your session limit · resets 6pm', user_message_uuids: [limit.fq.inputs[0].uuid] });
  await tick();
  const e2 = limit.events.find((e) => e.type === 'error');
  assert.equal(e2.kind, 'limit');
  assert.match(e2.message, /Limite d’utilisation/);
  limit.s.close();
});

async function office() {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-data-'));
  const o = new Office({ dataDir, forceMode: 'simulated' });
  await o.init();
  return { o, dataDir };
}

test('un membre réel ne bascule jamais en simulation et garde sa conversation', async () => {
  const { o, dataDir } = await office();
  const wt = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-wt-'));
  o.data.agents.push({ id: 'r1', name: 'Hugo', projectId: 'p', slot: 0, branch: 'feat/x', worktreePath: wt, role: 'junior', autonomy: 'ask', mission: 'm', state: 'idle', action: 'Session arrêtée', request: null, requests: [], cost: 0.01, sessionId: 'vraie-session', mode: 'real' });
  await assert.rejects(o.talk('r1', 'Reprends'), /mode simulé/);
  const a = o.data.agents[0];
  assert.equal(a.mode, 'real');
  assert.equal(a.sessionId, 'vraie-session');
  assert.equal(o.sessions.size, 0);
  await o.shutdown();
  await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
  await fs.rm(wt, { recursive: true, force: true, maxRetries: 5 });
});

test('événements de session : fin de tour, pause, annulation tardive, reprise refusée', async () => {
  const { o, dataDir } = await office();
  o.data.agents.push({ id: 'r2', name: 'Inès', projectId: 'p', slot: 1, branch: 'feat/y', worktreePath: os.tmpdir(), role: 'poly', autonomy: 'ask', mission: 'm', state: 'working', action: '…', request: null, requests: [], cost: 0, sessionId: 's2', mode: 'real' });
  const a = o.data.agents[0];
  o.onSessionEvent('r2', { type: 'done', summary: 'Fait', report: 'Fait\nen détail', more: true });
  assert.equal(a.state, 'working');
  o.onSessionEvent('r2', { type: 'done', summary: 'Fait', report: 'Fait\nen détail', more: false });
  assert.deepEqual([a.state, a.summary, a.report], ['done', 'Fait', 'Fait\nen détail']);
  o.onSessionEvent('r2', { type: 'request-cancelled', requestId: 'disparue' });
  assert.equal(a.state, 'done', 'une annulation tardive ne remet pas le membre au travail');
  o.onSessionEvent('r2', { type: 'paused', more: false });
  assert.equal(a.state, 'idle');
  o.onSessionEvent('r2', { type: 'ended', resumeRejected: false });
  assert.equal(a.sessionId, 's2');
  o.onSessionEvent('r2', { type: 'error', message: 'Limite', kind: 'limit' });
  assert.equal(a.errorKind, 'limit');
  o.onSessionEvent('r2', { type: 'ended', resumeRejected: true });
  assert.equal(a.sessionId, null);
  assert.equal(a.state, 'error', 'la fin de session garde l’erreur affichée');
  await o.shutdown();
  await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

test('au redémarrage, un membre terminé ou bloqué garde son état', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-data-'));
  const agents = [['done', 'Résumé'], ['error', 'Erreur'], ['working', 'Lit'], ['waiting', 'Attend']].map(([state, action], i) => ({ id: `x${i}`, name: `M${i}`, projectId: 'p', slot: i, branch: `b${i}`, worktreePath: os.tmpdir(), state, action, requests: [], mode: 'simulated' }));
  await fs.writeFile(path.join(dataDir, 'bureau.json'), JSON.stringify({ projects: [], agents, cost: {} }));
  const o = new Office({ dataDir, forceMode: 'simulated' });
  await o.init();
  assert.deepEqual(o.data.agents.map((a) => a.state), ['done', 'error', 'idle', 'idle']);
  assert.deepEqual(o.data.agents.slice(0, 2).map((a) => a.action), ['Résumé', 'Erreur']);
  await o.shutdown();
  await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

test('pause avant le premier tour : c’est ce tour qui s’arrête, sans fausse erreur', async () => {
  const { fq, events, s, types } = start();
  await tick();
  const u1 = fq.inputs[0].uuid;
  fq.receipt = { still_queued: [u1] }; // le CLI garde la consigne « en file » mais son tour démarre interrompu
  assert.deepEqual(await s.pause(), { interrupted: true, stillQueued: 0, cancelled: 0 });
  fq.emit({ type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 0, total_cost_usd: 0, errors: ['[ede_diagnostic] aborted'], user_message_uuids: [u1], queued_turn_count: 0 });
  await tick();
  assert.deepEqual(events.filter((e) => e.type === 'paused'), [{ type: 'paused', more: false }]);
  assert.ok(!types().includes('error') && !types().includes('done'));
  s.close();
});

test('une erreur déjà signalée n’est pas remplacée par l’erreur générique du SDK', async () => {
  const { fq, events } = start();
  await tick();
  fq.emit({ type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 0, total_cost_usd: 0, errors: ['boom'], startup_failure_reason: 'cwd_unavailable', user_message_uuids: [fq.inputs[0].uuid] });
  await tick();
  fq.fail(new Error('Claude Code returned an error result: boom'));
  await tick();
  const errors = events.filter((e) => e.type === 'error');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].kind, 'missing-worktree');
});

test('limites : chaque relevé est transmis au bureau, et une ancienne limite n’explique pas une autre erreur', async () => {
  const { fq, events, s } = start();
  await tick();
  const warn = { type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', resetsAt: 1794600000, rateLimitType: 'five_hour' } };
  fq.emit(warn);
  fq.emit(warn);
  fq.emit({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1000, rateLimitType: 'five_hour' } }); // déjà passée
  fq.emit({ type: 'result', subtype: 'success', is_error: true, num_turns: 1, total_cost_usd: 0, result: 'Something else broke', user_message_uuids: [fq.inputs[0].uuid] });
  await tick();
  // Le bureau dédoublonne les avertissements (voir usage.test.js) : la session transmet chaque relevé.
  assert.equal(events.filter((e) => e.type === 'ratelimit').length, 3);
  assert.equal(events.find((e) => e.type === 'error').kind, null);
  s.close();
});

test('une consigne sans résultat ne laisse pas de tour « interrompu » fantôme', async () => {
  const { fq, events, s } = start();
  await tick();
  const u1 = fq.inputs[0].uuid;
  s.talk('deux');
  await tick();
  const u2 = fq.inputs[1].uuid;
  fq.receipt = { still_queued: [] };
  await s.pause(); // les deux consignes sont marquées
  fq.emit({ type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 1, total_cost_usd: 0, errors: ['Interrupted'], user_message_uuids: [u1, u2], queued_turn_count: 0 });
  s.talk('trois');
  await tick();
  fq.emit({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, total_cost_usd: 0, result: 'Fait', queued_turn_count: 0 }); // sans uuid
  await tick();
  assert.deepEqual(events.filter((e) => ['paused', 'done'].includes(e.type)).map((e) => e.type), ['paused', 'done']);
  s.close();
});

test('le compte rendu d’un tour réussi survit à une erreur', async () => {
  const { o, dataDir } = await office();
  o.data.agents.push({ id: 'r3', name: 'Tom', projectId: 'p', slot: 2, branch: 'feat/z', worktreePath: os.tmpdir(), role: 'poly', autonomy: 'ask', mission: 'm', state: 'working', action: '…', request: null, requests: [], cost: 0, sessionId: 'sim-r3', mode: 'simulated' });
  const a = o.data.agents[0];
  o.onSessionEvent('r3', { type: 'done', summary: 'Fait', report: 'Compte rendu' });
  o.onSessionEvent('r3', { type: 'error', message: 'Panne', report: 'Trace', kind: 'network' });
  assert.deepEqual([a.report, a.errorReport], ['Compte rendu', 'Trace']);
  o.onSessionEvent('r3', { type: 'done', summary: 'Refait', report: 'Nouveau' });
  assert.deepEqual([a.report, a.errorReport], ['Nouveau', null]);
  await o.shutdown();
  await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

test('autres worktrees de la tâche : lecture sans demander, modification refusée, le reste passe par le chef', async () => {
  const sibling = path.join(os.tmpdir(), 'bureau-wt-back');
  const { fq, events, s } = start({ readRoots: () => [sibling] });
  await tick();
  const can = fq.options.canUseTool;
  const opts = { signal: new AbortController().signal, suggestions: [] };
  assert.deepEqual(await can('Read', { file_path: path.join(sibling, 'routes', 'favoris.js') }, opts), { behavior: 'allow', updatedInput: { file_path: path.join(sibling, 'routes', 'favoris.js') } });
  assert.equal((await can('Grep', { pattern: 'favoris', path: sibling }, opts)).behavior, 'allow');
  // Un chemin qui en sort par « .. » n'en fait pas partie.
  const escaped = can('Read', { file_path: path.join(sibling, '..', 'ailleurs', 'secret.txt') }, opts);
  await tick();
  assert.equal(events.filter((e) => e.type === 'waiting').length, 1, 'une lecture hors des worktrees de la tâche est demandée au chef');
  const edit = await can('Edit', { file_path: path.join(sibling, 'routes', 'favoris.js'), old_string: 'a', new_string: 'b' }, opts);
  assert.equal(edit.behavior, 'deny');
  assert.match(edit.message, /lire, pas le modifier/);
  s.close();
  assert.equal((await escaped).behavior, 'deny');
});

test('prompt d’équipe : tâche, brief, collègues du même worktree et autres dépôts', async () => {
  const { teamPrompt } = await import('./session-real.js');
  const text = teamPrompt(agent, {
    task: { name: 'Favoris', brief: 'POST /api/favoris { produitId }' }, project: 'front',
    mates: [{ name: 'Léa', mission: 'Tests' }], siblings: [{ project: 'api', branch: 'feat/favoris', path: '/dev/api.worktrees/feat-favoris', members: ['Inès'] }],
  });
  assert.match(text, /tâche « Favoris », dans le worktree du dépôt front \(branche feat\/x\)/);
  assert.match(text, /<brief>\nPOST \/api\/favoris \{ produitId \}\n<\/brief>/);
  assert.match(text, /Léa \(Tests\)/);
  assert.match(text, /aucune commande git qui change l’état du dépôt/);
  assert.ok(text.includes('- api (branche feat/favoris) : /dev/api.worktrees/feat-favoris — Inès y travaille'));
  // Seul, sans tâche connue : les consignes d'avant, sans mention d'équipe.
  const solo = teamPrompt(agent, null);
  assert.match(solo, /uniquement dans ce worktree \(branche feat\/x\)/);
  assert.doesNotMatch(solo, /commande git/);
});

test('fenêtre de résumé automatique : réduite pour chaque membre, sans toucher aux réglages de l’utilisateur', async () => {
  const fq = fakeQuery();
  const s = startRealSession(agent, { onEvent: () => {}, firstPrompt: 'Ta mission', queryImpl: fq });
  await tick();
  assert.deepEqual(fq.options.settings, { autoCompactWindow: COMPACT_WINDOW });
  assert.ok(COMPACT_WINDOW >= 100000 && COMPACT_WINDOW < 1000000, 'dans les bornes de Claude Code, sous la fenêtre d’un million');
  assert.deepEqual(fq.options.settingSources, ['user', 'project', 'local']);
  s.close();
});

test('les skills du Bureau : un plugin local passé à Claude Code, rien sans skill', async () => {
  const fq = fakeQuery();
  const plugins = [{ type: 'local', path: path.join(os.tmpdir(), 'workspace-skills-membres') }];
  const s = startRealSession(agent, { onEvent: () => {}, firstPrompt: 'Ta mission', queryImpl: fq, plugins });
  await tick();
  assert.deepEqual(fq.options.plugins, plugins);
  s.close();
  const bare = fakeQuery();
  const s2 = startRealSession(agent, { onEvent: () => {}, firstPrompt: 'Ta mission', queryImpl: bare });
  await tick();
  assert.equal('plugins' in bare.options, false);
  s2.close();
});

test('mode auto : passé à Claude Code, et les règles du bureau passent avant le classificateur', async () => {
  const sibling = path.join(os.tmpdir(), 'bureau-wt-api');
  let mates = ['Léa'];
  const fq = fakeQuery();
  const events = [];
  const s = startRealSession({ ...agent, autonomy: 'auto' }, { onEvent: (e) => events.push(e), firstPrompt: 'Ta mission', queryImpl: fq, readRoots: () => [sibling], sharedWith: () => mates });
  await tick();
  assert.equal(fq.options.permissionMode, 'auto');
  const hook = fq.options.hooks.PreToolUse[0].hooks[0];
  const run = async (tool_name, tool_input) => (await hook({ hook_event_name: 'PreToolUse', tool_name, tool_input }, 'u1', { signal: new AbortController().signal })).hookSpecificOutput?.permissionDecision || null;
  // Les autres worktrees de la tâche ne se modifient jamais, quel que soit le mode.
  assert.equal(await run('Edit', { file_path: path.join(sibling, 'routes.js'), old_string: 'a', new_string: 'b' }), 'deny');
  // Ce qui sort du poste revient au chef.
  assert.equal(await run('Bash', { command: 'git push -u origin feat/x' }), 'ask');
  assert.equal(await run('Bash', { command: 'gh pr create --fill' }), 'ask');
  assert.equal(await run('Bash', { command: 'git -C ../api push' }), 'ask');
  // Worktree partagé : les commandes git qui changent le dépôt aussi ; les lectures passent.
  assert.equal(await run('Bash', { command: 'npm test && git commit -am wip' }), 'ask');
  assert.equal(await run('Bash', { command: 'git stash' }), 'ask');
  assert.equal(await run('Bash', { command: 'git log --oneline -5' }), null);
  assert.equal(await run('Bash', { command: 'git status' }), null);
  assert.equal(await run('Edit', { file_path: path.join(agent.worktreePath, 'a.js') }), null);
  // Seul dans son worktree : il peut committer ; le push reste soumis au chef.
  mates = [];
  assert.equal(await run('Bash', { command: 'git commit -m fini' }), null);
  assert.equal(await run('Bash', { command: 'git push' }), 'ask');

  // En mode auto, « Toujours » n'offre jamais de redescendre en « accepter les modifications ».
  fq.options.canUseTool('Bash', { command: 'docker compose up' }, { signal: new AbortController().signal, suggestions: [
    { type: 'setMode', mode: 'acceptEdits', destination: 'session' },
    { type: 'addRules', behavior: 'allow', rules: [{ toolName: 'Bash', ruleContent: 'docker compose:*' }], destination: 'session' },
  ] });
  const req = events.find((e) => e.type === 'waiting').request;
  assert.doesNotMatch(req.alwaysLabel, /modifications de fichiers/);
  assert.match(req.alwaysLabel, /docker compose/);
  s.close();
});

test('Chrome : --chrome seulement pour un membre qui y a accès, consignes adaptées, état annoncé au démarrage', async () => {
  const { teamPrompt } = await import('./session-real.js');
  const sans = start();
  await tick();
  assert.equal(sans.fq.options.extraArgs, undefined);
  assert.doesNotMatch(sans.fq.options.systemPrompt.append, /Chrome/);
  sans.s.close();

  const fq = fakeQuery();
  const events = [];
  const s = startRealSession({ ...agent, chrome: true }, { onEvent: (e) => events.push(e), firstPrompt: 'Ta mission', queryImpl: fq });
  await tick();
  assert.deepEqual(fq.options.extraArgs, { chrome: null });
  assert.match(teamPrompt({ ...agent, chrome: true }, null), /navigateur Chrome du chef/);
  fq.emit({ type: 'system', subtype: 'init', session_id: 's1', apiKeySource: 'none', permissionMode: 'default', mcp_servers: [] });
  fq.emit({ type: 'system', subtype: 'init', session_id: 's1', apiKeySource: 'none', permissionMode: 'default', mcp_servers: [{ name: 'claude-in-chrome', status: 'connected' }] });
  await tick();
  assert.deepEqual(events.filter((e) => e.type === 'started').map((e) => e.chrome), ['absent', 'connected']);
  s.close();
});

test('Chrome : regarder la page passe toujours ; en mode auto, agir hors d’une page locale revient au chef', async () => {
  const { chromeGuard, localUrl } = await import('./session-real.js');
  assert.ok(localUrl('http://localhost:5173/panier'));
  assert.ok(localUrl('localhost:3000'));
  assert.ok(localUrl('http://127.0.0.1:8080'));
  assert.ok(localUrl('http://[::1]:4330/'));
  assert.ok(!localUrl('https://mail.google.com'));
  assert.ok(!localUrl('http://localhost.evil.com'));
  assert.ok(!localUrl('file:///C:/secret.txt'));
  assert.ok(!localUrl('back'));
  const C = 'mcp__claude-in-chrome__';
  const tabs = new Map();
  // Une action dans un lot suffit à tout soumettre au chef.
  assert.ok(chromeGuard(`${C}browser_batch`, { actions: [{ name: 'computer', input: { action: 'screenshot', tabId: 1 } }, { name: 'computer', input: { action: 'left_click', tabId: 9 } }] }, tabs));

  const fq = fakeQuery();
  const events = [];
  const s = startRealSession({ ...agent, autonomy: 'auto', chrome: true }, { onEvent: (e) => events.push(e), firstPrompt: 'Ta mission', queryImpl: fq });
  await tick();
  const hook = fq.options.hooks.PreToolUse[0].hooks[0];
  const run = async (tool, input) => (await hook({ tool_name: `${C}${tool}`, tool_input: input }, 'u', {})).hookSpecificOutput?.permissionDecision || null;
  assert.equal(await run('computer', { action: 'screenshot', tabId: 1 }), null);
  assert.equal(await run('read_page', { tabId: 1 }), null);
  // Onglet inconnu ou site extérieur : au chef. Page locale : au classificateur.
  assert.equal(await run('computer', { action: 'left_click', coordinate: [10, 10], tabId: 1 }), 'ask');
  assert.equal(await run('navigate', { url: 'https://mail.google.com', tabId: 1 }), 'ask');
  assert.equal(await run('form_input', { ref: 'x', value: 'a', tabId: 1 }), 'ask');
  assert.equal(await run('navigate', { url: 'http://localhost:5173', tabId: 1 }), null);
  assert.equal(await run('computer', { action: 'left_click', coordinate: [10, 10], tabId: 1 }), null);
  assert.equal(await run('javascript_tool', { text: 'document.title', tabId: 1 }), null);
  assert.equal(await run('navigate', { url: 'back', tabId: 1 }), 'ask');
  assert.equal(await run('computer', { action: 'type', text: 'x', tabId: 1 }), 'ask');
  // Les lectures sont acceptées sans passer par le chef ; une action lui est présentée lisiblement.
  assert.deepEqual(await fq.options.canUseTool(`${C}get_page_text`, { tabId: 1 }, { signal: new AbortController().signal }), { behavior: 'allow', updatedInput: { tabId: 1 } });
  fq.options.canUseTool(`${C}computer`, { action: 'type', text: 'bonjour', tabId: 1 }, { signal: new AbortController().signal });
  const req = events.find((e) => e.type === 'waiting').request;
  assert.deepEqual([req.tool, req.detail], ['Chrome', 'Tape « bonjour »']);
  s.close();

  // Hors du mode auto, le bureau ne s'en mêle pas : Claude Code demande au chef comme d'habitude.
  const ask = start();
  await tick();
  const h = ask.fq.options.hooks.PreToolUse[0].hooks[0];
  assert.deepEqual(await h({ tool_name: `${C}navigate`, tool_input: { url: 'https://example.com', tabId: 1 } }, 'u', {}), {});
  ask.s.close();
});

test('Chrome côté bureau : alerte si Claude Code ne le branche pas, accès changé seulement hors du travail', async () => {
  const { o, dataDir } = await office();
  o.data.agents.push({ id: 'm1', name: 'Zoé', projectId: 'p', taskId: 't', worktreeId: 'w', slot: 0, branch: 'feat/x', worktreePath: os.tmpdir(), role: 'poly', autonomy: 'ask', chrome: true, mission: 'm', state: 'working', action: '…', request: null, requests: [], cost: 0, sessionId: null, mode: 'real' });
  const a = o.data.agents[0];
  const toasts = [];
  o.on('toast', (t) => toasts.push(t));
  o.onSessionEvent('m1', { type: 'started', sessionId: 's', chrome: 'absent' });
  o.onSessionEvent('m1', { type: 'started', sessionId: 's', chrome: 'absent' });
  assert.match(a.chromeWarning, /n’a pas branché Chrome pour Zoé/);
  assert.equal(toasts.length, 1, 'une seule alerte pour la même situation');
  o.onSessionEvent('m1', { type: 'started', sessionId: 's', chrome: 'connected' });
  assert.equal(a.chromeWarning, null);

  // En plein travail : refusé. Au repos : la session se ferme, la prochaine consigne la relance avec le nouvel accès.
  await assert.rejects(o.setChrome('m1', false), /en plein travail/);
  assert.equal(a.chrome, true);
  a.state = 'idle';
  let closed = 0;
  o.sessions.set('m1', { isTurnActive: () => false, closeAndWait: async () => { closed++; }, close() {} });
  await o.setChrome('m1', false);
  assert.equal(a.chrome, false);
  assert.equal(closed, 1);
  assert.ok(!o.sessions.has('m1'));
  // Sans accès, aucune alerte, quel que soit l'état annoncé.
  o.onSessionEvent('m1', { type: 'started', sessionId: 's', chrome: 'absent' });
  assert.equal(a.chromeWarning, null);
  await o.shutdown();
  await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

test('référent : ses outils (serveur bureau), chaque recrutement soumis au chef sauf « Toujours », consignes adaptées', async () => {
  const { teamPrompt, RECRUIT_TOOL } = await import('./session-real.js');
  const calls = [];
  const team = { state: () => 'état', recruit: async (a) => { calls.push(a); return 'ok'; }, talk: async () => 'ok', report: () => 'cr' };
  // Un membre ordinaire n'a pas ces outils.
  const plain = start({ team: null });
  await tick();
  assert.equal(plain.fq.options.mcpServers, undefined);
  plain.s.close();

  const fq = fakeQuery();
  const events = [];
  const lead = { ...agent, referent: true, autonomy: 'auto' };
  const s = startRealSession(lead, { onEvent: (e) => events.push(e), firstPrompt: 'Ta mission', queryImpl: fq, team });
  await tick();
  assert.deepEqual(Object.keys(fq.options.mcpServers), ['bureau']);
  assert.match(fq.options.systemPrompt.append, /Tu es le référent de cette tâche/);
  const hook = fq.options.hooks.PreToolUse[0].hooks[0];
  const run = async (tool, input = {}) => (await hook({ tool_name: tool, tool_input: input }, 'u', {})).hookSpecificOutput?.permissionDecision || null;
  assert.equal(await run('mcp__bureau__equipe'), 'allow');
  assert.equal(await run('mcp__bureau__consigne', { membre: 'Hugo', texte: 'x' }), 'allow');
  // Même en mode auto, un recrutement revient au chef.
  assert.equal(await run(RECRUIT_TOOL, { depot: 'front', mission: 'm' }), 'ask');
  assert.deepEqual(await fq.options.canUseTool('mcp__bureau__compte_rendu', { membre: 'Hugo' }, { signal: new AbortController().signal }), { behavior: 'allow', updatedInput: { membre: 'Hugo' } });
  const answer = fq.options.canUseTool(RECRUIT_TOOL, { depot: 'front', mission: 'Ajouter la route', profil: 'junior' }, { signal: new AbortController().signal, suggestions: [] });
  const req = events.find((e) => e.type === 'waiting').request;
  assert.equal(req.tool, 'Recrutement');
  assert.match(req.detail, /Junior rapide \(Haiku\) sur front : Ajouter la route/);
  assert.deepEqual([req.noAlways, req.alwaysLabel], [false, 'Le laisser recruter sans te demander jusqu’à la fin de sa session']);
  // « Toujours » : les recrutements suivants passent sans demander, jusqu'à la fin de sa session.
  s.decide(req.id, 'always');
  assert.equal((await answer).behavior, 'allow');
  assert.equal(await run(RECRUIT_TOOL, { depot: 'front', mission: 'm2' }), null);
  s.close();

  // Sans worktree : il supervise, lit tous les worktrees de la tâche, n'en modifie aucun.
  const front = path.join(os.tmpdir(), 'bureau-wt-front');
  const sup = startRealSession({ ...lead, worktreeId: null, branch: null, worktreePath: path.join(os.tmpdir(), 'bureau-notes') }, { onEvent: () => {}, firstPrompt: 'x', queryImpl: fakeQuery(), team, readRoots: () => [front], context: { task: { name: 'Favoris' }, siblings: [{ project: 'front', branch: 'feat/fav', path: front, members: ['Hugo'] }] } });
  sup.close();
  const supText = teamPrompt({ ...lead, worktreeId: null }, { task: { name: 'Favoris' }, siblings: [{ project: 'front', branch: 'feat/fav', path: front, members: ['Hugo'] }] });
  assert.match(supText, /Tu supervises la tâche « Favoris »/);
  assert.match(supText, /Tu peux tous les lire/);
  assert.match(supText, /- front \(branche feat\/fav\)/);
  assert.match(supText, /Tout changement de code passe par une recrue/);
  assert.doesNotMatch(supText, /Tu ne modifies que ce worktree/);
  const fq2 = fakeQuery();
  const s2 = startRealSession({ ...lead, worktreeId: null, branch: null, worktreePath: path.join(os.tmpdir(), 'bureau-notes') }, { onEvent: () => {}, firstPrompt: 'x', queryImpl: fq2, team, readRoots: () => [front] });
  await tick();
  const hook2 = fq2.options.hooks.PreToolUse[0].hooks[0];
  const out2 = await hook2({ tool_name: 'Edit', tool_input: { file_path: path.join(front, 'a.js'), old_string: 'a', new_string: 'b' } }, 'u', {});
  assert.equal(out2.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(out2.hookSpecificOutput.permissionDecisionReason, /Tu es le référent : tu lis les worktrees/);
  // Mode auto : ses commandes git qui changeraient un dépôt te reviennent, même sans collègue.
  assert.equal((await hook2({ tool_name: 'Bash', tool_input: { command: `git -C ${front} commit -am x` } }, 'u', {})).hookSpecificOutput.permissionDecision, 'ask');
  assert.deepEqual(await hook2({ tool_name: 'Bash', tool_input: { command: `git -C ${front} log --oneline` } }, 'u', {}), {});
  assert.deepEqual(await fq2.options.canUseTool('Read', { file_path: path.join(front, 'a.js') }, { signal: new AbortController().signal }), { behavior: 'allow', updatedInput: { file_path: path.join(front, 'a.js') } });
  s2.close();

  // La recrue sait qui lui a confié sa mission.
  assert.match(teamPrompt(agent, { lead: 'Léa' }), /C’est Léa, le référent de la tâche, qui t’a confié cette mission/);
  assert.doesNotMatch(teamPrompt(agent, null), /référent/);
});

test('référent côté bureau : les nouvelles de ses recrues, regroupées et remises quand il est disponible', async () => {
  const { o, dataDir } = await office();
  const base = { projectId: 'p', taskId: 't', worktreeId: 'w', branch: 'feat/x', worktreePath: os.tmpdir(), role: 'poly', autonomy: 'ask', state: 'working', action: '…', request: null, requests: [], cost: 0, sessionId: null, mode: 'simulated' };
  o.data.agents.push({ ...base, id: 'lead', name: 'Léa', slot: 6, referent: true, mission: 'Organiser' });
  o.data.agents.push({ ...base, id: 'r1', name: 'Hugo', slot: 0, leadId: 'lead', mission: 'Tests' });
  o.data.agents.push({ ...base, id: 'r2', name: 'Inès', slot: 1, mission: 'Doc' });
  const lead = o.data.agents[0];
  const sent = [];
  o.instruct = async (id, text, opts) => { sent.push({ id, text, opts }); };
  o.onSessionEvent('r1', { type: 'done', summary: 'Tests écrits', report: 'Détails' });
  o.onSessionEvent('r1', { type: 'error', kind: 'limit', message: 'Limite atteinte' });
  o.onSessionEvent('r1', { type: 'waiting', request: { id: 'q1', tool: 'Question', detail: 'Quel format ?', questions: [{ question: 'CSV ou JSON ?' }] } });
  o.onSessionEvent('r1', { type: 'waiting', request: { id: 'p1', tool: 'Commande', detail: 'npm test' } });
  // Une recrue du chef : son référent n'en entend pas parler.
  o.onSessionEvent('r2', { type: 'done', summary: 'Doc faite' });
  assert.equal(o.leadNews.get('lead').length, 2, 'une fin de tour et une question ; ni la limite, ni la permission');
  // Le référent attend une décision du chef : un message y répondrait à sa place, les nouvelles attendent.
  lead.requests = [{ id: 'x', tool: 'Recrutement' }];
  await o.flushLead('lead');
  assert.equal(sent.length, 0);
  lead.requests = [];
  lead.pausedFor = 'En pause à ta demande';
  await o.flushLead('lead');
  assert.equal(sent.length, 0);
  lead.pausedFor = null;
  await o.flushLead('lead');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].opts.via, 'bureau');
  assert.match(sent[0].text, /Hugo a terminé : Tests écrits/);
  assert.match(sent[0].text, /Hugo pose une question .*CSV ou JSON \?/);
  assert.ok(!o.leadNews.has('lead'));
  // Ses recrues ne prennent ses consignes que si personne n'attend la décision du chef.
  const r1 = o.data.agents.find((a) => a.id === 'r1');
  r1.requests = [{ id: 'p1', tool: 'Commande', detail: 'npm test' }];
  r1.request = r1.requests[0];
  await assert.rejects(o.teamTalk('lead', 'hugo', 'Continue'), /attend une décision du chef \(npm test\)/);
  r1.requests = [];
  await o.teamTalk('lead', 'hugo', 'Continue');
  assert.deepEqual([sent[1].id, sent[1].opts.via, sent[1].opts.from], ['r1', 'referent', 'Léa']);
  assert.match(sent[1].text, /^Message de Léa, ton référent :\nContinue/);
  for (const t of o.leadTimers.values()) clearTimeout(t);
  await o.shutdown();
  await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

test('changer de mode en cours de session : demandé à Claude Code, et c’est le mode qu’il annonce qui compte', async () => {
  const { fq, events, s } = start();
  await tick();
  assert.equal(fq.options.permissionMode, 'default');
  // Commandes git en mode normal : le bureau ne s'en mêle pas (le chef voit déjà chaque commande).
  const hook = fq.options.hooks.PreToolUse[0].hooks[0];
  assert.deepEqual(await hook({ tool_name: 'Bash', tool_input: { command: 'git push' } }, 'u', {}), {});
  assert.equal(await s.setMode('auto'), 'auto');
  assert.deepEqual(fq.modes, ['auto']);
  assert.equal(events.filter((e) => e.type === 'mode').at(-1).mode, 'auto');
  assert.equal((await hook({ tool_name: 'Bash', tool_input: { command: 'git push' } }, 'u', {})).hookSpecificOutput.permissionDecision, 'ask');
  // Mode auto indisponible : Claude Code annonce le mode normal pendant l'appel ; il n'est pas écrasé.
  fq.onSetMode = () => fq.emit({ type: 'system', subtype: 'status', permissionMode: 'default' });
  assert.equal(await s.setMode('auto'), 'default');
  assert.equal(events.filter((e) => e.type === 'mode').at(-1).mode, 'default');
  s.close();
});

test('mode auto côté bureau : alerte s’il n’est pas appliqué, changement d’autonomie à chaud ou au prochain démarrage', async () => {
  const { o, dataDir } = await office();
  o.data.agents.push({ id: 'm1', name: 'Zoé', projectId: 'p', taskId: 't', worktreeId: 'w', slot: 0, branch: 'feat/x', worktreePath: os.tmpdir(), role: 'poly', autonomy: 'auto', mission: 'm', state: 'working', action: '…', request: null, requests: [], cost: 0, sessionId: null, mode: 'real', liveMode: null });
  const a = o.data.agents[0];
  const toasts = [];
  o.on('toast', (t) => toasts.push(t));
  o.onSessionEvent('m1', { type: 'started', sessionId: 's', mode: 'default' });
  assert.match(a.modeWarning, /mode auto n’est pas appliqué pour Zoé/);
  o.onSessionEvent('m1', { type: 'mode', mode: 'default' });
  assert.equal(toasts.length, 1, 'une seule alerte pour la même situation');
  o.onSessionEvent('m1', { type: 'mode', mode: 'auto' });
  assert.equal(a.modeWarning, null);
  // Un passage en plan (Claude Code peut y entrer de lui-même) n'est pas une alerte.
  o.onSessionEvent('m1', { type: 'mode', mode: 'plan' });
  assert.equal(a.modeWarning, null);

  // Sans session : la nouvelle autonomie vaudra au prochain démarrage, et l'ancien mode est oublié.
  a.liveMode = 'default';
  await o.setAutonomy('m1', 'plan');
  assert.deepEqual([a.autonomy, a.liveMode, a.modeWarning], ['plan', null, null]);
  await assert.rejects(o.setAutonomy('m1', 'bypass'), /Autonomie inconnue/);
  // Avec une session : le mode est demandé tout de suite à Claude Code.
  const asked = [];
  o.sessions.set('m1', { setMode: async (x) => { asked.push(x); }, close() {} });
  await o.setAutonomy('m1', 'auto');
  assert.deepEqual(asked, ['auto']);
  assert.equal(a.autonomy, 'auto');
  // Claude Code refuse : l'autonomie revient à la précédente, et le chef le sait.
  o.sessions.set('m1', { setMode: async () => { throw new Error('mode refusé'); }, close() {} });
  await assert.rejects(o.setAutonomy('m1', 'edits'), /n’a pas pu changer le mode de Zoé : mode refusé/);
  assert.equal(a.autonomy, 'auto');
  o.sessions.clear();
  await o.shutdown();
  await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

test('journal : texte complet de Claude, étapes notées, et liste de tâches suivie (TodoWrite, puis TaskCreate / TaskUpdate)', async () => {
  const { fq, events, s } = start();
  await tick();
  fq.emit({ type: 'assistant', message: { content: [
    { type: 'text', text: 'Je regarde le projet.\n\n## Plan\n- lire\n- modifier' },
    { type: 'tool_use', id: 't1', name: 'TodoWrite', input: { todos: [{ content: 'Lire le code', activeForm: 'Lit le code', status: 'in_progress' }, { content: 'Modifier', activeForm: 'Modifie', status: 'pending' }] } },
    { type: 'tool_use', id: 't2', name: 'Read', input: { file_path: path.join(agent.worktreePath, 'README.md') } },
  ] } });
  await tick();
  const said = events.find((e) => e.type === 'said');
  assert.match(said.text, /## Plan\n- lire/);
  const plan = events.find((e) => e.type === 'plan');
  assert.deepEqual(plan.todos.map((t) => [t.text, t.status]), [['Lire le code', 'in_progress'], ['Modifier', 'pending']]);
  // La liste de tâches n'est pas une étape de travail ; la lecture, si.
  const working = events.filter((e) => e.type === 'working');
  assert.deepEqual(working.map((e) => e.log ?? null), [null, null, 'step']);

  // Versions récentes : TaskCreate (l'identifiant arrive avec le résultat), puis TaskUpdate.
  fq.emit({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'c1', name: 'TaskCreate', input: { subject: 'Écrire les tests', description: '…', activeForm: 'Écrit les tests' } }] } });
  fq.emit({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'c1', content: 'Task #7 created successfully' }] }, tool_use_result: { task: { id: '7', subject: 'Écrire les tests' } } });
  fq.emit({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'u1', name: 'TaskUpdate', input: { taskId: '7', status: 'in_progress' } }] } });
  await tick();
  const last = events.filter((e) => e.type === 'plan').pop();
  assert.deepEqual(last.todos.at(-1), { id: '7', text: 'Écrire les tests', active: 'Écrit les tests', status: 'in_progress' });
  s.close();
});

test('journal côté bureau : demande, décision, message final sans doublon, consigne et liste de tâches', async () => {
  const { o, dataDir } = await office();
  o.data.agents.push({ id: 'm1', name: 'Zoé', projectId: 'p', taskId: 't', worktreeId: 'w', slot: 0, branch: 'feat/x', worktreePath: os.tmpdir(), role: 'poly', autonomy: 'ask', mission: 'm', state: 'working', action: '…', request: null, requests: [], cost: 0, sessionId: null, mode: 'real' });
  const a = o.data.agents[0];
  const logs = [];
  o.on('log', (l) => logs.push(l));
  o.onSessionEvent('m1', { type: 'said', text: 'Je lance les tests.' });
  o.onSessionEvent('m1', { type: 'working', action: 'Lance les tests', log: 'step' });
  o.onSessionEvent('m1', { type: 'working', action: 'Je lance les tests.' });
  o.onSessionEvent('m1', { type: 'plan', todos: [{ text: 'Tester', active: 'Teste', status: 'completed' }] });
  assert.equal(a.todos.length, 1);
  o.onSessionEvent('m1', { type: 'waiting', request: { id: 'r1', tool: 'Commande', detail: 'npm test', full: 'npm test', why: 'Vérifier' } });
  const decided = [];
  o.sessions.set('m1', { decide: (rid, d) => { decided.push([rid, d]); return true; }, pendingIds: () => ['r1'], talk() {}, close() {} });
  o.decide('m1', 'r1', 'approve');
  o.onSessionEvent('m1', { type: 'said', text: 'Tout passe.' });
  o.onSessionEvent('m1', { type: 'done', summary: 'Tout passe.', report: 'Tout passe.' });
  // Le compte rendu est déjà son dernier message : il n'est pas répété dans la fin du tour.
  assert.deepEqual(logs.map((l) => l.entry.kind), ['say', 'step', 'ask', 'decision', 'say', 'end']);
  assert.equal(logs.at(-1).entry.report, undefined);
  assert.equal(logs[3].entry.decision, 'approve');
  assert.ok(logs.every((l) => l.id === 'm1'));
  // Une consigne : notée avec son texte d'origine ; la liste de tâches terminée appartient au tour précédent.
  o.sessions.set('m1', { decide: () => false, pendingIds: () => [], talk() {}, close() {} });
  await o.talk('m1', 'Ajoute un test', undefined, 'relance');
  assert.deepEqual([logs.at(-1).entry.kind, logs.at(-1).entry.via, logs.at(-1).entry.text], ['chef', 'relance', 'Ajoute un test']);
  assert.equal(a.todos, null);
  assert.ok(a.turnAt > 0);
  // Une erreur garde son détail dans le journal.
  o.onSessionEvent('m1', { type: 'error', message: 'Échec', kind: null, report: 'stack…' });
  assert.equal(logs.at(-1).entry.report, 'stack…');
  const all = await o.conversation('m1');
  assert.equal(all.length, logs.length);
  await assert.rejects(o.conversation('inconnu'), /introuvable/);
  o.sessions.clear();
  await o.shutdown();
  await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

test('membre d’une version sans historique : son journal commence par sa mission et son dernier message, une seule fois', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-data-'));
  const old = { id: 'm1', name: 'Zoé', projectId: 'p', taskId: 't', worktreeId: 'w', slot: 0, branch: 'feat/x', worktreePath: os.tmpdir(), role: 'poly', autonomy: 'ask', mission: 'Ajouter un export', state: 'done', action: 'Export ajouté', summary: 'Export ajouté', report: 'Export ajouté\n\n## Détails', cost: 0, sessionId: null, mode: 'simulated', createdAt: '2026-11-01T10:00:00.000Z' };
  await fs.writeFile(path.join(dataDir, 'bureau.json'), JSON.stringify({ projects: [], tasks: [], agents: [old], cost: {} }));
  for (let i = 0; i < 2; i++) {
    const o = new Office({ dataDir, forceMode: 'simulated' });
    await o.init();
    const c = await o.conversation('m1');
    assert.deepEqual(c.map((e) => e.kind), ['chef', 'info', 'say', 'end']);
    assert.equal(c[0].t, Date.parse(old.createdAt));
    assert.equal(c[2].text, old.report);
    await o.shutdown();
  }
  await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

test('question de Claude (AskUserQuestion) : le chef choisit une réponse, ou le laisse choisir', async () => {
  const { fq, events, s } = start();
  await tick();
  const input = { questions: [{ question: 'Quel format de date ?', header: 'Dates', multiSelect: false, options: [{ label: 'JJ/MM/AAAA', description: 'Format français' }, { label: 'ISO 8601', description: 'AAAA-MM-JJ' }] }] };
  const pendingAnswer = fq.options.canUseTool('AskUserQuestion', input, { signal: new AbortController().signal, suggestions: [] });
  await tick();
  const req = events.find((e) => e.type === 'waiting').request;
  assert.equal(req.tool, 'Question');
  assert.equal(req.noAlways, true);
  assert.deepEqual(req.questions[0].options.map((o) => o.label), ['JJ/MM/AAAA', 'ISO 8601']);
  assert.equal(s.answer(req.id, { 'Autre question ?': 'x' }), false, 'une réponse sans question connue ne part pas');
  assert.equal(s.answer(req.id, { 'Quel format de date ?': 'ISO 8601' }), true);
  const res = await pendingAnswer;
  assert.equal(res.behavior, 'allow');
  assert.deepEqual(res.updatedInput.answers, { 'Quel format de date ?': 'ISO 8601' });
  assert.equal(res.updatedInput.questions, input.questions);
  // Le laisser choisir : refus avec la consigne de prendre l'option la plus raisonnable.
  const second = fq.options.canUseTool('AskUserQuestion', input, { signal: new AbortController().signal, suggestions: [] });
  await tick();
  const req2 = events.filter((e) => e.type === 'waiting').pop().request;
  assert.equal(s.decide(req2.id, 'deny'), true);
  assert.match((await second).message, /te laisse choisir/);
  // Sans question exploitable : il la pose en texte.
  assert.match((await fq.options.canUseTool('AskUserQuestion', { questions: [] }, { signal: new AbortController().signal })).message, /en texte/);
  s.close();
});

test('question côté bureau : réponse notée, « autoriser » refusé, consigne libre envoyée comme réponse', async () => {
  const { o, dataDir } = await office();
  o.data.agents.push({ id: 'm1', name: 'Zoé', projectId: 'p', taskId: 't', worktreeId: 'w', slot: 0, branch: 'feat/x', worktreePath: os.tmpdir(), role: 'poly', autonomy: 'ask', mission: 'm', state: 'working', action: '…', request: null, requests: [], cost: 0, sessionId: null, mode: 'real' });
  const a = o.data.agents[0];
  const q = { question: 'Quel format ?', header: 'Format', multiSelect: false, options: [{ label: 'CSV', description: '' }, { label: 'JSON', description: '' }] };
  const calls = [];
  o.sessions.set('m1', {
    decide: (rid, d, note) => { calls.push(['decide', rid, d, note]); return true; },
    answer: (rid, ans) => { calls.push(['answer', rid, ans]); return true; },
    pendingIds: () => a.requests.map((r) => r.id), talk: (c) => calls.push(['talk', c]), close() {},
  });
  const logs = [];
  o.on('log', (l) => logs.push(l.entry));
  o.onSessionEvent('m1', { type: 'waiting', request: { id: 'q1', tool: 'Question', detail: q.question, questions: [q], noAlways: true } });
  assert.equal(a.state, 'waiting');
  assert.deepEqual(logs.at(-1).questions, [q]);
  assert.throws(() => o.decide('m1', 'q1', 'approve'), /te pose une question/);
  assert.throws(() => o.answer('m1', 'q1', { 'Quel format ?': '  ' }), /Choisis ou écris une réponse/);
  o.answer('m1', 'q1', { 'Quel format ?': 'JSON' });
  assert.deepEqual(calls.pop(), ['answer', 'q1', { 'Quel format ?': 'JSON' }]);
  assert.deepEqual([a.state, logs.at(-1).decision, logs.at(-1).answers], ['working', 'reply', { 'Quel format ?': 'JSON' }]);
  assert.throws(() => o.answer('m1', 'q1', { 'Quel format ?': 'JSON' }), /plus valable/);
  // Une consigne écrite pendant la question en devient la réponse, sans message en plus.
  o.onSessionEvent('m1', { type: 'waiting', request: { id: 'q2', tool: 'Question', detail: q.question, questions: [q], noAlways: true } });
  await o.talk('m1', 'Les deux, CSV d’abord');
  assert.deepEqual(calls.at(-1), ['answer', 'q2', { 'Quel format ?': 'Les deux, CSV d’abord' }]);
  assert.ok(!calls.some((c) => c[0] === 'talk'));
  assert.equal(a.state, 'working');
  // Le laisser choisir.
  o.onSessionEvent('m1', { type: 'waiting', request: { id: 'q3', tool: 'Question', detail: q.question, questions: [q], noAlways: true } });
  o.decide('m1', 'q3', 'deny');
  assert.equal(logs.at(-1).decision, 'free');
  o.sessions.clear();
  await o.shutdown();
  await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

// ---------- Son contexte : jauge, pause café, repartir à neuf ----------
// Faux query() qui sait aussi lire le contexte (getContextUsage), avec le pourcentage que le test choisit.
function contextQuery(reads, usage) {
  const fq = fakeQuery();
  const wrap = (opts) => Object.assign(fq(opts), { getContextUsage: async (o) => { reads.push(o); return usage(); } });
  return { fq, wrap };
}

test('contexte : relu sans requête au modèle après chaque tour ; la pause café n’est pas un tour de travail', async () => {
  // Un CLI qui ne sait pas lire son contexte : rien n'est lu, rien ne casse.
  const old = start();
  await tick();
  old.fq.emit(result([old.fq.inputs[0].uuid]));
  await tick();
  assert.ok(!old.types().includes('context'));
  assert.equal(old.types().filter((t) => t === 'done').length, 1);
  old.s.close();

  const reads = [];
  let pct = 41;
  const { fq, wrap } = contextQuery(reads, () => ({ totalTokens: pct * 2000, maxTokens: 180000, rawMaxTokens: 200000, percentage: pct }));
  const events = [];
  const s = startRealSession(agent, { onEvent: (e) => events.push(e), firstPrompt: 'Ta mission', queryImpl: wrap });
  await tick();
  fq.emit({ type: 'system', subtype: 'init', session_id: 'sess-c', apiKeySource: 'none', permissionMode: 'default' });
  fq.emit(result([fq.inputs[0].uuid], { result: 'Mon compte rendu' }));
  await tick();
  // Lu en « summary » : sans le comptage par catégorie, qui interrogerait l'API.
  assert.deepEqual(reads, [{ detail: 'summary' }]);
  assert.deepEqual(events.find((e) => e.type === 'context'), { type: 'context', pct: 41, tokens: 82000, max: 200000 });

  // La pause café : /compact, avec ce que le résumé doit garder ; ni « working », ni compte rendu.
  pct = 12;
  assert.equal(s.compact(), true);
  await tick();
  const cu = fq.inputs[1];
  assert.match(cu.message.content, /^\/compact /);
  assert.equal(s.isTurnActive(), true);
  const from = events.length;
  fq.emit({ type: 'system', subtype: 'status', status: 'compacting' });
  fq.emit({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'manual', pre_tokens: 82000, post_tokens: 9000 } });
  fq.emit(result([cu.uuid], { result: '' }));
  await tick();
  const after = events.slice(from).map((e) => e.type);
  assert.ok(!after.includes('working') && !after.includes('done') && !after.includes('error'), after.join(','));
  assert.deepEqual(events.filter((e) => e.type === 'compacting').map((e) => e.on), [true, false]);
  const c = events.find((e) => e.type === 'compacted');
  assert.deepEqual([c.ok, c.before, c.after], [true, 82000, 9000]);
  assert.equal(events.filter((e) => e.type === 'context').at(-1).pct, 12);
  assert.equal(s.isTurnActive(), false);

  // Une compaction automatique en plein travail reste affichée comme avant.
  s.talk('Continue');
  await tick();
  fq.emit({ type: 'system', subtype: 'status', status: 'compacting' });
  await tick();
  assert.equal(events.at(-1).type, 'working');
  assert.match(events.at(-1).action, /Résume la conversation/);
  fq.emit(result([fq.inputs[2].uuid]));
  await tick();
  assert.equal(events.filter((e) => e.type === 'compacting').at(-1).on, false);

  // Sans compact_boundary, la pause café a échoué : le message de Claude Code est rapporté.
  s.compact();
  await tick();
  fq.emit(result([fq.inputs[3].uuid], { result: 'Not enough messages to compact.' }));
  await tick();
  const failed = events.filter((e) => e.type === 'compacted').at(-1);
  assert.deepEqual([failed.ok, failed.message], [false, 'Not enough messages to compact.']);
  s.close();
});

test('contexte côté bureau : jauge gardée, pause café seulement au repos, sans toucher à son compte rendu', async () => {
  const { o, dataDir } = await office();
  o.data.agents.push({ id: 'c1', name: 'Lou', projectId: 'p', taskId: 't', worktreeId: 'w', slot: 0, branch: 'feat/x', worktreePath: os.tmpdir(), role: 'poly', autonomy: 'ask', mission: 'm', state: 'working', action: '…', request: null, requests: [], cost: 0, sessionId: 'sess', mode: 'real' });
  const a = o.data.agents[0];
  const seen = [];
  o.on('agent', (x) => seen.push(x));
  o.onSessionEvent('c1', { type: 'context', pct: 72, tokens: 144000, max: 200000 });
  assert.deepEqual([a.context.pct, a.context.tokens, a.context.max], [72, 144000, 200000]);
  assert.equal(seen.at(-1).context.pct, 72);
  const n = seen.length;
  o.onSessionEvent('c1', { type: 'context', pct: 72, tokens: 144000, max: 200000 });
  assert.equal(seen.length, n, 'la même mesure ne redessine rien');
  // Un tour plus tard, la même mesure dit quand il a appelé le modèle pour la dernière fois (cache de sa conversation).
  a.context.at -= 120000;
  const old = a.context.at;
  o.onSessionEvent('c1', { type: 'context', pct: 72, tokens: 144000, max: 200000 });
  assert.ok(a.context.at > old);
  assert.equal(seen.length, n + 1);

  // En plein travail : refusé.
  await assert.rejects(o.compact('c1'), /en plein travail/);
  Object.assign(a, { state: 'done', summary: 'Fini', report: 'Mon compte rendu', action: 'Fini' });
  let compacts = 0;
  o.sessions.set('c1', { isTurnActive: () => false, compact: () => { compacts++; return true; }, close() {} });
  await o.compact('c1');
  assert.equal(compacts, 1);
  assert.equal(a.compacting, true);
  await o.compact('c1');
  assert.equal(compacts, 1, 'une seule pause café à la fois');
  await assert.rejects(o.freshStart('c1'), /en plein travail/);
  o.onSessionEvent('c1', { type: 'compacting', on: false });
  o.onSessionEvent('c1', { type: 'compacted', ok: true, before: 144000, after: 20000, more: false });
  assert.equal(a.compacting, false);
  assert.deepEqual([a.state, a.summary, a.report], ['done', 'Fini', 'Mon compte rendu']);
  const log = await o.conversation('c1');
  assert.ok(log.some((e) => e.kind === 'info' && /de 144 k à 20 k tokens/.test(e.text)), JSON.stringify(log));

  // Sans conversation à résumer : refusé, avec la marche à suivre.
  o.sessions.delete('c1');
  a.sessionId = null;
  await assert.rejects(o.compact('c1'), /pas de conversation à résumer/);
  o.sessions.clear();
  await o.shutdown();
  await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

test('repartir à neuf : session fermée, et la nouvelle conversation commence par où il en était', async () => {
  const { o, dataDir } = await office();
  o.data.agents.push({ id: 'f1', name: 'Max', projectId: 'p', taskId: 't', worktreeId: 'w', slot: 0, branch: 'feat/x', worktreePath: os.tmpdir(), role: 'poly', autonomy: 'ask', mission: 'm', state: 'done', summary: 'API faite', report: 'Routes : GET /api/favoris', action: 'API faite', request: null, requests: [], cost: 0.5, sessionId: '0f8fad5b-d9cb-469f-a165-70867728950e', sessionTotal: 0.5, mode: 'real', todos: [{ text: 'Écrire la route', status: 'completed' }, { text: 'Tester', status: 'pending' }], context: { pct: 88, tokens: 176000, max: 200000 } });
  const a = o.data.agents[0];
  let closed = 0;
  o.sessions.set('f1', { isTurnActive: () => false, closeAndWait: async () => { closed++; }, close() {} });
  await o.freshStart('f1');
  assert.equal(closed, 1);
  assert.ok(!o.sessions.has('f1'));
  assert.deepEqual([a.sessionId, a.sessionTotal, a.context], [null, 0, null]);
  assert.equal(a.cost, 0.5, 'son coût cumulé reste');
  assert.equal(a.handoff.report, 'Routes : GET /api/favoris');

  // La consigne suivante démarre une nouvelle session (sans reprise), avec le fil en tête.
  const starts = [];
  o.startSession = async (agent, opts) => { starts.push(opts); const s = { talk() {}, isTurnActive: () => true, close() {} }; o.sessions.set(agent.id, s); return s; };
  await o.talk('f1', 'Ajoute la pagination');
  assert.equal(starts.length, 1);
  assert.equal(starts[0].resume, undefined);
  const first = starts[0].firstPrompt;
  assert.match(first, /nouvelle conversation/);
  assert.match(first, /<compte_rendu>\nRoutes : GET \/api\/favoris\n<\/compte_rendu>/);
  assert.match(first, /- \[x\] Écrire la route\n- \[ \] Tester/);
  assert.match(first, /git status/);
  assert.match(first, /Message du chef :\nAjoute la pagination$/);
  assert.equal(a.handoff, null, 'le fil ne sert qu’une fois');
  const log = await o.conversation('f1');
  assert.equal(log.filter((e) => e.kind === 'chef').at(-1).text, 'Ajoute la pagination', 'le journal garde la consigne du chef telle quelle');
  o.sessions.clear();
  await o.shutdown();
  await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

test('closeTree (la veille) : la session se ferme sans bruit, ni erreur ni fin de session', async () => {
  const { fq, events, s } = start();
  await tick();
  fq.emit({ type: 'system', subtype: 'init', session_id: 'sess-1', apiKeySource: 'none', permissionMode: 'default' });
  await tick();
  const n = events.length;
  await s.closeTree();
  // Le processus disparaît (tué avec ce qu'il avait lancé) : ce n'est pas une erreur.
  fq.fail(new Error('process exited with code 1'));
  await tick();
  assert.deepEqual(events.slice(n).map((e) => e.type), []);
  assert.equal(s.pid(), null);
  await s.closeTree();
});
