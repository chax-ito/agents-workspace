// Assemblage : monde 3D, équipe réelle (état envoyé par le cœur), interactions et boucle de rendu.
// Les îlots sont des tâches : chacune a un worktree par dépôt concerné (front, back…), et plusieurs membres
// peuvent travailler dans le même worktree. Les projets (dépôts git) se gèrent depuis le bouton « Projets ».
// Le décor (pièce, emplacements des tâches, postes, trajets, tenues) vient de l'univers actif (univers/).
import * as THREE from 'three';
import { createWorld } from './world.js';
import { univers, monde, traverser, aOuvrir, arrivee, noms, SURFACES, choisirSurface, upperFirst } from './univers/index.js';
import { createPerson, seat, setState, walk, stand, updatePerson, setTired, setCups } from './people.js';
import { contextOf, restNudge } from './fatigue.js';
import { createHud } from './hud.js';
import { label, mat, mergeStatic } from './kit.js';
import { stateIcon, requestVerb, asksQuestion, STATE_ORDER } from './data.js';
import { plainText } from './markdown.js';
import { urlsByPlace } from './procpanel.js';
import { isDark, toggleTheme, onThemeChange } from './theme.js';
import { clock as worldClock, isNightHour } from './heure.js';
import { bridge } from './bridge.js';
import { filesLabel } from './attach.js';
import { signature, notificationFor, notificationsOn, setNotificationsOn, inSight } from './notifications.js';
import { createBreaks } from './breaks.js';
import { stampHtml } from './relpanel.js';
import { aLancer } from './visite.js';

const V3 = THREE.Vector3;
const world = createWorld(document.getElementById('scene'), univers);
// Univers à bâtiments (world.places) : la ville vue de loin, et l'intérieur d'un seul bâtiment à la fois (inside :
// la tâche dont on a ouvert la porte). Sinon, toutes les tâches sont dans la même salle (Quai 0).
const places = world.places || null;
// Ce que la scène montre des services (Mégapole : le Commissariat, le Bureau de contrôle et son drone, le Mur des
// livraisons ; partout : l'inspecteur qui vient relire). Rempli plus bas.
const scene3d = {};
let inside = null;
let entering = false;
// La pause dehors (breaks.js), si l'univers en prévoit une : ceux qui ont fini depuis un moment, dans la ville. Leur
// bandeau reste au-dessus de leur poste vide, dans le bâtiment (membre → { label, anchor, desk }).
let breaks = null;
const deskTags = new Map();
const { scene, camera, controls, renderer, labels } = world;
const clock = new THREE.Clock();
let t = 0;

// Le monde que montre l'univers (la surface, ou le souterrain d'un univers caché) : seuls ses projets, ses tâches et
// ses membres entrent dans la scène et dans l'interface. Rien du souterrain ne remonte à la surface. Sous terre, la
// surface reste joignable : ses membres sont suivis à part (ailleurs), pour un compteur discret dans la barre du haut
// et les notifications.
const ici = (x) => (x?.world || 'surface') === monde;
const ailleurs = new Map(); // membres de la surface, vus d'en bas : identifiant → { name, state, request, report, task }
const tachesAilleurs = new Map(); // leurs tâches : identifiant → { name, worktrees }
const projects = [];
const tasks = [];
const zones = new Map(); // identifiant de tâche → îlot
const agents = [];
const people = new Map();
let selectedId = null;
let tween = null;
// Processus lancés par le Bureau (tenus à jour par le cœur) et découverts au dernier relevé (panneau Processus).
const procState = { managed: [], discovered: [], previewed: new Set(), known: new Map() };

const fail = (e) => hud.toast(e?.message || String(e));
const call = (method, ...args) => bridge.call(method, ...args).catch((e) => { fail(e); throw e; });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Couleur venue du cœur, placée dans un attribut style : seulement une couleur hexadécimale.
const safeColor = (c) => (/^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : '#9AA0A8');
const projectOf = (id) => projects.find((p) => p.id === id);
const taskOf = (id) => tasks.find((x) => x.id === id);
// Tâche et worktree d'un identifiant de worktree.
function worktreeById(wtId) {
  for (const task of tasks) {
    const w = task.worktrees.find((x) => x.id === wtId);
    if (w) return { task, w };
  }
  return null;
}

const hud = createHud(document.getElementById('hud'), {
  projects, tasks,
  onDecision: (id, act, requestId) => decide(id, act, requestId),
  onSelect: (id, focus) => select(id, focus),
  onPersonAction: personAction,
  onRecruit: recruit,
  // Les postes des membres (le bureau du référent n'en fait pas partie).
  hasFreeDesk: (tid) => (zones.get(tid) ? zones.get(tid).desks.some((d) => !d.agent && !d.lead) : agents.filter((a) => a.task === tid && !a.referent && !a.kind).length < univers.slots.length),
  onRefreshUsage: () => refreshUsage(),
  onNewTask: () => newTask(),
  onProjects: () => openProjects(),
  onLoadConversation: (id) => bridge.call('conversation', id),
  onAnswer: (id, requestId, answers) => answerQuestion(id, requestId, answers),
  onBranches: () => openBranches(),
  onProcesses: () => openProcesses(),
  onTheme: () => toggleTheme(),
  // L'heure du monde : réglée à la main (le curseur), ou celle du PC (null : « Maintenant »).
  onHour: (h) => worldClock.set(h),
  // Les univers de la surface, et en changer (menu ⋯ › Univers) ; pas depuis un univers caché.
  surfaces: monde === 'surface' ? SURFACES : [],
  current: univers.id,
  onUnivers: (id) => choisirSurface(id),
  onNotifications: () => toggleNotifications(),
  // Mode navigateur : le serveur continue sans l'onglet, il s'arrête donc par le menu (dans l'application, on ferme la fenêtre).
  onStop: bridge.stop ? () => stopBureau() : null,
  onArchives: () => openArchives(),
  onSkills: () => openSkills(),
  // Le chef a lu ce que ces membres avaient à dire : le cœur le garde (le membre revient, mis à jour).
  onMarkRead: (ids) => bridge.call('markRead', ids).catch(() => {}),
  onTableau: () => openTableau(),
  // Une tâche en attente reprend (rappel dans « À lire »).
  onTaskWait: (tid) => call('endTaskWait', tid).catch(() => {}),
});
// L'ancien « lu » de la boîte « À traiter », gardé dans ce navigateur : c'est désormais le cœur qui le tient.
try { localStorage.removeItem('bureau.aTraiter.lus'); } catch { /* stockage indisponible */ }
hud.setNotifyButton(notificationsOn(), 'granted');
bridge.notifyPermission().then((perm) => hud.setNotifyButton(notificationsOn(), perm)).catch(() => {});

// L'interface claire ou sombre (theme.js) ne touche plus la scène : la scène suit l'heure du monde (heure.js), celle du
// PC ou celle réglée au curseur. Un univers qui sait la montrer (aube, couchant…) la reçoit (setHour) ; sinon, il
// passe du jour à la nuit (setNight).
function applyTheme(dark) {
  hud.setThemeButton(dark);
}
applyTheme(isDark());
onThemeChange(applyTheme);
// Tant que le chef n'a rien choisi, l'heure par défaut de l'univers (la Mégapole : minuit), sinon celle du PC.
worldClock.setDefault(univers.defaultHour ?? null);
function applyHour(hour = worldClock.hour(), manual = worldClock.isManual(), mode = worldClock.mode()) {
  if (world.setHour) world.setHour(hour); else world.setNight(isNightHour(hour));
  hud.setHour(hour, mode);
}
applyHour();
worldClock.onChange(applyHour);

// Le chef (toi), à son bureau.
const boss = createPerson({ ...univers.bossLook, role: 'boss' }, univers.dress);
seat(boss, world.boss.desk);
boss.state = 'boss';
scene.add(boss.root);
label('<span class="nm">Toi</span>', 'tag boss', boss.anchor, 0, 0, 0);

// Emplacement libre pour ouvrir une nouvelle tâche : il se place sur le premier emplacement libre de l'univers.
const slot = new THREE.Group();
{
  const { w, d } = univers.zoneSize;
  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([x, z]) => new V3(x * w / 2, 0.02, z * d / 2));
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: '#9AA0A8', dashSize: 0.3, gapSize: 0.2 }));
  line.computeLineDistances();
  line.visible = !places;
  slot.add(line);
  scene.add(slot);
}
const addLabel = label('<button>+ Nouvelle tâche</button>', 'add-project', slot, 0, 0.4, 0);
addLabel.element.querySelector('button').addEventListener('click', (e) => { e.currentTarget.blur(); newTask(); });
function placeAddSlot() {
  const used = new Set(tasks.map((x) => x.cell));
  const free = univers.cells.findIndex((_, i) => !used.has(i));
  const show = free >= 0 && !inside;
  slot.visible = show;
  addLabel.element.style.display = show ? '' : 'none';
  if (free >= 0) slot.position.set(univers.cells[free][0], 0, univers.cells[free][1]);
  if (free >= 0 && places) addLabel.position.y = places.badgeAt(free)[1];
}

let deliveryOpening = null; // worktree dont le récapitulatif de livraison se prépare
let projectOpening = null; // projet dont le panneau se prépare
let taskOpening = null; // tâche dont le panneau se prépare
let releaseOpening = null; // membre dont l'écran de libération se prépare
// Départs annoncés par l'écran de libération, la clôture d'une tâche ou le débranchement : pas de message en double.
const releasing = new Set();
const unplugging = new Set();
const closingTasks = new Set();
// Fondu au noir : entrer dans un bâtiment, en ressortir, prendre un passage.
const fade = document.createElement('div');
// Arrivé par un passage (métro, escalier) : la scène apparaît en fondu depuis le noir, une fois prête.
fade.className = arrivee ? 'fade on deep' : 'fade';
document.body.appendChild(fade);

const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 48), mat('#1F2330', { transparent: true, opacity: 0.75 }));
ring.rotation.x = -Math.PI / 2;
ring.visible = false;
scene.add(ring);

// Ce qu'un membre attend de toi : une décision, une réponse, ou de l'aide pour se débloquer.
function needsYou(a) { return a.state === 'waiting' || a.state === 'error' || asksQuestion(a); }
// Sa dernière question posée en texte (la phrase qui finit par « ? »).
function lastQuestion(report) {
  const line = String(report || '').split('\n').filter((l) => l.includes('?')).pop() || '';
  return plainText(line.slice(0, line.lastIndexOf('?') + 1).split(/[.!:]\s+/).pop(), 140);
}
// Ce qu'il attend, en quelques mots (lien vers la surface, vu d'en bas).
function whatFor(a) {
  const r = a.state === 'waiting' ? a.request : null;
  if (r?.tool === 'Question') return `Te pose une question : ${r.questions?.[0]?.question || r.detail}`;
  if (r?.tool === 'Plan') return 'Propose un plan à valider';
  if (r) return `${requestVerb(r)} : ${r.detail}`;
  if (a.state === 'error') return `Bloqué : ${a.action}`;
  if (asksQuestion(a)) return `Te pose une question : ${lastQuestion(a.report)}`;
  if (a.state === 'done') return 'A terminé : viens voir son travail';
  return '';
}
// Bulle au-dessus de lui : ce qu'il attend de toi.
const REQ_SHORT = { Modification: 'Modifier', Lecture: 'Lire', Recherche: 'Chercher', Web: 'Web :' };
function bubbleOf(a) {
  const r = a.state === 'waiting' ? a.request : null;
  if (r?.tool === 'Question') return { cls: 'ask', icon: '❓', text: r.questions?.[0]?.question || r.detail };
  if (r?.tool === 'Plan') return { cls: 'ask', icon: '📋', text: 'Plan à valider' };
  if (r) return { cls: 'ask', icon: '🔒', text: r.tool === 'Commande' ? r.detail : `${REQ_SHORT[r.tool] || r.tool} ${r.detail}` };
  if (asksQuestion(a)) return { cls: 'ask', icon: '❓', text: lastQuestion(a.report) || 'Une question pour toi' };
  if (a.state === 'error') return { cls: 'err', icon: '⚠', text: a.action };
  return null;
}

// Étiquette d'un membre : sa bulle, son nom, le dépôt où il travaille quand la tâche en compte plusieurs, et
// l'avancement de sa liste de tâches.
function tagHtml(a) {
  const multi = (taskOf(a.task)?.worktrees.length || 0) > 1;
  const p = projectOf(a.project);
  const b = bubbleOf(a);
  const todos = a.state === 'working' && a.todos?.length ? a.todos : null;
  // 💤 : en veille, sa session est fermée (il a eu une conversation, elle reprendra à sa prochaine consigne).
  const zz = a.sleeping && a.sessionId ? '<span class="tag-zz" title="En veille : sa session est fermée">💤</span>' : '';
  return (b ? `<span class="tag-bubble ${b.cls}"><span>${b.icon ? `${b.icon} ` : ''}${esc(b.text)}</span></span>` : '')
    + `${stateIcon(a.state, 18)}${a.referent ? '<span class="tag-lead" title="Référent de la tâche">★</span>' : ''}<span class="nm">${esc(a.name)}</span>${zz}${multi && p ? `<span class="tag-proj" style="--p:${safeColor(p.color)}">${esc(p.name)}</span>` : ''}`
    + (todos ? `<span class="tag-prog" title="Sa liste de tâches">${todos.filter((t) => t.status === 'completed').length}/${todos.length}</span>` : '');
}
const tagClass = (a) => `tag ${a.state}${needsYou(a) ? ' needs' : ''}${a.id === selectedId ? ' selected' : ''}`;
// L'étiquette d'un membre, au-dessus de sa tête (anchor) : un clic ouvre sa fiche.
function memberTag(a, anchor) {
  const l = label(tagHtml(a), tagClass(a), anchor, 0, 0, 0);
  const el = l.element;
  el._html = tagHtml(a);
  el.setAttribute('role', 'button');
  el.tabIndex = 0;
  el.setAttribute('aria-label', `${a.name} : ouvrir sa fiche`);
  el.addEventListener('click', (e) => { e.stopPropagation(); select(a.id, true); });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); select(a.id, true); }
  });
  return l;
}
// Le bandeau d'un membre en pause dehors, au-dessus de son poste vide : un clic ouvre sa fiche, d'où tu peux lui
// redonner du travail (il rentre alors s'asseoir).
function showDeskTag(a, desk) {
  const zone = zones.get(a.task);
  if (!zone || !desk || deskTags.has(a.id)) return;
  const anchor = new THREE.Object3D();
  anchor.position.set(desk.seat.x, 1.75, desk.seat.z);
  zone.group.add(anchor);
  deskTags.set(a.id, { label: memberTag(a, anchor), anchor, desk });
}
function dropDeskTag(id) {
  const d = deskTags.get(id);
  if (!d) return;
  dropLabel(d.label);
  d.anchor.removeFromParent();
  deskTags.delete(id);
}

