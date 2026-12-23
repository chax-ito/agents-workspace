// Journal de conversation de chaque membre : les messages du chef (mission, consignes, messages à toute l'équipe),
// ce que le membre lui écrit, ses étapes de travail, ses demandes de permission et les décisions du chef, la fin de
// chaque tour. Un fichier JSON Lines par membre, dans le dossier du bureau (journaux/), jamais dans un worktree.
//
// Entrées (toutes ont id, t et kind) :
//   chef      { via: mission | consigne | equipe | relance | reprise, text, files: [noms] }
//   say       { text }                         message du membre (texte complet, en Markdown)
//   step      { text }                         action du membre (lecture, commande, modification…)
//   note      { text }                         incident pendant le travail (nouvel essai, action refusée…)
//   ask       { requestId, tool, detail, full, why, outside }
//   decision  { requestId, decision: approve | deny | always | answered | cancelled, text }
//   end       { outcome: done | error | paused, text, report? }
//   info      { text }                         événement du bureau (limite atteinte, session arrêtée…)
import fs from 'node:fs/promises';
import path from 'node:path';

export const KEEP = 600; // entrées gardées en mémoire et renvoyées à l'interface
const MAX_TEXT = 20000; // au-delà, un texte est coupé (même limite que le compte rendu d'un tour)
const REWRITE_AT = 1500; // lignes dans le fichier avant de le réécrire avec les KEEP dernières entrées
const TEXT_FIELDS = ['text', 'report', 'full'];

const clip = (s) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}\n…` : s);

async function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try { await fs.rename(from, to); return; } catch (e) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || i >= 10) throw e;
      await new Promise((r) => setTimeout(r, 50 * (i + 1)));
    }
  }
}

// onError : appelé (une fois par incident) si le journal ne peut pas être lu ou écrit ; le travail continue.
export function createJournal(dir, { onError } = {}) {
  const cache = new Map(); // membre → entrées en mémoire (chargées à la première lecture ou écriture)
  const lines = new Map(); // membre → nombre de lignes du fichier
  const chains = new Map(); // membre → dernière opération : les écritures d'un membre se font dans l'ordre
  const file = (agentId) => path.join(dir, `${String(agentId).replace(/[^\w-]/g, '_')}.jsonl`);
  let seq = 0;

  function chain(agentId, fn) {
    const run = (chains.get(agentId) || Promise.resolve()).then(fn);
    const tail = run.catch((e) => { onError?.(e); });
    chains.set(agentId, tail);
    tail.then(() => { if (chains.get(agentId) === tail) chains.delete(agentId); });
    return run;
  }

  async function load(agentId) {
    if (cache.has(agentId)) return cache.get(agentId);
    let list = [];
    let n = 0;
    try {
      const raw = await fs.readFile(file(agentId), 'utf8');
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue;
        n++;
        // Une ligne abîmée (arrêt brutal pendant l'écriture) est ignorée.
        try { const e = JSON.parse(line); if (e && typeof e === 'object' && typeof e.kind === 'string') list.push(e); } catch { /* ignorée */ }
      }
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    list = list.slice(-KEEP);
    cache.set(agentId, list);
    lines.set(agentId, n);
    return list;
  }

  async function write(agentId, entries) {
    const list = await load(agentId);
    list.push(...entries);
    if (list.length > KEEP) list.splice(0, list.length - KEEP);
    await fs.mkdir(dir, { recursive: true });
    const n = (lines.get(agentId) || 0) + entries.length;
    if (n <= REWRITE_AT) {
      await fs.appendFile(file(agentId), entries.map((e) => `${JSON.stringify(e)}\n`).join(''));
      lines.set(agentId, n);
      return;
    }
    const tmp = `${file(agentId)}.tmp`;
    await fs.writeFile(tmp, list.map((e) => `${JSON.stringify(e)}\n`).join(''));
    await renameRetry(tmp, file(agentId));
    lines.set(agentId, list.length);
  }

  function make(entry) {
    const e = { id: `${Date.now().toString(36)}-${(seq++).toString(36)}`, t: Date.now(), ...entry };
    for (const k of TEXT_FIELDS) if (e[k] != null) e[k] = clip(String(e[k]));
    for (const k of Object.keys(e)) if (e[k] === undefined || e[k] === null || e[k] === '') delete e[k];
    return e;
  }

  return {
    // Ajoute une entrée et la renvoie tout de suite (avec son identifiant et son heure) ; l'écriture suit, dans l'ordre.
    add(agentId, entry) {
      const e = make(entry);
      chain(agentId, () => write(agentId, [e])).catch(() => {});
      return e;
    },
    // Les entrées connues, après les écritures déjà demandées.
    read(agentId) {
      return chain(agentId, async () => [...(await load(agentId))]);
    },
    // Premières entrées d'un membre qui n'a pas encore de journal (bureau d'une version précédente).
    seed(agentId, entries) {
      return chain(agentId, async () => {
        const list = await load(agentId);
        if (list.length || lines.get(agentId)) return false;
        await write(agentId, entries.map(make));
        return true;
      }).catch(() => false);
    },
    remove(agentId) {
      return chain(agentId, async () => {
        cache.delete(agentId);
        lines.delete(agentId);
        await fs.rm(file(agentId), { force: true });
        await fs.rm(`${file(agentId)}.tmp`, { force: true });
      }).catch(() => {});
    },
    // Attend la fin des écritures en cours (arrêt du bureau).
    idle() { return Promise.all([...chains.values()]); },
  };
}
