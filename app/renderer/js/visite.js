// La visite guidée : une minute pour découvrir le Bureau. Elle s'ouvre d'elle-même à la première ouverture (aucune
// tâche, jamais vue dans ce navigateur), et se revoit par le menu ⋯ › Visite guidée.
//
// Chaque étape éclaire un élément de l'interface (target, un sélecteur dans le HUD) et l'explique dans une bulle ;
// sans élément (ou s'il est caché), la bulle est au centre. Le reste de l'interface ne répond pas pendant la visite :
// ni clic, ni raccourci clavier. Échap ou « Passer » la ferment ; ← et → passent d'une étape à l'autre.
//
// Sans dépendance à la 3D ni à l'univers : hud.js lui passe les mots du lieu, d'où les tests sous Node.

export const CLE_VISITE = 'bureau.visite';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const upperFirst = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function visiteVue(storage) {
  try { return storage?.getItem(CLE_VISITE) === 'vue'; } catch { return false; }
}
export function marquerVue(storage) {
  try { storage?.setItem(CLE_VISITE, 'vue'); } catch { /* stockage indisponible : elle reviendra */ }
}
// L'ouverture d'elle-même : jamais vue, et aucune tâche (un Bureau déjà en service n'en est pas à sa première fois).
export const aLancer = ({ storage, tasks }) => !visiteVue(storage) && !tasks?.length;

// Les étapes, avec les mots de l'univers (words : place, zone ; services : commissariat, controle, bibliotheque).
// simulated : claude n'est pas connecté. canStop : le Bureau s'arrête par son menu (mode navigateur).
export function etapes({ words, services, simulated = false, canStop = false, univers = false }) {
  const { place, zone } = words;
  const svc = (k) => `<strong>${esc(services[k].name)}</strong>`;
  return [
    {
      title: 'Bienvenue dans Agents’ Workspace',
      html: `<p>Ici, tu diriges une équipe d’agents Claude Code. Chaque membre est une vraie session Claude Code, lancée avec ton compte : il travaille dans un worktree git et te demande ton accord quand il le faut.</p>
        <p>Voici, en une minute, comment ça marche.</p>`,
    },
    {
      target: '#mode-chip',
      title: simulated ? 'Connecte claude' : 'De vraies sessions',
      html: simulated
        ? `<p>claude n’est pas encore connecté à ton compte : les membres sont <strong>simulés</strong>, ils font semblant de travailler et ne modifient rien.</p>
          <p>Pour les rendre réels : dans un terminal, lance <code>claude</code>, puis <code>/login</code>. Reviens ensuite cliquer sur « Vérifier la connexion ».</p>`
        : `<p>Les membres sont de vraies sessions Claude Code : ce qu’ils font compte dans tes limites d’utilisation.</p>
          <p>À côté : le coût estimé du jour et, selon ta connexion, tes limites (session, semaine).</p>`,
    },
    {
      target: '#btn-task',
      title: '1. Ouvre une tâche',
      html: `<p>Une tâche, c’est un objectif : une fonctionnalité, un correctif. ${esc(upperFirst(zone.each))} ${esc(place.of)} en accueille une.</p>
        <p>Donne-lui un nom et coche les dépôts concernés (« + Brancher un dépôt… » ajoute un dépôt git de ton PC). Un worktree est créé dans chacun, sur une même branche : l’équipe y travaille, pas dans ton dossier.</p>`,
    },
    {
      target: '#btn-recruit',
      title: '2. Recrute des membres',
      html: `<p>Un membre s’installe à un poste de la tâche, dans l’un de ses worktrees, avec sa mission.</p>
        <p>Choisis son profil (Opus, Sonnet ou Haiku) et son autonomie : de « me demander avant chaque commande » au mode auto. Un référent ★ recrute et coordonne lui-même.</p>`,
    },
    {
      target: '.inbox',
      title: '3. Réponds à ce qui t’attend',
      html: `<p>Ici arrivent les demandes d’autorisation, les questions des membres et leurs comptes rendus à lire.</p>
        <p><kbd>Tab</kbd> la demande suivante · <kbd>Y</kbd> autoriser · <kbd>N</kbd> refuser.</p>`,
    },
    {
      target: '#legend',
      title: '4. Suis-les de près',
      html: `<p>Clique sur un membre ${esc(place.in)} pour ouvrir sa fiche : sa conversation, ce qu’il a changé, et de quoi lui écrire.</p>
        <p>Son étiquette dit où il en est : la légende, ici, donne les couleurs et les raccourcis.</p>`,
    },
    {
      target: '#btn-tableau',
      title: 'Toutes les tâches d’un coup d’œil',
      html: `<p>Le tableau montre toutes les tâches en 2D : où elles en sont, leurs membres, ce qu’elles attendent.</p>
        <p><kbd>T</kbd> l’ouvre · <kbd>Espace</kbd> ramène à la vue d’ensemble.</p>`,
    },
    {
      title: `Les services ${place.of}`,
      html: `<p>${svc('controle')} : la relecture du travail d’une tâche, avant de le livrer.</p>
        <p>${svc('commissariat')} : le support, avec les tickets Jira de ton choix (facultatif).</p>
        <p>${svc('bibliotheque')} : les archives des tâches closes.</p>
        <p>Un clic sur l’un d’eux, ${esc(place.in)}, y fait entrer.</p>`,
    },
    {
      target: '#more-menu',
      menu: true,
      title: 'Le reste est ici',
      html: `<p>Projets, processus, branches, skills, archives, notifications, thème${univers ? ', univers' : ''}… et cette visite, pour la revoir.</p>
        ${canStop ? '<p>Pour arrêter le Bureau : « Arrêter le Bureau », en bas de ce menu, ou <code>/workspace:close</code> dans Claude Code.</p>' : ''}`,
    },
  ];
}

