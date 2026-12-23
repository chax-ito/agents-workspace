// Processus des projets : ce qui tourne (lancé par le Bureau, par un membre ou à la main), ses adresses à ouvrir en
// aperçu ou dans le navigateur, son journal, l'arrêt ; et le lancement d'un script du package.json (ou d'une
// commande) dans un worktree ou un dépôt.
import { stateIcon } from './data.js';
import { ago } from './branches.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const safeColor = (c) => (/^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : '#9AA0A8');
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const LOG_POLL = 1000;
const SCAN_EVERY = 15000;

// Adresses d'un processus : celle qu'il a annoncée, puis ses ports en écoute (http://localhost:PORT).
export function urlsOf(p) {
  const out = [];
  if (p.url) out.push(p.url);
  for (const { port } of p.ports || []) {
    if (!out.some((u) => { try { return Number(new URL(u).port) === port; } catch { return false; } })) out.push(`http://localhost:${port}`);
  }
  return out;
}

// Toutes les adresses connues par lieu (pour l'aperçu depuis la fiche d'un membre et l'enseigne d'un îlot).
export function urlsByPlace(managed, discovered) {
  const map = new Map();
  for (const p of [...(managed || []).filter((x) => x.status === 'running'), ...(discovered || [])]) {
    const list = map.get(p.placeKey) || [];
    list.push(...urlsOf(p).filter((u) => !list.includes(u)));
    map.set(p.placeKey, list);
  }
  return map;
}

function placeTitle(pl) {
  if (pl.kind === 'task') {
    const who = (pl.members || []).map((m) => `<span class="br-mem">${stateIcon(m.state, 12)}${esc(m.name)}</span>`).join('');
    return `<span class="br-task" style="--c:${safeColor(pl.taskColor)}">${esc(pl.taskName)}</span><code class="br-branch">${esc(pl.branch || '')}</code>${who ? `<span class="br-members">${who}</span>` : ''}`;
  }
  if (pl.kind === 'project') return `<strong>Dépôt principal</strong>${pl.branch ? `<code class="br-branch">${esc(pl.branch)}</code>` : ''}<span class="muted small pc-path" title="${esc(pl.path)}">${esc(pl.path)}</span>`;
  return `<span class="br-kept">Conservé</span><code class="br-branch">${esc(pl.branch || '')}</code>`;
}

function launchForm(pl) {
  const opts = (pl.scripts || []).map((s) => `<option value="s:${esc(s.name)}" title="${esc(s.cmd)}">${esc(s.name)} · ${esc(s.cmd.length > 40 ? `${s.cmd.slice(0, 39)}…` : s.cmd)}</option>`).join('');
  return `<form class="pc-launch" data-place="${esc(pl.key)}">
    <select name="what" aria-label="Que lancer">${opts}<option value="c"${opts ? '' : ' selected'}>Autre commande…</option></select>
    <input name="cmd" ${opts ? 'hidden' : ''} placeholder="${pl.scripts?.length ? '' : 'Pas de package.json : '}commande, par exemple python -m http.server 8000" aria-label="Commande à lancer" autocomplete="off">
    <label class="pc-check" title="Ouvrir l’aperçu dès que le serveur annonce son adresse"><input type="checkbox" name="preview" checked> Aperçu</label>
    <button class="btn small-btn primary">▶ Lancer</button></form>`;
}