// ---------- Tâches (les îlots) ----------
// Le décor d'un îlot est fusionné dans son propre groupe (jamais dans la scène) : clore la tâche retire alors
// tout l'îlot d'un coup.
function addZone(task, merge = true) {
  if (zones.has(task.id)) return;
  if (!univers.cells[task.cell]) { hud.toast(`L’univers ${univers.name} n’a pas de place pour la tâche ${task.name}.`, 8000); return; }
  if (!tasks.includes(task)) tasks.push(task);
  const zone = univers.buildZone(scene, task);
  if (merge) mergeStatic(zone.group);
  // L'enseigne (nom, dépôts, membres) est posée par le Bureau, là où l'univers l'a prévue.
  zone.sign = label('<span class="zone-name"></span><span class="zone-wts"></span><span class="zone-rel"></span><span class="zone-sub"></span>', 'zone-label', scene, ...zone.signAt);
  zone.sign.element.style.setProperty('--project', task.color);
  zones.set(task.id, zone);
  wireSign(zone);
  paintSign(zone);
  placeAddSlot();
  refreshDesks();
}

// L'enseigne : nom de la tâche et ses dépôts (une pastille par worktree, à la couleur du projet).
function paintSign(zone) {
  const task = zone.task;
  const el = zone.sign.element;
  el.querySelector('.zone-name').textContent = task.name;
  el.querySelector('.zone-wts').innerHTML = task.worktrees.map((w) => {
    const p = projectOf(w.projectId);
    return `<span class="wt-chip" style="--p:${safeColor(p?.color)}">${esc(p?.name || 'dépôt')}</span>`;
  }).join('');
  el.setAttribute('aria-label', `Tâche ${task.name} : gérer la tâche`);
  el.querySelector('.zone-rel').innerHTML = reviewStamps(task);
}
// La relecture de la tâche (tous ses dépôts ensemble) : en cours, ou son verdict.
const reviewStamps = (task) => stampHtml(task.review, { small: true });

// L'enseigne d'un îlot ouvre le panneau de la tâche.
function wireSign(zone) {
  const el = zone.sign.element;
  const tid = zone.task.id;
  el.setAttribute('role', 'button');
  el.tabIndex = 0;
  el.title = 'Gérer la tâche : brief, worktrees, livraison, consigne à toute l’équipe';
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    // Clic à la souris : le focus ne reste pas sur l'enseigne (les raccourcis clavier restent actifs).
    if (e.detail > 0) el.blur();
    openTask(tid);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) openTask(tid); }
  });
}

// Tâche créée ou modifiée (événement « task ») : l'objet reste le même (l'îlot et l'interface le référencent).
function upsertTask(payload) {
  const cur = taskOf(payload.id);
  if (!cur) { addTaskView(payload); return true; }
  for (const k of Object.keys(cur)) if (!(k in payload)) delete cur[k];
  Object.assign(cur, payload);
  const z = zones.get(cur.id);
  if (z) paintSign(z);
  paintBadge(cur);
  for (const a of agents.filter((x) => x.task === cur.id)) refreshTag(a);
  hud.render(agents, selectedId);
  hud.taskChanged(cur.id);
  hud.panelChanged('relecture', cur.id);
  hud.panelChanged('controle');
  scene3d.reviews?.(tasks);
  return false;
}

// Son bandeau : au-dessus de lui, ou de son poste vide s'il est en pause dehors.
function refreshTag(a) {
  const html = tagHtml(a);
  for (const l of [people.get(a.id)?.tag, deskTags.get(a.id)?.label]) {
    if (!l) continue;
    l.element.className = tagClass(a);
    if (l.element._html !== html) { l.element.innerHTML = html; l.element._html = html; }
  }
}

const dropLabel = (l) => { if (!l) return; l.removeFromParent(); l.element.remove(); };
// Libère la mémoire graphique propre à l'îlot. Les géométries de box() et les matériaux de mat() ou de la fusion
// sont partagés (caches de kit.js) : on n'y touche pas. Seuls les écrans ont leur propre matériau et leur texture.
function disposeZone(group) {
  group.traverse((o) => {
    if (o.isCSS2DObject) o.element.remove();
    if (!o.isMesh) return;
    if (o.geometry && !(o.geometry instanceof THREE.BoxGeometry)) o.geometry.dispose();
    if (o.material?.isMeshBasicMaterial) { o.material.map?.dispose(); o.material.dispose(); }
  });
}

// Tâche close (événement « task-removed ») : ses membres se lèvent l'un après l'autre et s'en vont à pied, et
// l'îlot disparaît quand le dernier s'est éloigné. L'emplacement redevient libre aussitôt pour une autre tâche.
function removeZone(tid) {
  const zone = zones.get(tid);
  const i = tasks.findIndex((x) => x.id === tid);
  if (!zone && i < 0) return;
  const name = zone?.task.name || tasks[i]?.name || '';
  const mine = closingTasks.delete(tid);
  hud.forgetTask(tid);
  dropBadge(tid);
  for (const a of agents.filter((x) => x.task === tid)) removeAgent(a.id, true);
  if (zone) {
    dropLabel(zone.sign);
    dropLabel(zone.exit);
    for (const d of zone.desks) { dropLabel(d.plus); d.plus = null; d.agent = null; }
    zones.delete(tid);
    const last = startLeaving(zone);
    if (last == null) { scene.remove(zone.group); disposeZone(zone.group); } else fading.push({ group: zone.group, at: last + ZONE_FADE });
    if (places && inside === tid) setTimeout(() => { if (inside === tid) leaveBuilding(); }, ((last ?? t) - t + ZONE_FADE + 1) * 1000);
  }
  if (i >= 0) tasks.splice(i, 1);
  if (taskOpening === tid) taskOpening = null;
  markOccupied();
  placeAddSlot();
  refreshDesks();
  hud.render(agents, selectedId);
  if (!mine) hud.toast(`La tâche ${name} a été close.`);
}

// ---------- Le monde (univers à bâtiments) ----------
// Vue de loin, chaque tâche est un bâtiment fermé, avec au-dessus une enseigne : son nom, ses dépôts, l'état de ses
// membres, et qui t'attend (l'enseigne palpite). Un clic sur l'enseigne ou le bâtiment y fait entrer : son intérieur
// (postes, membres, écrans) n'est construit qu'à ce moment-là, et la ville n'est plus dessinée. Échap ou le nom du
// secteur dans la barre du haut ramènent dans la ville, et l'intérieur est libéré.
const badges = new Map(); // tâche → enseigne flottante
const badgeGroup = new THREE.Group();
scene.add(badgeGroup);
const nav = document.createElement('span');
nav.className = 'nav-place';
nav.hidden = true;
nav.innerHTML = `<button type="button" class="nav-back" title="Revenir dans le secteur (Échap)">‹ ${esc(univers.words.brand)}</button><span class="nav-where"></span>`;
document.querySelector('#hud .brand')?.prepend(nav);
nav.querySelector('.nav-back').addEventListener('click', (e) => { e.currentTarget.blur(); leaveBuilding(); });
const placeName = (task) => univers.places?.[task.cell]?.name || '';

// ---------- Le passage vers l'autre monde ----------
// Mégapole : la bouche de métro de la place descend au Quai 0 (un clic dessus), sans rien qui le signale. Quai 0 :
// l'escalier remonte à la place (son étiquette, un clic dessus, ou le lien de la barre du haut).
// La page se recharge dans l'autre univers ; tâches, membres et conversations restent dans le cœur.
const passage = world.passage || null;
let passing = false;
// open : un membre dont la fiche s'ouvrira de l'autre côté (clic, sous terre, sur la notification d'un membre de la surface).
function takePassage(open = null) {
  if (!passage || passing || entering) return;
  passing = true;
  if (hud.isModalOpen() && !hud.isModalBusy()) hud.closeRecruit();
  fade.dataset.text = passage.to ? 'Descente' : 'Retour à la surface';
  fade.classList.add('on', 'deep');
  setTimeout(() => traverser(passage.to, { ouvrir: open }), 420);
}
if (passage?.label) {
  const l = label(`<button type="button">${esc(passage.label)}</button>`, 'desk-plus exit-door passage-label', scene, ...passage.at);
  l.element.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); e.currentTarget.blur(); takePassage(); });
}
// Sous terre : le lien vers la surface, dans la barre du haut, et combien de membres t'y attendent.
const surfaceLink = monde !== 'surface' ? document.createElement('span') : null;
if (surfaceLink) {
  surfaceLink.className = 'surface-up';
  surfaceLink.innerHTML = '<button type="button" class="nav-back" title="Remonter à la surface">↑ Surface</button><span class="surface-wait" role="status"></span>';
  document.querySelector('#hud .brand')?.prepend(surfaceLink);
  surfaceLink.querySelector('button').addEventListener('click', (e) => { e.currentTarget.blur(); takePassage(); });
}
function paintSurfaceLink() {
  if (!surfaceLink) return;
  const waiting = [...ailleurs.values()].filter(needsYou);
  const el = surfaceLink.querySelector('.surface-wait');
  el.textContent = waiting.length ? `${waiting.length} t’attend${waiting.length > 1 ? 'ent' : ''}` : '';
  el.title = waiting.map((a) => `${a.name} : ${whatFor(a)}`).join('\n');
  surfaceLink.classList.toggle('needs', waiting.length > 0);
}
// Un membre de la surface, vu d'en bas : il ne va ni dans la scène ni dans l'interface, seulement au compteur de la
// barre du haut ; ce qu'il attend de nouveau vient en notification (Bureau en arrière-plan) ou en message.
function upsertElsewhere(payload) {
  if (!surfaceLink) return;
  const before = ailleurs.get(payload.id);
  const a = { ...payload, task: payload.taskId, project: payload.projectId };
  ailleurs.set(a.id, a);
  if (before) {
    const t = tachesAilleurs.get(a.task);
    const n = notificationFor(signature(before), a, { where: `Surface · ${t?.name || ''}`, question: asksQuestion(a) ? lastQuestion(a.report) || 'Une question pour toi' : '' });
    if (n && notificationsOn() && !inSight()) bridge.notify(n);
    else if (n) hud.toast(`Surface · ${t?.name || 'une tâche'} : ${n.title}.`, 6000);
  }
  paintSurfaceLink();
}

function addTaskView(task) {
  if (!places) { addZone(task); return; }
  if (!tasks.includes(task)) tasks.push(task);
  if (!badges.has(task.id)) {
    const l = label('<span class="zone-name"></span><span class="zone-wts"></span><span class="zone-rel"></span><span class="bld-wait"></span><span class="bld-states"></span><span class="zone-sub"></span>', 'zone-label bld-badge', badgeGroup, ...places.badgeAt(task.cell));
    const el = l.element;
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.title = 'Entrer : voir les postes et les membres de la tâche';
    el.addEventListener('click', (e) => { e.stopPropagation(); if (e.detail > 0) el.blur(); enterBuilding(task.id); });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) enterBuilding(task.id); }
    });
    badges.set(task.id, l);
  }
  paintBadge(task);
  markOccupied();
  placeAddSlot();
}
function paintBadge(task) {
  const l = badges.get(task.id);
  if (!l) return;
  const el = l.element;
  // L'inspecteur de passage n'est pas un membre de la tâche (ses demandes comptent quand même).
  const members = agents.filter((a) => a.task === task.id && a.kind !== 'relecteur');
  const needs = agents.filter((a) => a.task === task.id && needsYou(a)).length;
  el.style.setProperty('--project', task.color);
  el.querySelector('.zone-name').textContent = task.name;
  el.querySelector('.zone-wts').innerHTML = task.worktrees.map((w) => {
    const p = projectOf(w.projectId);
    return `<span class="wt-chip" style="--p:${safeColor(p?.color)}">${esc(p?.name || 'dépôt')}</span>`;
  }).join('');
  el.querySelector('.zone-rel').innerHTML = reviewStamps(task);
  el.querySelector('.bld-states').innerHTML = STATE_ORDER.map((st) => [st, members.filter((a) => a.state === st).length])
    .filter(([, n]) => n).map(([st, n]) => `<span class="bld-st">${stateIcon(st, 14)}<b>${n}</b></span>`).join('');
  el.querySelector('.zone-sub').textContent = `${placeName(task)} · ${members.length} membre${members.length > 1 ? 's' : ''}${needs ? ` · ${needs} t’attend${needs > 1 ? 'ent' : ''}` : ''}`;
  // En attente : l'enseigne s'éteint à moitié ; à reprendre (rappel, PR fusionnée) : elle palpite.
  const w = task.wait || null;
  const wEl = el.querySelector('.bld-wait');
  wEl.textContent = !w ? '' : w.due ? `⏰ À reprendre${w.event ? ` · ${w.event}` : ''}` : `⏸ En attente · ${w.reason}`;
  wEl.title = w ? `Attend « ${w.reason} »` : '';
  el.classList.toggle('waiting', !!w && !w.due);
  el.classList.toggle('needs', needs > 0 || !!w?.due);
  const waitWords = !w ? '' : w.due ? `, à reprendre${w.event ? ` (${w.event})` : ''}` : `, en attente de ${w.reason}`;
  el.setAttribute('aria-label', `${task.name}, ${placeName(task)} : ${members.length} membre${members.length > 1 ? 's' : ''}${needs ? `, ${needs} t’attend${needs > 1 ? 'ent' : ''}` : ''}${waitWords}. Entrer.`);
}
function dropBadge(tid) {
  const l = badges.get(tid);
  if (!l) return;
  dropLabel(l);
  badges.delete(tid);
}
// Les lieux qui ont une tâche (liseré du toit) et ceux où quelqu'un travaille (vitrine ouverte).
const markOccupied = () => places?.occupied(new Set(tasks.map((x) => x.cell)), new Set(tasks.filter((x) => agents.some((a) => a.task === x.id)).map((x) => x.cell)));

