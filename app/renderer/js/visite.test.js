import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLE_VISITE, aLancer, marquerVue, visiteVue, etapes, placeCard } from './visite.js';
import megapole from './univers/megapole/fiche.js';
import alizes from './univers/alizes/fiche.js';

const memoire = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };

test('la visite s’ouvre d’elle-même une seule fois, et pas sur un Bureau déjà en service', () => {
  const s = memoire();
  assert.equal(aLancer({ storage: s, tasks: [] }), true);
  assert.equal(aLancer({ storage: s, tasks: [{ id: 't1' }] }), false, 'des tâches : pas une première ouverture');
  marquerVue(s);
  assert.equal(s.m.get(CLE_VISITE), 'vue');
  assert.equal(visiteVue(s), true);
  assert.equal(aLancer({ storage: s, tasks: [] }), false, 'déjà vue');
});

test('sans stockage, ou s’il refuse, la visite s’ouvre sans rien casser', () => {
  const refuse = { getItem() { throw new Error('refusé'); }, setItem() { throw new Error('refusé'); } };
  assert.equal(aLancer({ storage: null, tasks: [] }), true);
  assert.equal(aLancer({ storage: refuse, tasks: [] }), true);
  assert.doesNotThrow(() => marquerVue(refuse));
  assert.doesNotThrow(() => marquerVue(null));
});

const SVC_MEGAPOLE = megapole.words.services;

test('les étapes parlent avec les mots de l’univers', () => {
  const m = etapes({ words: megapole.words, services: SVC_MEGAPOLE });
  const texte = m.map((e) => e.title + e.html).join('\n');
  assert.match(texte, /Chaque lieu du secteur en accueille une/);
  assert.match(texte, /Bureau de contrôle/);
  assert.match(texte, /Commissariat/);
  assert.match(texte, /Bibliothèque/);
  const a = etapes({ words: alizes.words, services: alizes.words.services });
  const texteA = a.map((e) => e.title + e.html).join('\n');
  assert.match(texteA, /Phare/);
  assert.match(texteA, /Poste de secours/);
  assert.doesNotMatch(texteA, /Commissariat/);
});

test('chaque étape a un titre et un texte ; une seule ouvre le menu ⋯, la dernière', () => {
  const list = etapes({ words: megapole.words, services: SVC_MEGAPOLE });
  assert.ok(list.length >= 6 && list.length <= 10, 'une minute, pas plus');
  for (const e of list) {
    assert.ok(e.title && e.html.trim(), 'titre et texte');
    if (e.target) assert.match(e.target, /^[#.][a-z-]+$/, 'un sélecteur simple du HUD');
  }
  assert.equal(list.filter((e) => e.menu).length, 1);
  assert.equal(list.at(-1).menu, true);
  assert.equal(list[0].target, undefined, 'la bienvenue, au centre');
});

test('connexion : mode simulé ou vraies sessions, arrêt par le menu en mode navigateur', () => {
  const words = megapole.words, services = SVC_MEGAPOLE;
  const mode = (o) => etapes({ words, services, ...o }).find((e) => e.target === '#mode-chip');
  assert.match(mode({ simulated: true }).html, /\/login/);
  assert.match(mode({ simulated: true }).html, /simulés/);
  assert.doesNotMatch(mode({ simulated: false }).html, /\/login/);
  const fin = (o) => etapes({ words, services, ...o }).at(-1).html;
  assert.match(fin({ canStop: true }), /workspace:close/);
  assert.doesNotMatch(fin({ canStop: false }), /workspace:close/);
  assert.match(fin({ univers: true }), /univers/);
});

const VUE = { w: 1280, h: 800 };
const CARTE = { w: 360, h: 220 };
const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });

test('la bulle : dessous s’il y a la place, sinon dessus, à côté, au centre ; toujours dans la fenêtre', () => {
  // Un bouton de la barre du haut : dessous, centrée sur lui.
  const haut = placeCard({ target: rect(600, 20, 80, 32), card: CARTE, view: VUE });
  assert.equal(haut.side, 'below');
  assert.equal(haut.left, 640 - 180);
  assert.equal(haut.top, 52 + 14);
  // La légende en bas à gauche : dessus, collée au bord gauche de la fenêtre.
  const bas = placeCard({ target: rect(12, 700, 400, 88), card: CARTE, view: VUE });
  assert.equal(bas.side, 'above');
  assert.equal(bas.left, 32);
  // La boîte de réception, haute, à droite : à sa gauche.
  const droite = placeCard({ target: rect(938, 80, 330, 708), card: CARTE, view: VUE });
  assert.equal(droite.side, 'left');
  assert.equal(droite.left, 938 - 14 - 360);
  // Un bouton tout à droite : dessous, sans déborder de la fenêtre.
  const coin = placeCard({ target: rect(1230, 20, 40, 32), card: CARTE, view: VUE });
  assert.equal(coin.left, VUE.w - CARTE.w - 12);
  // Sans élément : au centre.
  const centre = placeCard({ target: null, card: CARTE, view: VUE });
  assert.deepEqual(centre, { side: 'center', left: (1280 - 360) / 2, top: (800 - 220) / 2 });
  // Rien ne tient (fenêtre minuscule) : au centre, dans la fenêtre.
  const petit = placeCard({ target: rect(10, 10, 280, 180), card: CARTE, view: { w: 300, h: 200 } });
  assert.equal(petit.side, 'center');
  assert.equal(petit.left, 12);
  assert.equal(petit.top, 12);
});
