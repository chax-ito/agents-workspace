import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contextOf, contextHtml, restHtml, hasConversation, fatigueOf, canRest, TIRED_FROM, CACHE_TTL, RELOAD_FROM, cacheState, warmLeft, since, reloadOf, reloadHint, reloadHtml, restNudge } from './fatigue.js';

const at = (pct, extra = {}) => ({ state: 'done', context: { pct, tokens: pct * 2000, max: 200000 }, ...extra });

test('paliers : humeur et gobelets selon le remplissage du contexte', () => {
  assert.equal(contextOf({ state: 'done' }), null, 'jamais mesuré : rien à montrer');
  const rows = [[5, 'Frais', 0], [30, 'En forme', 1], [49, 'En forme', 1], [50, 'Fatigué', 2], [70, 'Épuisé', 3], [85, 'À bout', 4], [104, 'À bout', 4]];
  for (const [pct, label, cups] of rows) {
    const c = contextOf(at(pct));
    assert.deepEqual([c.label, c.cups], [label, cups], `${pct} %`);
  }
  assert.equal(contextOf(at(72)).tokens, '144 k / 200 k tokens');
  assert.equal(contextOf({ context: { pct: 40 } }).tokens, null);
  assert.equal(contextOf(at(TIRED_FROM - 1)).tired, false);
  assert.equal(contextOf(at(TIRED_FROM)).tired, true);
});

test('fatigue : nulle jusqu’à 30 %, entière vers 90 %, jamais au-delà', () => {
  assert.equal(fatigueOf(10), 0);
  assert.equal(fatigueOf(30), 0);
  assert.equal(fatigueOf(60), 0.5);
  assert.equal(fatigueOf(90), 1);
  assert.equal(fatigueOf(120), 1);
});

test('jauge : la mesure et son humeur ; « pas encore mesuré » quand il a déjà une conversation', () => {
  assert.equal(contextHtml({ state: 'done' }), '', 'jamais lancé : rien');
  assert.match(contextHtml({ state: 'idle', sessionId: 'abc' }), /mesuré à la fin de son prochain tour/);
  assert.match(contextHtml(at(78)), /78 %/);
  assert.match(contextHtml(at(90, { compacting: true })), /Pause café : il résume/);
  assert.match(contextHtml({ state: 'idle', sessionId: 'abc', compacting: true }), /Pause café : il résume/, 'même sans mesure');
  assert.doesNotMatch(contextHtml(at(90, { compacting: true })), /data-act=/, 'rien à décider pendant la pause');
  assert.match(contextHtml({ state: 'done', handoff: { report: 'x' }, context: null }), /repart à neuf/);
});

test('jauge : repliée tant qu’il est frais, dépliée d’office quand il fatigue, avec ses deux façons de souffler', () => {
  const fresh = contextHtml(at(40));
  assert.match(fresh, /data-act="ctx" aria-expanded="false"/);
  assert.doesNotMatch(fresh, /data-act="compact"|Une pause café/);
  const tired = contextHtml(at(78));
  assert.match(tired, /data-act="ctx" aria-expanded="true"/);
  assert.match(tired, /Une pause café ou repartir à neuf/);
  assert.match(tired, /data-act="compact"[^>]*>☕ Pause café</);
  assert.match(tired, /156 k \/ 200 k tokens/, 'ses tokens, dépliée');
  assert.doesNotMatch(contextHtml(at(78), { open: false }), /data-act="compact"/, 'le chef peut la replier');
  assert.doesNotMatch(contextHtml(at(90, { state: 'working' })), /data-act="compact"/, 'pas d’office pendant son tour');
  const asked = contextHtml(at(20, { sessionId: 'abc' }), { open: true });
  assert.match(asked, /data-act="fresh"/, 'dépliée à la demande, quel que soit son contexte');
  assert.doesNotMatch(asked, /Une pause café ou/);
  assert.match(contextHtml({ state: 'idle', sessionId: 'abc' }, { open: true }), /data-act="compact"/, 'même jamais mesuré');
  assert.match(contextHtml(at(90, { state: 'working' }), { open: true }), /Possible quand il a fini son tour/);
  assert.match(contextHtml(at(78), { armed: true }), />Confirmer : repartir à neuf</);
});