// Ce qui se voit : la ville, ou l'intérieur du bâtiment ouvert. Le chef reste dans la ville.
function applyView() {
  if (!places) return;
  const key = svcKeyOf(inside);
  const task = inside && !key && taskOf(inside);
  places.show(key || (task ? task.cell : null));
  const out = !task && !key;
  boss.root.visible = out;
  badgeGroup.visible = out;
  breaks?.setVisible(out);
  placeAddSlot();
  nav.hidden = out;
  nav.nextElementSibling?.toggleAttribute('hidden', !out);
  if (!out) nav.querySelector('.nav-where').textContent = `› ${key ? SVC_NAMES[key] : placeName(task)}`;
}
// Entrer dans le bâtiment d'une tâche (then : ce qu'on fait une fois dedans). On peut passer d'un bâtiment à un autre.
function enterBuilding(tid, then) {
  const task = taskOf(tid);
  if (!places || !task || entering) return;
  if (inside === tid) { then?.(); return; }
  entering = true;
  hud.tooltip(null);
  renderer.domElement.style.cursor = '';
  fade.classList.add('on');
  setTimeout(() => {
    if (inside) unloadBuilding();
    inside = tid;
    addZone(task);
    // La porte de la pièce : son étiquette « Sortir » (on peut aussi cliquer la porte).
    const zone = zones.get(tid);
    if (zone?.door) {
      zone.exit = label('<button type="button">↩ Sortir</button>', 'desk-plus exit-door', scene, ...zone.door.at);
      zone.exit.element.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); e.currentTarget.blur(); leaveBuilding(); });
    }
    for (const a of agents.filter((x) => x.task === tid)) if (!people.has(a.id)) spawn(a);
    refreshDesks();
    syncInspectors();
    applyView();
    tween = null;
    world.setFrame(places.frame(task.cell));
    fade.classList.remove('on');
    entering = false;
    then?.();
  }, 200);
}
// Libère l'intérieur ouvert : ses membres, ceux qui partaient encore, ses postes et leur mémoire graphique.
function unloadBuilding() {
  if (svcKeyOf(inside)) { unloadService(); inside = null; return; }
  const tid = inside;
  dropInspectors(tid);
  for (const id of [...deskTags.keys()]) if (agents.find((a) => a.id === id)?.task === tid) dropDeskTag(id);
  for (const [id, p] of people) {
    if (agents.find((a) => a.id === id)?.task !== tid) continue;
    p.tag.removeFromParent(); p.tag.element.remove();
    scene.remove(p.root);
    people.delete(id);
  }
  for (const p of leaving) scene.remove(p.root);
  leaving.clear();
  for (const z of fading.splice(0)) { scene.remove(z.group); disposeZone(z.group); }
  const zone = zones.get(tid);
  if (zone) {
    dropLabel(zone.sign);
    dropLabel(zone.exit);
    for (const d of zone.desks) { dropLabel(d.plus); d.plus = null; }
    scene.remove(zone.group);
    disposeZone(zone.group);
    zones.delete(tid);
  }
  inside = null;
}
// Ressortir dans la ville (then : ce qu'on fait une fois dehors).
function leaveBuilding(then) {
  if (!places || !inside || entering) return;
  entering = true;
  fade.classList.add('on');
  setTimeout(() => {
    unloadBuilding();
    applyView();
    refreshDesks();
    tween = null;
    world.setFrame(null);
    fade.classList.remove('on');
    entering = false;
    then?.();
  }, 200);
}

// ---------- La pause dehors ----------
// Dans la ville, ceux qui ont fini depuis un moment sortent de leur lieu (breaks.js). S'il est sous tes yeux, dans
// son bâtiment, le membre se lève et sort par la porte ; son poste reste le sien (écran allumé, pas de « Recruter
// ici »). Quand il se remet au travail, il rentre et reprend sa place. Dehors, pas d'étiquette : son prénom s'affiche
// au survol, et un clic ouvre sa fiche ; son bandeau reste au-dessus de son poste vide.
if (places && world.pauses) {
  breaks = createBreaks({
    scene, kit: world.pauses, dress: univers.dress,
    cellOf: (a) => taskOf(a.task)?.cell ?? null,
    onOut: (a) => {
      const p = people.get(a.id);
      if (!p) return;
      dropLabel(p.tag);
      leave(p);
      people.delete(a.id);
      showDeskTag(a, p.desk);
    },
    onBack: (a) => {
      dropDeskTag(a.id);
      if (inside === a.task && !people.has(a.id)) spawn(a, true, true);
      refreshTag(a);
    },
  });
}
const syncBreaks = () => breaks?.sync(agents, Date.now(), { visible: !inside });

// ---------- La place des services (Mégapole) ----------
// On entre dans les trois services de la place ; leurs habitants et ce qu'on y touche ouvrent les panneaux du Bureau :
// - le Commissariat (le support) : l'agent d'accueil ouvre la console des tickets, les enquêteurs travaillent à leurs
//   bureaux ;
// - le Bureau de contrôle (les relectures) : le chef inspecteur tient le registre de toutes les relectures ; au mur, le
//   dossier de chaque tâche ouvre sa relecture. L'inspecteur d'une tâche quitte son bureau quand il part la relire (son
//   drone aussi : il survole le bâtiment de la tâche), et revient s'y asseoir ensuite ;
// - la Bibliothèque (les archives) : sa façade est le Mur des livraisons (une plaque par tâche livrée : un clic ouvre son
//   archive) ; dedans, l'archiviste ouvre les archives, chaque volume du rayonnage des tâches closes ouvre sa fiche, le
//   catalogue de la table de lecture permet de chercher, la réserve ouvre les réglages.
// Leurs enseignes flottent comme celles des lieux (un clic : le panneau du service, sans entrer). Un univers sans
// services (Quai 0) n'en montre rien, mais l'inspecteur y vient quand même relire.
const svc = places?.services || null;
const IN_SVC = 'svc:'; // dans la salle d'un service, inside vaut « svc:<service> »
const svcKeyOf = (where) => (typeof where === 'string' && where.startsWith(IN_SVC) ? where.slice(IN_SVC.length) : null);
// Les noms des services, ceux de l'univers (fiche : words.services ; Mégapole : le Commissariat…).
const SVC = noms.services, SVC_NAMES = Object.fromEntries(Object.entries(SVC).map(([k, v]) => [k, upperFirst(v.the)]));
let svcRoom = null; // la salle du service où l'on est
let npcs = []; // ses habitants : { person, tag, name, hint, open, describe?, role?, post? }
const supportState = { configured: false, fresh: 0, urgent: 0, error: null };
// La méthode de relecture par défaut de ce monde (le nom d'un skill importé), ou null : celle du Bureau. Elle se lit
// sur l'enseigne du service, l'étiquette et l'info-bulle de son chef (le chef inspecteur, le gardien du phare…).
let methodeRelecture = null;
function refreshMethode() {
  return bridge.call('skillsState', { world: monde }).then((st) => {
    methodeRelecture = st?.list?.find((s) => s.id === st.review)?.name || null;
    paintServices();
  }).catch(() => {});
}
const svcBadges = {};
if (svc) {
  const badge = (key, title, onOpen) => {
    const l = label(`<span class="zone-name"></span><span class="zone-sub"></span>`, `zone-label bld-badge svc-badge svc-${key}`, badgeGroup, ...svc.badgeAt[key]);
    const el = l.element;
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.title = title;
    el.addEventListener('click', (e) => { e.stopPropagation(); if (e.detail > 0) el.blur(); onOpen(); });
    el.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); onOpen(); } });
    svcBadges[key] = l;
  };
  badge('commissariat', SVC.commissariat.hint, () => openSupport?.());
  badge('controle', SVC.controle.hint, () => openControle());
  badge('bibliotheque', SVC.bibliotheque.hint, () => openArchives());
}
// Les enseignes des services : ce qui attend au Commissariat, les relectures en cours, les livraisons. Et, dans une
// salle, ce que montrent ses habitants.
function paintServices({ archives } = {}) {
  if (!svc) return;
  const set = (key, name, sub, hot = false) => {
    const el = svcBadges[key].element;
    el.querySelector('.zone-name').textContent = name;
    el.querySelector('.zone-sub').textContent = sub;
    el.classList.toggle('needs', hot);
    el.setAttribute('aria-label', `${name} : ${sub}`);
  };
  const s = supportState;
  set('commissariat', SVC.commissariat.name, !s.configured ? 'Support · à brancher sur Jira' : s.error ? 'Support · Jira injoignable'
    : s.fresh ? `${s.fresh} nouveau${s.fresh > 1 ? 'x' : ''}${s.urgent ? ` · ${s.urgent} urgent${s.urgent > 1 ? 's' : ''}` : ''}` : 'Support · rien de nouveau', s.urgent > 0);
  const running = tasks.filter(reviewing).length;
  set('controle', SVC.controle.name, running ? `${running} relecture${running > 1 ? 's' : ''} en cours` : methodeRelecture ? `Relecture · ${methodeRelecture}` : 'Relecture');
  if (archives != null) set('bibliotheque', SVC.bibliotheque.name, archives ? `Archives · ${archives} livraison${archives > 1 ? 's' : ''} ${SVC.bibliotheque.wall}` : 'Archives');
  npcSub('accueil', s.fresh ? `${s.fresh} nouveau${s.fresh > 1 ? 'x' : ''}` : '');
  npcSub('chefInspecteur', running ? `${running} en cours` : methodeRelecture ? `méthode : ${methodeRelecture}` : '');
  svcRoom?.setStock?.(s.fresh);
  syncControleRoom();
}
// Les plaques du Mur : les tâches livrées de ce monde, les plus récentes d'abord. Et, si l'on y est, la Bibliothèque.
scene3d.archives = () => {
  if (!svc) return;
  bridge.call('archivesList', { world: monde, delivered: true, limit: svc.plaques.length })
    .then((d) => { svc.setPlaques(d.entries); paintServices({ archives: d.total }); }).catch(() => {});
  loadLibrary();
};
// Le support a des nouvelles (cœur, événement « support ») : l'enseigne, l'agent d'accueil, et une capsule qui tombe
// dans le tube pour chaque nouveau ticket.
scene3d.support = (p) => {
  if (!p || typeof p !== 'object') return;
  const before = supportState.fresh;
  Object.assign(supportState, { configured: !!p.configured, fresh: p.fresh || 0, urgent: p.urgent || 0, error: p.error || null, vault: p.vault });
  if (supportState.fresh > before) { svc?.ping(t); svcRoom?.ping(t, supportState.fresh - before); }
  paintServices();
  hud.panelChanged('support');
};

// Les habitants des salles : leur nom, ce qu'on lit à leur survol et ce qu'ouvre un clic sur eux (leur tenue est
// dans la fiche de l'univers, sous le même nom).
const NPC_ROLES = {
  accueil: { ...noms.npcs.accueil, open: () => openSupport?.() },
  chefInspecteur: {
    ...noms.npcs.chefInspecteur, open: () => openControle(),
    describe() { return { name: this.name, hint: methodeRelecture ? `${this.hint} · méthode : « ${methodeRelecture} »` : this.hint }; },
  },
  archiviste: { ...noms.npcs.archiviste, open: () => openArchives() },
};
const npcSub = (role, text) => { for (const n of npcs) if (n.role === role && n.tag) n.tag.element.querySelector('.npc-sub').textContent = text; };
// Un habitant de la salle : sa tenue (look), sa place (spot : un poste, debout ou assis), ce qu'il est (what : name,
// hint, open, ou describe() qui les donne à jour). tag : son étiquette (les figurants n'en ont pas, leur nom s'affiche
// au survol) ; walkIn : il entre par la porte et suit ce trajet jusqu'à sa place.
function addNpc(look, spot, what, { tag = true, state = 'working', walkIn = null } = {}) {
  const person = createPerson(look, univers.dress);
  const n = { person, tag: null, ...what };
  person.root.traverse((o) => { o.userData.npc = n; });
  setState(person, state, t);
  scene.add(person.root);
  if (walkIn?.length) { person.root.position.copy(walkIn[0]); walk(person, walkIn.slice(1), () => seat(person, spot, true)); } else seat(person, spot);
  if (tag) {
    n.tag = label(`<span class="nm">${esc(n.name)}</span><span class="npc-sub"></span>`, 'tag npc', person.anchor, 0, 0, 0);
    const el = n.tag.element;
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.title = n.hint;
    el.addEventListener('click', (e) => { e.stopPropagation(); n.open(); });
    el.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); n.open(); } });
  }
  npcs.push(n);
  return n;
}
// Un habitant s'en va : par ce trajet (out), ou il disparaît.
function dropNpc(n, out = null) {
  npcs = npcs.filter((x) => x !== n);
  dropLabel(n.tag);
  if (!out?.length) { scene.remove(n.person.root); return; }
  n.person.faceTarget = null;
  n.person.leave = { at: t, route: out, until: t + LEAVE_MAX, held: false };
  leaving.add(n.person);
}
// Ce qu'ouvre un élément d'une salle (son act, donné par describe).
function doAct(act) {
  const [what, id] = act || [];
  if (what === 'relecture') openRelecture(id);
  else if (what === 'controle') openControle();
  else if (what === 'archive') openArchives(id);
  else if (what === 'archives') openArchives();
  else if (what === 'reglages') openArchives(null, { view: 'settings' });
}

// Entrer dans un service (key : commissariat, controle, bibliotheque ; then : ce qu'on fait une fois dedans). Sa salle
// est construite, ses habitants à leur place ; au Commissariat, les enquêteurs à leurs bureaux.
function enterService(key, then) {
  if (!svc || entering) return;
  if (inside === IN_SVC + key) { then?.(); return; }
  entering = true;
  hud.tooltip(null);
  renderer.domElement.style.cursor = '';
  fade.classList.add('on');
  setTimeout(() => {
    if (inside) unloadBuilding();
    inside = IN_SVC + key;
    svcRoom = svc.enter(key, scene);
    mergeStatic(svcRoom.group);
    svcRoom.exitLabel = label('<button type="button">↩ Sortir</button>', 'desk-plus exit-door', scene, ...svcRoom.door.at);
    svcRoom.exitLabel.element.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); e.currentTarget.blur(); leaveBuilding(); });
    for (const { role, spot } of svcRoom.npcs || []) addNpc({ ...(univers[role] || univers.bossLook), lead: true }, spot, { role, ...NPC_ROLES[role] });
    for (const r of svcRoom.readers || []) addNpc({ ...(univers.lecteur || univers.looks[0]) }, r, { ...noms.npcs.lecteur, open: () => openArchives() }, { tag: false });
    if (key === 'commissariat') for (const a of agents.filter((x) => x.kind === 'enqueteur')) if (!people.has(a.id)) spawn(a);
    loadLibrary();
    refreshDesks();
    paintServices();
    applyView();
    tween = null;
    world.setFrame(svcRoom.frame);
    fade.classList.remove('on');
    entering = false;
    then?.();
  }, 200);
}
function unloadService() {
  for (const [id, p] of people) {
    if (agents.find((a) => a.id === id)?.kind !== 'enqueteur') continue;
    dropLabel(p.tag);
    scene.remove(p.root);
    people.delete(id);
  }
  for (const p of leaving) scene.remove(p.root);
  leaving.clear();
  for (const n of npcs) { dropLabel(n.tag); scene.remove(n.person.root); }
  npcs = [];
  if (svcRoom) { dropLabel(svcRoom.exitLabel); disposeZone(svcRoom.group); }
  svc?.leave();
  svcRoom = null;
}

