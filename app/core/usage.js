// Limites d'utilisation de l'abonnement claude.ai : ce que l'interface affiche à la place d'un coût.
// Deux sources : la page /usage de Claude Code (lue sans rien consommer) et les événements envoyés pendant le travail.
import os from 'node:os';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { sessionEnv } from './claude.js';

const LABELS = { five_hour: 'Session (5 h)', seven_day: 'Semaine', seven_day_opus: 'Semaine (Opus)', seven_day_sonnet: 'Semaine (Sonnet)' };
const ORDER = ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet'];
// Heures de remise à zéro arrondies à la minute (l'API renvoie par exemple 18:39:59.8 pour 18:40).
const toMs = (t) => {
  const ms = t == null ? null : typeof t === 'string' ? Date.parse(t) || null : t < 1e12 ? t * 1000 : t;
  return ms == null ? null : Math.round(ms / 60000) * 60000;
};
const pctOf = (u) => (typeof u === 'number' && Number.isFinite(u) ? Math.round(Math.max(0, u) * 10) / 10 : null);

export function emptyLimits(available = false) {
  return { available, source: null, updatedAt: null, windows: [], overage: { possible: null, inUse: false, label: '' }, block: null };
}

export function overageLabel(o) {
  if (o.inUse) return 'Usage supplémentaire payant : en cours d’utilisation';
  if (o.possible === false) return o.why ? `Usage supplémentaire payant : impossible (${o.why})` : 'Usage supplémentaire payant : impossible';
  if (o.possible === true) return 'Usage supplémentaire payant : possible sur ton compte, le bureau met les membres en pause avant de l’utiliser';
  return '';
}

function sortWindows(map) {
  return Object.entries(map)
    .sort(([a], [b]) => (ORDER.indexOf(a) + 99) % 99 - (ORDER.indexOf(b) + 99) % 99)
    .map(([key, w]) => ({ key, label: LABELS[key] || key, pct: w.pct ?? null, resetsAt: w.resetsAt ?? null, status: w.status ?? null }));
}

// Réponse de /usage (API expérimentale : chaque champ est lu prudemment).
export function fromUsage(resp, prev = emptyLimits()) {
  if (!resp?.rate_limits) {
    // Lecture ratée alors que les limites existent (ou étaient connues) : on garde les valeurs connues et on le signale.
    if (resp?.rate_limits_available === true || prev.available) return { ...prev, refreshFailed: true };
    // Clé API, fournisseur cloud : pas de limite d'abonnement (un blocage en cours est conservé).
    return { ...prev, available: false, source: 'usage', updatedAt: Date.now(), refreshFailed: false };
  }
  const r = resp.rate_limits;
  const old = Object.fromEntries((prev.windows || []).map((w) => [w.key, w]));
  const windows = {};
  for (const key of ORDER) {
    const w = r[key];
    if (!w || (w.utilization == null && !w.resets_at)) continue;
    const resetsAt = toMs(w.resets_at), pct = pctOf(w.utilization);
    // Un statut (« refusé », « proche ») ne vaut que pour sa période : après une remise à zéro, il repart de zéro.
    const same = old[key] && old[key].resetsAt === resetsAt && resetsAt > Date.now();
    windows[key] = { pct, resetsAt, status: same ? old[key].status ?? null : pct != null && pct >= 100 ? 'rejected' : null };
  }
  const extra = r.extra_usage;
  let possible = prev.overage?.possible ?? null, why = prev.overage?.why || '';
  if (extra) {
    if (!extra.is_enabled) { possible = false; why = 'désactivé'; }
    else if (extra.spend_limit_reached) { possible = false; why = 'plafond atteint'; }
    else if (extra.monthly_limit === 0) { possible = false; why = 'plafond 0 $'; }
    else possible = true;
  }
  // « En cours d'utilisation » ne dure que tant que le blocage qu'il a déclenché.
  const overage = { possible, inUse: !!prev.overage?.inUse && !!prev.block && prev.block.until > Date.now(), why };
  return { available: true, source: 'usage', updatedAt: Date.now(), windows: sortWindows(windows), overage: { ...overage, label: overageLabel(overage) }, block: prev.block || null, refreshFailed: false };
}

// Événement rate_limit_event reçu pendant le travail d'un membre (utilisation entre 0 et 1).
export function fromRateLimit(info, prev = emptyLimits()) {
  if (!info) return prev;
  const windows = Object.fromEntries((prev.windows || []).map((w) => [w.key, { pct: w.pct, resetsAt: w.resetsAt, status: w.status }]));
  const unified = info.unifiedWindows && typeof info.unifiedWindows === 'object' ? info.unifiedWindows : null;
  if (unified) {
    for (const [key, w] of Object.entries(unified)) {
      if (!w) continue;
      windows[key] = { pct: typeof w.utilization === 'number' ? pctOf(w.utilization * 100) : windows[key]?.pct ?? null, resetsAt: toMs(w.resetsAt) ?? windows[key]?.resetsAt ?? null, status: w.status || null };
    }
  }
  if (info.rateLimitType && info.rateLimitType !== 'overage') {
    const key = info.rateLimitType;
    const u = typeof info.utilization === 'number' ? (info.utilization <= 1 ? info.utilization * 100 : info.utilization) : null;
    windows[key] = { pct: u != null ? pctOf(u) : windows[key]?.pct ?? null, resetsAt: toMs(info.resetsAt) ?? windows[key]?.resetsAt ?? null, status: info.status || windows[key]?.status || null };
  }
  const inUse = !!(info.isUsingOverage || info.overageInUse);
  const possible = info.overageStatus === 'rejected' ? false : info.overageStatus ? true : prev.overage?.possible ?? null;
  const why = info.overageStatus === 'rejected' ? (info.overageDisabledReason === 'member_zero_credit_limit' || info.overageDisabledReason === 'seat_tier_zero_credit_limit' ? 'plafond 0 $' : 'désactivé') : prev.overage?.why || '';
  const overage = { possible, inUse, why };
  return { available: true, source: 'event', updatedAt: Date.now(), windows: sortWindows(windows), overage: { ...overage, label: overageLabel(overage) }, block: prev.block || null };
}

// Lit /usage sans session de membre : Claude Code démarre, répond, puis s'arrête. Aucune requête au modèle.
export async function probeUsage({ claudePath, timeout = 25000, queryImpl = query } = {}) {
  let release;
  const idle = (async function* wait() { await new Promise((r) => { release = r; }); })();
  const q = queryImpl({ prompt: idle, options: { cwd: os.homedir(), env: sessionEnv(), pathToClaudeCodeExecutable: claudePath || undefined, settingSources: ['user'] } });
  // La boucle de messages doit tourner pour que les réponses de contrôle arrivent.
  const drain = (async () => { try { for await (const _ of q) { /* rien */ } } catch { /* fermé */ } })();
  try {
    const read = q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET;
    if (typeof read !== 'function') return null;
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('délai dépassé')), timeout); });
    try { return await Promise.race([read.call(q, { skipBehaviors: true }), late]); } finally { clearTimeout(timer); }
  } finally {
    release?.();
    try { q.close(); } catch { /* déjà fermé */ }
    await Promise.race([drain, new Promise((r) => setTimeout(r, 3000))]);
  }
}
