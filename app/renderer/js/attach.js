// Pièces jointes d'un message à un membre : fichiers choisis avec le trombone, glissés-déposés, ou collés (Ctrl+V
// d'une capture d'écran). Lues au moment de l'envoi ; les images sont en plus réduites (2000 px au plus) pour
// être montrées à Claude dans le message. Les limites sont revérifiées par le cœur.
const MAX_FILES = 10;
const MAX_FILE = 15 * 1024 * 1024;
const MAX_TOTAL = 40 * 1024 * 1024;
const INLINE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const INLINE_SIDE = 2000;
const INLINE_BYTES = Math.floor(3.5 * 1024 * 1024);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const sizeLabel = (n) => (n < 1024 ? `${n} o` : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} Ko` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`);
export const filesLabel = (n) => (n > 1 ? `${n} pièces jointes` : '1 pièce jointe');
export const CLIP = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.4 11.1l-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8"/></svg>';
export const ATTACH_HINT = 'Joindre des fichiers ou des images (tu peux aussi les glisser ici, ou coller une capture avec Ctrl+V)';

// Un fichier lâché à côté d'une zone de dépôt ne doit pas remplacer l'application dans la fenêtre.
let guarded = false;
function guardWindow() {
  if (guarded) return;
  guarded = true;
  for (const t of ['dragover', 'drop']) window.addEventListener(t, (e) => { if (hasFiles(e)) e.preventDefault(); });
}
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(',') + 1));
    r.onerror = () => reject(new Error(`« ${file.name} » n’a pas pu être lu (un dossier ne peut pas être joint).`));
    r.readAsDataURL(file);
  });
}

const blobOf = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

// Version de l'image montrée à Claude : l'originale si elle est déjà petite, sinon réduite (PNG, ou JPEG si trop lourde).
// null si le navigateur ne sait pas la décoder (SVG, HEIC…) : le fichier reste lisible par son chemin.
async function inlineImage(file, data) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { return null; }
  const { width, height } = bmp;
  const scale = Math.min(1, INLINE_SIDE / Math.max(width, height));
  if (scale === 1 && INLINE_TYPES.has(file.type) && file.size <= INLINE_BYTES) { bmp.close?.(); return { data }; }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  let blob = file.type === 'image/jpeg' ? null : await blobOf(canvas, 'image/png');
  if (!blob || blob.size > INLINE_BYTES) {
    // JPEG : pas de transparence, on pose l'image sur du blanc.
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    blob = await blobOf(canvas, 'image/jpeg', 0.85);
  }
  if (!blob || blob.size > INLINE_BYTES) return null;
  return { data: await readBase64(new File([blob], file.name)) };
}

// Une capture collée s'appelle « image.png » : on lui donne un nom daté, plus parlant pour le membre.
function pastedName(f) {
  if (f.name && f.name !== 'image.png') return f;
  const d = new Date();
  const p2 = (x) => String(x).padStart(2, '0');
  const ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
  return new File([f], `capture-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.${ext}`, { type: f.type });
}

// Élément branché → liste de pièces jointes qui le reçoit (la dernière qui l'a monté).
const owner = new WeakMap();
function bind(el, target, wire) {
  if (!owner.has(el)) wire(el);
  owner.set(el, target);
}
function wireDrop(el) {
  el.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; el.classList.add('att-over'); });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('att-over'); });
  el.addEventListener('drop', (e) => {
    el.classList.remove('att-over');
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    owner.get(el).add(e.dataTransfer.files);
  });
}
function wirePaste(el) {
  el.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (!files.length) return;
    // Une capture collée devient une pièce jointe ; un texte collé reste du texte.
    if (!e.clipboardData.getData('text/plain')) e.preventDefault();
    owner.get(el).add(files.map(pastedName));
  });
}