// Le Bureau de contrôle, quand on y est : les dossiers des tâches de ce monde (la i-ème a son dossier, son inspecteur
// et son drone). L'inspecteur d'une tâche en relecture n'est pas à son bureau : quand elle commence, il se lève et sort
// par la porte ; quand elle finit, il rentre et s'y rassied.
function syncControleRoom() {
  if (svcKeyOf(inside) !== 'controle' || !svcRoom?.posts) return;
  const room = svcRoom;
  room.setDossiers(tasks.slice(0, room.posts.length).map((task) => ({
    id: task.id, name: task.name, color: task.color, review: task.review || null, away: reviewing(task),
    repos: task.worktrees.map((w) => { const p = projectOf(w.projectId); return { name: p?.name || 'dépôt', color: safeColor(p?.color) }; }),
  })));
  room.posts.forEach((post, i) => {
    const n = npcs.find((x) => x.post === i);
    if (post.away && n) dropNpc(n, [...post.desk.route].reverse().slice(1));
    else if (!post.away && !n) {
      const describe = () => room.describe({ kind: 'poste', index: i }) || {};
      addNpc({ ...(univers.inspector || univers.bossLook), lead: true }, post.desk, { post: i, describe, open: () => doAct(describe().act) }, { tag: false, state: 'idle', walkIn: room.ready ? post.desk.route : null });
    }
  });
  room.ready = true;
}
// La Bibliothèque, quand on y est : les volumes du rayonnage (les tâches closes de ce monde, les plus récentes
// d'abord) et la jauge de la réserve.
function loadLibrary() {
  const room = svcRoom;
  if (svcKeyOf(inside) !== 'bibliotheque' || !room?.setVolumes) return;
  bridge.call('archivesList', { world: monde, limit: room.slots })
    .then((d) => { if (svcRoom !== room) return; room.setVolumes(d.entries); room.setReserve(d.stats, d.settings); }).catch(() => {});
}

// ---------- L'inspecteur du Bureau de contrôle ----------
// Pendant une relecture, à Mégapole, un drone quitte la piste du Bureau de contrôle, survole le bâtiment de la tâche et
// le balaie de son faisceau, puis revient. Dans le bâtiment (ou au Quai 0, sur le quai), l'inspecteur entre et se
// tient près des postes de la tâche, sa planchette à la main ; un clic sur lui ouvre la relecture.
const flights = new Map(); // tâche → { drone, back }
const inspectors = new Map(); // tâche → { person, tag, task }
const reviewing = (task) => !!task?.review && ['running', 'verifying'].includes(task.review.status);
function syncFlights() {
  if (!svc) return;
  const active = new Map();
  for (const task of tasks) if (reviewing(task)) active.set(task.id, task);
  for (const [wid, task] of active) {
    if (flights.has(wid)) continue;
    const d = svc.drone();
    d.root.position.copy(svc.pad);
    // Au-dessus du coin du toit, à côté de l'enseigne (qui le cacherait) ; son faisceau balaie le toit.
    const [x, y, z] = places.badgeAt(task.cell);
    const over = new V3(x + 2.4, y - 0.2, z + 1.2);
    d.speed = 9;
    d.flyTo(over, () => d.scan(true, 2.2), y + 3);
    flights.set(wid, { drone: d, back: false });
  }
  for (const [wid, f] of flights) {
    if (active.has(wid) || f.back) continue;
    f.back = true;
    f.drone.scan(false);
    f.drone.flyTo(svc.pad, () => { f.drone.dispose(); flights.delete(wid); svc.dronesOut = flights.size; });
  }
  svc.dronesOut = flights.size;
}
function syncInspectors() {
  for (const task of tasks) {
    const zone = zones.get(task.id);
    if (!zone) continue;
    {
      if (!reviewing(task) || inspectors.has(task.id)) continue;
      // Il se poste à côté du premier membre d'un dépôt relu (sinon au dernier poste), tourné vers lui.
      const relu = new Set((task.review.parts || []).map((p) => p.worktreeId));
      const mate = agents.find((a) => relu.has(a.worktreeId) && zone.desks[a.slot]) || agents.find((a) => a.task === task.id && a.worktreeId && zone.desks[a.slot]);
      const desk = mate ? zone.desks[mate.slot] : zone.desks[zone.desks.length - 1];
      if (!desk) continue;
      const center = new V3(zone.center[0], 0, zone.center[1]);
      const spot = desk.seat.clone().lerp(center, 0.5);
      if (spot.distanceTo(desk.seat) < 0.8) spot.add(new V3(0.8, 0, 0.6));
      const person = createPerson({ ...(univers.inspector || univers.bossLook), lead: true }, univers.dress);
      person.root.traverse((o) => { o.userData.inspector = task.id; });
      setState(person, 'working', t);
      scene.add(person.root);
      let route = null, back = null;
      try {
        const r = univers.arrival(desk, world.entrance);
        person.root.position.copy(r.from);
        route = [...r.path.slice(0, -1), spot];
        back = [...r.path.slice(0, -1)].reverse().concat(r.from);
      } catch { person.root.position.copy(spot); }
      const face = Math.atan2(desk.seat.x - spot.x, desk.seat.z - spot.z);
      if (route?.length) walk(person, route, () => stand(person, face)); else stand(person, face, false);
      const tag = label(`<span class="nm">🔍 ${esc(task.review.by || 'Inspecteur')}</span>`, 'tag inspector-tag', person.anchor, 0, 0, 0);
      tag.element.setAttribute('role', 'button');
      tag.element.title = `L’inspecteur ${SVC.controle.of} : voir la relecture`;
      tag.element.addEventListener('click', (e) => { e.stopPropagation(); openRelecture(task.id); });
      inspectors.set(task.id, { person, tag, task: task.id, back });
    }
  }
  // Relecture finie : il repart par où il est venu.
  for (const [wid, x] of inspectors) {
    if (reviewing(taskOf(x.task)) && zones.has(x.task)) continue;
    dropLabel(x.tag);
    inspectors.delete(wid);
    if (!zones.has(x.task)) { scene.remove(x.person.root); continue; }
    x.person.desk = { seat: x.person.root.position.clone() };
    if (x.back?.length) { x.person.faceTarget = null; x.person.leave = { at: t, route: x.back, until: t + LEAVE_MAX, held: false }; leaving.add(x.person); } else scene.remove(x.person.root);
  }
}
// Les inspecteurs d'un lieu qu'on quitte : ils disparaissent avec sa pièce.
function dropInspectors(tid) {
  for (const [wid, x] of inspectors) {
    if (x.task !== tid) continue;
    dropLabel(x.tag);
    scene.remove(x.person.root);
    inspectors.delete(wid);
  }
}
scene3d.reviews = () => { syncFlights(); syncInspectors(); paintServices(); };

// Filet de sécurité : la branche de base du projet n'est jamais proposée à la suppression, même si le cœur
// ne l'a pas signalée (isBase). Comparaison sans casse : sous Windows, Main et main sont la même branche.
const sameBranch = (x, y) => !!x && !!y && String(x).toLowerCase() === String(y).toLowerCase();
function markBase(st, base) {
  if (!st || typeof st !== 'object' || st.failed || st.isBase || !sameBranch(st.branch, base)) return st;
  return { ...st, isBase: true, canDeleteBranch: false };
}
const baseOf = (pid) => projectOf(pid)?.base;

// Nouvelle tâche : nom, brief (contrat d'API…), branche commune et dépôts concernés.
function newTask() {
  if (hud.isModalOpen()) return;
  hud.openNewTask({ onPickProject: pickProject, localRepos, onCreate: createTaskFrom });
}
// Ouvre la tâche décrite par le formulaire (nouvelle tâche, archive rouverte, dev d'un ticket).
function createTaskFrom(data) {
  return bridge.call('createTask', { ...data, world: monde }).then((task) => {
    const { warnings = [], notes = [], ...rest } = task;
    for (const w of warnings) hud.toast(`Worktree non créé — ${w}`, 8000);
    for (const n of notes) hud.toast(`Worktree créé, mais ${n}`, 10000);
    // L'événement « task » a pu arriver avant la réponse : un seul message dans les deux cas.
    if (upsertTask(rest)) hud.toast(`Tâche ${task.name} ouverte. Recrute des membres sur ses worktrees.`);
    const z = zones.get(task.id);
    if (z) focusOn(new V3(z.center[0], 0, z.center[1]), Math.max(camera.zoom, 1.3));
    return task;
  });
}

// Brancher un dépôt (Electron : sélecteur de dossier ; navigateur : chemin à saisir), dans le monde de l'univers. dir :
// un dossier déjà connu (un dépôt du dossier du souterrain), branché sans passer par le sélecteur. Le projet est
// ajouté tout de suite à la liste, sans attendre l'événement du cœur.
function pickProject(dir) {
  const picked = typeof dir === 'string' && dir ? bridge.call('addProject', dir, monde) : bridge.pickProject(monde);
  return picked.then((p) => {
    if (!p) return null;
    if (p.existed) hud.toast(`Le projet ${p.name} est déjà branché.`);
    const { existed, ...project } = p;
    if (!projectOf(project.id)) { projects.push(project); hud.render(agents, selectedId); }
    return projectOf(project.id);
  });
}

// Sous terre : les dépôts rangés dans le dossier du souterrain (C:\Dev), à brancher d'un clic.
const localRepos = monde === 'souterrain' ? () => bridge.call('localRepos') : null;

// ---------- Processus des projets et aperçus ----------
function procCountAt(key) {
  return procState.managed.filter((p) => p.status === 'running' && p.placeKey === key).length + procState.discovered.filter((p) => p.placeKey === key).length;
}
function procInfo() {
  const count = procState.managed.filter((p) => p.status === 'running').length + procState.discovered.length;
  hud.setProcessInfo(count, urlsByPlace(procState.managed, procState.discovered));
  refreshDesks();
}
// Où tourne un processus, en quelques mots (titre de l'aperçu, messages).
function placeLabel(key) {
  const kind = key.slice(0, 1), id = key.slice(2);
  if (kind === 'w') { const f = worktreeById(id); return f ? `${f.task.name} › ${projectOf(f.w.projectId)?.name || ''}` : ''; }
  if (kind === 'p') return projectOf(id)?.name || '';
  return 'worktree conservé';
}
function openPreview(url, title) {
  return ok(bridge.preview(url, title).catch((e) => { fail(e); throw e; }));
}
// Le cœur annonce un changement : aperçu dès qu'un serveur lancé avec « Aperçu » donne son adresse, alerte s'il
// s'arrête tout seul.
// Le lieu d'un processus est-il de ce monde ? (worktree d'une tâche, dépôt d'un projet, worktree conservé d'un projet)
function placeHere(key) {
  const kind = String(key || '').slice(0, 1), id = String(key || '').slice(2);
  if (kind === 'w') return !!worktreeById(id);
  if (kind === 'p') return !!projectOf(id);
  if (kind === 'k') return !!projectOf(id.split(':')[0]);
  return false;
}
function processesEvent(all) {
  const list = all.filter((p) => placeHere(p.placeKey));
  for (const p of list) {
    const before = procState.known.get(p.id);
    if (p.preview && p.url && p.status === 'running' && !procState.previewed.has(p.id)) {
      procState.previewed.add(p.id);
      openPreview(p.url, placeLabel(p.placeKey));
    }
    if (before === 'running' && p.status === 'exited' && !p.stopped && p.exitCode !== 0) {
      hud.toast(`« ${p.command} » s’est arrêté${p.exitCode != null ? ` (code ${p.exitCode})` : ''} (${placeLabel(p.placeKey)}) : son journal est dans « Processus ».`, 8000);
    }
    procState.known.set(p.id, p.status);
  }
  const ports = new Map(procState.managed.map((p) => [p.id, p.ports || []]));
  procState.managed = list.map((p) => ({ ...p, ports: ports.get(p.id) || [] }));
  procInfo();
  hud.processesChanged(list);
}
function openProcesses() {
  if (hud.isModalOpen() || deliveryOpening || projectOpening || taskOpening) return;
  hud.openProcesses({
    load: () => bridge.call('processesOverview', { world: monde }).then((d) => { procState.managed = d.managed; procState.discovered = d.discovered; procInfo(); return d; }),
    start: (key, opts) => call('startProcess', key, opts).then((it) => { procState.known.set(it.id, it.status); hud.toast(`« ${it.command} » lancé (${placeLabel(key)}).`); return it; }),
    stop: (id) => call('stopProcess', id),
    logs: (id, since) => bridge.call('processLogs', id, since),
    forget: (id) => call('forgetProcess', id),
    preview: (url, title) => openPreview(url, title),
    external: (url) => bridge.external(url).catch(fail),
    project: (pid) => { const p = projectOf(pid); return p ? { name: p.name, color: p.color } : null; },
  });
}

// Suivi des branches : tous les worktrees, par rapport à la branche principale, et leurs pull requests.
// Une action qui ouvre un autre écran (code, livraison, tâche, projet) ferme d'abord le suivi.
function openBranches() {
  if (hud.isModalOpen() || deliveryOpening || projectOpening || taskOpening) return;
  const then = (fn) => (...args) => { hud.closeRecruit(); return fn(...args); };
  hud.openBranches({
    load: () => bridge.call('worktreesOverview', { world: monde }),
    fetch: (pid) => bridge.call('fetchProject', pid),
    openPr: (pid, n) => call('openTrackedPr', pid, n).catch(() => {}),
    review: then((wtId) => openViewerFor(wtId)),
    deliver: then((wtId) => openDelivery(wtId)),
    task: then((tid) => openTask(tid)),
    project: then((pid) => openProject(pid)),
  });
}

// ---------- Le tableau des tâches (2D) ----------
// Toutes les tâches de ce monde sur un écran : un clic sur un membre ouvre sa fiche dans la scène, « Ouvrir » entre
// dans son bâtiment et ouvre le panneau de la tâche.
function openTableau() {
  if (hud.isModalOpen() || deliveryOpening || projectOpening || taskOpening) return;
  const inTask = (task) => new Set(task.worktrees.map((w) => `w:${w.id}`));
  hud.openTableau({
    data: () => ({ tasks, agents, projects }),
    procCount: (task) => {
      const keys = inTask(task);
      return procState.managed.filter((p) => p.status === 'running' && keys.has(p.placeKey)).length + procState.discovered.filter((d) => keys.has(d.placeKey)).length;
    },
    openMember: (id) => { hud.closeRecruit(); select(id, true); },
    openTask: (tid) => {
      hud.closeRecruit();
      if (places && taskOf(tid)) enterBuilding(tid, () => openTask(tid));
      else openTask(tid);
    },
    setNote: (tid, note) => bridge.call('updateTask', tid, { note }),
    setWait: (tid, opts) => bridge.call('setTaskWait', tid, opts).then((t) => { hud.toast(`Tâche « ${t.name} » en attente : ses membres sont en veille.`); return t; }),
    endWait: (tid) => bridge.call('endTaskWait', tid),
  });
}

