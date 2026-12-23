// Les archives : ce qui reste d'une tâche close, sans le code (il est dans git et dans la pull request).
//
// Une fiche légère par tâche (quelques Ko) : brief, dépôts et branches, pull requests, fichiers changés (noms et
// compteurs, jamais leur contenu), membres et leurs derniers comptes rendus, relectures, consommation, ticket lié.
// Les fiches sont dans index.json, les plus récentes d'abord.
// En option, les conversations des membres, compressées (gzip), un fichier par tâche dans conversations/. Un plafond
// (50 Mo par défaut) borne leur place : au-delà, les plus anciennes conversations partent, les fiches restent.
// Pendant la vie de la tâche, la conversation d'un membre qui s'en va est mise de côté (en-attente/<tâche>/), puis
// rejoint l'archive à la clôture.
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

export const DEFAULT_SETTINGS = { keepConversations: true, maxMB: 50 };
const MAX_ENTRIES = 5000; // au-delà, les plus vieilles fiches partent aussi (garde-fou, jamais atteint en pratique)
const safe = (s) => String(s || '').replace(/[^\w-]/g, '_');

// Réglages lus prudemment : conversations gardées ou non, plafond entre 5 et 2000 Mo.
export function cleanSettings(s = {}) {
  const maxMB = Number(s.maxMB);
  return {
    keepConversations: s.keepConversations !== false,
    maxMB: Number.isFinite(maxMB) ? Math.min(2000, Math.max(5, Math.round(maxMB))) : DEFAULT_SETTINGS.maxMB,
  };
}

// Texte où chercher dans une fiche (insensible à la casse et aux accents).
export const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function entryText(e) {
  return fold([
    e.name, e.brief, e.branch, e.ticket?.key, e.ticket?.summary,
    ...(e.worktrees || []).flatMap((w) => [w.project, w.branch, w.pr?.url, ...(w.files?.list || [])]),
    ...(e.members || []).flatMap((m) => [m.name, m.mission, m.summary, m.report]),
  ].filter(Boolean).join('\n'));
}

// Filtre des fiches : q (texte), world, projectId, since / until (horodatages), delivered (une PR ou des commits).
export function filterEntries(list, { q, world, projectId, since, until, delivered } = {}) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  return list.filter((e) => {
    if (world && (e.world || 'surface') !== world) return false;
    if (projectId && !(e.worktrees || []).some((w) => w.projectId === projectId)) return false;
    if (Number.isFinite(since) && e.closedAt < since) return false;
    if (Number.isFinite(until) && e.closedAt > until) return false;
    if (delivered && !(e.worktrees || []).some((w) => w.pr || w.commits > 0)) return false;
    if (!words.length) return true;
    const text = entryText(e);
    return words.every((w) => text.includes(w));
  });
}

// Extrait autour du premier mot trouvé dans une conversation (recherche « aussi dans les conversations »).
function snippet(text, words) {
  const f = fold(text);
  const i = Math.min(...words.map((w) => f.indexOf(w)).filter((n) => n >= 0));
  if (!Number.isFinite(i)) return null;
  const a = Math.max(0, i - 60);
  return `${a ? '…' : ''}${text.slice(a, i + 120).replace(/\s+/g, ' ').trim()}…`;
}