// onError : message à afficher (fichier trop gros, trop de fichiers…) ; onChange : la liste a changé.
export function createAttachments({ onError, onChange } = {}) {
  guardWindow();
  let items = [];
  let seq = 0;
  let list = null;
  let picker = null;
  const total = () => items.reduce((s, it) => s + it.file.size, 0);

  function changed() {
    render();
    onChange?.(items.length);
  }

  function add(fileList) {
    const problems = [];
    for (const f of [...(fileList || [])]) {
      if (items.length >= MAX_FILES) { problems.push(`${MAX_FILES} pièces jointes au plus par message.`); break; }
      if (f.size > MAX_FILE) { problems.push(`« ${f.name} » est trop gros (${sizeLabel(f.size)}) : ${sizeLabel(MAX_FILE)} au plus par fichier.`); continue; }
      if (total() + f.size > MAX_TOTAL) { problems.push(`Pièces jointes trop lourdes : ${sizeLabel(MAX_TOTAL)} au plus par message.`); break; }
      const image = /^image\//.test(f.type);
      items.push({ id: ++seq, file: f, image, url: image ? URL.createObjectURL(f) : null });
    }
    if (problems.length) onError?.(problems.join(' '));
    changed();
  }

  function remove(id) {
    const it = items.find((x) => x.id === id);
    if (it?.url) URL.revokeObjectURL(it.url);
    items = items.filter((x) => x !== it);
    changed();
  }

  function clear() {
    items.forEach((it) => it.url && URL.revokeObjectURL(it.url));
    items = [];
    changed();
  }

  function render() {
    if (!list?.isConnected) return;
    list.hidden = !items.length;
    list.innerHTML = items.map((it) => `<li class="att" title="${esc(it.file.name)} · ${sizeLabel(it.file.size)}">
      ${it.url ? `<img src="${it.url}" alt="">` : `<span class="att-ico" aria-hidden="true">${CLIP}</span>`}
      <span class="att-name">${esc(it.file.name)}</span><span class="att-size">${sizeLabel(it.file.size)}</span>
      <button type="button" class="att-x" data-att="${it.id}" aria-label="Retirer ${esc(it.file.name)}">×</button></li>`).join('');
    list.querySelectorAll('[data-att]').forEach((b) => b.addEventListener('click', () => remove(+b.dataset.att)));
  }

  function pick() {
    if (!picker) {
      picker = document.createElement('input');
      picker.type = 'file';
      picker.multiple = true;
      picker.hidden = true;
      picker.addEventListener('change', () => { add(picker.files); picker.value = ''; });
      document.body.appendChild(picker);
    }
    picker.click();
  }

  // À rappeler après chaque redessin : list (ul des pièces jointes), button (trombone), drop (zones de dépôt),
  // paste (champs où coller une capture). Un élément qui survit au redessin n'est branché qu'une fois.
  function mount({ list: ul, button, drop = [], paste = [] }) {
    list = ul || null;
    render();
    const self = { add, pick };
    if (button) bind(button, self, (el) => el.addEventListener('click', () => owner.get(el).pick()));
    for (const el of [].concat(drop).filter(Boolean)) bind(el, self, wireDrop);
    for (const el of [].concat(paste).filter(Boolean)) bind(el, self, wirePaste);
  }

  // Envoi : take() retire les pièces jointes de la liste (un second envoi ne les renverra pas), collect() les lit
  // pour le cœur ([{ name, type, data, inline }], en base64), puis done() si l'envoi a réussi, sinon restore().
  function take() { const out = items; items = []; changed(); return out; }
  function collect(taken) {
    return Promise.all(taken.map(async (it) => {
      const data = await readBase64(it.file);
      const inline = it.image ? await inlineImage(it.file, data).catch(() => null) : null;
      return { name: it.file.name, type: it.file.type || '', data, inline };
    }));
  }
  function done(taken) { taken.forEach((it) => it.url && URL.revokeObjectURL(it.url)); }
  function restore(taken) { items = [...taken, ...items].slice(0, MAX_FILES); changed(); }

  return { add, remove, clear, mount, take, collect, done, restore, pick, count: () => items.length };
}

// Envoie un message avec ses pièces jointes : send(files) est appelé avec leur contenu. S'il renvoie false ou
// lève une erreur (ou si un fichier ne se lit pas), les pièces jointes reviennent dans la liste et l'erreur suit.
export async function sendWith(att, send) {
  const taken = att.take();
  try {
    const files = await att.collect(taken);
    const res = await send(files);
    if (res === false) att.restore(taken); else att.done(taken);
    return res;
  } catch (e) {
    att.restore(taken);
    throw e;
  }
}
