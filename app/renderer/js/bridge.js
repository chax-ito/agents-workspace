// Pont vers le cœur : IPC dans Electron (window.bureau, exposé par le preload), HTTP + SSE en mode navigateur.
const clean = (msg) => String(msg || 'Erreur inconnue').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

function electronBridge(api) {
  return {
    kind: 'electron',
    call: (method, ...args) => api.call(method, ...args).catch((e) => { throw new Error(clean(e.message)); }),
    on: (cb) => api.on(cb),
    // world : le monde où brancher le dépôt (surface ou souterrain).
    pickProject: (world) => api.call('pickProject', world).catch((e) => { throw new Error(clean(e.message)); }),
    // Aperçu dans une fenêtre du Bureau (Chromium), ou dans le navigateur par défaut.
    // Un dossier choisi dans le sélecteur du système : son chemin, ou null.
    pickFolder: (title) => api.call('pickFolder', title).then((r) => r?.path || null).catch((e) => { throw new Error(clean(e.message)); }),
    preview: (url, title) => api.call('openPreview', url, title).catch((e) => { throw new Error(clean(e.message)); }),
    external: (url) => api.call('openExternal', url).catch((e) => { throw new Error(clean(e.message)); }),
    // Notification Windows, affichée par le processus principal ; son clic revient en événement « notification-click ».
    notify: (n) => api.call('notify', n).catch(() => false),
    notifyPermission: async () => 'granted',
  };
}

// Mode navigateur : la clé de l'API. Elle arrive dans l'adresse (npm run web l'affiche avec), ou par un ticket à
// usage unique (l'onglet ouvert par /workspace:open, ou le lien qu'il donne), que la page échange contre elle. Le
// navigateur la retient ensuite pour cette adresse (localStorage, propre à ce port) : http://localhost:4330 suffit.
// L'adresse est nettoyée, pour que la clé ne reste ni dans la barre d'adresse ni dans un favori.
const KEY = 'bureau.cle';
const storedKey = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
const storeKey = (k) => { try { if (k) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY); } catch { /* stockage indisponible */ } };

