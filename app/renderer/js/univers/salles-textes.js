// Ce que disent les salles des services, quel que soit l'univers (Mégapole, Les Alizés) : l'état de relecture d'une
// tâche (son tampon), une archive livrée ou non, les dates, les tailles, et la mise en page des textes peints sur les
// dossiers, les volumes et les cartes postales. Sans 3D.

// Une couleur sûre (#rrggbb), sinon d.
export const hex = (c, d = '#5B4A7A') => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : d);
export const dateOf = (ms) => (ms ? new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
export const size = (b) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} Ko` : `${(b / 1048576).toFixed(1).replace('.', ',')} Mo`);

// Le texte tronqué à max pixels (avec « … »).
export function fit(ctx, text, max) {
  let s = String(text || '');
  if (ctx.measureText(s).width <= max) return s;
  while (s && ctx.measureText(`${s}…`).width > max) s = s.slice(0, -1);
  return `${s}…`;
}
// Un texte sur deux lignes au plus, coupé aux espaces.
export function twoLines(ctx, text, max) {
  const words = String(text || '').split(/\s+/).filter(Boolean), lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width > max && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines.length > 2 ? [lines[0], fit(ctx, lines.slice(1).join(' '), max)] : lines;
}

// L'état de relecture d'une tâche, tamponné sur son dossier : en cours, vérification, conforme, à reprendre, jamais
// relue, interrompue.
export function stampOf(review) {
  if (!review) return 'jamais';
  if (review.status === 'running' || review.status === 'verifying') return review.status;
  if (review.status === 'done' && review.verdict) return review.verdict === 'conforme' ? 'conforme' : 'reprendre';
  return 'arret';
}
export const stampLabel = (k) => ({ running: 'relecture en cours', verifying: 'vérification en cours', conforme: 'conforme', reprendre: 'à reprendre', jamais: 'jamais relue', arret: 'relecture interrompue' }[k]);
export const reviewing = (k) => k === 'running' || k === 'verifying';

// Une archive livrée (une pull request, ou des commits) ; sa pull request fusionnée.
export const delivered = (e) => (e?.worktrees || []).some((w) => w.pr || w.commits > 0);
export const merged = (e) => (e?.worktrees || []).some((w) => w.pr?.state === 'MERGED');