// ---------- Archives, relecture, Bureau de contrôle ----------

// Les archives des tâches closes de ce monde. open : une archive à ouvrir d'emblée (une plaque du Mur des livraisons,
// un volume de la Bibliothèque) ; view 'settings' : les réglages d'emblée (la réserve de la Bibliothèque).
function openArchives(open = null, { view = null } = {}) {
  if (deliveryOpening || projectOpening || taskOpening) return;
  hud.openArchives({
    open, view,
    projects: projects.map((p) => ({ id: p.id, name: p.name })),
    load: (filters) => bridge.call('archivesList', { ...filters, world: monde }),
    get: (id) => bridge.call('archiveGet', id),
    conversation: (id) => bridge.call('archiveConversation', id),
    remove: (id) => bridge.call('archiveDelete', id),
    settings: (next) => bridge.call('archivesSettings', next),
    openUrl: (url) => bridge.external(url).catch(fail),
    // Rouvrir : une nouvelle tâche sur la même branche, avec le même brief et les dépôts encore branchés.
    reopen: (e) => {
      hud.closeRecruit();
      hud.openNewTask({
        onPickProject: pickProject, localRepos, onCreate: createTaskFrom,
        prefill: { title: 'Rouvrir une tâche', note: `D’après l’archive « ${e.name} ». Un worktree conservé sur cette branche est repris tel quel.`, name: e.name, brief: e.brief, branch: e.branch, projectIds: (e.worktrees || []).map((w) => w.projectId), ticket: e.ticket || undefined },
      });
    },
  });
}

// La relecture d'une tâche (tous ses dépôts ensemble) : son panneau (lancer, suivre, lire les remarques, les envoyer).
function openRelecture(taskId) {
  if (!taskId || deliveryOpening || projectOpening || taskOpening) return Promise.resolve(false);
  if (!taskOf(taskId)) { hud.toast('Cette tâche n’existe plus.'); return Promise.resolve(false); }
  return ok(call('relectureInfo', taskId).then((info) => hud.openRelecture(info, {
    refresh: () => bridge.call('relectureInfo', taskId),
    start: (opts) => bridge.call('relectureStart', taskId, opts).then((r) => { if (r?.warning) hud.toast(r.warning, 7000); return r; }),
    // Les fichiers que la relecture n'a pas lus : un inspecteur les relit à part.
    complete: () => bridge.call('relectureComplete', taskId),
    setBase: (projectId, base) => bridge.call('setProjectBase', projectId, base),
    dismiss: (id, reason) => bridge.call('relectureDismiss', taskId, id, reason),
    restore: (id) => bridge.call('relectureRestore', taskId, id),
    send: (ids, opts) => bridge.call('relectureSend', taskId, ids, opts),
    rules: (projectId, text) => bridge.call('relectureRules', projectId, text),
    member: (id) => { hud.closeRecruit(); select(id, true); },
    // Une remarque s'ouvre dans le worktree de son dépôt, avec les autres remarques de ce dépôt.
    openFile: (wtId, file, line, findings) => { hud.closeRecruit(); openViewerFor(wtId, { start: { scope: 'branch', file, line }, findings: findings.filter((f) => f.worktreeId === wtId) }); },
    // Personne dans ce dépôt : ses remarques deviennent la mission d'une recrue.
    recruit: (wtId, mission) => { hud.closeRecruit(); hud.openRecruit(taskId, undefined, wtId, mission); },
    toast: (text) => hud.toast(text, 8000),
  })));
}

// Le Bureau de contrôle : toutes les relectures de ce monde, et les réglages par projet.
function openControle() {
  if (deliveryOpening || projectOpening || taskOpening) return;
  hud.openControle({
    load: () => bridge.call('relecturesOverview', { world: monde }),
    open: (taskId) => { hud.closeRecruit(); openRelecture(taskId); },
    required: (pid, on) => bridge.call('setReviewBeforeDelivery', pid, on),
    // La méthode de relecture par défaut : celle du Bureau, ou un skill importé.
    methods: () => bridge.call('skillsState', { world: monde }),
    setMethod: (id) => bridge.call('skillSetReview', id, { world: monde }).then((st) => { refreshMethode(); return st; }),
    importSkill: () => openSkills({ view: 'import', forReview: true, back: true }),
    manageSkills: () => openSkills({ back: true }),
  });
}

// Les skills du Bureau (menu ⋯ › Skills, ou depuis le Bureau de contrôle) : la bibliothèque de ce monde, pour les
// membres et comme méthode de relecture. back : on vient du Bureau de contrôle, « ‹ » y ramène.
function openSkills({ view = 'list', forReview = false, back = false } = {}) {
  if (deliveryOpening || projectOpening || taskOpening) return;
  const w = { world: monde };
  // La méthode par défaut a pu changer : l'enseigne et le chef du service la montrent.
  const after = (st) => { refreshMethode(); return st; };
  hud.openSkills({
    state: () => bridge.call('skillsState', w),
    installed: () => bridge.call('skillsInstalled', w),
    preview: (source) => (source.refresh ? bridge.call('skillRefresh', source.refresh, w) : bridge.call('skillPreview', source, w)),
    import: (previewId, o) => bridge.call('skillImport', previewId, o).then(after),
    cancel: (previewId) => bridge.call('skillCancel', previewId),
    remove: (id) => bridge.call('skillRemove', id, w).then(after),
    setMembers: (id, on) => bridge.call('skillSetMembers', id, on, w),
    setReview: (id) => bridge.call('skillSetReview', id, w).then(after),
    view: (id) => bridge.call('skillView', id, w),
    pickFolder: (title) => bridge.pickFolder(title),
    ...(back ? { back: () => openControle() } : {}),
  }, { view, forReview, service: { name: SVC.controle.name, of: SVC.controle.of } });
}

// Le support (Commissariat) : la console des tickets. Seulement à la surface (le Quai 0 n'a pas de Commissariat).
// key : un ticket à ouvrir d'emblée (la fiche d'un enquêteur).
const openSupport = monde !== 'surface' ? null : (key = null) => {
  if (deliveryOpening || projectOpening || taskOpening) return;
  hud.openSupport({
    // Sans coffre (mode navigateur hors de Windows…), le jeton Jira serait gardé en clair : le panneau le dit.
    open: key, state: supportState, plainSecret: supportState.vault === false,
    projects: projects.filter((p) => (p.world || 'surface') === 'surface').map((p) => ({ id: p.id, name: p.name })),
    agents: () => agents.filter((a) => a.kind === 'enqueteur'),
    load: (filters) => bridge.call('supportTickets', filters),
    ticket: (k, extra) => bridge.call('supportTicket', k, extra ? { extra } : {}),
    attachment: (k, id) => bridge.call('supportAttachment', k, id),
    analyze: (k, opts) => bridge.call('supportAnalyze', k, opts),
    decide: (k, opts) => bridge.call('supportDecide', k, opts),
    note: (k, text) => bridge.call('supportNote', k, text),
    transitions: (k) => bridge.call('supportTransitions', k),
    transition: (k, id) => bridge.call('supportTransition', k, id),
    devPrefill: (k) => bridge.call('supportDevPrefill', k),
    setup: (opts) => bridge.call('supportSetup', opts).then((st) => { scene3d.support(st); return st; }),
    forget: () => bridge.call('supportForget').then((st) => { scene3d.support(st); return st; }),
    exclusions: (list) => bridge.call('supportExclusions', list).then((st) => { scene3d.support(st); return st; }),
    seen: () => bridge.call('supportSeen').catch(() => {}),
    openUrl: (url) => bridge.external(url).catch(fail),
    member: (id) => { hud.closeRecruit(); select(id, true); },
    // Lancer un dev : la nouvelle tâche, préremplie et liée au ticket ; le ticket passe « dev lancé » (et, si le chef
    // l'a coché, à « En cours » dans Jira).
    startDev: (k, prefill, moveId) => {
      hud.closeRecruit();
      hud.openNewTask({
        onPickProject: pickProject, localRepos,
        prefill: { ...prefill, title: `Lancer le dev du ticket ${k}`, note: 'Le brief reprend le ticket et l’analyse, données client masquées : les membres ne les voient pas non plus.' },
        onCreate: (data) => createTaskFrom(data).then(async (task) => {
          await bridge.call('supportDecide', k, { decision: 'dev', taskId: task.id }).catch(fail);
          if (moveId) await bridge.call('supportTransition', k, moveId).then(() => hud.toast(`Ticket ${k} passé en cours dans Jira.`)).catch(fail);
          return task;
        }),
      });
    },
  });
};

// Liste des projets branchés ; chacun ouvre son panneau (worktrees conservés, débrancher).
function openProjects() {
  if (hud.isModalOpen()) return;
  hud.openProjects({ onOpen: (pid) => openProject(pid), onPickProject: pickProject, localRepos });
}

// Panneau du projet : lu auprès du cœur (git), un seul à la fois, avec un message s'il tarde.
function openProject(pid) {
  const p = projectOf(pid);
  if (!p || projectOpening || taskOpening || deliveryOpening || hud.isModalOpen()) return Promise.resolve(false);
  hud.tooltip(null);
  projectOpening = pid;
  const { name, color } = p;
  const slow = setTimeout(() => hud.toast(`Lecture du projet ${name}…`), 400);
  const withLook = (info) => {
    if (!info || typeof info !== 'object') return info;
    const kept = Array.isArray(info.kept) ? info.kept.map((k) => markBase(k, info.base || baseOf(pid))) : info.kept;
    return { ...info, kept, id: pid, name: info.name || name, color: info.color || color };
  };
  return ok(call('projectInfo', pid).then((info) => {
    if (hud.isModalOpen() || !projectOf(pid)) return false;
    return hud.openProject(withLook(info), {
      onRefresh: () => bridge.call('projectInfo', pid).then(withLook),
      onRemoveWorktree: (path, opts) => bridge.call('removeWorktree', pid, path, opts),
      onRemoveProject: (opts) => {
        unplugging.add(pid);
        return bridge.call('removeProject', pid, opts).catch((e) => { unplugging.delete(pid); throw e; });
      },
      onOpenTask: (tid) => openTask(tid),
    });
  }).finally(() => { clearTimeout(slow); if (projectOpening === pid) projectOpening = null; }));
}

// Panneau de la tâche : brief, worktrees (état, membres, livraison), consigne à toute l'équipe, clôture.
function openTask(tid) {
  const z = zones.get(tid);
  if (!z || taskOpening || projectOpening || deliveryOpening || hud.isModalOpen()) return Promise.resolve(false);
  hud.tooltip(null);
  taskOpening = tid;
  const slow = setTimeout(() => hud.toast(`Lecture de la tâche ${z.task.name}…`), 400);
  const withLook = (info) => {
    if (!info || typeof info !== 'object') return info;
    const worktrees = Array.isArray(info.worktrees) ? info.worktrees.map((w) => markBase(w, w.base || baseOf(w.projectId))) : [];
    return { ...info, worktrees, color: info.color || z.task.color };
  };
  return ok(call('taskInfo', tid).then((info) => {
    if (hud.isModalOpen() || !zones.has(tid)) return false;
    return hud.openTask(withLook(info), {
      onRefresh: () => bridge.call('taskInfo', tid).then(withLook),
      onUpdate: (data) => bridge.call('updateTask', tid, data),
      onWait: (opts) => bridge.call('setTaskWait', tid, opts),
      onEndWait: () => bridge.call('endTaskWait', tid),
      onAddProject: (pid) => bridge.call('addTaskWorktree', tid, pid),
      onPickProject: pickProject,
      onRecruit: (wtId) => hud.openRecruit(tid, undefined, wtId),
      onDeliver: (wtId) => openDelivery(wtId),
      onOpenWork: (wtId) => openFolder(wtId, 'le worktree'),
      onReview: (wtId) => openViewerFor(wtId),
      onRelecture: (taskId) => openRelecture(taskId),
      onTerminal: (wtId) => ok(call('openTerminal', wtId).then((done) => { if (!done) hud.toast('Le terminal n’a pas pu être ouvert.'); return done; })),
      onOpenPr: (wtId) => call('openPr', wtId).catch(() => {}),
      onRemoveWorktree: (wtId, opts) => bridge.call('removeTaskWorktree', tid, wtId, opts),
      onTalkAll: (text, files) => bridge.call('talkTask', tid, text, files),
      onSelectMember: (id) => select(id, true),
      onChanges: (wtId) => bridge.call('workChanges', wtId, 'local'),
      onFile: (wtId, path, opts) => bridge.call('workFile', wtId, path, { ...opts, scope: 'local', mode: 'diff' }),
      onClose: (opts) => {
        closingTasks.add(tid);
        // Clôture refusée en cours de route : les membres déjà libérés, retenus à leur poste, s'en vont quand même.
        return bridge.call('closeTask', tid, opts).catch((e) => {
          closingTasks.delete(tid);
          const z = zones.get(tid);
          if (z) startLeaving(z);
          throw e;
        });
      },
    });
  }).finally(() => { clearTimeout(slow); if (taskOpening === tid) taskOpening = null; }));
}

// ---------- Membres ----------
// Sa tenue : celle de l'univers qui correspond à son numéro d'arrivée ; son profil peut l'accessoiriser (dress).
// Le référent porte la tenue de responsable de son lieu (univers.leads, par lieu ou default) par-dessus son allure.
function lookOf(agent) {
  const look = { ...univers.looks[(agent.look || 0) % univers.looks.length], role: agent.role };
  if (agent.kind === 'enqueteur' && univers.enqueteur) return { ...look, ...univers.enqueteur, lead: true };
  if (!agent.referent) return look;
  const cell = taskOf(agent.taskId ?? agent.task)?.cell;
  const outfit = univers.leads?.[univers.places?.[cell]?.id] || univers.leads?.default || {};
  return { ...look, ...outfit, lead: true };
}
function viewOf(payload) {
  return { ...payload, project: payload.projectId, task: payload.taskId, look: lookOf(payload) };
}

// Sa fatigue (fatigue.js) : le remplissage de son contexte se lit à sa posture, et pendant sa pause café il boit le sien.
function applyFatigue(p, a) {
  setTired(p, contextOf(a)?.fatigue || 0, !!a.compacting, t);
}

