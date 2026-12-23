// Chaque univers (un dossier dans univers/) remplit le contrat de sa fiche : autant de places que le cœur en autorise,
// des emplacements qui ne se chevauchent pas, les mots du lieu et les tenues.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MAX_TASKS, DESKS_PER_TASK, LEAD_SLOT, WORLDS } from '../../../core/office.js';
import { ACTIF, CACHES, pickUnivers, surfaces } from './choix.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dirs = fs.readdirSync(here, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const HEX = /^#[0-9a-f]{6}$/i;
const text = (v) => typeof v === 'string' && v.trim().length > 0;
const num = (v) => typeof v === 'number' && Number.isFinite(v);

test('l’univers de la surface existe et n’est pas caché', () => {
  assert.ok(dirs.includes(ACTIF), `univers de la surface introuvable : ${ACTIF} (trouvés : ${dirs.join(', ')})`);
  assert.ok(!CACHES.includes(ACTIF));
});

test('univers ouvert : l’adresse, puis le passage pris, puis celui de la surface', () => {
  const known = ['megapole', 'quai-zero'];
  assert.equal(pickUnivers({}, known), ACTIF);
  assert.equal(pickUnivers({ asked: 'quai-zero' }, known), 'quai-zero', 'l’adresse peut ouvrir un univers caché (mode navigateur)');
  assert.equal(pickUnivers({ passage: 'quai-zero' }, known), 'quai-zero');
  assert.equal(pickUnivers({ asked: 'megapole', passage: 'quai-zero' }, known), 'megapole', 'l’adresse l’emporte');
  assert.equal(pickUnivers({ passage: 'megapole' }, ['megapole', 'quai-zero', 'autre']), ACTIF, 'un passage ne mène qu’à un univers caché');
  // Un identifiant inconnu (univers retiré, adresse mal tapée) ne casse rien.
  assert.equal(pickUnivers({ asked: 'open-space' }, known), ACTIF);
  assert.equal(pickUnivers({ passage: 'atlantide' }, known), ACTIF);
  assert.equal(pickUnivers({}, ['quai-zero', 'autre']), 'autre', 'sans l’univers de la surface : le premier qui n’est pas caché');
});

test('univers de la surface choisi par le chef : après l’adresse et le passage, avant celui par défaut', () => {
  const known = ['megapole', 'quai-zero', 'alizes'];
  assert.deepEqual(surfaces(known), ['megapole', 'alizes']);
  assert.equal(pickUnivers({ chosen: 'alizes' }, known), 'alizes');
  assert.equal(pickUnivers({ chosen: 'alizes', passage: 'quai-zero' }, known), 'quai-zero', 'descendu au Quai 0, on y reste');
  assert.equal(pickUnivers({ chosen: 'alizes', asked: 'megapole' }, known), 'megapole', 'l’adresse l’emporte');
  assert.equal(pickUnivers({ chosen: 'quai-zero' }, known), ACTIF, 'un univers caché ne se choisit pas comme surface');
  assert.equal(pickUnivers({ chosen: 'atlantide' }, known), ACTIF, 'un choix d’une ancienne version est ignoré');
  assert.ok(dirs.filter((d) => !CACHES.includes(d)).length >= 2, 'au moins deux univers de la surface au choix');
});

test('univers cachés : ils existent et montrent un autre monde que la surface', async () => {
  for (const id of CACHES) {
    assert.ok(dirs.includes(id), `univers caché introuvable : ${id}`);
    const { default: f } = await import(pathToFileURL(path.join(here, id, 'fiche.js')).href);
    assert.notEqual(f.monde || 'surface', 'surface', `${id} montre un autre monde que la surface`);
  }
});

test('chaque dossier d’univers est enregistré dans univers/index.js', () => {
  const index = fs.readFileSync(path.join(here, 'index.js'), 'utf8');
  for (const dir of dirs) assert.ok(index.includes(`'./${dir}/index.js'`), `${dir} n’est pas importé dans index.js`);
});