// Où poser la bulle (card : sa taille) près de l'élément éclairé (target : son rectangle, ou null), dans la fenêtre
// (view). Dessous s'il y a la place, sinon dessus, à gauche, à droite ; au centre sans élément. Toujours dans la fenêtre.
export function placeCard({ target, card, view, gap = 14, margin = 12 }) {
  const clampX = (x) => Math.max(margin, Math.min(x, view.w - card.w - margin));
  const clampY = (y) => Math.max(margin, Math.min(y, view.h - card.h - margin));
  if (!target) return { side: 'center', left: clampX((view.w - card.w) / 2), top: clampY((view.h - card.h) / 2) };
  const midX = target.left + target.width / 2, midY = target.top + target.height / 2;
  const sides = [
    { side: 'below', fits: target.bottom + gap + card.h <= view.h - margin, left: midX - card.w / 2, top: target.bottom + gap },
    { side: 'above', fits: target.top - gap - card.h >= margin, left: midX - card.w / 2, top: target.top - gap - card.h },
    { side: 'left', fits: target.left - gap - card.w >= margin, left: target.left - gap - card.w, top: midY - card.h / 2 },
    { side: 'right', fits: target.right + gap + card.w <= view.w - margin, left: target.right + gap, top: midY - card.h / 2 },
  ];
  const s = sides.find((x) => x.fits) || { side: 'center', left: (view.w - card.w) / 2, top: (view.h - card.h) / 2 };
  return { side: s.side, left: clampX(s.left), top: clampY(s.top) };
}