test('actions : pause café et repartir à neuf dès qu’il a une conversation, grisés pendant son tour', () => {
  assert.equal(restHtml({ state: 'idle' }), '', 'pas encore de conversation');
  assert.equal(restHtml({ state: 'done', handoff: { report: 'x' }, sessionId: null }), '', 'repart déjà à neuf');
  const fresh = restHtml({ state: 'done', sessionId: 'abc' });
  assert.match(fresh, /data-act="compact"[^>]*>☕ Pause café</);
  assert.match(fresh, /data-act="fresh"[^>]*>↻ Repartir à neuf</);
  assert.doesNotMatch(fresh, /disabled|ctx-urge/, 'quel que soit son contexte, même jamais mesuré');
  assert.doesNotMatch(restHtml(at(20, { sessionId: 'abc' })), /ctx-urge/);
  assert.match(restHtml(at(78, { sessionId: 'abc' })), /ctx-urge/, 'mis en avant quand il fatigue');
  assert.match(restHtml(at(78), { armed: true }), /class="[^"]*armed[^"]*"[^>]*>Confirmer : repartir à neuf/);
  for (const state of ['working', 'waiting']) {
    const busy = restHtml(at(90, { state }), { armed: true });
    assert.equal(busy.match(/ disabled/g)?.length, 2, state);
    assert.doesNotMatch(busy, /ctx-urge|Confirmer/, state);
  }
  const resting = restHtml(at(90, { compacting: true }));
  assert.doesNotMatch(resting, /data-act=/);
  assert.match(resting, /disabled>☕ Pause café…/);
  assert.equal(hasConversation({ context: { pct: 3 } }), true);
  assert.equal(canRest({ state: 'error' }), true);
  assert.equal(canRest({ state: 'idle', compacting: true }), false);
});

// Son cache : chaud une heure après la fin de son dernier tour (context.at), puis expiré.
const NOW = 1_800_000_000_000;
const ago = (min, pct, extra = {}) => ({ name: 'Lina', state: 'done', sessionId: 'abc', context: { pct, tokens: pct * 3000, max: 300000, at: NOW - min * 60000 }, ...extra });

test('cache : chaud pendant une heure après son dernier tour, inconnu pendant son travail ou sans mesure', () => {
  assert.equal(cacheState(ago(10, 60), NOW), 'warm');
  assert.equal(cacheState(ago(59, 60), NOW), 'warm');
  assert.equal(cacheState(ago(60, 60), NOW), 'cold');
  assert.equal(cacheState(ago(10, 60, { state: 'working' }), NOW), null, 'il travaille : son cache sert déjà');
  assert.equal(cacheState(ago(90, 60, { handoff: { report: 'x' } }), NOW), null, 'il repart déjà à neuf');
  assert.equal(cacheState(at(60), NOW), null, 'mesure d’avant cette version');
  assert.equal(warmLeft(ago(15, 60), NOW), 45);
  assert.equal(warmLeft(ago(59.9, 60), NOW), 1, 'au moins une minute tant qu’il est chaud');
  assert.equal(warmLeft(ago(61, 60), NOW), 0);
  assert.equal(CACHE_TTL, 3600000);
});

test('durées : minutes, heures (avec les minutes au début), puis jours', () => {
  assert.equal(since(40 * 60000), '40 min');
  assert.equal(since(80 * 60000), '1 h 20');
  assert.equal(since(62 * 60000), '1 h', 'quelques minutes de plus ne comptent pas');
  assert.equal(since(200 * 60000), '3 h');
  assert.equal(since(26 * 3600000), '1 jour');
  assert.equal(since(50 * 3600000), '2 jours');
});

