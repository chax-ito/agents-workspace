// Le sélecteur de dossier du système, pour le mode navigateur : le serveur tourne sur la machine du chef, il peut
// donc ouvrir la fenêtre « Choisir un dossier » du système, là où une page web ne peut que demander un chemin.
// Le titre et le dossier de départ passent par l'environnement, jamais dans le texte du script.
//
// chooseFolder → { path } (choisi), { canceled: true } (fenêtre fermée), ou { unavailable: true, reason } : pas de
// sélecteur sur ce système, ou il a échoué. L'interface demande alors le chemin à la main.
import { execFile } from 'node:child_process';

const WINDOWS = [
  '$ErrorActionPreference = "Stop"',
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  'Add-Type -AssemblyName System.Windows.Forms',
  '[System.Windows.Forms.Application]::EnableVisualStyles()',
  '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
  '$d.Description = $env:BUREAU_TITRE',
  '$d.ShowNewFolderButton = $false',
  'if ($env:BUREAU_DEPART -and (Test-Path -LiteralPath $env:BUREAU_DEPART)) { $d.SelectedPath = $env:BUREAU_DEPART }',
  // Une fenêtre propriétaire au premier plan : sans elle, le sélecteur s'ouvre souvent derrière le navigateur.
  '$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }',
  '$r = $d.ShowDialog($owner)',
  '$owner.Dispose()',
  'if ($r -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }',
].join('\n');

// Le programme à lancer pour ce système, ou null. Exporté pour les tests.
export function pickerCommand(platform = process.platform) {
  if (platform === 'win32') {
    return { cmd: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-NoLogo', '-STA', '-EncodedCommand', Buffer.from(WINDOWS, 'utf16le').toString('base64')] };
  }
  if (platform === 'darwin') {
    return { cmd: 'osascript', args: ['-e', 'set p to system attribute "BUREAU_TITRE"', '-e', 'POSIX path of (choose folder with prompt p)'], cancel: /-128|User canceled/i };
  }
  return { cmd: 'zenity', args: ['--file-selection', '--directory', '--title=Choisir un dossier'], cancelCode: 1 };
}

function runPicker({ cmd, args }, env) {
  return new Promise((resolve) => {
    // Pas de limite de temps courte : le chef peut prendre son temps pour choisir. Dix minutes au plus.
    execFile(cmd, args, { windowsHide: true, timeout: 10 * 60 * 1000, env: { ...process.env, ...env } }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? (typeof err.code === 'number' ? err.code : null) : 0, missing: err?.code === 'ENOENT', stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

let busy = false;

export async function chooseFolder({ title = 'Choisir un dossier', start = '', platform = process.platform, run = runPicker } = {}) {
  if (busy) return { unavailable: true, reason: 'Un sélecteur de dossier est déjà ouvert.' };
  busy = true;
  try {
    const command = pickerCommand(platform);
    const r = await run(command, { BUREAU_TITRE: String(title), BUREAU_DEPART: String(start || '') });
    if (r.missing) return { unavailable: true, reason: `${command.cmd} est introuvable sur cette machine.` };
    // Sans la barre finale (macOS en ajoute une), sauf pour une racine (« C:\ », « / »).
    const out = r.stdout.trim();
    const chosen = /^([A-Za-z]:)?[\\/]$/.test(out) ? out : out.replace(/[\\/]+$/, '');
    if (r.ok) return chosen ? { path: chosen } : { canceled: true };
    if ((command.cancel && command.cancel.test(r.stderr)) || (command.cancelCode !== undefined && r.code === command.cancelCode)) return { canceled: true };
    return { unavailable: true, reason: (r.stderr.trim().split('\n')[0] || 'Le sélecteur de dossier a échoué.').slice(0, 200) };
  } finally {
    busy = false;
  }
}
