// Le mur à taguer de Mégapole (pauses.js : où il est), en 3D : une toile posée sur les briques, que le tagueur couvre
// peu à peu. Une pièce (graffs.js) se peint en trois passes de gauche à droite : le remplissage, le contour et le
// relief, les détails. La bombe balaie de haut en bas au bord de ce qui est peint ; un petit nuage de peinture sort
// de la buse. La dernière pièce finie reste sur le mur, même après un rechargement (stockage du navigateur) ; une
// pièce abandonnée en route (le tagueur est retourné travailler) reste inachevée jusqu'à la suivante, qui la recouvre.
import * as THREE from 'three';
import { canvasTexture } from '../../kit.js';
import { at } from './plan.js';
import { PIECE, FACE, wallPoint } from './pauses.js';
import { graff, DESIGNS, W, H } from './graffs.js';

// La durée de chaque passe (secondes) : le remplissage est le plus long.
const PASSES = [48, 34, 20];
export const PAINT_TIME = PASSES.reduce((a, b) => a + b, 0);
const KEY = 'bureau.megapole.graff';

const canvas = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
// Les colonnes et les lignes peintes d'une toile (pour que la bombe ne balaie que le dessin).
function bounds(c) {
  const d = c.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
    if (d[(y * W + x) * 4 + 3] < 40) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 > x0 ? { x0, x1, y0, y1 } : { x0: 0, x1: W, y0: 0, y1: H };
}

export function createWall(parent) {
  const tex = canvasTexture(W, H, (ctx) => ctx.clearRect(0, 0, W, H));
  // Une peinture un peu fluorescente : sous le pont, la nuit, elle se lit encore de loin.
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(PIECE.w, PIECE.h), new THREE.MeshStandardMaterial({
    map: tex.tex, emissive: '#FFFFFF', emissiveMap: tex.tex, emissiveIntensity: 0.3,
    transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2,
  }));
  const c = at('B', FACE + 0.012, PIECE.o);
  mesh.position.set(c.x, PIECE.y, c.z);
  // Tournée vers la rue du Métro (le long du boulevard, vers l'est) : son +x local va vers le nord, à droite vu de face.
  mesh.rotation.y = Math.atan2(c.ux, c.uz);
  mesh.receiveShadow = true;
  mesh.userData.noMerge = true;
  parent.add(mesh);

  // Le nuage de peinture à la buse.
  const mistTex = canvasTexture(64, 64, (ctx, w) => {
    const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.4, 'rgba(255,255,255,.4)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, w);
  }).tex;
  const mist = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, transparent: true, depthWrite: false, opacity: 0.55 }));
  mist.visible = false;
  mist.raycast = () => {};
  parent.add(mist);

  const ctx = tex.ctx;
  let job = null; // la pièce en cours : { stages, prev, box, cans, lastEdge, lastStage }
  const draw = (c) => { ctx.clearRect(0, 0, W, H); ctx.drawImage(c, 0, 0); tex.tex.needsUpdate = true; };
  // Une pièce entière (kind, seed) : chaque passe sur sa toile.
  const render = (kind, seed) => {
    const piece = graff(kind, seed);
    const stages = [1, 2, 3].map((s) => { const cv = canvas(); piece.draw(cv.getContext('2d'), s); return cv; });
    return { piece, stages };
  };

  // La dernière pièce finie.
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(KEY) || 'null');
    if (saved && Number.isInteger(saved.kind) && Number.isInteger(saved.seed)) draw(render(saved.kind, saved.seed).stages[2]);
  } catch { /* stockage indisponible ou illisible : le mur reste nu */ }

  // Ce qui est déjà sur le mur, recouvert par la nouvelle pièce.
  const snapshot = () => { const cv = canvas(); cv.getContext('2d').drawImage(tex.ctx.canvas, 0, 0); return cv; };

  return {
    // Une nouvelle pièce, au hasard (rand : nombres entre 0 et 1). Renvoie les couleurs de ses bombes.
    begin(rand = Math.random) {
      const kind = Math.floor(rand() * DESIGNS), seed = Math.floor(rand() * 1e6);
      const { piece, stages } = render(kind, seed);
      job = { kind, seed, stages, prev: snapshot(), box: bounds(stages[2]), cans: piece.cans, lastEdge: -1, lastStage: -1 };
      return { cans: piece.cans };
    },
    // Où en est la pièce, elapsed secondes après son début : le mur est repeint jusque-là ; renvoie le point du mur que
    // vise la bombe ([x, y, z]), la couleur de la bombe, le décalage o du point (pour que le tagueur suive), et done.
    paint(elapsed, t) {
      if (!job) return null;
      let stage = 0, e = elapsed;
      while (stage < PASSES.length - 1 && e >= PASSES[stage]) { e -= PASSES[stage]; stage++; }
      const k = Math.min(1, e / PASSES[stage]);
      const done = elapsed >= PAINT_TIME;
      const { x0, x1, y0, y1 } = job.box;
      const edge = x0 - 10 + (x1 - x0 + 20) * k;
      if (done) { draw(job.stages[2]); mist.visible = false; return { done: true, point: null, color: job.cans[2], o: PIECE.o }; }
      // Repeint seulement quand le bord a avancé : la passe en cours à gauche du bord (irrégulier, comme à la bombe),
      // par-dessus les passes finies et ce qu'il y avait avant.
      if (stage !== job.lastStage || Math.abs(edge - job.lastEdge) > 1.5) {
        job.lastStage = stage; job.lastEdge = edge;
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(job.prev, 0, 0);
        if (stage > 0) ctx.drawImage(job.stages[stage - 1], 0, 0);
        ctx.save();
        ctx.beginPath(); ctx.moveTo(0, 0);
        for (let y = 0; y <= H; y += 8) ctx.lineTo(Math.max(0, edge + Math.sin(y * 0.09 + stage * 2) * 6 + Math.sin(y * 0.31) * 3), y);
        ctx.lineTo(0, H); ctx.closePath(); ctx.clip();
        ctx.drawImage(job.stages[stage], 0, 0);
        ctx.restore();
        tex.tex.needsUpdate = true;
      }
      // La bombe balaie de haut en bas au bord, sur la hauteur du dessin.
      const v = (y0 + (y1 - y0) * (0.5 + 0.5 * Math.sin(t * 2.4))) / H, u = Math.min(1, Math.max(0, edge / W));
      const point = wallPoint(u, v, 0.02);
      const color = job.cans[stage];
      const m = wallPoint(u, v, 0.09);
      mist.position.set(m[0], m[1], m[2]);
      mist.scale.setScalar(0.16 + Math.abs(Math.sin(t * 17)) * 0.06);
      mist.material.color.set(color);
      mist.visible = true;
      return { done: false, point, color, o: PIECE.o - PIECE.w / 2 + u * PIECE.w };
    },
    // La pièce est finie : elle reste sur le mur, et le restera après un rechargement.
    finish() {
      if (!job) return;
      draw(job.stages[2]);
      try { globalThis.localStorage?.setItem(KEY, JSON.stringify({ kind: job.kind, seed: job.seed })); } catch { /* tant pis */ }
      job = null;
      mist.visible = false;
    },
    // Le tagueur s'en va avant la fin : la pièce reste inachevée.
    stop() { job = null; mist.visible = false; },
    // Pendant qu'il peint, sans peindre (il se déplace le long du mur) : pas de nuage.
    pause() { mist.visible = false; },
  };
}