for (const dir of dirs) {
  test(`univers ${dir} : fiche complète et cohérente avec le cœur`, async () => {
    const { default: f } = await import(pathToFileURL(path.join(here, dir, 'fiche.js')).href);
    assert.equal(f.id, dir, 'id = nom du dossier');
    assert.ok(text(f.name));
    if (f.monde !== undefined) assert.ok(WORLDS.includes(f.monde), `monde ${f.monde} inconnu du cœur`);

    // Les mots du lieu, utilisés tels quels dans des phrases de l'interface.
    assert.ok(text(f.words?.brand));
    for (const k of ['of', 'in']) assert.ok(text(f.words?.place?.[k]), `words.place.${k}`);
    for (const k of ['a', 'the', 'each']) assert.ok(text(f.words?.zone?.[k]), `words.zone.${k}`);
    // Les noms des services et de leurs habitants (facultatifs : le Quai 0 reprend ceux de Mégapole) : complets s'ils y
    // sont, et tous les trois (le support, la relecture, les archives).
    if (f.words.services) {
      for (const key of ['commissariat', 'controle', 'bibliotheque']) {
        const s = f.words.services[key];
        for (const k of ['name', 'the', 'of', 'hint']) assert.ok(text(s?.[k]), `words.services.${key}.${k}`);
      }
      assert.ok(text(f.words.services.bibliotheque.wall), 'words.services.bibliotheque.wall : où sont les livraisons');
      for (const role of ['accueil', 'chefInspecteur', 'archiviste', 'lecteur']) {
        for (const k of ['name', 'hint']) assert.ok(text(f.words.npcs?.[role]?.[k]), `words.npcs.${role}.${k}`);
      }
    }

    assert.ok(f.frame.length >= 3 && f.frame.every((p) => p.length === 3 && p.every(num)), 'frame');

    // Autant de places que le cœur : MAX_TASKS emplacements (au moins), DESKS_PER_TASK postes par emplacement.
    assert.ok(f.cells.length >= MAX_TASKS, `${f.cells.length} emplacements pour ${MAX_TASKS} tâches`);
    assert.equal(f.slots.length, DESKS_PER_TASK);
    // Le bureau du référent suit les postes des membres (desks[slots.length], construit par buildZone).
    assert.equal(LEAD_SLOT, f.slots.length);
    assert.ok(f.slots.every((s) => num(s.x) && num(s.z) && num(s.rot)), 'slots { x, z, rot }');
    // Chaque emplacement est un lieu différent (places), qui a aussi ses DESKS_PER_TASK postes.
    assert.equal(f.places?.length, f.cells.length, 'un lieu par emplacement');
    for (const p of f.places) {
      assert.ok(text(p.id) && text(p.name), 'lieu { id, name }');
      assert.equal(p.slots.length, DESKS_PER_TASK, `postes du lieu ${p.id}`);
      assert.ok(p.slots.every((s) => num(s.x) && num(s.z) && num(s.rot)), `postes du lieu ${p.id} : { x, z, rot }`);
    }

    // Aucun emplacement ne chevauche son voisin.
    const { w, d } = f.zoneSize;
    assert.ok(num(w) && num(d) && w > 0 && d > 0, 'zoneSize');
    f.cells.forEach(([ax, az], i) => f.cells.slice(i + 1).forEach(([bx, bz]) => {
      assert.ok(Math.abs(ax - bx) >= w || Math.abs(az - bz) >= d, `emplacements [${ax}, ${az}] et [${bx}, ${bz}] superposés`);
    }));

    // Tenues : la couleur du haut sert aussi d'avatar dans l'interface.
    assert.ok(f.looks.length > 0);
    for (const look of [...f.looks, f.bossLook]) {
      for (const k of ['shirt', 'pants', 'hair', 'skin']) assert.match(look[k] || '', HEX, `tenue : ${k}`);
      assert.ok(['short', 'long', 'bun'].includes(look.hairStyle), `coiffure ${look.hairStyle}`);
    }
    // La tenue du référent, par lieu (ou default) : chaque lieu nommé existe, et ses accessoires sont connus (people.js).
    const placeIds = new Set(f.places.map((p) => p.id));
    assert.ok(f.leads && Object.keys(f.leads).length, 'leads : la tenue du référent');
    assert.ok(f.places.every((p) => f.leads[p.id] || f.leads.default), 'chaque lieu habille son référent');
    for (const [id, o] of Object.entries(f.leads)) {
      assert.ok(id === 'default' || placeIds.has(id), `leads.${id} : lieu inconnu`);
      for (const k of ['shirt', 'pants']) assert.match(o[k] || '', HEX, `leads.${id} : ${k}`);
      for (const k of ['hatColor', 'hatBand', 'apron', 'vest', 'coat', 'tie', 'bowtie', 'propColor']) if (o[k] !== undefined) assert.match(o[k], HEX, `leads.${id} : ${k}`);
      if (o.hat) assert.ok(['toque', 'kepi', 'casque', 'casquette', 'micro'].includes(o.hat), `leads.${id} : chapeau ${o.hat}`);
      if (o.prop) assert.ok(['louche', 'planchette', 'palette', 'cle', 'torchon', 'feutre'].includes(o.prop), `leads.${id} : objet ${o.prop}`);
    }
  });
}