test('recharger sa conversation : seulement une longue conversation dont le cache a expiré, au repos', () => {
  const tokens = Math.ceil(RELOAD_FROM / 3000);
  assert.deepEqual(reloadOf(ago(90, 140), NOW), { tokens: 420000, idle: 90 * 60000 });
  assert.equal(reloadOf(ago(30, 140), NOW), null, 'cache encore chaud');
  assert.equal(reloadOf(ago(90, tokens - 1), NOW), null, 'conversation courte : peu de chose à recharger');
  assert.ok(reloadOf(ago(90, tokens), NOW));
  assert.equal(reloadOf(ago(90, 140, { state: 'waiting' }), NOW), null);
  assert.equal(reloadOf(ago(90, 140, { compacting: true }), NOW), null);
  assert.equal(reloadOf(ago(90, 140, { handoff: { report: 'x' } }), NOW), null, 'il repart déjà à neuf : rien à recharger');
  assert.equal(reloadOf({ ...ago(90, 140), context: { ...ago(90, 140).context, tokens: null } }, NOW), null);
  assert.equal(reloadHint(ago(30, 140), NOW), '');
  assert.match(reloadHint(ago(130, 140), NOW), /^Inactif depuis 2 h 10 : ton message rechargera toute sa conversation \(420 k tokens\)/);
  const warn = reloadHtml(ago(90, 140), reloadOf(ago(90, 140), NOW));
  assert.match(warn, /Inactif depuis 1 h 30/);
  assert.match(warn, /420 k tokens/);
  for (const act of ['reload-fresh', 'reload-send', 'reload-cancel']) assert.match(warn, new RegExp(`data-act="${act}"`));
  assert.equal(reloadHtml(ago(90, 140), null), '');
});

test('jauge : quand il fatigue, la pause café tant que son cache est chaud, repartir à neuf une fois expiré', () => {
  const warm = contextHtml(ago(15, 60), { now: NOW });
  assert.match(warm, /C’est le moment d’une pause café : son cache est encore chaud pendant 45 min/);
  assert.match(warm, /class="btn small-btn ctx-urge" data-act="compact"/);
  assert.match(warm, /class="btn small-btn" data-act="fresh"/);
  const cold = contextHtml(ago(130, 60), { now: NOW });
  assert.match(cold, /son cache a expiré \(dernier tour il y a 2 h 10\)/);
  assert.match(cold, /class="btn small-btn" data-act="compact"/);
  assert.match(cold, /class="btn small-btn ctx-urge" data-act="fresh"/);
  assert.doesNotMatch(contextHtml(ago(15, 20), { now: NOW, open: true }), /ctx-urge|C’est le moment/, 'frais : rien à pousser');
});

test('fin de tour : une seule proposition de pause café, quand il devient fatigué avec un cache chaud', () => {
  const now = ago(0, 60);
  assert.match(restNudge({ pct: 40, at: NOW - 600000 }, now, NOW), /^Lina a une longue conversation \(180 k tokens\).*Une pause café dans l’heure coûte peu/);
  assert.match(restNudge(undefined, now, NOW), /Lina/, 'première mesure');
  assert.equal(restNudge({ pct: 55, at: NOW - 600000 }, now, NOW), '', 'déjà fatigué : déjà proposé');
  assert.equal(restNudge(now.context, now, NOW), '', 'même mesure : rien de neuf');
  assert.equal(restNudge({ pct: 40, at: 1 }, ago(0, 45), NOW), '', 'pas encore fatigué');
  assert.equal(restNudge({ pct: 40, at: 1 }, ago(0, 60, { state: 'working' }), NOW), '', 'en plein travail');
  assert.equal(restNudge({ pct: 40, at: 1 }, ago(70, 60), NOW), '', 'cache déjà expiré');
  assert.equal(restNudge({ pct: 40, at: 1 }, { name: 'Lina', state: 'done', context: null }, NOW), '');
});
