// Notifications Windows du Bureau (processus principal) : l'interface demande, ce module affiche. Une seule par
// membre : la nouvelle remplace la précédente. Un clic ramène la fenêtre au premier plan et prévient l'interface
// (événement « notification-click »), qui ouvre la fiche du membre.
export function createNotifier({ Notification, getWindow }) {
  const shown = new Map(); // membre → notification affichée
  const text = (v, n) => String(v ?? '').slice(0, n);

  function show({ id, title, body } = {}) {
    if (!Notification.isSupported()) return false;
    const key = text(id, 100);
    const t = text(title, 120).trim();
    if (!key || !t) return false;
    shown.get(key)?.close();
    const n = new Notification({ title: t, body: text(body, 400) });
    n.on('click', () => {
      const win = getWindow();
      if (!win || win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      win.webContents.send('office-event', 'notification-click', key);
    });
    n.on('close', () => { if (shown.get(key) === n) shown.delete(key); });
    n.on('failed', (_e, err) => console.error('Notification Windows refusée :', err));
    shown.set(key, n);
    n.show();
    return true;
  }

  return { show };
}