// quiet : il revient de sa pause (pas de message).
function spawn(a, walkIn = false, quiet = false) {
  const desk = a.kind === 'enqueteur' ? (svcKeyOf(inside) === 'commissariat' ? svcRoom?.desks[a.slot] : null) : zones.get(a.task)?.desks[a.slot];
  if (!desk) return;
  desk.agent = a.id;
  // En pause dehors : son poste l'attend, vide, avec son bandeau.
  if (breaks?.isOut(a.id)) { showDeskTag(a, desk); return; }
  const p = createPerson(a.look, univers.dress);
  p.id = a.id;
  p.desk = desk;
  setState(p, a.state, t);
  applyFatigue(p, a);
  scene.add(p.root);
  p.tag = memberTag(a, p.anchor);
  people.set(a.id, p);
  if (walkIn) {
    // L'univers dit d'où arrive la recrue et par où elle passe pour rejoindre son poste.
    const { from, facing, path } = univers.arrival(desk, world.entrance);
    p.root.position.copy(from);
    p.root.rotation.y = facing;
    walk(p, path, () => {
      seat(p, desk, true);
      if (!quiet) hud.toast(`${a.name} s’est installé à son poste.`);
    });
  } else seat(p, desk);
}

// Notification sur le bureau de Windows quand un membre a terminé, attend ta réponse ou ne peut plus avancer, si le
// Bureau n'est pas sous tes yeux (notifications.js). before : sa signature avant la mise à jour.
function notifyDesktop(before, a) {
  if (!notificationsOn() || inSight()) return;
  const task = taskOf(a.task), p = projectOf(a.project);
  const where = [task?.name, (task?.worktrees.length || 0) > 1 ? p?.name : null].filter(Boolean).join(' › ');
  const n = notificationFor(before, a, { where, question: asksQuestion(a) ? lastQuestion(a.report) || 'Une question pour toi' : '' });
  if (n) bridge.notify(n);
}
// Clic sur une notification : le Bureau revient au premier plan (fait par Electron ou le navigateur) sur sa fiche.
function openFromNotification(id) {
  // Sous terre, la notification d'un membre de la surface : on remonte, et sa fiche s'ouvre là-haut.
  if (ailleurs.has(id)) { takePassage(id); return; }
  if (!agents.some((x) => x.id === id)) return;
  select(id, true);
}
async function toggleNotifications() {
  const on = setNotificationsOn(!notificationsOn());
  // Mode navigateur : l'autorisation se demande au clic du chef.
  const perm = on ? await bridge.notifyPermission(true) : null;
  hud.setNotifyButton(on, perm);
  hud.toast(!on ? 'Notifications coupées.'
    : perm === 'granted' ? 'Notifications activées : quand le Bureau n’est pas au premier plan, tu es prévenu si un membre a terminé, attend ta réponse ou ne peut plus avancer.'
      : perm === 'unsupported' ? 'Ce navigateur ne sait pas afficher de notifications.'
        : 'Le navigateur bloque les notifications de cette page : autorise-les dans ses réglages.');
}

// Mode navigateur : arrêter le Bureau, c'est-à-dire son serveur, ses sessions et ce qu'il a lancé. Les membres
// reprendront leur conversation au prochain lancement.
async function stopBureau() {
  if (!window.confirm('Arrêter le Bureau ?\n\nSes membres s’arrêtent (ils reprendront leur conversation au prochain lancement), ainsi que les serveurs qu’il a lancés.')) return;
  const ask = (force) => bridge.stop(force).catch((e) => ({ error: e.message }));
  let r = await ask(false);
  if (r?.delivering) {
    if (!window.confirm('Une livraison (commit, push ou pull request) est en cours : arrêter le Bureau maintenant la couperait en cours de route.\n\nArrêter quand même ?')) return;
    r = await ask(true);
  }
  if (!r?.stopping) { hud.toast(`Le Bureau n’a pas pu être arrêté${r?.error ? ` : ${r.error}` : '.'}`); return; }
  renderer.setAnimationLoop(null);
  document.body.innerHTML = `<main style="min-height:100vh;display:grid;place-content:center;gap:8px;text-align:center;font:16px/1.5 system-ui,sans-serif;color:#C9CED8;background:#12151C">
    <strong style="font-size:20px;color:#fff">Le Bureau est arrêté.</strong>
    <span>Pour le rouvrir : <code>/workspace:open</code> dans Claude Code (ou <code>npm run web</code>). Tu peux fermer cet onglet.</span></main>`;
}

function upsertAgent(payload) {
  const v = viewOf(payload);
  const a = agents.find((x) => x.id === v.id);
  // Membre d'une tâche qui n'est plus (ou pas encore) là : rien à montrer. Dans un univers à bâtiments, la tâche
  // existe sans que son intérieur soit construit : le membre est connu, il apparaîtra quand on entrera.
  if (!a && v.kind !== 'enqueteur' && !zones.has(v.task) && !(places && taskOf(v.task))) return;
  if (!a) {
    agents.push(v);
    spawn(v, !!payload.justRecruited);
    if (payload.justRecruited) {
      const mates = v.worktreeId ? agents.filter((x) => x.worktreeId === v.worktreeId && x.id !== v.id).map((x) => x.name) : [];
      const lead = v.leadId && agents.find((x) => x.id === v.leadId);
      hud.toast(v.kind === 'relecteur' ? `${v.name}, inspecteur ${SVC.controle.of}, vient relire la tâche ${taskOf(v.task)?.name || ''}.`
        : v.kind === 'enqueteur' ? `${v.name} enquête sur le ticket ${v.ticket || ''}.`
        : v.referent ? `${v.name} arrive comme référent de la tâche, pour la mission « ${v.mission} ».`
        : `${v.name} arrive pour la mission « ${v.mission} »${lead ? `, confiée par ${lead.name}` : ''}${mates.length ? `, dans le même worktree que ${mates.join(', ')}` : ''}.`);
    }
  } else {
    const before = signature(a);
    const ctxBefore = a.context;
    Object.assign(a, v);
    notifyDesktop(before, a);
    // Fin de tour : sa conversation vient de devenir longue et son cache est chaud, la pause café coûte peu.
    const nudge = restNudge(ctxBefore, a);
    if (nudge) hud.toast(nudge, 9000);
    const p = people.get(a.id);
    if (p) { setState(p, a.state, t); applyFatigue(p, a); }
    // Il se remet au travail (ou t'attend) : s'il était en pause dehors, il rentre aussitôt.
    syncBreaks();
    refreshTag(a);
    // La fiche ne redessine que ce qui a changé (activité, avancement, demande…).
    if (a.id === selectedId) hud.showPerson(a);
  }
  refreshDesks();
  hud.render(agents, selectedId);
}

// Un membre qui s'en va se lève et repart à pied par le chemin de son arrivée, à l'envers, jusqu'à la sortie de
// l'univers (porte, bouche de métro…), puis quitte la scène. Il n'est plus un membre : ni étiquette, ni clic.
// Des membres qui partent ensemble se lèvent l'un après l'autre, pour ne pas marcher les uns dans les autres.
// hold : la tâche est en train d'être close depuis sa fiche, encore ouverte par-dessus la scène. Le membre reste à
// son poste, sans étiquette, jusqu'à la fin de la clôture (startLeaving), pour que le chef le voie partir.
const leaving = new Set();
const fading = []; // îlots clos qui attendent que leurs membres se soient levés : { group, at }
const LEAVE_MAX = 30; // au-delà (chemin bloqué), il disparaît
const LEAVE_GAP = 0.5; // secondes entre deux départs
const ZONE_FADE = 1.6; // l'îlot disparaît ce temps après que le dernier s'est levé
let nextLeave = 0;
function leave(p, hold = false) {
  let route = null;
  try {
    const { from, path } = univers.arrival(p.desk, world.entrance);
    route = [...path].reverse().slice(1).concat(from);
  } catch { route = null; }
  if (!route?.length) { scene.remove(p.root); return; }
  p.faceTarget = null;
  p.leave = { at: Infinity, route, until: Infinity, held: true };
  leaving.add(p);
  if (!hold) schedule(p.leave);
}
function schedule(l) {
  l.held = false;
  l.at = Math.max(t, nextLeave);
  nextLeave = l.at + LEAVE_GAP;
  l.until = l.at + LEAVE_MAX;
}
// Les membres retenus aux postes d'un îlot partent, l'un après l'autre. Renvoie le moment où le dernier se lève
// (null si personne n'y est encore).
function startLeaving(zone) {
  let last = null;
  for (const p of leaving) {
    if (!zone.desks.includes(p.desk)) continue;
    if (p.leave.held) schedule(p.leave);
    last = Math.max(last ?? -Infinity, p.leave.route ? p.leave.at : t);
  }
  return last;
}
function updateLeaving(dt) {
  for (const p of leaving) {
    const l = p.leave;
    if (l.route && t >= l.at) { walk(p, l.route, () => { l.done = true; }); l.route = null; }
    updatePerson(p, dt, t);
    if (l.done || t > l.until) { scene.remove(p.root); leaving.delete(p); }
  }
  for (let k = fading.length - 1; k >= 0; k--) {
    if (t < fading[k].at) continue;
    scene.remove(fading[k].group);
    disposeZone(fading[k].group);
    fading.splice(k, 1);
  }
}

// quiet : départ déjà annoncé ailleurs (écran de libération, clôture de la tâche, débranchement du projet).
function removeAgent(id, quiet = false) {
  const i = agents.findIndex((x) => x.id === id);
  if (i < 0) return;
  const a = agents[i];
  const p = people.get(id);
  if (p) {
    p.tag.removeFromParent(); p.tag.element.remove();
    leave(p, closingTasks.has(a.task));
    people.delete(id);
  }
  // Son poste se libère (il pouvait être vide : membre en pause dehors, qui rentre alors à pied par la porte).
  for (const d of [...(zones.get(a.task)?.desks || []), ...(svcRoom?.desks || [])]) if (d.agent === id) d.agent = null;
  dropDeskTag(id);
  breaks?.stop(id, !inside);
  agents.splice(i, 1);
  if (selectedId === id) select(null);
  hud.forgetAgent(id);
  refreshDesks();
  hud.render(agents, selectedId);
  const announced = releasing.delete(id) || unplugging.has(a.project) || closingTasks.has(a.task);
  if (!quiet && !announced) hud.toast(`${a.name} a quitté son poste. Son worktree reste dans la tâche.`);
}

function refreshDesks() {
  if (places) { for (const task of tasks) paintBadge(task); markOccupied(); }
  syncControleRoom();
  for (const d of svcRoom?.desks || []) {
    setCups(d, d.agent ? contextOf(agents.find((x) => x.id === d.agent))?.cups || 0 : 0);
    if (!d.agent) univers.paintScreen(d, 'off', t);
  }
  for (const zone of zones.values()) {
    const tid = zone.task.id;
    const members = agents.filter((a) => a.task === tid && a.kind !== 'relecteur').length;
    const waiting = agents.filter((a) => a.task === tid && a.state === 'waiting').length;
    // Serveurs en cours dans les worktrees de la tâche (lancés par le Bureau, ou vus au dernier relevé).
    const running = zone.task.worktrees.reduce((n, w) => n + procCountAt(`w:${w.id}`), 0);
    zone.sign.element.querySelector('.zone-sub').textContent = `${members} membre${members > 1 ? 's' : ''}${waiting ? ` · ${waiting} attend${waiting > 1 ? 'ent' : ''} ta réponse` : ''}${running ? ` · ▶ ${running} en cours` : ''}`;
    for (const d of zone.desks) {
      // Les gobelets vides de son occupant (son contexte se remplit) ; un poste libre est débarrassé.
      setCups(d, d.agent ? contextOf(agents.find((x) => x.id === d.agent))?.cups || 0 : 0);
      if (!d.agent && !d.plus) {
        // Le bureau à part : celui du référent de la tâche.
        d.plus = d.lead
          ? label('<button title="Un référent recrute et coordonne lui-même des membres">+ Référent</button>', 'desk-plus lead', scene, d.seat.x, 1.1, d.seat.z)
          : label('<button>+ Recruter ici</button>', 'desk-plus', scene, d.seat.x, 1.1, d.seat.z);
        d.plus.element.querySelector('button').addEventListener('click', () => hud.openRecruit(tid, d.lead ? 'lead' : d.slot));
        univers.paintScreen(d, 'off', t);
      } else if (d.agent && d.plus) {
        d.plus.removeFromParent();
        d.plus.element.remove();
        d.plus = null;
      }
    }
  }
}

function select(id, focus = false) {
  const wanted = id && agents.find((x) => x.id === id);
  // En pause dehors, on le retrouve dans la ville, sauf si l'on est dans son bâtiment (son poste vide, son bandeau) ;
  // sinon, dans son bâtiment.
  const away = !!wanted && !!breaks?.isOut(id);
  if (places && wanted && focus && wanted.kind === 'enqueteur') {
    if (svc && svcKeyOf(inside) !== 'commissariat') { enterService('commissariat', () => select(id, true)); return; }
  } else if (places && wanted && focus && away && inside && inside !== wanted.task) { leaveBuilding(() => select(id, true)); return; }
  else if (places && wanted && focus && !away && wanted.task !== inside && wanted.kind !== 'relecteur') { enterBuilding(wanted.task, () => select(id, true)); return; }
  selectedId = id;
  for (const [pid, p] of people) p.tag.element.classList.toggle('selected', pid === id);
  for (const [pid, d] of deskTags) d.label.element.classList.toggle('selected', pid === id);
  const a = agents.find((x) => x.id === id);
  hud.showPerson(a || null);
  hud.render(agents, selectedId);
  ring.visible = !!a;
  const fig = a && (people.get(id) || (away && !inside && breaks.figure(id)));
  if (focus && fig) focusOn(fig.root.position);
  else if (focus && a && deskTags.get(id)) focusOn(deskTags.get(id).desk.seat);
}

function focusOn(pos, zoom = Math.max(camera.zoom, 1.7)) {
  tween = { from: controls.target.clone(), to: new V3(pos.x, 0, pos.z), z0: camera.zoom, z1: zoom, t0: t, dur: 0.55 };
}

// ---------- Actions du chef ----------
// Chaque action renvoie une promesse : true si elle a abouti, false sinon (l'erreur est affichée).
const ok = (p) => p.then((r) => r !== false).catch(() => false);
const VALID_IN = { approve: 'waiting', deny: 'waiting', always: 'waiting', see: 'error', retry: 'error', merge: 'done' };
function decide(id, act, requestId) {
  const a = agents.find((x) => x.id === id);
  if (!a) return Promise.resolve(false);
  if (VALID_IN[act] && a.state !== VALID_IN[act]) { hud.toast(`La situation de ${a.name} a changé : cette réponse n’est plus valable.`); return Promise.resolve(false); }
  // Question de Claude : « refuser », c'est le laisser choisir.
  if (act === 'deny' && a.request?.tool === 'Question') return ok(call('decide', id, requestId || a.request.id, 'deny').then(() => hud.toast(`${a.name} va choisir et te dira quelle option.`)));
  if (act === 'approve' || act === 'deny' || act === 'always') return ok(call('decide', id, requestId || a.request?.id, act));
  if (act === 'see' || act === 'review') return openWork(a);
  if (act === 'retry') return ok(call('talk', id, retryText(a), undefined, 'relance'));
  if (act === 'merge') return openDelivery(a.worktreeId);
  if (act === 'check') return checkAuth();
  if (act === 'release') return personAction(id, 'release');
  if (act === 'answer') {
    // Question posée en texte : on ouvre sa fiche pour lui répondre.
    select(id, true);
    hud.focusReply();
    return Promise.resolve(true);
  }
  return Promise.resolve(false);
}