export function createArchives(dir, { onError } = {}) {
  const indexFile = path.join(dir, 'index.json');
  const convDir = path.join(dir, 'conversations');
  const pendingDir = path.join(dir, 'en-attente');
  let entries = null;
  let chain = Promise.resolve();
  // Les écritures se font l'une après l'autre ; un incident est signalé sans bloquer la suite.
  const queue = (fn) => {
    const run = chain.then(fn);
    chain = run.catch((e) => { onError?.(e); });
    return run;
  };

  async function load() {
    if (entries) return entries;
    try {
      const raw = JSON.parse(await fs.readFile(indexFile, 'utf8'));
      entries = Array.isArray(raw?.entries) ? raw.entries.filter((e) => e && typeof e === 'object' && e.id) : [];
    } catch (e) {
      if (e.code !== 'ENOENT') {
        // Index illisible : mis de côté plutôt qu'écrasé.
        await fs.rename(indexFile, `${indexFile}.illisible-${Date.now()}`).catch(() => {});
        onError?.(new Error('L’index des archives était illisible : il a été mis de côté.'));
      }
      entries = [];
    }
    return entries;
  }

  async function saveIndex() {
    await fs.mkdir(dir, { recursive: true });
    const tmp = `${indexFile}.tmp`;
    await fs.writeFile(tmp, JSON.stringify({ version: 1, entries }, null, 1));
    for (let i = 0; ; i++) {
      try { await fs.rename(tmp, indexFile); break; } catch (e) {
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || i >= 10) throw e;
        await new Promise((r) => setTimeout(r, 50 * (i + 1)));
      }
    }
  }

  const convFile = (id) => path.join(convDir, `${safe(id)}.json.gz`);
  const sizeOf = (p) => fs.stat(p).then((s) => s.size, () => 0);

  // Les conversations au-delà du plafond partent, les plus anciennes d'abord ; leurs fiches restent.
  async function prune(settings) {
    const s = cleanSettings(settings);
    const list = await load();
    const limit = s.maxMB * 1024 * 1024;
    let total = list.reduce((n, e) => n + (e.conv ? e.convBytes || 0 : 0), 0);
    let changed = false;
    for (let i = list.length - 1; i >= 0 && total > limit; i--) {
      const e = list[i];
      if (!e.conv) continue;
      await fs.rm(convFile(e.id), { force: true });
      total -= e.convBytes || 0;
      Object.assign(e, { conv: false, convBytes: 0, convPruned: true });
      changed = true;
    }
    if (list.length > MAX_ENTRIES) {
      for (const e of list.splice(MAX_ENTRIES)) if (e.conv) await fs.rm(convFile(e.id), { force: true });
      changed = true;
    }
    if (changed) await saveIndex();
    return changed;
  }

  return {
    async list() { return [...(await load())]; },
    async get(id) { return (await load()).find((e) => e.id === id) || null; },

    // Ajoute la fiche d'une tâche close (en tête). conversations : [{ name, role, entries }] ou null.
    add(entry, conversations, settings) {
      return queue(async () => {
        const list = await load();
        const e = { ...entry, conv: false, convBytes: 0 };
        const s = cleanSettings(settings);
        if (s.keepConversations && conversations?.length) {
          await fs.mkdir(convDir, { recursive: true });
          const buf = await gzip(Buffer.from(JSON.stringify({ version: 1, members: conversations })), { level: 9 });
          await fs.writeFile(convFile(e.id), buf);
          Object.assign(e, { conv: true, convBytes: buf.length });
        }
        list.unshift(e);
        await saveIndex();
        await prune(s);
        return e;
      });
    },

    async conversation(id) {
      const e = await this.get(id);
      if (!e) throw new Error('Cette archive n’existe plus.');
      if (!e.conv) throw new Error(e.convPruned ? 'Sa conversation a été effacée pour rester sous le plafond des archives.' : 'Cette archive n’a pas gardé de conversation.');
      const raw = await gunzip(await fs.readFile(convFile(id)));
      const data = JSON.parse(raw.toString('utf8'));
      return Array.isArray(data?.members) ? data.members : [];
    },

    // Recherche aussi dans les conversations : renvoie, par fiche trouvée, un court extrait.
    async searchConversations(q, ids) {
      const words = fold(q).split(/\s+/).filter(Boolean);
      if (!words.length) return new Map();
      const out = new Map();
      for (const e of await load()) {
        if (!e.conv || (ids && !ids.has(e.id))) continue;
        try {
          const members = await this.conversation(e.id);
          for (const m of members) {
            const text = (m.entries || []).map((x) => x.text || '').join('\n');
            const f = fold(text);
            if (words.every((w) => f.includes(w))) { out.set(e.id, `${m.name} : ${snippet(text, words)}`); break; }
          }
        } catch { /* conversation illisible : ignorée */ }
      }
      return out;
    },

    remove(id) {
      return queue(async () => {
        const list = await load();
        const i = list.findIndex((e) => e.id === id);
        if (i < 0) return false;
        list.splice(i, 1);
        await fs.rm(convFile(id), { force: true });
        await saveIndex();
        return true;
      });
    },

    prune: (settings) => queue(() => prune(settings)),

    // Place occupée : fiches (index) et conversations.
    async stats() {
      const list = await load();
      return { count: list.length, indexBytes: await sizeOf(indexFile), convBytes: list.reduce((n, e) => n + (e.conv ? e.convBytes || 0 : 0), 0), withConv: list.filter((e) => e.conv).length };
    },

    // La conversation d'un membre qui quitte une tâche encore ouverte : gardée jusqu'à la clôture.
    keepMember(taskId, member, journal) {
      return queue(async () => {
        const d = path.join(pendingDir, safe(taskId));
        await fs.mkdir(d, { recursive: true });
        const buf = await gzip(Buffer.from(JSON.stringify({ ...member, entries: journal })));
        await fs.writeFile(path.join(d, `${safe(member.id)}.json.gz`), buf);
      });
    },

    // Les conversations mises de côté pour une tâche (dans l'ordre des départs), puis leur dossier est vidé.
    takePending(taskId) {
      return queue(async () => {
        const d = path.join(pendingDir, safe(taskId));
        const names = await fs.readdir(d).catch(() => []);
        const out = [];
        for (const n of names.filter((x) => x.endsWith('.json.gz'))) {
          try {
            const p = path.join(d, n);
            out.push({ data: JSON.parse((await gunzip(await fs.readFile(p))).toString('utf8')), at: (await fs.stat(p)).mtimeMs });
          } catch { /* fichier abîmé : ignoré */ }
        }
        await fs.rm(d, { recursive: true, force: true });
        return out.sort((a, b) => a.at - b.at).map((x) => x.data);
      });
    },

    idle: () => chain,
  };
}
