// Aperçu d'un projet qui tourne en local : une fenêtre Chromium par adresse (la rouvrir la ramène devant), sans
// aucun accès au Bureau (ni preload, ni pont, et sa propre session de navigation). Les liens qui ouvrent une
// nouvelle fenêtre partent dans le navigateur. Module à part : main.js s'en sert, et on peut l'essayer seul.
// Ses caches (pages, scripts compilés, shaders) se vident quand le dernier aperçu se ferme, et au démarrage du Bureau :
// ils grossissent vite avec un serveur de développement. Les connexions (cookies, stockage local) sont gardées.
export const PREVIEW_PARTITION = 'persist:bureau-apercu';
export function createPreviews({ BrowserWindow, Menu, shell, session = null }) {
  const previews = new Set();
  let clearing = null;
  function clearCache() {
    if (!session || clearing) return clearing || Promise.resolve(false);
    const ses = session.fromPartition(PREVIEW_PARTITION);
    clearing = Promise.allSettled([
      ses.clearCache(),
      ses.clearCodeCaches?.({}),
      ses.clearStorageData({ storages: ['cachestorage', 'shadercache'] }),
    ]).then(() => true).finally(() => { clearing = null; });
    return clearing;
  }
  const httpUrl = (raw) => {
    let u;
    try { u = new URL(String(raw)); } catch { throw new Error('Adresse invalide.'); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Seules les adresses http et https s’ouvrent en aperçu.');
    return u;
  };
  function openExternal(raw) {
    return shell.openExternal(httpUrl(raw).href).then(() => true);
  }
  function openPreview(raw, title = '') {
    const url = httpUrl(raw);
    for (const w of previews) {
      if (!w.isDestroyed() && w.previewOrigin === url.origin) {
        w.loadURL(url.href).catch(() => {});
        if (w.isMinimized()) w.restore();
        w.show();
        w.focus();
        return true;
      }
    }
    const label = `Aperçu${title ? ` — ${title}` : ''} (${url.host})`;
    const w = new BrowserWindow({
      width: 1280, height: 860, title: label, backgroundColor: '#ffffff', autoHideMenuBar: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: PREVIEW_PARTITION },
    });
    w.previewOrigin = url.origin;
    const wc = w.webContents;
    const back = () => (wc.navigationHistory ? wc.navigationHistory.goBack() : wc.goBack());
    const forward = () => (wc.navigationHistory ? wc.navigationHistory.goForward() : wc.goForward());
    w.setMenu(Menu.buildFromTemplate([
      { label: 'Page', submenu: [
        { label: 'Recharger', accelerator: 'F5', click: () => wc.reload() },
        { label: 'Recharger sans le cache', accelerator: 'CmdOrCtrl+F5', click: () => wc.reloadIgnoringCache() },
        { label: 'Page précédente', accelerator: 'Alt+Left', click: back },
        { label: 'Page suivante', accelerator: 'Alt+Right', click: forward },
        { type: 'separator' },
        { label: 'Ouvrir dans le navigateur', click: () => { const cur = wc.getURL(); if (/^https?:/i.test(cur)) shell.openExternal(cur); } },
        { label: 'Fermer l’aperçu', accelerator: 'CmdOrCtrl+W', click: () => w.close() },
      ] },
      { label: 'Affichage', submenu: [
        { role: 'zoomIn', label: 'Zoom avant' }, { role: 'zoomOut', label: 'Zoom arrière' }, { role: 'resetZoom', label: 'Taille réelle' },
        { type: 'separator' },
        { label: 'Outils de développement', accelerator: 'F12', click: () => wc.toggleDevTools() },
      ] },
    ]));
    wc.setWindowOpenHandler(({ url: u }) => { if (/^https?:/i.test(u)) shell.openExternal(u); return { action: 'deny' }; });
    // Le serveur démarre encore : on réessaie (2 s) tant qu'il ne répond pas, une minute au plus.
    let tries = 0;
    wc.on('did-fail-load', (_e, code, desc, failedUrl, isMainFrame) => {
      if (!isMainFrame || code === -3 || w.isDestroyed()) return; // -3 : chargement interrompu par une navigation
      if (++tries > 30) return;
      const page = `<!doctype html><meta charset="utf-8"><title>${label}</title><body style="font:15px Segoe UI,sans-serif;color:#1F2330;display:grid;place-items:center;height:90vh;margin:0"><div style="text-align:center"><p style="font-size:17px;font-weight:600">Le serveur ne répond pas encore</p><p style="color:#6B7280">${String(failedUrl).replace(/[<>&"]/g, '')}<br>${String(desc).replace(/[<>&"]/g, '')} — nouvel essai dans 2 secondes…</p></div>`;
      wc.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`).catch(() => {});
      setTimeout(() => { if (!w.isDestroyed()) wc.loadURL(url.href).catch(() => {}); }, 2000);
    });
    wc.on('did-finish-load', () => { if (!wc.getURL().startsWith('data:')) tries = 0; });
    w.on('page-title-updated', (e, t) => { e.preventDefault(); w.setTitle(t && t !== label ? `${t} — ${label}` : label); });
    previews.add(w);
    w.on('closed', () => { previews.delete(w); if (![...previews].some((x) => !x.isDestroyed())) clearCache(); });
    w.loadURL(url.href).catch(() => {});
    return true;
  }

  return {
    openPreview, openExternal, clearCache,
    closeAll() { for (const w of previews) if (!w.isDestroyed()) w.close(); },
  };
}
