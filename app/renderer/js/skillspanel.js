// Les skills du Bureau : la bibliothèque des skills Claude Code importés par le chef (menu ⋯ › Skills, ou « Importer
// un skill… » au Bureau de contrôle). Pour chacun : le donner aux membres (ils s'en servent d'eux-mêmes quand sa
// description s'y prête), en faire la méthode de relecture par défaut, le voir, le réimporter depuis sa source, le
// retirer. L'import se fait en deux temps : choisir une source (un skill déjà installé sur ce poste, un dossier, ou un
// SKILL.md / .zip glissé ici), puis valider l'aperçu (son texte, ses fichiers, ce qui mérite l'attention).
import { markdown } from './markdown.js';
import { ago } from './branches.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const size = (b) => (b < 1024 ? `${b} o` : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} Ko` : `${(b / 1048576).toFixed(1).replace('.', ',')} Mo`);
const MAX_FILE = 8 * 1024 * 1024;
const PLUGIN = 'workspace-skills';

// Un fichier glissé, en base64 (par morceaux : un gros .zip ne fait pas déborder la pile).
async function base64Of(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// api : state(), installed(), preview(source), import(previewId, opts), cancel(previewId), remove(id), setMembers(id,
// on), setReview(id | null), view(id), refresh(id), pickFolder(title), close(), back (facultatif : revenir au panneau
// d'où l'on vient, avec son nom). opts : { view: 'import' pour ouvrir l'import d'emblée, forReview : l'import vient
// du Bureau de contrôle (« méthode de relecture par défaut » cochée d'avance), service : le nom du service de la
// relecture dans l'univers ({ name, of }) }.
export function createSkillsPanel(m, api, opts = {}) {
  const svc = opts.service || { name: 'Bureau de contrôle', of: 'du Bureau de contrôle' };
  const ui = { view: opts.view || 'list', state: null, installed: null, preview: null, skill: null, error: '', notice: '', busy: false, confirm: null, from: 'list' };

  const act = async (fn, notice = '') => {
    if (ui.busy) return;
    ui.busy = true; ui.error = ''; ui.notice = '';
    draw();
    // fn peut rendre son propre message (un texte) ; sinon, celui donné ici.
    try { const said = await fn(); ui.notice = typeof said === 'string' ? said : notice; } catch (e) { ui.error = e?.message || String(e); }
    ui.busy = false;
    draw();
  };
  const head = (title, back = null) => `<div class="prj-head">${back ? `<button type="button" class="icon-btn" data-act="${back}" aria-label="Retour" title="Retour">‹</button>` : ''}<h2 id="sk-title" tabindex="-1">${esc(title)}</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fermer">×</button></div>`;
  const messages = () => `<p class="prj-notice small" role="status" ${ui.notice ? '' : 'hidden'}>${esc(ui.notice)}</p><p class="error" role="alert" ${ui.error ? '' : 'hidden'}>${esc(ui.error)}</p>`;
  const warnings = (list) => (list?.length ? `<ul class="sk-warn">${list.map((w) => `<li>⚠ ${esc(w)}</li>`).join('')}</ul>` : '');

  function listView() {
    const st = ui.state;
    const rows = st?.list || [];
    return `${head('Skills du Bureau', api.back ? 'back-out' : null)}
      <p class="muted">Des skills Claude Code que tu importes ici, sans toucher à ta configuration ni à tes dépôts. <strong>Aux membres</strong> : ils les voient sous <code>${PLUGIN}:nom</code> et s’en servent quand leur description s’y prête (ceux déjà au travail les reçoivent à leur prochaine reprise). <strong>Méthode de relecture</strong> : l’inspecteur ${esc(svc.of)} la suit à la place de la sienne.</p>
      ${!st ? '<p class="muted small">Chargement…</p>' : rows.length ? `<ul class="prj-list sk-list">${rows.map((s) => {
        const isReview = st.review === s.id;
        return `<li><span class="prj-main"><strong>${esc(s.name)}</strong> <code>${PLUGIN}:${esc(s.id)}</code>${isReview ? ' <span class="sk-badge" title="L’inspecteur la suit par défaut">Méthode de relecture</span>' : ''}
          <span class="muted small prj-st">${esc(s.description || 'Sans description.')}</span>
          <span class="muted small prj-st">${esc(s.origin)} · ${plural(s.files, 'fichier', 'fichiers')} · importé ${esc(ago(s.updatedAt))}${s.warnings?.length ? ` · <span title="${esc(s.warnings.join('\n'))}">⚠ ${plural(s.warnings.length, 'point d’attention', 'points d’attention')}</span>` : ''}</span></span>
          <label class="check small"><input type="checkbox" data-members="${esc(s.id)}" ${s.members ? 'checked' : ''}> Aux membres</label>
          <button type="button" class="btn ghost small-btn" data-review="${esc(s.id)}" title="${isReview ? `Revenir à la méthode ${esc(svc.of)}` : 'L’inspecteur suivra ce skill par défaut'}">${isReview ? 'Méthode par défaut ✓' : 'Méthode de relecture'}</button>
          <button type="button" class="btn ghost small-btn" data-view="${esc(s.id)}">Voir</button>
          ${s.refreshable ? `<button type="button" class="btn ghost small-btn" data-refresh="${esc(s.id)}" title="Relire sa source et montrer l’aperçu de la nouvelle version">Réimporter</button>` : ''}
          <button type="button" class="btn ghost small-btn danger" data-remove="${esc(s.id)}">${ui.confirm === s.id ? 'Confirmer' : 'Retirer'}</button></li>`;
      }).join('')}</ul>` : '<p class="muted small">Aucun skill importé pour l’instant.</p>'}
      ${messages()}
      <div class="modal-actions"><button type="button" class="btn" data-act="close">Fermer</button><button type="button" class="btn primary" data-act="import">+ Importer un skill…</button></div>`;
  }

  function importView() {
    const found = ui.installed;
    return `${head('Importer un skill', 'back-list')}
      <section><h3>Déjà installés sur ce poste</h3>
        ${!found ? '<p class="muted small">Recherche…</p>' : found.length ? `<ul class="prj-list sk-list">${found.map((s, i) => `<li><span class="prj-main"><strong>${esc(s.name)}</strong>
          <span class="muted small prj-st">${esc(s.description || 'Sans description.')}</span><span class="muted small prj-st">${esc(s.origin)}</span></span>
          <button type="button" class="btn small-btn" data-installed="${i}">${s.imported ? 'Mettre à jour' : 'Importer'}</button></li>`).join('')}</ul>`
          : '<p class="muted small">Aucun : ni dans tes skills (~/.claude/skills), ni dans les dépôts branchés ici (.claude/skills).</p>'}
      </section>
      <section><h3>D’ailleurs</h3>
        <div class="sk-drop" tabindex="0" role="button" aria-label="Glisser un SKILL.md ou un .zip, ou cliquer pour choisir un fichier">
          <strong>Glisse ici un SKILL.md ou un .zip</strong><span class="muted small">(un skill exporté de claude.ai, partagé par un collègue…) ou clique pour choisir un fichier</span>
          <input type="file" accept=".md,.zip" hidden></div>
        <p><button type="button" class="btn" data-act="folder">Choisir le dossier d’un skill…</button> <span class="muted small">un dossier qui contient un SKILL.md</span></p>
      </section>
      ${messages()}
      <div class="modal-actions"><button type="button" class="btn" data-act="back-list">Retour</button></div>`;
  }

  function previewView() {
    const p = ui.preview;
    const members = ui.previewOpts.members, review = ui.previewOpts.review;
    return `${head(`Aperçu : ${p.name}`, 'cancel-preview')}
      <p><code>${PLUGIN}:${esc(p.id)}</code> · ${plural(p.files.length, 'fichier', 'fichiers')}${p.replaces ? ` · <strong>remplace la version importée ${esc(ago(p.replaces.importedAt))}</strong>` : ''}</p>
      <p>${p.description ? esc(p.description) : '<span class="muted">Sans description.</span>'}</p>
      ${warnings(p.warnings)}
      <details class="sk-files"><summary>Ses fichiers</summary><ul>${p.files.map((f) => `<li><code>${esc(f.rel)}</code> <span class="muted small">${esc(size(f.size))}</span></li>`).join('')}</ul></details>
      <div class="sk-body md">${markdown(p.body || '')}${p.truncated ? '<p class="muted small">… (la suite n’est pas montrée ici)</p>' : ''}</div>
      <label class="check"><input type="checkbox" name="members" ${members ? 'checked' : ''}> Aux membres : ils s’en servent d’eux-mêmes quand sa description s’y prête</label>
      <label class="check"><input type="checkbox" name="review" ${review ? 'checked' : ''}> Méthode de relecture par défaut ${esc(svc.of)}</label>
      <p class="muted small">Le skill est copié dans le Bureau : il ne changera plus si sa source change (« Réimporter » le met à jour). Ce qu’il voudrait autoriser d’office (allowed-tools) et ses hooks ne sont pas repris.</p>
      ${messages()}
      <div class="modal-actions"><button type="button" class="btn" data-act="cancel-preview">Annuler</button><button type="button" class="btn primary" data-act="do-import" ${ui.busy ? 'disabled' : ''}>${p.replaces ? 'Remplacer' : 'Importer'}</button></div>`;
  }

  function skillView() {
    const s = ui.skill;
    return `${head(s.name, 'back-list')}
      <p><code>${PLUGIN}:${esc(s.id)}</code> · ${esc(s.origin)} · importé ${esc(ago(s.updatedAt))}</p>
      ${warnings(s.warnings)}
      <details class="sk-files"><summary>${plural(s.files.length, 'fichier', 'fichiers')}</summary><ul>${s.files.map((f) => `<li><code>${esc(f.rel)}</code> <span class="muted small">${esc(size(f.size))}</span></li>`).join('')}</ul></details>
      <div class="sk-body md">${markdown(s.text || '')}</div>
      <div class="modal-actions"><button type="button" class="btn" data-act="back-list">Retour</button></div>`;
  }

  const views = { list: listView, import: importView, preview: previewView, skill: skillView };

  function draw() {
    const keepScroll = m.querySelector('.modal-card')?.scrollTop || 0;
    m.innerHTML = `<div class="modal-card wide prj sk" role="dialog" aria-modal="true" aria-labelledby="sk-title" ${ui.busy ? 'aria-busy="true"' : ''}>${views[ui.view]()}</div>`;
    const card = m.querySelector('.modal-card');
    if (ui.view === 'list') card.scrollTop = keepScroll;
    wire(card);
  }

  async function openPreview(source) {
    const p = await api.preview(source);
    ui.preview = p;
    ui.previewOpts = { members: p.replaces ? p.replaces.members : !opts.forReview, review: p.review || !!opts.forReview };
    ui.from = ui.view;
    ui.view = 'preview';
  }
  const loadState = () => api.state().then((st) => { ui.state = st; }).catch((e) => { ui.error = e?.message || String(e); });
  const goImport = () => {
    ui.view = 'import'; ui.error = ''; ui.notice = ''; ui.installed = null;
    draw();
    api.installed().then((l) => { ui.installed = l; }).catch((e) => { ui.installed = []; ui.error = e?.message || String(e); }).finally(() => { if (ui.view === 'import') draw(); });
  };

  function wire(card) {
    card.querySelectorAll('[data-act=close]').forEach((b) => b.addEventListener('click', () => {
      if (ui.preview) api.cancel(ui.preview.previewId).catch(() => {});
      api.close();
    }));
    card.querySelector('[data-act=back-out]')?.addEventListener('click', () => api.back());
    card.querySelectorAll('[data-act=back-list]').forEach((b) => b.addEventListener('click', () => { ui.view = 'list'; ui.error = ''; draw(); }));
    card.querySelectorAll('[data-act=import]').forEach((b) => b.addEventListener('click', goImport));
    card.querySelectorAll('[data-act=cancel-preview]').forEach((b) => b.addEventListener('click', () => {
      api.cancel(ui.preview.previewId).catch(() => {});
      ui.preview = null; ui.error = '';
      if (ui.from === 'import') goImport(); else { ui.view = 'list'; draw(); }
    }));
    card.querySelector('[data-act=do-import]')?.addEventListener('click', () => act(async () => {
      const o = { members: card.querySelector('input[name=members]').checked, review: card.querySelector('input[name=review]').checked };
      ui.state = await api.import(ui.preview.previewId, o);
      const name = ui.preview.name;
      ui.preview = null;
      ui.view = 'list';
      return `${name} est importé${o.members ? ' : les membres l’ont à leur prochaine session' : ''}${o.review ? `${o.members ? ',' : ' :'} l’inspecteur le suivra` : ''}.`;
    }));
    // Les cases de l'aperçu sont gardées si l'aperçu se redessine (une erreur…).
    card.querySelectorAll('input[name=members], input[name=review]').forEach((x) => x.addEventListener('change', () => { ui.previewOpts[x.name] = x.checked; }));

    // La liste : aux membres, méthode par défaut, voir, réimporter, retirer.
    card.querySelectorAll('[data-members]').forEach((x) => x.addEventListener('change', () => act(async () => { ui.state = await api.setMembers(x.dataset.members, x.checked); },
      x.checked ? 'Donné aux membres : ils l’ont à leur prochaine session.' : 'Retiré aux membres (ceux déjà au travail le gardent jusqu’à leur prochaine reprise).')));
    card.querySelectorAll('[data-review]').forEach((b) => b.addEventListener('click', () => {
      const on = ui.state?.review !== b.dataset.review;
      act(async () => { ui.state = await api.setReview(on ? b.dataset.review : null); }, on ? 'L’inspecteur suivra ce skill par défaut.' : `L’inspecteur reprend la méthode ${svc.of}.`);
    }));
    card.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => act(async () => { ui.skill = await api.view(b.dataset.view); ui.view = 'skill'; })));
    card.querySelectorAll('[data-refresh]').forEach((b) => b.addEventListener('click', () => act(() => { ui.from = 'list'; return openPreview({ refresh: b.dataset.refresh }); })));
    card.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => {
      if (ui.confirm !== b.dataset.remove) { ui.confirm = b.dataset.remove; draw(); return; }
      ui.confirm = null;
      act(async () => { ui.state = await api.remove(b.dataset.remove); }, 'Skill retiré du Bureau.');
    }));

    // L'import : un skill installé, un dossier, un fichier glissé ou choisi.
    card.querySelectorAll('[data-installed]').forEach((b) => b.addEventListener('click', () => act(() => openPreview({ kind: 'installe', path: ui.installed[Number(b.dataset.installed)].path }))));
    card.querySelector('[data-act=folder]')?.addEventListener('click', () => act(async () => {
      const dir = await api.pickFolder('Choisir le dossier d’un skill (il contient un SKILL.md)');
      if (dir) await openPreview({ kind: 'dossier', path: dir });
    }));
    const drop = card.querySelector('.sk-drop');
    if (drop) {
      const input = drop.querySelector('input[type=file]');
      const take = (file) => act(async () => {
        if (!file) return;
        if (!/\.(md|zip)$/i.test(file.name)) throw new Error('Glisse un SKILL.md ou un .zip.');
        if (file.size > MAX_FILE) throw new Error('Ce fichier est trop lourd pour un skill (plus de 8 Mo).');
        await openPreview({ kind: 'fichier', name: file.name, data: await base64Of(file) });
      });
      drop.addEventListener('click', () => input.click());
      drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
      input.addEventListener('change', () => take(input.files[0]));
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); take(e.dataTransfer.files[0]); });
    }
  }

  draw();
  if (ui.view === 'import') goImport();
  loadState().finally(() => { if (ui.view === 'list') draw(); });
  setTimeout(() => m.querySelector('#sk-title')?.focus(), 30);
  return { reload: () => loadState().then(() => { if (ui.view === 'list' && !ui.busy) draw(); }) };
}