function procHtml(p, st) {
  const managed = !p.id.startsWith('d:');
  const running = !managed || p.status === 'running';
  const by = managed ? 'lancé depuis le Bureau' : p.member ? `lancé par ${esc(p.member.name)}` : 'lancé à la main';
  const since = managed ? (running ? `depuis ${esc(ago(p.startedAt).replace('il y a ', ''))}` : `arrêté ${esc(ago(p.endedAt))}`) : p.start ? `depuis ${esc(ago(Date.parse(p.start)).replace('il y a ', ''))}` : '';
  const state = running ? '' : p.stopped ? '<span class="br-chip muted">Arrêté par toi</span>'
    : p.exitCode === 0 ? '<span class="br-chip muted">Terminé</span>' : `<span class="br-chip danger">S’est arrêté${p.exitCode != null ? ` (code ${esc(p.exitCode)})` : ''}</span>`;
  const urls = running ? urlsOf(p) : [];
  const links = urls.map((u, i) => `<span class="pc-url"><a href="#" data-act="preview" data-url="${esc(u)}" title="Ouvrir l’aperçu dans le Bureau">${esc(u.replace(/^https?:\/\//, ''))}</a>
      <button type="button" class="btn small-btn${i === 0 ? '' : ' ghost'}" data-act="preview" data-url="${esc(u)}">Aperçu</button><button type="button" class="btn ghost small-btn" data-act="external" data-url="${esc(u)}" title="Ouvrir dans le navigateur par défaut">Navigateur</button></span>`).join('');
  const armed = st.armed === p.id;
  const acts = [
    managed ? `<button type="button" class="btn ghost small-btn" data-act="logs" data-id="${esc(p.id)}" aria-expanded="${st.logs.has(p.id)}">Journal${p.lines ? ` (${p.lines})` : ''}</button>` : '',
    running ? `<button type="button" class="btn small-btn ${armed ? 'primary danger' : 'danger'}" data-act="stop" data-id="${esc(p.id)}" title="Arrête ce processus et tout ce qu’il a lancé">${armed ? 'Confirmer l’arrêt' : 'Arrêter'}</button>` : '',
    managed && !running ? `<button type="button" class="btn ghost small-btn" data-act="forget" data-id="${esc(p.id)}">Effacer</button>` : '',
  ].join('');
  return `<div class="pc-proc${running ? ' running' : ' exited'}" data-id="${esc(p.id)}">
    <span class="pc-dot" aria-hidden="true"></span>
    <div class="pc-main"><code class="pc-cmd" title="${esc(p.command)}">${esc(p.command)}</code><span class="muted small">${by}${since ? ` · ${since}` : ''}${p.pid ? ` · PID ${esc(p.pid)}` : ''}</span>${state}</div>
    <div class="pc-urls">${links || (running ? '<span class="muted small">Pas d’adresse détectée</span>' : '')}</div>
    <div class="pc-acts">${acts}</div>
    ${st.logs.has(p.id) ? `<pre class="pc-log" data-log="${esc(p.id)}" tabindex="0" aria-label="Journal de ${esc(p.command)}">${esc((st.logText.get(p.id) || []).join('\n')) || 'Pas encore de sortie.'}</pre>` : ''}</div>`;
}