// Réponse du chef à une question de Claude (une réponse par question).
function answerQuestion(id, requestId, answers) {
  const a = agents.find((x) => x.id === id);
  if (!a) return Promise.resolve(false);
  if (a.state !== 'waiting' || a.request?.tool !== 'Question') { hud.toast(`La situation de ${a.name} a changé : cette réponse n’est plus valable.`); return Promise.resolve(false); }
  return ok(call('answer', id, requestId || a.request.id, answers).then(() => hud.toast(`Réponse envoyée à ${a.name}.`)));
}

// Consigne de « Relancer » : le détail de l'erreur quand elle peut venir du projet ; pour une coupure
// (connexion, limite, serveurs), simplement reprendre, sans chercher un bug qui n'existe pas.
function retryText(a) {
  if (a.errorKind === 'resume-lost') return 'Ta conversation précédente n’a pas pu être reprise. Regarde ce qui est déjà fait dans ton worktree (git status, git diff), puis reprends ta mission.';
  if (a.errorKind) return 'Reprends ta mission là où tu t’étais arrêté.';
  const detail = String(a.errorReport || a.action || '').trim().slice(-4000);
  return detail ? `Tu as rencontré cette erreur :\n\n${detail}\n\nSi elle vient du projet, corrige-la, puis reprends ta mission.`
    : 'Tu as rencontré une erreur. Analyse-la, corrige-la, puis reprends ta mission.';
}

// Relit la connexion de claude ; le message dit si la vérification a pu se faire.
function authMessage(st) {
  const membersOff = agents.some((x) => x.state === 'error' && x.errorKind === 'auth');
  if (st.mode === 'real') return `claude est connecté : les prochains membres seront de vraies sessions.${membersOff ? ' Clique sur « Reprendre » pour relancer les membres bloqués.' : ''}`;
  if (st.auth?.error) return 'La connexion de claude n’a pas pu être vérifiée (délai dépassé ou lancement impossible). Réessaie dans un instant.';
  if (!st.auth?.installed) return 'claude est introuvable sur cette machine : les membres restent simulés.';
  return 'claude n’est connecté à aucun compte : lance « claude » dans un terminal, tape /login, puis vérifie à nouveau. En attendant, les membres sont simulés.';
}
function checkAuth() {
  return ok(call('refreshAuth').then((st) => { hud.toast(authMessage(st)); return true; }));
}

// Limites d'utilisation relues à la demande (clic sur la jauge) : le cœur peut lancer claude quelques secondes.
function refreshUsage() {
  return call('refreshUsage').then((l) => {
    // Lecture ratée : les valeurs déjà affichées restent, on le dit.
    if (l?.refreshFailed) { hud.toast('Les limites d’utilisation n’ont pas pu être relues. Réessaie dans un instant.'); return l; }
    if (l && typeof l === 'object') hud.setLimits(l);
    if (l?.available === false && !l.block) hud.toast('Les limites d’utilisation ne sont pas lisibles avec cette connexion : le coût estimé s’affiche à la place.');
    return l;
  });
}

// Livraison d'un worktree (tout le travail de ses membres) : on récupère le récapitulatif, puis l'écran de
// livraison décide. Un seul à la fois, avec un message s'il tarde.
function openDelivery(wtId) {
  if (deliveryOpening || hud.isModalOpen()) return Promise.resolve(false);
  const found = worktreeById(wtId);
  if (!found) { hud.toast('Ce worktree ne fait plus partie d’aucune tâche.'); return Promise.resolve(false); }
  deliveryOpening = wtId;
  const label = `${projectOf(found.w.projectId)?.name || 'dépôt'} · ${found.task.name}`;
  const slow = setTimeout(() => hud.toast(`Préparation du récapitulatif de livraison (${label})…`), 400);
  return ok(call('deliveryInfo', wtId).then((info) => {
    if (hud.isModalOpen()) return false;
    const target = { worktreeId: wtId, task: found.task.id, title: `${info.projectName || 'dépôt'} · ${info.taskName || found.task.name}`, members: info.members || [] };
    return hud.openDelivery(target, info, {
      onDeliver: (opts) => bridge.call('deliver', wtId, opts),
      onRefresh: () => bridge.call('deliveryInfo', wtId),
      onOpenPr: () => call('openPr', wtId).catch(() => {}),
      onRelecture: () => openRelecture(found.task.id),
    });
  }).finally(() => { clearTimeout(slow); deliveryOpening = null; }));
}

// Libération : une confirmation (sa session s'arrête). Son worktree reste à la tâche, ou le chef le ferme s'il est
// le dernier à y travailler : l'état du worktree est lu d'abord, pour montrer ce que sa fermeture ferait perdre.
function openRelease(a) {
  if (releaseOpening || deliveryOpening || projectOpening || taskOpening || hud.isModalOpen()) return Promise.resolve(false);
  releaseOpening = a.id;
  const ctx = { taskName: taskOf(a.task)?.name || '', projectName: projectOf(a.project)?.name || '' };
  const slow = setTimeout(() => hud.toast(`Lecture du worktree de ${a.name}…`), 400);
  // État illisible : l'écran s'ouvre quand même, le worktree reste alors en place.
  const read = () => bridge.call('releaseInfo', a.id).catch((e) => (agents.some((x) => x.id === a.id) ? { failed: true, error: e.message } : { gone: true }));
  return read().then((info) => {
    if (info?.gone || hud.isModalOpen() || !agents.some((x) => x.id === a.id)) return false;
    return hud.openRelease(a, info, ctx, {
      onRefresh: read,
      onRelease: (opts) => {
        releasing.add(a.id);
        // Tâche close dans la foulée : l'écran de libération l'annonce (pas de message en double) et le membre part
        // avec l'îlot. Si elle n'est finalement pas close, il s'en va normalement.
        if (opts?.closeTask) closingTasks.add(a.task);
        const undo = () => { if (closingTasks.delete(a.task)) { const z = zones.get(a.task); if (z) startLeaving(z); } };
        return bridge.call('release', a.id, opts).then(
          (res) => { if (opts?.closeTask && !res?.taskClosed) undo(); return res; },
          (e) => { releasing.delete(a.id); undo(); throw e; },
        );
      },
    });
  }).finally(() => { clearTimeout(slow); if (releaseOpening === a.id) releaseOpening = null; });
}

function openFolder(id, what) {
  return ok(call('openWork', id).then((done) => {
    if (done) hud.toast(`${what[0].toUpperCase()}${what.slice(1)} s’ouvre dans VS Code.`); else hud.toast('VS Code n’a pas pu être lancé.');
    return done;
  }));
}
// « Voir son travail » : la visionneuse du Bureau (fichiers changés, diff, code du projet), VS Code à un clic.
const openWork = (a) => openViewerFor(a.id);

// Visionneuse du travail d'un poste : id d'un membre (son worktree, partagé ou non) ou d'un worktree.
function openViewerFor(id, { start = null, findings = null } = {}) {
  if (deliveryOpening || projectOpening || taskOpening || hud.isModalOpen()) return Promise.resolve(false);
  let a = agents.find((x) => x.id === id);
  // L'inspecteur n'a pas de worktree : on montre le premier dépôt qu'il relit.
  if (a?.kind === 'relecteur') { const t = taskOf(a.task); id = t?.review?.parts?.[0]?.worktreeId || t?.worktrees[0]?.id; a = null; }
  const found = worktreeById(a ? a.worktreeId : id);
  if (!found) { hud.toast('Ce poste ne fait plus partie d’aucune tâche.'); return Promise.resolve(false); }
  hud.tooltip(null);
  const p = projectOf(found.w.projectId);
  const others = agents.filter((x) => x.worktreeId === found.w.id && x.id !== a?.id).map((x) => x.name);
  const subtitle = `${esc(found.task.name)} › ${esc(p?.name || 'dépôt')} · <code>${esc(found.w.branch)}</code>${others.length ? ` · worktree partagé avec ${esc(others.join(', '))}` : ''}`;
  hud.openViewer({ title: a ? `Travail de ${a.name}` : `Worktree ${p?.name || ''}`, subtitle, worktreeId: found.w.id, agentId: a?.id, start, findings: findings || found.task.review?.findings?.filter((f) => f.worktreeId === found.w.id) || null }, {
    commits: () => bridge.call('workCommits', id),
    changes: (scope, commit) => bridge.call('workChanges', id, scope, commit),
    file: (path, opts) => bridge.call('workFile', id, path, opts),
    files: () => bridge.call('workFiles', id),
  }, () => openFolder(id, a ? `le poste de ${a.name}` : 'le worktree'));
  return Promise.resolve(true);
}

// files : pièces jointes d'une consigne (lues par l'interface, copiées par le cœur).
function personAction(id, act, text, files) {
  const a = agents.find((x) => x.id === id);
  if (!a) return Promise.resolve(false);
  // fresh-talk : sa conversation dormait trop longtemps pour être rechargée ; il repart à neuf avec ce message.
  if (act === 'talk' || act === 'fresh-talk') {
    const n = files?.length || 0;
    const with_ = n ? ` avec ${filesLabel(n)}` : '';
    if (act === 'fresh-talk') {
      return ok(call('freshStart', id).then(() => call('talk', id, text, n ? files : undefined))
        .then(() => hud.toast(`${a.name} repart à neuf avec ta consigne${with_} : nouvelle conversation, qui commence par son dernier compte rendu.`)));
    }
    return ok(call('talk', id, text, n ? files : undefined).then(() => hud.toast(`Consigne envoyée à ${a.name}${with_}.`)));
  }
  if (act === 'pause') return ok(call('pause', id));
  // Arrêter : son tour s'arrête net et tes messages non lus sont annulés ; tu lui dis ensuite autre chose.
  if (act === 'stop') return ok(call('stop', id).then(() => hud.toast(`${a.name} s’est arrêté. Dis-lui ce que tu veux à la place.`)));
  if (act === 'resume') return ok(call('resume', id));
  if (act === 'compact') return ok(call('compact', id).then(() => { hud.toast(`${a.name} fait une pause café : il résume sa conversation.`); return true; }));
  if (act === 'fresh') return ok(call('freshStart', id).then(() => { hud.toast(`${a.name} repartira à neuf à ta prochaine consigne.`); return true; }));
  if (act === 'review') return openWork(a);
  if (act === 'terminal') return ok(call('openTerminal', id).then((done) => { if (!done) hud.toast('Le terminal n’a pas pu être ouvert.'); return done; }));
  if (act === 'deliver') return openDelivery(a.worktreeId);
  if (act === 'open-pr') return ok(call('openPr', id));
  if (act === 'task') return openTask(a.task);
  if (act === 'relecture') return openRelecture(a.task);
  if (act === 'support') return openSupport?.(a.ticket);
  if (act === 'preview') {
    const url = hud.urlsForWorktree(a.worktreeId)[0];
    return url ? openPreview(url, `${taskOf(a.task)?.name || ''} › ${projectOf(a.project)?.name || ''}`) : Promise.resolve(false);
  }
  if (act === 'autonomy') {
    return ok(call('setAutonomy', id, text).then((v) => {
      if (!v?.modeWarning) hud.toast(text === 'auto' ? `${a.name} passe en mode auto : seules les actions douteuses te seront soumises.` : `Autonomie de ${a.name} changée.`);
      return true;
    }));
  }
  if (act === 'chrome') {
    return ok(call('setChrome', id, text === true).then(() => {
      hud.toast(text === true ? `${a.name} a accès à Chrome à partir de ta prochaine consigne.` : `${a.name} n’a plus accès à Chrome.`);
      return true;
    }));
  }
  // Fiche et boîte « À traiter » passent toutes deux par l'écran de libération.
  if (act === 'release') return openRelease(a);
  return Promise.resolve(false);
}

function recruit({ task, worktree, project, mission, role, autonomy, chrome, referent, slot: wanted, files }) {
  call('recruit', { taskId: task, worktreeId: worktree || undefined, projectId: project || undefined, mission, role, autonomy, chrome: chrome === true, referent: referent === true, slot: wanted, files: files?.length ? files : undefined }).then(() => {
    select(null);
    focusOn(world.home.target, world.home.zoom);
  }).catch(() => {});
}