async function obtainKey() {
  const params = new URLSearchParams(location.search);
  let key = params.get('token') || '';
  const ticket = params.get('ticket');
  if (!key && ticket) {
    const res = await fetch('/api/ticket', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket }) }).catch(() => null);
    key = (res?.ok && (await res.json().catch(() => null))?.token) || '';
  }
  if (params.has('token') || params.has('ticket')) {
    params.delete('token');
    params.delete('ticket');
    const q = params.toString();
    history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}${location.hash}`);
  }
  if (key) storeKey(key);
  return key || storedKey();
}

// La page n'a pas (ou plus) la clé : on le dit en grand, avec la marche à suivre, plutôt qu'une ville qui ne répond pas.
function noKeyScreen() {
  if (document.getElementById('sans-cle')) return;
  const el = document.createElement('div');
  el.id = 'sans-cle';
  el.style.cssText = 'position:fixed;inset:0;z-index:100000;display:grid;place-content:center;gap:10px;padding:24px;text-align:center;font:16px/1.5 system-ui,sans-serif;color:#C9CED8;background:rgba(18,21,28,.96)';
  el.innerHTML = '<strong style="font-size:20px;color:#fff">Cette page n’a pas la clé du Bureau.</strong>'
    + '<span>Ouvre-le avec <code>/workspace:open</code> dans Claude Code : il ouvre un onglet avec sa clé, ou te donne un lien à cliquer.<br>Ce navigateur la retiendra ensuite.</span>'
    + '<span style="opacity:.7">Lancé par <code>npm run web</code> : ouvre l’adresse complète affichée dans le terminal.</span>';
  document.body.append(el);
}

function webBridge() {
  const ready = obtainKey();
  const call = async (method, ...args) => {
    const token = await ready;
    const res = await fetch('/api/call', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Bureau-Token': token },
      body: JSON.stringify({ method, args }),
    });
    const json = await res.json().catch(() => ({ error: `Erreur ${res.status}` }));
    if (res.status === 401) { storeKey(''); noKeyScreen(); }
    if (!res.ok) throw new Error(json.error || `Erreur ${res.status}`);
    return json.result;
  };
  let listener = null; // pour rendre le clic d'une notification comme un événement
  let source = null;   // le flux des événements du serveur
  const shown = new Map(); // membre → sa notification affichée
  return {
    kind: 'web',
    call,
    on: (cb) => {
      listener = cb;
      let es = null, closed = false;
      ready.then((token) => {
        if (closed) return;
        es = source = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
        let opened = false, lost = false;
        es.onmessage = (e) => { const { event, payload } = JSON.parse(e.data); cb(event, payload); };
        // Après une coupure, on recharge pour repartir d'un état à jour (la clé retenue suffit).
        es.onopen = () => { if (opened && lost) location.reload(); opened = true; lost = false; };
        es.onerror = () => {
          if (es.readyState === EventSource.CLOSED) cb('connection', 'Connexion au Bureau perdue. Relance-le (/workspace:open dans Claude Code, ou npm run web), puis recharge cette page.');
          else if (!lost) { lost = true; cb('connection', 'Connexion au Bureau perdue, nouvelle tentative…'); }
        };
      });
      return () => { closed = true; es?.close(); };
    },
    // Arrêter le serveur (mode navigateur seulement : dans l'application, on ferme la fenêtre). force : même pendant
    // une livraison. Rend { delivering: true } si une livraison serait coupée, { stopping: true } sinon.
    stop: async (force = false) => {
      const r = await call('stopServer', { force });
      if (r?.stopping) source?.close();
      return r;
    },
    // Mode navigateur : l'aperçu et le navigateur, c'est un nouvel onglet.
    preview: async (url) => { const u = new URL(url); if (!/^https?:$/.test(u.protocol)) throw new Error('Adresse invalide.'); window.open(u.href, '_blank', 'noopener'); return true; },
    external: async (url) => { const u = new URL(url); if (!/^https?:$/.test(u.protocol)) throw new Error('Adresse invalide.'); window.open(u.href, '_blank', 'noopener'); return true; },
    // Un dossier choisi dans le sélecteur du système (ouvert par le serveur) ; sans lui, son chemin se tape à la main.
    pickFolder: async (title) => {
      const r = await call('pickFolder', title);
      if (!r?.manual) return r?.path || null;
      const dir = window.prompt(`${title || 'Choisir un dossier'} : son chemin (par exemple C:\\skills\\mon-skill)`);
      return dir ? dir.trim() : null;
    },
    // Le sélecteur de dossier du système, ouvert par le serveur ; sans lui, le chemin se tape à la main.
    pickProject: async (world) => {
      const r = await call('pickProject', world);
      if (!r?.manual) return r;
      const dir = window.prompt('Chemin du dépôt git à brancher (par exemple C:\\dev\\mon-projet) :');
      return dir ? call('addProject', dir.trim(), world) : null;
    },
    // Mode navigateur : notification du navigateur, une fois l'autorisation donnée (demandée par le bouton 🔔).
    notify: async ({ id, title, body }) => {
      if (!('Notification' in window) || Notification.permission !== 'granted') return false;
      shown.get(id)?.close();
      const n = new Notification(title, { body, tag: `bureau-${id}` });
      n.onclick = () => { window.focus(); n.close(); listener?.('notification-click', id); };
      n.onclose = () => { if (shown.get(id) === n) shown.delete(id); };
      shown.set(id, n);
      return true;
    },
    notifyPermission: async (ask = false) => {
      if (!('Notification' in window)) return 'unsupported';
      if (ask && Notification.permission === 'default') return Notification.requestPermission();
      return Notification.permission;
    },
  };
}

export const bridge = window.bureau ? electronBridge(window.bureau) : webBridge();
