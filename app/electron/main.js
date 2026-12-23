// Processus principal Electron : fenêtre, protocole app:// pour l'interface, pont IPC vers le bureau.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, Notification, protocol, safeStorage, session, shell } from 'electron';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Office, PUBLIC_METHODS } from '../core/office.js';
import { createPreviews } from './preview.js';
import { createNotifier } from './notify.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const RENDERER = path.join(here, '..', 'renderer');
const EVENTS = ['agent', 'agent-removed', 'task', 'task-removed', 'project', 'project-removed', 'state', 'cost', 'toast', 'limits', 'log', 'processes', 'archives', 'support'];

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

// Les données de l'application sont dans %APPDATA%\agents-workspace (le nom du paquet). Le dossier de son ancien nom
// est repris tel quel s'il existe et pas encore le nouveau : rien n'est déplacé, rien n'est perdu.
const legacyData = path.join(app.getPath('appData'), 'bureau-des-claudes');
if (existsSync(legacyData) && !existsSync(app.getPath('userData'))) app.setPath('userData', legacyData);

// Une seule instance : la seconde réveille la première puis s'arrête sans rien charger.
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();

let office = null;
// Fenêtres d'aperçu des projets qui tournent en local.
const previews = createPreviews({ BrowserWindow, Menu, shell, session });
let win = null;
// Notifications Windows : un membre a terminé, attend une réponse ou ne peut plus avancer (demandées par l'interface).
const notifier = createNotifier({ Notification, getWindow: () => win });
let shutdownDone = false; // le bureau est arrêté : on peut vraiment quitter
let stopping = false;     // arrêt du bureau en cours
let waitingDelivery = false;
let relaunchAsked = false; // relancé pendant l'arrêt : il se rouvrira une fois fermé
let waitBox = false;       // la fenêtre « livraison en cours » est déjà affichée

app.whenReady().then(async () => {
  if (!primary) return;
  // Le cache de l'aperçu laissé par la dernière fois (fermeture brutale comprise) : vidé en arrière-plan.
  previews.clearCache().catch(() => {});
  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url);
    const file = path.normalize(path.join(RENDERER, decodeURIComponent(pathname)));
    if (!file.startsWith(RENDERER + path.sep)) return new Response('Interdit', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // Le coffre du système (DPAPI sous Windows, Trousseau sous macOS) garde le jeton Jira chiffré.
  const secrets = {
    get available() { return safeStorage.isEncryptionAvailable(); },
    encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
    decrypt: (text) => safeStorage.decryptString(Buffer.from(text, 'base64')),
  };
  office = new Office({ dataDir: app.getPath('userData'), secrets });
  await office.init();

  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 640,
    // Fond de la fenêtre avant le chargement : celui du thème du système (pas de flash clair en mode sombre).
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#12151C' : '#EEF0F4', title: "Agents' Workspace", autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://bureau/')) e.preventDefault(); });
  // Les aperçus ferment avec le Bureau.
  win.on('closed', () => previews.closeAll());

  // Seule l'interface du bureau peut appeler le cœur, et seulement les méthodes publiques.
  ipcMain.handle('office', async (event, method, args = []) => {
    if (!event.senderFrame?.url.startsWith('app://bureau/')) throw new Error('Appel refusé.');
    // Le monde où brancher le dépôt : sous terre, le sélecteur s'ouvre sur le dossier des projets du souterrain.
    if (method === 'pickProject') {
      const world = args[0] === 'souterrain' ? 'souterrain' : 'surface';
      const res = await dialog.showOpenDialog(win, { title: 'Choisir le dossier d’un dépôt git', properties: ['openDirectory'], ...(world === 'souterrain' ? { defaultPath: office.hiddenRoot } : {}) });
      return res.canceled ? null : office.addProject(res.filePaths[0], world);
    }
    // Un dossier quelconque (le dossier d'un skill à importer…) : son chemin, ou null.
    if (method === 'pickFolder') {
      const res = await dialog.showOpenDialog(win, { title: String(args[0] || 'Choisir un dossier').slice(0, 200), properties: ['openDirectory'] });
      return res.canceled ? null : { path: res.filePaths[0] };
    }
    if (method === 'openPreview') return previews.openPreview(args[0], args[1]);
    if (method === 'openExternal') return previews.openExternal(args[0]);
    if (method === 'notify') return notifier.show(args[0]);
    if (!PUBLIC_METHODS.has(method)) throw new Error(`Méthode inconnue : ${method}`);
    return office[method](...args);
  });
  for (const ev of EVENTS) office.on(ev, (payload) => { if (win && !win.isDestroyed()) win.webContents.send('office-event', ev, payload); });

  // Vérification automatique (BUREAU_SMOKE=chemin.png) : charge l'interface, enregistre une capture puis quitte.
  if (process.env.BUREAU_SMOKE) {
    win.webContents.on('console-message', (e) => console.log(`[interface:${e.level}] ${e.message}`));
    win.webContents.on('did-finish-load', () => setTimeout(async () => {
      const img = await win.webContents.capturePage();
      const { writeFile } = await import('node:fs/promises');
      await writeFile(process.env.BUREAU_SMOKE, img.toPNG());
      const info = await win.webContents.executeJavaScript('({ zones: document.querySelectorAll(".zone-label").length, mode: document.getElementById("mode-chip")?.innerText, ok: !!window.__bureau })');
      console.log('SMOKE', JSON.stringify(info));
      app.quit();
    }, 5000));
  }

  await win.loadURL('app://bureau/index.html');
});

