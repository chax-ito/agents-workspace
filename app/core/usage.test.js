// Limites d'utilisation : formes réelles relevées sur un compte Team (novembre 2026), et garde-fou du bureau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { emptyLimits, fromUsage, fromRateLimit, probeUsage } from './usage.js';
import { Office } from './office.js';

const USAGE = {
  subscription_type: 'team', rate_limits_available: true,
  rate_limits: {
    five_hour: { utilization: 15, resets_at: '2026-11-13T18:40:00.234604+00:00' },
    seven_day: { utilization: 35, resets_at: '2026-11-15T03:00:00.234627+00:00' },
    seven_day_opus: null, seven_day_sonnet: null,
    extra_usage: { is_enabled: true, monthly_limit: 0, used_credits: 0, utilization: null, spend_limit_reached: false },
  },
};
const EVENT = { status: 'allowed', resetsAt: 1794595200, rateLimitType: 'five_hour', overageStatus: 'rejected', overageDisabledReason: 'member_zero_credit_limit', isUsingOverage: false,
  unifiedWindows: { five_hour: { utilization: 0.14, resetsAt: 1794595200, status: 'allowed' }, seven_day: { utilization: 0.35, resetsAt: 1794711600, status: 'allowed' } } };

test('page /usage : pourcentages, remises à zéro et usage supplémentaire plafonné', () => {
  const l = fromUsage(USAGE);
  assert.equal(l.available, true);
  assert.deepEqual(l.windows.map((w) => [w.key, w.label, w.pct]), [['five_hour', 'Session (5 h)', 15], ['seven_day', 'Semaine', 35]]);
  assert.equal(l.windows[0].resetsAt, Date.parse('2026-11-13T18:40:00Z'), 'arrondi à la minute');
  assert.equal(l.overage.possible, false);
  assert.match(l.overage.label, /plafond 0 \$/);
  assert.equal(fromUsage({ rate_limits_available: false, rate_limits: null }).available, false, 'clé API : pas de limite d’abonnement');
});

test('événement pendant le travail : utilisation 0-1 convertie en %, secondes en millisecondes', () => {
  const l = fromRateLimit(EVENT, fromUsage(USAGE));
  assert.deepEqual(l.windows.map((w) => [w.key, w.pct, w.status]), [['five_hour', 14, 'allowed'], ['seven_day', 35, 'allowed']]);
  assert.equal(l.windows[0].resetsAt, 1794595200 * 1000);
  assert.equal(l.overage.possible, false);
  assert.equal(l.overage.inUse, false);
  // Un CLI qui n'envoie que le champ « utilization » de la fenêtre concernée.
  const solo = fromRateLimit({ status: 'allowed_warning', rateLimitType: 'seven_day', utilization: 0.91, resetsAt: 1794711600 }, emptyLimits());
  assert.deepEqual(solo.windows.map((w) => [w.key, w.pct, w.status]), [['seven_day', 91, 'allowed_warning']]);
});

test('sonde /usage : lit la page puis ferme Claude Code, sans envoyer de message', async () => {
  let closed = false, prompts = 0;
  const fake = ({ prompt }) => {
    (async () => { for await (const _ of prompt) prompts++; })();
    return {
      [Symbol.asyncIterator]() { return this; },
      next: async () => (closed ? { done: true, value: undefined } : new Promise((r) => setTimeout(() => r({ done: closed, value: closed ? undefined : { type: 'keep_alive' } }), 20))),
      usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async () => USAGE,
      close() { closed = true; },
    };
  };
  assert.deepEqual(await probeUsage({ queryImpl: fake }), USAGE);
  assert.equal(closed, true);
  assert.equal(prompts, 0);
});

async function office(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-data-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 }));
  const o = new Office({ dataDir, forceMode: 'simulated' });
  await o.init();
  return { o, dataDir };
}
const member = (id, role, state = 'working') => ({ id, name: id, role, projectId: 'p', slot: 0, branch: id, worktreePath: os.tmpdir(), state, action: 'Lit', requests: [], mode: 'real', sessionId: `${id}-session` });
const fakeSession = (log, id) => ({ isTurnActive: () => true, pause: async () => { log.push(`pause ${id}`); return { interrupted: true, stillQueued: 1 }; }, close() { log.push(`close ${id}`); }, closeAndWait: async () => { log.push(`close ${id}`); } });