// m : la modale du Bureau. api : load(), start(placeKey, { script, command, preview }), stop(id), logs(id, since),
// forget(id), preview(url, title), external(url), project(projectId) → { name, color }, close().
export function createProcessPanel(m, api) {
  m.innerHTML = `<div class="modal-card viewer procs" role="dialog" aria-modal="true" aria-labelledby="pc-title">
    <header class="vw-head">
      <div class="vw-titles"><h2 id="pc-title" tabindex="-1">Processus et aperçus</h2><p class="muted small">Ce qui tourne sur tes projets : lancé depuis le Bureau, par tes membres ou à la main. Un aperçu ouvre le résultat dans une fenêtre du Bureau.</p></div>
      <div class="br-sum" aria-live="polite"></div>
      <div class="vw-tools"><span class="muted small br-at"></span><button type="button" class="btn small-btn" data-act="refresh">Actualiser</button>
        <button type="button" class="icon-btn" data-act="close" aria-label="Fermer">×</button></div>
    </header>
    <div class="br-body"><p class="vw-note">Recherche des processus en cours… (la première fois peut prendre quelques secondes)</p></div></div>`;
  const card = m.querySelector('.procs');
  const body = card.querySelector('.br-body');
  const st = { data: null, logs: new Set(), logText: new Map(), logTotal: new Map(), armed: null, armTimer: null, seq: 0, drafts: new Map() };

  const all = () => [...(st.data?.managed || []), ...(st.data?.discovered || [])];
  function draw() {
    const d = st.data;
    if (!d) return;
    // Ce qui est en cours d'écriture dans les formulaires de lancement survit au redessin, focus compris.
    for (const f of body.querySelectorAll('.pc-launch')) st.drafts.set(f.dataset.place, { what: f.what.value, cmd: f.cmd.value, preview: f.preview.checked });
    const active = document.activeElement;
    const focusAt = active?.closest?.('.pc-launch') ? { place: active.closest('.pc-launch').dataset.place, name: active.name, caret: active.selectionStart ?? null } : null;
    const running = all().filter((p) => !p.status || p.status === 'running').length;
    card.querySelector('.br-sum').innerHTML = `<span class="br-chip ${running ? 'ok' : 'muted'}">${plural(running, 'processus en cours', 'processus en cours')}</span>`;
    card.querySelector('.br-at').textContent = d.at ? `Relevé ${ago(d.at)}` : '';
    const byProject = new Map();
    for (const pl of d.places) {
      if (!byProject.has(pl.projectId)) byProject.set(pl.projectId, []);
      byProject.get(pl.projectId).push(pl);
    }
    const rank = { task: 0, project: 1, kept: 2 };
    const html = [...byProject.entries()].map(([pid, places]) => {
      const p = api.project(pid) || { name: 'Projet', color: null };
      const blocks = places.sort((a, b) => rank[a.kind] - rank[b.kind]).map((pl) => {
        const procs = all().filter((x) => x.placeKey === pl.key).sort((a, b) => (b.status === 'running') - (a.status === 'running'));
        if (pl.kind === 'kept' && !procs.length) return '';
        return `<div class="pc-place"><div class="pc-place-head"><div class="pc-where">${placeTitle(pl)}</div>${launchForm(pl)}</div>
          ${procs.length ? procs.map((x) => procHtml(x, st)).join('') : '<p class="muted small pc-none">Rien ne tourne ici.</p>'}</div>`;
      }).join('');
      return `<section class="br-proj"><div class="br-proj-head"><span class="prj-dot" style="--project:${safeColor(p.color)}"></span><h3>${esc(p.name)}</h3></div>${blocks}</section>`;
    }).join('');
    body.innerHTML = (d.scanError ? `<p class="br-note">Les processus lancés hors du Bureau n’ont pas pu être relevés : ${esc(d.scanError)}</p>` : '')
      + (html || '<p class="vw-note">Aucun projet branché.</p>');
    for (const f of body.querySelectorAll('.pc-launch')) {
      const dr = st.drafts.get(f.dataset.place);
      if (dr) { f.what.value = dr.what; f.cmd.value = dr.cmd; f.preview.checked = dr.preview; f.cmd.hidden = f.what.value !== 'c'; }
    }
    for (const pre of body.querySelectorAll('.pc-log')) pre.scrollTop = pre.scrollHeight;
    if (focusAt) {
      const el = body.querySelector(`.pc-launch[data-place="${CSS.escape(focusAt.place)}"] [name="${focusAt.name}"]`);
      if (el) { el.focus(); if (focusAt.caret != null && el.setSelectionRange) el.setSelectionRange(focusAt.caret, focusAt.caret); }
    }
  }

  async function load() {
    const seq = ++st.seq;
    const btn = card.querySelector('[data-act=refresh]');
    btn.disabled = true;
    try {
      const data = await api.load();
      if (seq !== st.seq || !card.isConnected) return;
      st.data = data;
      draw();
    } catch (e) {
      if (seq === st.seq && !st.data) body.innerHTML = `<p class="vw-note error">${esc(e?.message || String(e))}</p>`;
    } finally { if (seq === st.seq) btn.disabled = false; }
  }

  // Journal en direct : seules les nouvelles lignes sont demandées.
  async function pollLogs() {
    for (const id of st.logs) {
      try {
        const r = await api.logs(id, st.logTotal.get(id) || 0);
        const text = st.logText.get(id) || [];
        text.push(...r.lines);
        if (text.length > 2000) text.splice(0, text.length - 2000);
        st.logText.set(id, text);
        st.logTotal.set(id, r.total);
        const pre = body.querySelector(`.pc-log[data-log="${CSS.escape(id)}"]`);
        if (pre && r.lines.length) {
          const atBottom = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40;
          pre.textContent = text.join('\n');
          if (atBottom) pre.scrollTop = pre.scrollHeight;
        }
      } catch { st.logs.delete(id); }
    }
  }
  const logTimer = setInterval(() => { if (!card.isConnected) { clearInterval(logTimer); return; } if (st.logs.size) pollLogs(); }, LOG_POLL);
  const scanTimer = setInterval(() => { if (!card.isConnected) { clearInterval(scanTimer); return; } load(); }, SCAN_EVERY);

  card.addEventListener('change', (e) => {
    const f = e.target.closest('.pc-launch');
    if (f && e.target.name === 'what') { f.cmd.hidden = f.what.value !== 'c'; if (!f.cmd.hidden) f.cmd.focus(); }
  });
  card.addEventListener('submit', async (e) => {
    const f = e.target.closest('.pc-launch');
    if (!f) return;
    e.preventDefault();
    const what = f.what.value;
    const opts = what === 'c' ? { command: f.cmd.value.trim() } : { script: what.slice(2) };
    if (what === 'c' && !opts.command) { f.cmd.hidden = false; f.cmd.focus(); return; }
    opts.preview = f.preview.checked;
    const b = f.querySelector('button');
    b.disabled = true;
    try {
      const it = await api.start(f.dataset.place, opts);
      st.drafts.delete(f.dataset.place);
      if (it && st.data) {
        st.data.managed = [...st.data.managed.filter((x) => x.id !== it.id), { ...it, ports: [] }];
        st.logs.add(it.id);
        draw();
      }
    } catch { /* l'erreur est affichée par le Bureau */ } finally { b.disabled = false; }
  });
  card.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act !== 'stop' && st.armed) { st.armed = null; }
    if (act === 'refresh') load();
    else if (act === 'close') api.close();
    else if (act === 'preview') { e.preventDefault(); const p = all().find((x) => x.id === b.closest('.pc-proc')?.dataset.id); api.preview(b.dataset.url, p?.command); }
    else if (act === 'external') api.external(b.dataset.url);
    else if (act === 'logs') {
      const id = b.dataset.id;
      if (st.logs.has(id)) st.logs.delete(id); else { st.logs.add(id); st.logText.set(id, []); st.logTotal.set(id, 0); }
      draw();
      if (st.logs.has(id)) pollLogs();
    } else if (act === 'forget') {
      await api.forget(b.dataset.id);
      if (st.data) st.data.managed = st.data.managed.filter((x) => x.id !== b.dataset.id);
      st.logs.delete(b.dataset.id);
      draw();
    } else if (act === 'stop') {
      // Deux clics : le premier arme l'arrêt (4 s), le second le confirme.
      const id = b.dataset.id;
      if (st.armed !== id) {
        st.armed = id;
        clearTimeout(st.armTimer);
        st.armTimer = setTimeout(() => { st.armed = null; if (card.isConnected) draw(); }, 4000);
        draw();
        return;
      }
      st.armed = null;
      b.disabled = true;
      try { await api.stop(id); } catch { /* affiché par le Bureau */ }
      setTimeout(load, 800);
    }
  });
  card.querySelector('#pc-title').focus();
  load();
  return {
    // Les processus lancés par le Bureau ont changé (lancement, adresse trouvée, fin) : la liste suit tout de suite.
    update(managed) {
      if (!st.data || !card.isConnected) return;
      const ports = new Map(st.data.managed.map((x) => [x.id, x.ports || []]));
      st.data.managed = managed.map((x) => ({ ...x, ports: ports.get(x.id) || [] }));
      draw();
    },
  };
}