// Relancer l'application ramène la fenêtre. Pendant l'arrêt (ou l'attente d'une livraison), le Bureau se
// rouvrira une fois fermé : une seule relance, même s'il est relancé plusieurs fois.
app.on('second-instance', () => {
  if (stopping || waitingDelivery) {
    if (!relaunchAsked) { relaunchAsked = true; app.relaunch(); }
    if (waitingDelivery && !waitBox) {
      waitBox = true;
      dialog.showMessageBox({
        type: 'info', title: "Agents' Workspace", buttons: ['Attendre', 'Quitter maintenant'], defaultId: 0, cancelId: 0,
        message: 'Le Bureau se ferme dès que la livraison en cours est terminée, puis se rouvrira.',
        detail: 'Si tu quittes maintenant, la livraison (commit, push ou pull request) sera interrompue en cours de route.',
      }).then(({ response }) => {
        waitBox = false;
        // Les sessions sont déjà en cours d'arrêt : on attend seulement la fin de cet arrêt, pas la livraison.
        if (response === 1 && waitingDelivery) stopOffice().finally(finishQuit);
      });
    }
    return;
  }
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); }
});

// Arrête le bureau (sessions, sauvegarde) en 8 s au plus : un arrêt bloqué ne doit pas empêcher de quitter.
// Un seul arrêt, même demandé deux fois (attente d'une livraison puis « Quitter maintenant »).
let stopped = null;
function stopOffice() {
  if (stopped) return stopped;
  let timer;
  const cap = new Promise((resolve) => { timer = setTimeout(resolve, 8000); });
  stopped = Promise.race([Promise.resolve().then(() => office.shutdown()), cap])
    .catch((err) => console.error('Arrêt du bureau :', err))
    .finally(() => clearTimeout(timer));
  return stopped;
}

function finishQuit() {
  waitingDelivery = false;
  shutdownDone = true;
  app.quit();
}

app.on('before-quit', (e) => {
  if (shutdownDone || !office) return;
  e.preventDefault();
  if (stopping) return;
  // Tant que l'arrêt n'est pas fini, tout autre app.quit() (fenêtre fermée entre-temps…) reste bloqué ici.
  stopping = true;
  // Quitter tuerait git ou gh en pleine livraison : on propose d'attendre la fin.
  if (office.delivering.size) {
    const choice = dialog.showMessageBoxSync(win && !win.isDestroyed() ? win : undefined, {
      type: 'warning', title: 'Livraison en cours', buttons: ['Attendre la fin', 'Quitter quand même'], defaultId: 0, cancelId: 0,
      message: 'Une livraison (commit, push ou pull request) est en cours.',
      detail: 'Si tu quittes maintenant, elle sera interrompue en cours de route. Sinon, les autres sessions s’arrêtent tout de suite et l’application se fermera dès que la livraison sera terminée.',
    });
    if (choice === 0) {
      // Les autres sessions s'arrêtent sans attendre ; on sauvegarde ensuite ce que la livraison a écrit.
      waitingDelivery = true;
      Promise.all([office.deliveriesDone(), stopOffice()]).then(() => office.flush()).catch(() => {}).finally(finishQuit);
      return;
    }
  }
  stopOffice().finally(finishQuit);
});
app.on('window-all-closed', () => app.quit());

// Ctrl+C ou fermeture du terminal (npm start sous macOS et Linux) : on quitte comme par la fenêtre, donc un
// seul arrêt du bureau même si le signal arrive deux fois (le terminal et npm le transmettent chacun).
// Sous Windows, electron.exe est tué sans recevoir ces signaux.
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, () => app.quit());