// La visite dans la page. root : le HUD. onStep(étape) : avant chaque étape (ouvrir le menu ⋯ pour celle qui le
// montre) ; onStep(null) à la fin. finale : le bouton de la dernière étape ({ label, run }), en plus de « Terminer ».
export function createVisite(root, { storage = null, onStep = null } = {}) {
  let el = null, steps = [], i = 0, finale = null, lastFocus = null;
  const PAD = 6;

  const visible = (n) => { if (!n) return null; const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; };

  function place() {
    if (!el) return;
    const step = steps[i];
    const rect = step.target ? visible(root.querySelector(step.target)) : null;
    const spot = el.querySelector('.visite-spot'), card = el.querySelector('.visite-card');
    if (rect) {
      Object.assign(spot.style, { left: `${rect.left - PAD}px`, top: `${rect.top - PAD}px`, width: `${rect.width + 2 * PAD}px`, height: `${rect.height + 2 * PAD}px` });
      spot.classList.remove('none');
    } else {
      Object.assign(spot.style, { left: `${innerWidth / 2}px`, top: `${innerHeight / 2}px`, width: '0px', height: '0px' });
      spot.classList.add('none');
    }
    const lit = rect && { left: rect.left - PAD, top: rect.top - PAD, right: rect.right + PAD, bottom: rect.bottom + PAD, width: rect.width + 2 * PAD, height: rect.height + 2 * PAD };
    const pos = placeCard({ target: lit, card: { w: card.offsetWidth, h: card.offsetHeight }, view: { w: innerWidth, h: innerHeight } });
    Object.assign(card.style, { left: `${pos.left}px`, top: `${pos.top}px` });
    card.dataset.side = pos.side;
  }

  function draw() {
    const step = steps[i], last = i === steps.length - 1;
    onStep?.(step);
    const card = el.querySelector('.visite-card');
    card.innerHTML = `<div class="visite-head"><span class="visite-count">${i + 1} / ${steps.length}</span>
        <button type="button" class="btn ghost small-btn" data-v="skip">${last ? 'Fermer' : 'Passer la visite'}</button></div>
      <h2 id="visite-title">${esc(step.title)}</h2>
      <div class="visite-body">${step.html}</div>
      <div class="visite-dots" aria-hidden="true">${steps.map((_, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join('')}</div>
      <div class="visite-actions">${i ? '<button type="button" class="btn" data-v="prev">← Précédent</button>' : ''}<span class="grow"></span>
        ${last && finale ? `<button type="button" class="btn primary" data-v="finale">${esc(finale.label)}</button>`
          : `<button type="button" class="btn primary" data-v="next">${last ? 'C’est parti' : i ? 'Suivant →' : 'Commencer la visite →'}</button>`}</div>`;
    // Le menu ⋯ prend le focus en s'ouvrant : la bulle le reprend.
    card.querySelector('.visite-actions .primary').focus();
    place();
  }

  function go(k) {
    if (k < 0 || k >= steps.length) return;
    i = k;
    draw();
  }

  function stop() {
    if (!el) return;
    el.remove();
    el = null;
    removeEventListener('keydown', onKey, true);
    removeEventListener('resize', place);
    marquerVue(storage);
    onStep?.(null);
    if (lastFocus?.isConnected) lastFocus.focus();
  }

  // Pendant la visite, le clavier est à elle : rien n'atteint les raccourcis du Bureau (Tab, Y, N, T, Espace…).
  function onKey(e) {
    if (!el) return;
    e.stopImmediatePropagation();
    const card = el.querySelector('.visite-card');
    if (e.key === 'Escape') { e.preventDefault(); stop(); return; }
    if (e.key === 'ArrowRight' || (e.key === 'Enter' && e.target?.tagName !== 'BUTTON')) { e.preventDefault(); if (i < steps.length - 1) go(i + 1); else stop(); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); return; }
    if (e.key === 'Tab') {
      const items = [...card.querySelectorAll('button')];
      const at = items.indexOf(document.activeElement);
      e.preventDefault();
      items[at < 0 ? (e.shiftKey ? items.length - 1 : 0) : (at + (e.shiftKey ? items.length - 1 : 1)) % items.length]?.focus();
      return;
    }
    // Entrée et Espace sur un bouton de la bulle : leur clic habituel. Le reste ne fait rien.
    if (!card.contains(e.target)) e.preventDefault();
  }

  function start(list, opts = {}) {
    if (!list?.length) return;
    if (el) stop();
    steps = list;
    finale = opts.finale || null;
    i = 0;
    lastFocus = document.activeElement;
    el = document.createElement('div');
    el.className = 'visite';
    el.innerHTML = '<div class="visite-spot none"></div><div class="visite-card panel" role="dialog" aria-modal="true" aria-labelledby="visite-title"></div>';
    // Un clic dans la visite ne va pas plus loin : le HUD fermerait le menu ⋯ qu'elle vient d'ouvrir.
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = e.target.closest('[data-v]');
      if (!b) return;
      const v = b.dataset.v;
      if (v === 'next') { if (i < steps.length - 1) go(i + 1); else stop(); }
      else if (v === 'prev') go(i - 1);
      else if (v === 'skip') stop();
      else if (v === 'finale') { const run = finale?.run; stop(); run?.(); }
    });
    root.appendChild(el);
    addEventListener('keydown', onKey, true);
    addEventListener('resize', place);
    draw();
  }

  return { start, stop, isOpen: () => !!el };
}