// ---------- Survol et clic sur les personnages ----------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let down = null;
// Ce qui est sous la souris : un membre, ou l'écran d'un poste occupé (un clic ouvre alors son travail).
function pickAt(e) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  // Le passage vers l'autre monde (bouche de métro, escalier), s'il est devant tout le reste.
  const pass = passage && !inside ? ray.intersectObjects(passage.hits, true)[0] : null;
  if (places && !inside) {
    const b = ray.intersectObjects(places.hits, true)[0];
    const sv = svc ? ray.intersectObjects(svc.hits, true)[0] : null;
    if (sv && (!b || sv.distance < b.distance) && (!pass || sv.distance < pass.distance)) {
      let o = sv.object;
      if (o.userData.plaque) return { plaque: o.userData.plaque };
      while (o && !o.userData.svc) o = o.parent;
      if (o) return { svc: o.userData.svc };
    }
    // Un membre en pause dehors, devant le reste.
    const f = breaks ? ray.intersectObjects(breaks.hits(), true)[0] : null;
    if (f && (!b || f.distance < b.distance) && (!pass || f.distance < pass.distance)) {
      let o = f.object;
      while (o && !o.userData.person) o = o.parent;
      const ag = o && agents.find((x) => x.id === o.userData.person.id);
      if (ag) return { agent: ag, away: true };
    }
    if (pass && (!b || pass.distance < b.distance)) return { passage: true };
    let o = b?.object;
    while (o && o.userData.cell === undefined) o = o.parent;
    return o ? { building: o.userData.cell } : null;
  }
  const screens = [...zones.values()].flatMap((z) => z.desks.filter((d) => d.agent).flatMap((d) => d.hits || []));
  const inSvc = svcKeyOf(inside) && svcRoom;
  if (inSvc) screens.push(...(svcRoom.desks || []).filter((d) => d.agent).flatMap((d) => d.hits || []));
  const door = (places && inside && (inSvc ? svcRoom.door?.hits : zones.get(inside)?.door?.hits)) || [];
  // Dans la salle d'un service : ses habitants et ce qu'on y touche (userData.item : dossier, volume, réserve…).
  const extra = inSvc ? [...npcs.map((n) => n.person.root), ...(svcRoom.items || [])] : [];
  const hit = ray.intersectObjects([...[...people.values()].map((p) => p.root), ...extra, ...[...inspectors.values()].map((x) => x.person.root), ...screens, ...door], true)[0];
  if (pass && (!hit || (pass.distance < hit.distance && !hit.object.userData.person))) return { passage: true };
  if (!hit) return null;
  for (let o = hit.object; o; o = o.parent) if (o.userData.exit === true) return { exit: true };
  if (hit.object.userData.npc) return { npc: hit.object.userData.npc };
  for (let o = hit.object; o && o !== svcRoom?.group; o = o.parent) if (o.userData.item) return { item: o.userData.item };
  if (hit.object.userData.inspector) return { inspector: hit.object.userData.inspector };
  if (hit.object.userData.person) return { agent: agents.find((x) => x.id === hit.object.userData.person.id) || null };
  const desk = hit.object.userData.screenOf;
  return desk?.agent ? { agent: agents.find((x) => x.id === desk.agent) || null, screen: true } : null;
}
renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('pointermove', (e) => {
  const t = pickAt(e);
  // Un habitant d'une salle ou ce qu'on y touche : son nom, et ce qu'un clic ouvre.
  const info = t?.npc ? (t.npc.describe?.() || t.npc) : t?.item ? svcRoom?.describe?.(t.item) : null;
  // En pause dehors : seulement son prénom.
  hud.tooltip(t?.agent || (info?.name ? { name: info.name, hint: info.hint || '' } : null), e.clientX, e.clientY, t?.screen ? ' · <strong>clic : voir son code</strong>' : '', { nameOnly: !!t?.away });
  renderer.domElement.style.cursor = t?.agent || t?.exit || t?.passage || t?.building !== undefined || t?.svc || t?.plaque || info?.name || t?.inspector ? 'pointer' : '';
});
renderer.domElement.addEventListener('pointerleave', () => hud.tooltip(null));
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
  const t = pickAt(e);
  if (t?.exit) { leaveBuilding(); return; }
  // Les services : entrer dans l'un d'eux, ou une plaque du Mur des livraisons (son archive) ; dans une salle, un
  // habitant ou ce qu'on y touche.
  if (t?.svc) { enterService(t.svc); return; }
  if (t?.plaque) { openArchives(t.plaque); return; }
  if (t?.npc) { (t.npc.open || (() => {}))(); return; }
  if (t?.item) { doAct(svcRoom?.describe?.(t.item)?.act); return; }
  if (t?.inspector) { openRelecture(t.inspector); return; }
  if (t?.passage) { takePassage(); return; }
  if (t?.building !== undefined) {
    const task = tasks.find((x) => x.cell === t.building);
    if (task) enterBuilding(task.id); else newTask();
    return;
  }
  if (t?.screen && t.agent) { select(t.agent.id); openViewerFor(t.agent.id); return; }
  select(t?.agent ? t.agent.id : null, !!t?.agent);
});

// ---------- Clavier ----------
function nextWaiting(fromId) {
  const waiting = agents.filter((a) => a.state === 'waiting');
  if (!waiting.length) return null;
  return waiting[(waiting.findIndex((a) => a.id === fromId) + 1) % waiting.length];
}
window.addEventListener('keydown', (e) => {
  // Une livraison en cours ne se ferme pas avec Échap : elle irait au bout sans que personne voie le résultat.
  if (hud.isModalOpen()) { if (e.key === 'Escape' && !hud.isModalBusy()) hud.closeRecruit(); return; }
  if (e.key === 'Escape') {
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    if (places && inside && !selectedId) { leaveBuilding(); return; }
    select(null);
    return;
  }
  const el = document.activeElement;
  // Une étiquette de membre ou une enseigne de tâche sélectionnée laisse les raccourcis actifs.
  const onTag = !!el?.classList?.contains('tag') || !!el?.classList?.contains('zone-label');
  if (el && el !== document.body && el !== renderer.domElement && !onTag) return;
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Tab' && !e.shiftKey && !onTag) {
    e.preventDefault();
    const n = nextWaiting(selectedId);
    if (n) select(n.id, true); else hud.toast('Aucune demande en attente.');
  } else if (['y', 'Y', 'n', 'N'].includes(e.key)) {
    const sel = agents.find((a) => a.id === selectedId && a.state === 'waiting');
    if (!sel) {
      const n = nextWaiting(selectedId);
      if (n) { select(n.id, true); hud.toast(`Demande de ${n.name} affichée : Y pour autoriser, N pour refuser.`); }
      return;
    }
    // Une question de Claude ne s'autorise pas : on y répond dans sa fiche.
    if (sel.request?.tool === 'Question') { hud.toast(`${sel.name} te pose une question : choisis une réponse dans sa fiche.`); hud.focusReply(); return; }
    const yes = e.key.toLowerCase() === 'y';
    if (yes && sel.request?.defaultNo) { hud.toast('Cette demande se valide par un clic sur « Autoriser », pas au clavier.'); return; }
    if (yes && e.shiftKey && sel.request?.noAlways) { hud.toast('Cette demande ne peut pas être autorisée définitivement.'); return; }
    decide(sel.id, yes ? (e.shiftKey ? 'always' : 'approve') : 'deny', sel.request?.id);
    const n = nextWaiting(sel.id);
    if (n && n.id !== sel.id) select(n.id, true);
  } else if (e.key === ' ') {
    e.preventDefault();
    select(null);
    focusOn(world.home.target, world.home.zoom);
  } else if (e.key === 't' || e.key === 'T') {
    e.preventDefault();
    openTableau();
  }
});

// ---------- Démarrage : état initial puis événements du cœur ----------
// L'état complet porte aussi les limites d'utilisation de l'abonnement.
const applyMode = (s) => {
  hud.setMode(s.mode, s.auth, () => checkAuth());
  if (s.limits !== undefined) hud.setLimits(s.limits);
};

// Projet débranché : ses worktrees ont déjà quitté leurs tâches (événements « task »).
function removeProjectView(pid) {
  const i = projects.findIndex((p) => p.id === pid);
  if (i < 0) return;
  const { name } = projects[i];
  const mine = unplugging.delete(pid);
  hud.forgetProject(pid);
  projects.splice(i, 1);
  for (const z of zones.values()) paintSign(z);
  for (const task of tasks) paintBadge(task);
  hud.render(agents, selectedId);
  if (!mine) hud.toast(`Le projet ${name} a été débranché. Son dépôt n’a pas été touché.`);
}

// Ce qui vient de l'autre monde ne touche ni la scène ni l'interface : sous terre, les membres de la surface vont
// seulement au compteur de la barre du haut (upsertElsewhere) ; à la surface, rien du souterrain n'est gardé.
function handleEvent(event, payload) {
  if (event === 'agent') {
    if (ici(payload)) upsertAgent(payload); else upsertElsewhere(payload);
  } else if (event === 'agent-removed') {
    if (ailleurs.delete(payload)) paintSurfaceLink();
    removeAgent(payload);
  } else if (event === 'task') {
    if (!ici(payload)) { if (surfaceLink) tachesAilleurs.set(payload.id, { name: payload.name }); return; }
    if (upsertTask(payload)) hud.toast(`Tâche ${payload.name} ouverte. Recrute des membres sur ses worktrees.`);
  } else if (event === 'task-removed') {
    const tid = payload && typeof payload === 'object' ? payload.id : payload;
    tachesAilleurs.delete(tid);
    removeZone(tid);
  } else if (event === 'project') {
    if (!ici(payload) || projectOf(payload.id)) return;
    projects.push(payload);
    hud.render(agents, selectedId);
    hud.toast(`Projet ${payload.name} branché. Tu peux l’ajouter à une tâche.`);
  } else if (event === 'project-removed') removeProjectView(payload && typeof payload === 'object' ? payload.id : payload);
  else if (event === 'state') applyMode(payload);
  else if (event === 'cost') hud.setCost(payload);
  else if (event === 'limits') hud.setLimits(payload);
  else if (event === 'log') {
    if (!agents.some((x) => x.id === payload?.id)) return;
    hud.addLog(payload?.id, payload?.entry);
    // Une action ou une fin de tour : la visionneuse ouverte sur son worktree se relit.
    const a = ['step', 'end'].includes(payload?.entry?.kind) && agents.find((x) => x.id === payload.id);
    if (a) hud.workChanged(a.worktreeId);
  }
  else if (event === 'processes') processesEvent(Array.isArray(payload) ? payload : []);
  // Une tâche archivée (ou une archive supprimée) : le panneau des archives et le Mur des livraisons se relisent.
  else if (event === 'archives') { hud.panelChanged('archives'); scene3d.archives?.(); }
  else if (event === 'support') scene3d.support?.(payload);
  // Un message propre à un membre ({ text, world }) ne s'affiche que dans son monde.
  else if (event === 'toast') { if (typeof payload === 'string') hud.toast(payload); else if (payload && ici(payload)) hud.toast(payload.text); }
  else if (event === 'connection') hud.toast(payload);
  else if (event === 'notification-click') openFromNotification(payload);
}

// Les événements reçus avant l'état initial sont mis de côté puis rejoués.
let ready = false;
const early = [];
bridge.on((event, payload) => (ready ? handleEvent(event, payload) : early.push([event, payload])));

let etatLu = false;
try {
  const state = await bridge.call('getState');
  // L'univers doit prévoir autant de places que le cœur en autorise (vérifié aussi par univers.test.js).
  const room = state.capacity;
  if (room && (univers.cells.length < room.tasks || univers.slots.length !== room.desks)) {
    hud.toast(`L’univers ${univers.name} prévoit ${univers.cells.length} tâches de ${univers.slots.length} postes, mais le Bureau en attend ${room.tasks} de ${room.desks}.`, 10000);
  }
  projects.push(...state.projects.filter(ici));
  // Chaque îlot est fusionné dans son groupe (et pas avec la pièce) pour pouvoir être retiré à la clôture.
  for (const task of state.tasks || []) {
    if (ici(task)) addTaskView(task);
    else if (surfaceLink) tachesAilleurs.set(task.id, { name: task.name });
  }
  for (const a of state.agents) {
    if (!ici(a)) { if (surfaceLink) ailleurs.set(a.id, { ...a, task: a.taskId, project: a.projectId }); continue; }
    if (agents.some((x) => x.id === a.id)) continue;
    const v = viewOf(a);
    agents.push(v);
    spawn(v);
  }
  applyMode(state);
  if (state.support) scene3d.support?.(state.support);
  refreshMethode();
  hud.setCost(state.costToday);
  if (state.warning) hud.toast(state.warning);
  etatLu = true;
} catch (e) {
  hud.toast(`Impossible de joindre le cœur de l’application : ${e.message}`);
}
ready = true;
for (const [event, payload] of early.splice(0)) handleEvent(event, payload);
placeAddSlot();
refreshDesks();
hud.render(agents, selectedId);
mergeStatic(scene);
applyView();
paintSurfaceLink();
paintServices();
scene3d.archives?.();
scene3d.reviews?.();
// Au lancement, ceux qui ont fini depuis un moment sont déjà dehors.
syncBreaks();
if (arrivee) requestAnimationFrame(() => requestAnimationFrame(() => { fade.classList.remove('on'); setTimeout(() => fade.classList.remove('deep'), 450); }));
// Arrivé par la notification d'un membre (cliquée de l'autre côté) : sa fiche s'ouvre.
if (aOuvrir && agents.some((a) => a.id === aOuvrir)) setTimeout(() => select(aOuvrir, true), 300);
// Première ouverture (aucune tâche, visite jamais vue dans ce navigateur) : la visite guidée, à la surface.
let rangement = null;
try { rangement = localStorage; } catch { /* stockage indisponible */ }
if (etatLu && monde === 'surface' && !aOuvrir && aLancer({ storage: rangement, tasks })) setTimeout(() => hud.startVisite(), 800);

// ---------- Boucle de rendu ----------
let screenTimer = 0, breakTimer = 0;
// Économie : 60 images par seconde au plus (même sur un écran plus rapide), 30 quand la fenêtre n'a pas la main
// (le Bureau reste ouvert pendant qu'on travaille ailleurs). Fenêtre réduite : la boucle est déjà suspendue.
let lastFrame = 0;
renderer.setAnimationLoop((now) => {
  const budget = document.hasFocus() ? 1000 / 60 : 1000 / 30;
  if (now - lastFrame < budget * 0.9) return;
  lastFrame = now;
  const dt = Math.min(clock.getDelta(), 0.05);
  t += dt;
  for (const p of people.values()) updatePerson(p, dt, t);
  updatePerson(boss, dt, t);
  for (const f of flights.values()) f.drone.update(t, dt);
  for (const x of inspectors.values()) updatePerson(x.person, dt, t);
  for (const n of npcs) updatePerson(n.person, dt, t);
  updateLeaving(dt);
  // La pause dehors : chaque seconde, qui sort et qui rentre ; à chaque image, ce qu'ils font.
  if (breaks) {
    breakTimer += dt;
    if (breakTimer > 1) { breakTimer = 0; syncBreaks(); }
    breaks.update(dt, t);
  }
  // Ce qui bouge dans le décor de l'univers (flammes, pluie…), s'il en a.
  world.animate?.(t, dt);

  if (tween) {
    const k = Math.min(1, (t - tween.t0) / tween.dur);
    const e = k * k * (3 - 2 * k);
    controls.target.lerpVectors(tween.from, tween.to, e);
    camera.position.copy(controls.target).add(world.home.offset);
    camera.zoom = tween.z0 + (tween.z1 - tween.z0) * e;
    camera.updateProjectionMatrix();
    if (k >= 1) tween = null;
  }
  controls.update();

  // L'anneau de sélection : sous lui, ou sous son poste vide s'il est en pause dehors.
  const sel = selectedId && (people.get(selectedId) || (!inside && breaks?.isOut(selectedId) && breaks.figure(selectedId)));
  const under = sel ? sel.root.position : inside && deskTags.get(selectedId)?.desk.seat;
  ring.visible = !!under;
  if (under) ring.position.set(under.x, 0.015, under.z);

  screenTimer += dt;
  if (screenTimer > 0.16) {
    screenTimer = 0;
    for (const d of svcRoom?.desks || []) {
      if (!d.agent) continue;
      const a = agents.find((x) => x.id === d.agent);
      univers.paintScreen(d, a?.state || 'off', t);
    }
    for (const z of zones.values()) for (const d of z.desks) {
      if (!d.agent) continue;
      const a = agents.find((x) => x.id === d.agent);
      univers.paintScreen(d, a?.state || 'off', t, safeColor(projectOf(a?.project)?.color));
    }
    univers.paintScreen(world.boss.desk, 'working', t * 0.5);
  }

  renderer.render(scene, camera);
  labels.render(scene, camera);
});

window.__bureau = { world, univers, agents, projects, tasks, people, select, bridge, enterBuilding, enterService, leaveBuilding, inside: () => inside, breaks, room: () => svcRoom, openRelecture, openControle, openSkills };
