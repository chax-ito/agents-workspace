// Trouve la commande claude installée et vérifie si elle est connectée à un compte.
// L'outil ne lit ni ne stocke jamais d'identifiants : il lance simplement le claude officiel de l'utilisateur.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

function run(cmd, args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, shell: false, env: sessionEnv() }, (err, stdout, stderr) => {
      resolve({ ok: !err, killed: !!err?.killed, code: err?.code, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

// Variables d'une session Claude Code « hôte » (quand le bureau est lancé depuis un terminal de Claude Code ou de
// Claude Desktop) : les membres ne doivent ni en hériter l'identité ni le canal de messages.
const HOST_VARS = /^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_AGENT_SDK_VERSION|CLAUDE_AGENT_SDK_MCP_NO_PREFIX|CLAUDE_PREVIEW_CLASSIFIER_FLOOR|BUREAU_TOKEN|CLAUDE_CODE_(ENTRYPOINT|EXECPATH|SESSION_ID|HOST_SESSION_ID|HOST_\w+|CHILD_SESSION|MESSAGING_\w+|SDK_HAS_\w+|DESKTOP_\w+|TERMINAL_MCP_TOOLS|REPORT_FINDINGS|SESSION_ATTENDED|ENABLE_ASK_USER_QUESTION_TOOL|ENABLE_SDK_FILE_CHECKPOINTING|EMIT_\w+|EAGER_FLUSH|DISABLE_CRON|DISABLE_TERMINAL_TITLE|SIMPLE|STARTUP_FAILURE_RESULTS))$/i;
const HOST_IDENTITY = /^CLAUDE_CODE_(ACCOUNT_UUID|ORGANIZATION_UUID|USER_EMAIL|OAUTH_SCOPES)$/i;

// Environnement des sessions : celui de l'utilisateur (PATH, clés, proxy…), sans les traces d'une session hôte.
export function sessionEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (HOST_VARS.test(key) || (HOST_IDENTITY.test(key) && !env.CLAUDE_CODE_OAUTH_TOKEN)) delete env[key];
  }
  env.CLAUDE_AGENT_SDK_CLIENT_APP = 'agents-workspace/0.1.1';
  // Un échec de démarrage connu (dossier introuvable, CLI trop ancien…) arrive comme un résultat lisible.
  env.CLAUDE_CODE_STARTUP_FAILURE_RESULTS = '1';
  return env;
}

// Le CLI fourni avec le SDK : sa version correspond toujours aux options que le SDK lui passe.
export function bundledClaude() {
  try {
    const require = createRequire(import.meta.url);
    const pkg = require.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/package.json`);
    const exe = path.join(path.dirname(pkg), process.platform === 'win32' ? 'claude.exe' : 'claude');
    return fs.existsSync(exe) ? exe : null;
  } catch { return null; }
}

// Priorité au claude installé par l'utilisateur (celui qu'il connecte avec /login), sinon celui fourni avec le SDK.
// Il sert à vérifier la connexion ; les sessions utilisent de préférence le CLI du SDK (même compte, même dossier ~/.claude).
export async function findClaude() {
  if (process.env.BUREAU_CLAUDE_PATH && fs.existsSync(process.env.BUREAU_CLAUDE_PATH)) return process.env.BUREAU_CLAUDE_PATH;
  const candidates = [];
  if (process.platform === 'win32') {
    if (process.env.APPDATA) candidates.push(path.join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'));
    if (process.env.USERPROFILE) candidates.push(path.join(process.env.USERPROFILE, '.local', 'bin', 'claude.exe'));
    if (!candidates.some((p) => fs.existsSync(p))) {
      const npmRoot = await run('cmd.exe', ['/d', '/s', '/c', 'npm root -g']);
      if (npmRoot.ok) candidates.push(path.join(npmRoot.stdout.trim(), '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'));
    }
  } else {
    const which = await run('which', ['claude']);
    if (which.ok) candidates.push(which.stdout.trim());
    if (process.env.HOME) candidates.push(path.join(process.env.HOME, '.local', 'bin', 'claude'));
  }
  candidates.push(bundledClaude());
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

// { installed, loggedIn, method, error? } d'après « claude auth status » (sortie JSON).
// error ('timeout' ou 'launch') signale une vérification impossible : « pas connecté » n'est alors pas certain.
export async function authStatus(claudePath) {
  if (!claudePath) return { installed: false, loggedIn: false, method: 'none' };
  let res = await run(claudePath, ['auth', 'status']);
  // Premier lancement lent (antivirus, mise à jour du binaire) : un second essai, plus patient.
  if (!res.ok && !res.stdout.trim()) res = await run(claudePath, ['auth', 'status'], 30000);
  if (!res.ok && !res.stdout.trim()) {
    const error = res.killed ? 'timeout' : 'launch';
    if (process.env.ANTHROPIC_API_KEY) return { installed: true, loggedIn: true, method: 'api_key', error };
    return { installed: true, loggedIn: false, method: 'none', error };
  }
  // La sortie est lue même quand le code de retour n'est pas 0 (« not logged in » sort en erreur).
  let method = 'none', loggedIn = false;
  try {
    const json = JSON.parse(res.stdout);
    method = json.authMethod || json.auth_method || 'none';
    loggedIn = typeof json.loggedIn === 'boolean' ? json.loggedIn : method !== 'none';
  } catch {
    loggedIn = /^\s*(logged in|connecté)/im.test(res.stdout) && !/not logged in|non connecté/i.test(res.stdout);
    method = loggedIn ? 'unknown' : 'none';
  }
  if (!loggedIn && process.env.ANTHROPIC_API_KEY) { loggedIn = true; method = 'api_key'; }
  return { installed: true, loggedIn, method };
}