test('garde-fou : usage supplémentaire détecté → sessions fermées (même les consignes en file ne partent pas), plus rien jusqu’à la remise à zéro', async (t) => {
  const { o, dataDir } = await office(t);
  const log = [];
  o.data.agents.push(member('g1', 'poly'), member('g2', 'junior', 'done'));
  o.sessions.set('g1', fakeSession(log, 'g1'));
  o.sessions.set('g2', fakeSession(log, 'g2'));
  const toasts = [];
  o.on('toast', (m) => toasts.push(m));
  const resetsAt = Math.floor(Date.now() / 1000) + 3600;
  o.onSessionEvent('g1', { type: 'ratelimit', info: { status: 'rejected', rateLimitType: 'five_hour', resetsAt, overageStatus: 'allowed', isUsingOverage: true } });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(log.sort(), ['close g1', 'close g2'], 'fermées, pas seulement mises en pause');
  assert.equal(o.sessions.size, 0);
  assert.deepEqual(o.data.agents.map((a) => [a.state, a.action, a.sessionId]), [['idle', 'En pause : limite de l’abonnement atteinte', 'g1-session'], ['idle', 'En pause : limite de l’abonnement atteinte', 'g2-session']]);
  assert.equal(o.limits.block.until, Math.round(resetsAt / 60) * 60000);
  assert.match(toasts.join(' | '), /usage supplémentaire payant/);
  await assert.rejects(o.talk('g1', 'Continue'), /Limite de ton abonnement atteinte/);
  // Le blocage survit à un redémarrage.
  await o.flush();
  const again = new Office({ dataDir, forceMode: 'simulated' });
  await again.init();
  assert.equal(again.limits.block?.until, o.limits.block.until);
  await again.shutdown();
  // Une fois la remise à zéro passée, le blocage tombe, avec l'indication d'usage payant.
  o.limits.block.until = Date.now() - 1;
  assert.doesNotThrow(() => o.notBlocked('poly'));
  assert.equal(o.limits.block, null);
  assert.equal(o.limits.overage.inUse, false);
  await o.shutdown();
});

test('limite hebdomadaire d’un modèle : seuls les membres de ce profil s’arrêtent', async (t) => {
  const { o } = await office(t);
  const log = [];
  o.data.agents.push(member('opus', 'senior'), member('sonnet', 'poly'));
  o.sessions.set('opus', fakeSession(log, 'opus'));
  o.sessions.set('sonnet', fakeSession(log, 'sonnet'));
  o.onSessionEvent('opus', { type: 'ratelimit', info: { status: 'rejected', rateLimitType: 'seven_day_opus', resetsAt: Math.floor(Date.now() / 1000) + 86400 * 3 } });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(log, ['close opus']);
  assert.throws(() => o.notBlocked('senior'), /Limite/);
  assert.doesNotThrow(() => o.notBlocked('poly'));
  o.sessions.clear();
  await o.shutdown();
});

test('après une remise à zéro, un ancien « refusé » ne colore plus la jauge et ne prolonge pas un blocage', async (t) => {
  const old = fromRateLimit({ status: 'rejected', rateLimitType: 'seven_day_opus', utilization: 1, resetsAt: Math.floor(Date.now() / 1000) - 60 }, emptyLimits());
  const next = fromUsage({ rate_limits_available: true, rate_limits: { seven_day_opus: { utilization: 2, resets_at: new Date(Date.now() + 7 * 86400e3).toISOString() } } }, old);
  assert.equal(next.windows[0].status, null);
  const { o } = await office(t);
  o.limits = fromRateLimit({ status: 'rejected', rateLimitType: 'seven_day', utilization: 0.5, resetsAt: Math.floor(Date.now() / 1000) + 7 * 86400 }, emptyLimits());
  o.limits.windows[0].status = 'rejected'; // statut d'une autre période, resté en mémoire
  o.data.agents.push(member('x', 'poly'));
  const resetsAt = Math.floor(Date.now() / 1000) + 3600;
  o.onSessionEvent('x', { type: 'ratelimit', info: { status: 'rejected', rateLimitType: 'five_hour', resetsAt, unifiedWindows: { five_hour: { utilization: 1, resetsAt, status: 'rejected' } } } });
  assert.ok(o.limits.block.until <= Date.now() + 3600e3 + 60e3, 'bloqué jusqu’à la fin de la session de 5 h, pas une semaine');
  await o.shutdown();
});

test('avertissement d’approche de la limite : une seule fois par période', async (t) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-data-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5 }));
  const o = new Office({ dataDir, forceMode: 'simulated' });
  await o.init();
  o.data.agents.push({ id: 'w1', name: 'Tom', projectId: 'p', slot: 0, branch: 'b', worktreePath: os.tmpdir(), state: 'working', action: '', requests: [], mode: 'real' });
  const toasts = [];
  o.on('toast', (m) => toasts.push(m));
  const info = { status: 'allowed_warning', rateLimitType: 'seven_day', utilization: 0.9, resetsAt: 1794711600 };
  o.onSessionEvent('w1', { type: 'ratelimit', info });
  o.onSessionEvent('w1', { type: 'ratelimit', info });
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /« Semaine » de ton abonnement \(90 %\)/);
  await o.shutdown();
});
