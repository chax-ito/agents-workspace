// Les textures de Mégapole, dessinées en code (même rendu à chaque lancement) : façades des immeubles et devantures
// (de jour et leurs fenêtres allumées, sans silhouettes derrière les vitres), enseignes en néon, affiches, murs
// d'affichage sauvage, tags, rideaux de fer, menus, publicités animées, hologramme. Aucune couleur
// d'état (bleu, or, vermillon, vert) dans le décor.
import * as THREE from 'three';
import { canvasTexture, rng } from '../../kit.js';

export const VIOLET = '#8B5CF6', ROSE = '#F9A8D4', MAGENTA = '#E879F9', LILAC = '#C4B5FD', WHITE = '#F4F0FF', PEACH = '#FFD9C2';
const MONO = 'Consolas, "Cascadia Mono", "Courier New", monospace';
const SANS = '"Segoe UI", system-ui, sans-serif';

// Matériau lumineux (enseignes, écrans) : non éclairé, sans brouillard, transparent.
export const glow = (tex, opacity = 1) => new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, toneMapped: false, depthWrite: false, fog: false });

// ---------- Enseignes ----------
// Texte lumineux sur fond transparent ; vertical : une lettre sous l'autre (enseignes en drapeau).
export function neonTex(text, color, { w = 512, h = 128, font = MONO, vertical = false, weight = 'bold' } = {}) {
  return canvasTexture(w, h, (ctx) => {
    ctx.clearRect(0, 0, w, h);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lines = vertical ? [...text] : [text];
    const size = vertical ? Math.min(w * 0.72, (h * 0.9) / lines.length) : Math.min(h * 0.62, (w * 1.6) / Math.max(4, text.length));
    ctx.font = `${weight} ${Math.round(size)}px ${font}`;
    const step = vertical ? (h * 0.92) / lines.length : 0;
    const y0 = vertical ? h * 0.04 + step / 2 : h / 2;
    for (const [pass, blur, fill, alpha] of [[0, 22, color, 1], [1, 6, color, 1], [2, 0, '#FFFFFF', 0.55]]) {
      ctx.shadowColor = color; ctx.shadowBlur = blur; ctx.fillStyle = fill; ctx.globalAlpha = alpha;
      lines.forEach((ch, i) => ctx.fillText(ch, w / 2, y0 + i * step));
      if (pass === 2) ctx.globalAlpha = 1;
    }
    ctx.shadowBlur = 0;
  });
}

// ---------- Façades ----------
// Six types d'immeubles, des matériaux vrais (verre, béton, brique, carrelage). Chacun est un motif de 12 m × 12 m
// (4 étages de 3 m ; l'étage du bas est couvert par une devanture) en deux textures : day (mur, fenêtres, cadres)
// et night (seulement les fenêtres allumées, pour l'émission de nuit).
export const FACADES = ['bureaux', 'logements', 'brique', 'bandeaux', 'hotel', 'mixte'];
const facadeCache = new Map();
export function facadeTex(type) {
  if (facadeCache.has(type)) return facadeCache.get(type);
  const S = 512, M = S / 12, r = rng(100 + FACADES.indexOf(type));
  // Ce qui s'allume la nuit : { x, y, w, h, c (couleur), kind : 'home' (rideaux), 'office' (bureaux), 'strip' }.
  const lit = [];
  // Hauteur en pixels (haut du canevas = haut du motif) de la cote m (mètres) au-dessus du plancher de l'étage f.
  const Y = (f, m) => S - (f * 3 + m) * M;
  const warm = () => (r() < 0.66 ? '#FFD9A8' : r() < 0.6 ? '#FFEBD2' : '#F2D3E1');
  const day = canvasTexture(S, S, (ctx) => {
    const rect = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
    const noise = (n, a = 0.06) => { for (let i = 0; i < n; i++) rect(r() * S, r() * S, 2 + r() * 6, 2 + r() * 6, r() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a * 0.6})`); };
    // Une fenêtre : cadre, vitre, reflet du ciel, parfois un voilage ; on retient sa lumière de nuit.
    const win = (x, y, w, h, { frame = '#2E2C30', glass = '#1D2027', p = 0.42, color = warm, mull = true, kind = 'home' } = {}) => {
      rect(x - 2, y - 2, w + 4, h + 4, frame);
      rect(x, y, w, h, glass);
      const g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, 'rgba(255,255,255,.12)'); g.addColorStop(0.6, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
      const veil = r() < 0.3;
      if (veil) rect(x, y, w * (0.3 + r() * 0.3), h, 'rgba(205, 196, 182, .26)');
      if (mull) rect(x + w / 2 - 1, y, 2, h, frame);
      if (r() < p) lit.push({ x, y, w, h, c: color(), kind, mull, veil });
    };
    if (type === 'bureaux') {
      // Mur-rideau : allège opaque, vitrage du sol au plafond, meneaux tous les 1,5 m. Un étage s'allume en entier.
      rect(0, 0, S, S, '#2A303B');
      for (let f = 0; f < 4; f++) {
        rect(0, Y(f, 0.9), S, 0.9 * M, '#1D2129');
        const mode = r();
        for (let b = 0; b < 8; b++) {
          const x = b * 1.5 * M + 2, y = Y(f, 2.95), w = 1.5 * M - 4, h = 2.05 * M;
          const g = ctx.createLinearGradient(0, y, 0, y + h);
          g.addColorStop(0, '#5A667C'); g.addColorStop(1, '#2A3242');
          ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
          if (r() < 0.25) rect(x, y, w, h, 'rgba(10, 12, 18, .25)');
          if (mode < 0.32 ? r() < 0.9 : mode < 0.62 && r() < 0.4) lit.push({ x, y, w, h, c: r() < 0.8 ? '#E2E7F0' : '#F2E8D8', kind: 'office' });
        }
        for (let b = 0; b <= 8; b++) rect(b * 1.5 * M - 1.5, Y(f, 3), 3, 3 * M, '#11141A');
        rect(0, Y(f, 0.9) - 1.5, S, 3, '#11141A');
        rect(0, Y(f, 3) - 1, S, 2, '#11141A');
      }
    } else if (type === 'logements') {
      // Béton clair ; par logement, une porte-fenêtre (le balcon est en 3D devant) et une petite fenêtre.
      rect(0, 0, S, S, '#78726A');
      noise(1400);
      for (let f = 0; f < 4; f++) {
        for (let u = 0; u < 4; u++) {
          const x0 = u * 3 * M;
          win(x0 + 0.45 * M, Y(f, 2.5), 1.7 * M, 2.15 * M, { frame: '#3A3836', p: 0.46 });
          win(x0 + 2.35 * M, Y(f, 2.3), 0.45 * M, 0.9 * M, { frame: '#3A3836', p: 0.25, mull: false });
        }
        rect(0, Y(f, 0) - 2, S, 3, 'rgba(0,0,0,.18)');
      }
    } else if (type === 'brique') {
      // Brique sombre, fenêtres à guillotine hautes aux cadres blancs, linteaux et appuis de pierre.
      rect(0, 0, S, S, '#5A3A31');
      for (let i = 0; i < 2600; i++) rect(Math.floor(r() * 24) * 0.5 * M, Math.floor(r() * 48) * 0.25 * M, 0.5 * M, 0.25 * M, r() < 0.5 ? 'rgba(0,0,0,.07)' : 'rgba(255,220,200,.04)');
      ctx.fillStyle = 'rgba(28, 16, 13, .55)';
      for (let i = 0; i < 48; i++) {
        const y = i * 0.25 * M;
        ctx.fillRect(0, y, S, 1);
        for (let x = (i % 2) * 0.25 * M; x < S; x += 0.5 * M) ctx.fillRect(x, y, 1, 0.25 * M);
      }
      for (let f = 0; f < 4; f++) {
        for (let b = 0; b < 6; b++) {
          const x = b * 2 * M + 0.5 * M, w = M;
          rect(x - 0.12 * M, Y(f, 2.84), w + 0.24 * M, 0.22 * M, '#8C8279');
          rect(x - 0.08 * M, Y(f, 0.84), w + 0.16 * M, 0.12 * M, '#8C8279');
          win(x, Y(f, 2.62), w, 1.8 * M, { frame: '#C8BFB2', glass: '#1B1D23', p: 0.4 });
          rect(x, Y(f, 1.72) - 1, w, 2, '#C8BFB2');
        }
      }
    } else if (type === 'bandeaux') {
      // Bandeaux de béton et fenêtres en longueur, montants tous les 1,2 m ; la nuit, des néons de bureau par bouts.
      rect(0, 0, S, S, '#85827C');
      noise(1000, 0.05);
      for (let f = 0; f < 4; f++) {
        const y = Y(f, 2.6), h = 1.6 * M;
        const g = ctx.createLinearGradient(0, y, 0, y + h);
        g.addColorStop(0, '#465064'); g.addColorStop(1, '#20252D');
        ctx.fillStyle = g; ctx.fillRect(0, y, S, h);
        rect(0, y - 3, S, 3, '#5E5B56');
        rect(0, y + h, S, 4, '#6C6964');
        for (let s = 0; s < 10; s++) rect(s * 1.2 * M - 1, y, 2, h, '#1A1D22');
        const start = Math.floor(r() * 10), n = Math.floor(r() * 7);
        for (let k = 0; k < n; k++) { const s = (start + k) % 10; lit.push({ x: s * 1.2 * M + 1, y, w: 1.2 * M - 2, h, c: '#E8ECF2', kind: 'strip' }); }
      }
    } else if (type === 'hotel') {
      // Carrelage clair, petites fenêtres régulières (une chambre par fenêtre), grille de climatisation dessous.
      rect(0, 0, S, S, '#A29C93');
      ctx.fillStyle = 'rgba(0,0,0,.07)';
      for (let x = 0; x < S; x += 0.3 * M) ctx.fillRect(x, 0, 1, S);
      for (let y = 0; y < S; y += 0.3 * M) ctx.fillRect(0, y, S, 1);
      for (let f = 0; f < 4; f++) {
        for (let b = 0; b < 8; b++) {
          const x = b * 1.5 * M + 0.35 * M;
          win(x, Y(f, 2.35), 0.8 * M, 1.35 * M, { frame: '#4A4743', glass: '#20232A', p: 0.55, mull: false, color: () => (r() < 0.78 ? '#FFDDB2' : '#F5C9DA') });
          rect(x + 0.1 * M, Y(f, 0.8), 0.6 * M, 0.28 * M, '#8E8880');
        }
      }
    } else {
      // Immeuble ancien : enduit taché, fenêtres de toutes tailles, volets roulants à moitié baissés, climatiseurs
      // sous les fenêtres, deux descentes d'eau.
      rect(0, 0, S, S, '#5E5961');
      for (let i = 0; i < 60; i++) rect(r() * S, r() * S, 4 + r() * 30, 20 + r() * 90, 'rgba(20, 16, 24, .12)');
      noise(900);
      const cols = [[0.4, 1.4], [2.4, 1.0], [4.3, 1.8], [6.9, 1.2], [9.0, 1.0], [10.6, 0.9]];
      for (let f = 0; f < 4; f++) {
        for (const [mx, mw] of cols) {
          const x = (mx + (r() - 0.5) * 0.3) * M, w = mw * M, h = (1.2 + r() * 0.4) * M, y = Y(f, 1.0) - h;
          const shutter = r() < 0.22;
          win(x, y, w, h, { frame: '#3A363C', glass: '#1C1E24', p: shutter ? 0 : 0.5, mull: mw > 1.2 });
          if (shutter) { rect(x, y, w, h * 0.62, '#77737A'); for (let s = 0; s < h * 0.62; s += 4) rect(x, y + s, w, 1, 'rgba(0,0,0,.25)'); }
          if (r() < 0.32) {
            rect(x + w * 0.1, y + h + 7, 0.72 * M, 0.46 * M, '#A8A49E');
            ctx.strokeStyle = '#6E6A66'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(x + w * 0.1 + 0.5 * M, y + h + 7 + 0.23 * M, 0.15 * M, 0, Math.PI * 2); ctx.stroke();
          }
        }
      }
      for (const px of [3.9, 9.85]) { rect(px * M, 0, 4, S, '#46424A'); for (let y = 0; y < S; y += 1.5 * M) rect(px * M - 2, y, 8, 3, '#3A363E'); }
    }
    // Coulures de pluie.
    for (let i = 0; i < 36; i++) rect(r() * S, r() * S * 0.6, 2, 30 + r() * 110, 'rgba(10, 8, 20, .14)');
  }, { repeat: [1, 1] });
  const night = canvasTexture(S, S, (ctx) => {
    ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, S, S);
    const q = rng(300 + FACADES.indexOf(type));
    for (const { x, y, w, h, c, kind, mull, veil } of lit) {
      ctx.fillStyle = c; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(0, 0, 0, .5)';
      if (kind === 'office') {
        // Cloisons et écrans en bas, parfois un poste éteint.
        ctx.fillRect(x, y + h * 0.74, w, h * 0.26);
        if (q() < 0.3) ctx.fillRect(x + w * 0.2, y + h * 0.5, w * 0.25, h * 0.24);
      } else if (kind === 'strip') {
        if (q() < 0.4) ctx.fillRect(x + w * 0.35, y + h * 0.3, w * 0.18, h * 0.7);
      } else {
        // Ce qu'on devine d'un logement (jamais de silhouettes) : la lumière d'une lampe qui baisse vers les bords,
        // des stores à demi fermés, des rideaux tirés, la lueur froide d'un écran, une étagère en bas.
        const k = q();
        const lampAt = (cx, cy, rad, dark) => {
          const g = ctx.createRadialGradient(cx, cy, rad * 0.15, cx, cy, rad);
          g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${dark})`);
          ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
        };
        if (k < 0.22) { const open = q() * 0.5; for (let s = h * open; s < h; s += 5) ctx.fillRect(x, y + s, w, 2.5); }
        else if (k < 0.42) { ctx.fillRect(x, y, w * 0.3, h); ctx.fillRect(x + w * 0.7, y, w * 0.3, h); lampAt(x + w / 2, y + h * 0.3, Math.max(w, h) * 0.7, 0.45); }
        else if (k < 0.52) { ctx.fillStyle = 'rgba(70, 50, 150, .5)'; ctx.fillRect(x, y, w, h); lampAt(x + w * (0.3 + q() * 0.4), y + h * 0.6, Math.max(w, h) * 0.8, 0.6); }
        else if (k < 0.8) lampAt(x + w * (0.2 + q() * 0.6), y + h * 0.25, Math.max(w, h) * 0.9, 0.55);
        else { const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.45)'); ctx.fillStyle = g; ctx.fillRect(x, y, w, h); }
        ctx.fillStyle = 'rgba(0, 0, 0, .5)';
        if (q() < 0.35) ctx.fillRect(x + w * (0.05 + q() * 0.3), y + h * 0.84, w * (0.3 + q() * 0.4), h * 0.16);
        if (veil) { ctx.fillStyle = 'rgba(0, 0, 0, .25)'; ctx.fillRect(x, y, w * 0.45, h); }
        if (mull) { ctx.fillStyle = 'rgba(0, 0, 0, .7)'; ctx.fillRect(x + w / 2 - 1, y, 2, h); }
      }
    }
  }, { repeat: [1, 1] });
  const t = { day, night };
  facadeCache.set(type, t);
  return t;
}

// ---------- Devantures ----------
// Le rez-de-chaussée des immeubles : huit commerces dans un atlas (4 × 2 cases ; une case = une devanture de 3 m de
// haut, étirée sur la largeur de l'immeuble), enseigne en bandeau et vitrine. day, et night : la vitrine et
// l'enseigne allumées (le commerce fermé, rideau baissé, reste sombre).
export const SHOPS = [
  { name: 'RAMEN', band: '#2A1B22', ink: ROSE, inside: '#FFCF9E', kind: 'resto' },
  { name: 'LAVERIE', band: '#1E2130', ink: WHITE, inside: '#E8EEF6', kind: 'laverie' },
  { name: 'KONBINI', band: '#EDEAF3', ink: '#3B1F6E', inside: '#F4F2FA', kind: 'magasin' },
  { name: 'PRESSE', band: '#2A2733', ink: PEACH, inside: '#FFE2C2', kind: 'magasin' },
  { name: 'COIFFEUR', band: '#E3DDEF', ink: '#3B1F6E', inside: '#F2EEF8', kind: 'salon' },
  { name: 'IZAKAYA', band: '#1A1416', ink: PEACH, inside: '#FFC88F', kind: 'resto' },
  { name: 'OPTIQUE', band: '#1C2030', ink: LILAC, inside: '#E4E6F4', kind: 'magasin' },
  { name: 'BIJOUX', band: '#24222A', ink: '#8C8696', inside: null, kind: 'ferme' },
];
let shopCache = null;
export function shopfrontTex() {
  if (shopCache) return shopCache;
  const C = 256;
  const cell = (ctx, i, night) => {
    const s = SHOPS[i], ox = (i % 4) * C, oy = Math.floor(i / 4) * C;
    const rect = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(ox + x * C, oy + y * C, w * C, h * C); };
    const band = 0.24, g0 = 0.3, g1 = 0.93;
    if (!night) {
      rect(0, 0, 1, 1, '#2E2C33');
      rect(0, 0, 1, band, s.band);
      rect(0, band, 1, 0.03, '#141218');
      // La vitrine : vitre sombre, ce qu'on devine dedans, reflet ; la porte vitrée à droite.
      rect(0.05, g0, 0.9, g1 - g0, '#1A1C22');
      ctx.fillStyle = 'rgba(255,255,255,.07)';
      for (let k = 0; k < 3; k++) ctx.fillRect(ox + 0.07 * C, oy + (g0 + 0.15 + k * 0.17) * C, 0.58 * C, 2);
      const g = ctx.createLinearGradient(ox, oy + g0 * C, ox + C, oy + g1 * C);
      g.addColorStop(0, 'rgba(255,255,255,.10)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,.05)');
      ctx.fillStyle = g; ctx.fillRect(ox + 0.05 * C, oy + g0 * C, 0.9 * C, (g1 - g0) * C);
      rect(0.68, g0, 0.015, g1 - g0, '#3A3840');
      rect(0.84, g0, 0.015, g1 - g0, '#3A3840');
      rect(0.05, g1, 0.9, 1 - g1, '#25232A');
      if (s.kind === 'ferme') {
        rect(0.05, g0, 0.9, g1 - g0, '#5C5962');
        for (let y = g0; y < g1; y += 0.025) rect(0.05, y, 0.9, 0.006, 'rgba(0,0,0,.28)');
      }
      if (s.kind === 'resto') for (let k = 0; k < 5; k++) rect(0.08 + k * 0.12, g0, 0.11, 0.12, s.ink === ROSE ? '#5A2A44' : '#5A3A2A');
    } else {
      rect(0, 0, 1, 1, '#000000');
      if (s.kind !== 'ferme') {
        // Dedans, allumé : la lumière des plafonniers tombe et s'assombrit vers le sol ; rayonnages, comptoir,
        // suspensions ou machines en contre-jour (personne derrière la vitre).
        const n = parseInt(s.inside.slice(1), 16), [cr, cg, cb] = [n >> 16, (n >> 8) & 255, n & 255];
        const g = ctx.createLinearGradient(0, oy + g0 * C, 0, oy + g1 * C);
        g.addColorStop(0, `rgba(${cr},${cg},${cb},.95)`); g.addColorStop(0.55, `rgba(${cr},${cg},${cb},.62)`); g.addColorStop(1, `rgba(${cr * 0.5 | 0},${cg * 0.5 | 0},${cb * 0.5 | 0},.5)`);
        ctx.fillStyle = g; ctx.fillRect(ox + 0.05 * C, oy + g0 * C, 0.9 * C, (g1 - g0) * C);
        for (let k = 0; k < 3; k++) rect(0.12 + k * 0.27, g0 + 0.02, 0.14, 0.02, '#FFFFFF');
        ctx.fillStyle = 'rgba(0,0,0,.5)';
        if (s.kind === 'laverie') for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.arc(ox + (0.14 + k * 0.15) * C, oy + 0.72 * C, 0.05 * C, 0, Math.PI * 2); ctx.fill(); }
        else if (s.kind === 'resto') {
          // Le comptoir et ses tabourets, des bouteilles sur l'étagère, les suspensions, le rideau noren en haut.
          ctx.fillRect(ox + 0.05 * C, oy + 0.74 * C, 0.62 * C, 0.05 * C);
          for (const cx of [0.14, 0.3, 0.46, 0.6]) ctx.fillRect(ox + cx * C, oy + 0.79 * C, 0.015 * C, 0.14 * C);
          for (let k = 0; k < 9; k++) ctx.fillRect(ox + (0.1 + k * 0.06) * C, oy + 0.5 * C, 0.025 * C, 0.07 * C);
          ctx.fillRect(ox + 0.08 * C, oy + 0.57 * C, 0.56 * C, 0.012 * C);
          for (const cx of [0.2, 0.42, 0.62]) { rect(cx, g0 + 0.12, 0.004, 0.08, 'rgba(0,0,0,.5)'); rect(cx - 0.03, g0 + 0.2, 0.06, 0.025, '#FFFFFF'); }
          rect(0.05, g0, 0.9, 0.12, 'rgba(0,0,0,.55)');
        } else if (s.kind === 'salon') {
          // Les miroirs au mur et leurs fauteuils vides, de dos.
          for (const cx of [0.1, 0.32, 0.54]) {
            rect(cx, g0 + 0.08, 0.13, 0.2, 'rgba(255,255,255,.35)');
            ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(ox + (cx + 0.025) * C, oy + 0.66 * C, 0.08 * C, 0.06 * C); ctx.fillRect(ox + (cx + 0.01) * C, oy + 0.72 * C, 0.11 * C, 0.04 * C);
            ctx.fillRect(ox + (cx + 0.06) * C, oy + 0.76 * C, 0.012 * C, 0.14 * C);
          }
        } else for (let k = 0; k < 3; k++) { ctx.fillRect(ox + 0.07 * C, oy + (g0 + 0.15 + k * 0.17) * C, 0.58 * C, 0.025 * C); ctx.fillRect(ox + (0.1 + k * 0.2) * C, oy + (g0 + 0.18) * C, 0.012 * C, 0.48 * C); }
        rect(0.68, g0, 0.015, g1 - g0, 'rgba(0,0,0,.8)');
        rect(0.84, g0, 0.015, g1 - g0, 'rgba(0,0,0,.8)');
        // Une enseigne claire s'allume en entier ; une sombre, seulement ses lettres.
        if (['#EDEAF3', '#E3DDEF'].includes(s.band)) rect(0, 0, 1, band, s.band);
      }
    }
    // Le nom du commerce.
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.round(C * 0.13)}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = s.ink;
    if (night) { ctx.shadowColor = s.ink; ctx.shadowBlur = s.kind === 'ferme' ? 0 : 12; ctx.globalAlpha = s.kind === 'ferme' ? 0.15 : 1; }
    ctx.fillText(s.name, ox + C / 2, oy + band * C / 2 + 1);
    ctx.restore();
  };
  const day = canvasTexture(4 * C, 2 * C, (ctx) => SHOPS.forEach((_, i) => cell(ctx, i, false)));
  const night = canvasTexture(4 * C, 2 * C, (ctx) => SHOPS.forEach((_, i) => cell(ctx, i, true)));
  shopCache = { day, night };
  return shopCache;
}
// La case d'un commerce dans l'atlas : [u0, u1, v0, v1].
export function shopUV(i) {
  const u0 = (i % 4) / 4, v1 = 1 - Math.floor(i / 4) / 2;
  return [u0 + 0.002, u0 + 0.248, v1 - 0.498, v1 - 0.002];
}

// ---------- Affiches, tags, rideaux de fer ----------
const POSTERS = [
  ['CHAT PERDU', 'récompense'], ['KARAOKÉ', 'tous les jeudis'], ['CHAMBRE', 'à louer'], ['COURS DE CODE', 'débutants'],
  ['CONCERT', 'synthé-punk'], ['RÉPARATION', 'implants & puces'], ['SOLDES', '-70 %'], ['LIVRAISON', 'par drone'],
];
export function posterTex(i) {
  const [title, sub] = POSTERS[i % POSTERS.length];
  const bgs = ['#E9E4F5', '#3B1F6E', '#F9D5E8', '#1F1B2E', '#D8CCF0', '#5B2A55', '#F4F0FF', '#2A2340'];
  const bg = bgs[i % bgs.length], dark = ['#E9E4F5', '#F9D5E8', '#D8CCF0', '#F4F0FF'].includes(bg);
  return canvasTexture(128, 176, (ctx, w, h) => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    const r = rng(500 + i);
    ctx.fillStyle = dark ? '#3B1F6E' : ROSE;
    if (i % 3 === 0) { ctx.beginPath(); ctx.arc(w / 2, 70, 34, 0, Math.PI * 2); ctx.fill(); } else if (i % 3 === 1) { for (let k = 0; k < 5; k++) ctx.fillRect(14, 30 + k * 16, 30 + r() * 70, 9); } else { ctx.beginPath(); ctx.moveTo(w / 2, 26); ctx.lineTo(w - 20, 110); ctx.lineTo(20, 110); ctx.closePath(); ctx.fill(); }
    ctx.fillStyle = dark ? '#1F1B2E' : WHITE;
    ctx.textAlign = 'center';
    ctx.font = `bold ${title.length > 9 ? 15 : 19}px ${SANS}`; ctx.fillText(title, w / 2, 136);
    ctx.font = `12px ${SANS}`; ctx.fillText(sub, w / 2, 154);
    // Bandelettes à numéros détachables pour certaines.
    if (i % 2 === 0) { ctx.fillStyle = dark ? '#8F86C9' : '#8F86C9'; for (let k = 0; k < 7; k++) ctx.fillRect(6 + k * 17, h - 10, 12, 10); }
    ctx.fillStyle = 'rgba(0,0,0,.08)'; ctx.fillRect(0, 0, w, 4);
  });
}
export function graffitiTex(seed) {
  return canvasTexture(256, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const r = rng(700 + seed);
    const cols = [ROSE, VIOLET, WHITE, MAGENTA, LILAC];
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let s = 0; s < 3; s++) {
      ctx.strokeStyle = cols[Math.floor(r() * cols.length)]; ctx.lineWidth = 7 + r() * 9;
      ctx.beginPath();
      let x = 20 + r() * 40, y = 40 + r() * 50;
      ctx.moveTo(x, y);
      for (let k = 0; k < 7; k++) { x += 18 + r() * 22; y = 25 + r() * 80; ctx.quadraticCurveTo(x - 10, 20 + r() * 90, x, y); }
      ctx.stroke();
    }
    ctx.fillStyle = cols[Math.floor(r() * cols.length)];
    for (let k = 0; k < 14; k++) ctx.fillRect(r() * w, r() * h, 2, 2);
  });
}
// Rideau de fer : lames ondulées, un tag, « FERMÉ » à la bombe.
export function shutterTex(seed) {
  return canvasTexture(256, 160, (ctx, w, h) => {
    ctx.fillStyle = '#5A566A'; ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 6) { ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(0, y, w, 2); ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(0, y + 3, w, 1); }
    const r = rng(800 + seed);
    ctx.lineCap = 'round';
    for (let s = 0; s < 2; s++) {
      ctx.strokeStyle = [ROSE, VIOLET, WHITE][Math.floor(r() * 3)]; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(30 + r() * 60, 40 + r() * 40);
      for (let k = 0; k < 5; k++) ctx.lineTo(50 + r() * 160, 30 + r() * 70);
      ctx.stroke();
    }
    ctx.fillStyle = WHITE; ctx.globalAlpha = 0.85;
    ctx.font = `bold 30px ${SANS}`; ctx.textAlign = 'center';
    ctx.fillText('FERMÉ', w / 2, h - 30);
    ctx.globalAlpha = 1;
  }, { repeat: [1, 1] });
}

// ---------- La Bibliothèque ----------
// Ses rayonnages : des étagères sombres chargées de volumes (des cristaux de données à la tranche lumineuse), de
// hauteurs et de couleurs variées, quelques trous ; certains luisent plus fort que les autres. rows : les étagères ;
// repeat : la texture répétée le long d'un grand mur.
export function rayonsTex(seed = 1, { w = 256, h = 256, rows = 4, repeat = null } = {}) {
  return canvasTexture(w, h, (ctx) => {
    const r = rng(900 + seed), rh = h / rows;
    ctx.fillStyle = '#120F1C'; ctx.fillRect(0, 0, w, h);
    const cols = [VIOLET, LILAC, ROSE, MAGENTA, WHITE, '#6D5BAE', '#4C3E70'];
    for (let i = 0; i < rows; i++) {
      const base = (i + 1) * rh - 6;
      for (let x = 6; x < w - 8;) {
        const bw = 5 + Math.floor(r() * 9), bh = rh * (0.5 + r() * 0.38);
        if (r() < 0.07) { x += bw + 5; continue; }
        const lit = r() < 0.35;
        ctx.globalAlpha = lit ? 1 : 0.42;
        ctx.fillStyle = cols[Math.floor(r() * cols.length)];
        ctx.fillRect(x, base - bh, bw, bh);
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fillRect(x + bw - 1, base - bh, 1, bh);
        if (lit) { ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.fillRect(x + 1, base - bh + 3, Math.max(1, bw - 3), 2); }
        x += bw + 1;
      }
      ctx.fillStyle = '#2E2944'; ctx.fillRect(0, base, w, 6);
      ctx.fillStyle = 'rgba(196,181,253,.55)'; ctx.fillRect(0, base, w, 1);
    }
    ctx.fillStyle = '#2E2944'; ctx.fillRect(0, 0, 5, h); ctx.fillRect(w - 5, 0, 5, h);
  }, { repeat });
}

// ---------- Les lieux ----------
// Carrelage sombre du netcafé (une tuile = 2 m × 2 m).
export function tilesTex(hue = 250, light = 15) {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const r = rng(5 + hue), n = 4, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { ctx.fillStyle = `hsl(${hue}, 14%, ${light + r() * 4}%)`; ctx.fillRect(i * s, j * s, s, s); }
    ctx.fillStyle = 'rgba(80, 70, 110, .6)';
    for (let i = 0; i < n; i++) { ctx.fillRect(i * s, 0, 2, h); ctx.fillRect(0, i * s, w, 2); }
  });
}
// Béton de l'atelier : taches d'huile, bandes de sécurité violettes et blanches le long des murs.
export function concreteTex() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const r = rng(31);
    ctx.fillStyle = '#4A4756'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 3000; i++) { ctx.fillStyle = r() < 0.5 ? 'rgba(0,0,0,.1)' : 'rgba(255,255,255,.05)'; ctx.fillRect(r() * w, r() * h, 2, 2); }
    for (let i = 0; i < 6; i++) { ctx.fillStyle = 'rgba(10, 8, 18, .25)'; ctx.beginPath(); ctx.ellipse(r() * w, r() * h, 10 + r() * 24, 6 + r() * 14, r() * 3, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, w - 2, h - 2);
  });
}
// Panneau à outils : trous réguliers et silhouettes d'outils (clés, tournevis, marteau).
export function pegboardTex() {
  return canvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#5B5170'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#3B3448';
    for (let x = 6; x < w; x += 12) for (let y = 6; y < h; y += 12) ctx.fillRect(x, y, 3, 3);
    ctx.fillStyle = '#C9C4D8';
    const r = rng(41);
    for (let i = 0; i < 9; i++) {
      const x = 14 + i * 27, y = 18 + r() * 20, k = i % 3;
      if (k === 0) { ctx.fillRect(x, y, 6, 70); ctx.beginPath(); ctx.arc(x + 3, y, 9, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#5B5170'; ctx.fillRect(x, y - 9, 6, 8); ctx.fillStyle = '#C9C4D8'; }
      else if (k === 1) { ctx.fillStyle = ROSE; ctx.fillRect(x - 3, y, 12, 30); ctx.fillStyle = '#C9C4D8'; ctx.fillRect(x + 1, y + 30, 4, 44); }
      else { ctx.fillRect(x + 1, y + 10, 5, 64); ctx.fillRect(x - 8, y, 24, 12); }
    }
  });
}
// Carreaux blancs de la cuisine.
export function kitchenTex() {
  return canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#D9D4E4'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#B8B2C8';
    for (let i = 0; i <= 8; i++) { ctx.fillRect(i * 16, 0, 1, h); ctx.fillRect(0, i * 16, w, 1); }
  });
}
// Le menu du bar à nouilles, lumineux.
export function menuTex() {
  return canvasTexture(384, 192, (ctx, w, h) => {
    ctx.fillStyle = '#16121F'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = ROSE; ctx.lineWidth = 3; ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.font = `bold 22px ${MONO}`; ctx.fillStyle = ROSE; ctx.textAlign = 'center';
    ctx.fillText('— MENU —', w / 2, 34);
    ctx.font = `18px ${MONO}`; ctx.textAlign = 'left';
    [['Bouillon du jour', '6 cr'], ['Nouilles néon', '9 cr'], ['Raviolis vapeur', '5 cr'], ['Thé au jasmin', '2 cr'], ['Formule nuit blanche', '14 cr']].forEach(([a, b], i) => {
      ctx.fillStyle = WHITE; ctx.fillText(a, 24, 66 + i * 24);
      ctx.fillStyle = LILAC; ctx.textAlign = 'right'; ctx.fillText(b, w - 24, 66 + i * 24); ctx.textAlign = 'left';
    });
  });
}
// Mur d'affichage sauvage (4 m × 2 m) : des couches d'affiches collées les unes sur les autres, déchirées, délavées,
// du ruban adhésif, des tags par-dessus. Fond transparent : posé sur un mur.
const wallCache = new Map();
export function posterWallTex(seed = 1) {
  if (wallCache.has(seed)) return wallCache.get(seed);
  const t = canvasTexture(512, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const r = rng(900 + seed);
    const titles = ['RÉPARATION', 'CONCERT', 'CHAMBRE', 'KARAOKÉ', 'IMPLANTS', 'SOLDES', 'LIVRAISON', 'NUIT', 'CODE', 'DISPARU'];
    const bgs = ['#E9E4F5', '#3B1F6E', '#F9D5E8', '#1F1B2E', '#D8CCF0', '#5B2A55', '#BDB8C8', '#2A2340', '#C9C2D8'];
    // Le papier ancien, en lambeaux, sous les affiches récentes.
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = `rgba(${200 + r() * 40 | 0}, ${190 + r() * 40 | 0}, ${200 + r() * 40 | 0}, ${0.25 + r() * 0.3})`;
      ctx.beginPath();
      const x = r() * w, y = 20 + r() * (h - 40);
      ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) ctx.lineTo(x + (r() - 0.3) * 90, y + (r() - 0.5) * 70);
      ctx.fill();
    }
    for (let i = 0; i < 16; i++) {
      const pw = 60 + r() * 50, ph = pw * (1.25 + r() * 0.3), x = r() * (w - pw * 0.6) - pw * 0.2, y = 10 + r() * (h - ph * 0.7);
      const bg = bgs[Math.floor(r() * bgs.length)], dark = ['#3B1F6E', '#1F1B2E', '#5B2A55', '#2A2340'].includes(bg);
      ctx.save();
      ctx.translate(x + pw / 2, y + ph / 2); ctx.rotate((r() - 0.5) * 0.08);
      // Le bord bas déchiré en dents de scie, plus ou moins haut.
      const cut = ph * (0.55 + r() * 0.45);
      ctx.beginPath(); ctx.moveTo(-pw / 2, -ph / 2); ctx.lineTo(pw / 2, -ph / 2);
      for (let k = 0; k <= 8; k++) ctx.lineTo(pw / 2 - (k * pw) / 8, -ph / 2 + cut - r() * 18);
      ctx.closePath(); ctx.fillStyle = bg; ctx.fill(); ctx.clip();
      ctx.fillStyle = dark ? ROSE : '#3B1F6E';
      if (r() < 0.5) { ctx.beginPath(); ctx.arc(0, -ph * 0.12, pw * 0.28, 0, Math.PI * 2); ctx.fill(); } else for (let k = 0; k < 4; k++) ctx.fillRect(-pw * 0.4, -ph * 0.35 + k * 12, pw * (0.3 + r() * 0.5), 6);
      ctx.fillStyle = dark ? WHITE : '#1F1B2E'; ctx.textAlign = 'center';
      ctx.font = `bold ${Math.round(pw / 6.5)}px ${SANS}`; ctx.fillText(titles[Math.floor(r() * titles.length)], 0, ph * 0.22);
      ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
      ctx.restore();
      ctx.fillStyle = 'rgba(230, 226, 240, .6)';
      if (r() < 0.5) { ctx.fillRect(x + pw * 0.4, y - 4, 22, 9); }
    }
    // Les tags par-dessus, et la crasse qui monte du trottoir.
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let s = 0; s < 3; s++) {
      ctx.strokeStyle = [ROSE, MAGENTA, WHITE, '#15131B'][Math.floor(r() * 4)]; ctx.lineWidth = 4 + r() * 6;
      ctx.beginPath();
      let x = r() * w * 0.7, y = 60 + r() * 120;
      ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += 14 + r() * 26; ctx.quadraticCurveTo(x - 8, 40 + r() * 170, x, 50 + r() * 150); }
      ctx.stroke();
    }
    const g = ctx.createLinearGradient(0, h * 0.6, 0, h);
    g.addColorStop(0, 'rgba(20,16,26,0)'); g.addColorStop(1, 'rgba(20,16,26,.55)');
    ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  });
  wallCache.set(seed, t);
  return t;
}

// L'hologramme publicitaire au-dessus des toits (dessiné en blanc, teinté et animé par effets.js) : une canette
// stylisée et son nom, en lignes lumineuses.
export function holoTex() {
  // Des traits épais et des aplats : de loin, en vue d'ensemble, l'image ne fait que quelques pixels.
  return canvasTexture(256, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const can = () => {
      ctx.beginPath(); ctx.moveTo(cx - 64, 66); ctx.lineTo(cx - 74, 110); ctx.lineTo(cx - 74, 330); ctx.lineTo(cx - 64, 372);
      ctx.ellipse(cx, 372, 64, 17, 0, Math.PI, 0, true); ctx.lineTo(cx + 74, 330); ctx.lineTo(cx + 74, 110); ctx.lineTo(cx + 64, 66);
      ctx.ellipse(cx, 66, 64, 17, 0, 0, Math.PI, true); ctx.closePath();
    };
    ctx.fillStyle = 'rgba(255,255,255,.28)'; can(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(cx - 74, 150, 148, 130);
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 10; ctx.shadowColor = '#FFFFFF'; ctx.shadowBlur = 16;
    can(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(cx, 66, 64, 17, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.font = `bold 40px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.save(); ctx.translate(cx, 215); ctx.rotate(-Math.PI / 2); ctx.fillStyle = '#000000'; ctx.fillText('SYNTHÉ', 0, 0); ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#FFFFFF'; ctx.shadowBlur = 12;
    ctx.font = `bold 52px ${MONO}`; ctx.fillText('COLA', cx, 432);
    ctx.font = `bold 22px ${MONO}`; ctx.fillText('0 % SUCRE', cx, 478);
  });
}
// Distributeur : canettes alignées derrière la vitre éclairée.
export function vendingTex(color) {
  return canvasTexture(128, 256, (ctx, w, h) => {
    ctx.fillStyle = '#0E0C1A'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = color; ctx.lineWidth = 4; ctx.shadowColor = color; ctx.shadowBlur = 10;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.shadowBlur = 0;
    const items = [LILAC, ROSE, WHITE, '#8F86C9', MAGENTA];
    for (let row = 0; row < 6; row++) for (let col = 0; col < 3; col++) { ctx.fillStyle = items[(row * 3 + col) % items.length]; ctx.fillRect(18 + col * 32, 20 + row * 34, 20, 24); }
  });
}

// ---------- Publicités animées ----------
// Le grand écran de la tour : trois réclames fictives qui se succèdent (cola de synthèse, téléphonie lunaire,
// nouilles), redessinées quelques fois par seconde.
export function billboard() {
  const t0 = canvasTexture(384, 216, () => {});
  const ads = [
    (ctx, w, h, k) => {
      const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#3B1F6E'); g.addColorStop(1, '#C0267A');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 18; i++) { ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.arc((i * 47) % w, h - ((k * 60 + i * 37) % h), 3 + (i % 4), 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = WHITE; ctx.font = `bold 46px ${SANS}`; ctx.textAlign = 'center'; ctx.fillText('SYNTHÉ-COLA', w / 2, h / 2 + 4);
      ctx.font = `20px ${SANS}`; ctx.fillText('le goût du futur, sans sucre', w / 2, h / 2 + 40);
    },
    (ctx, w, h, k) => {
      ctx.fillStyle = '#0D0B1E'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#E9E4F5'; ctx.beginPath(); ctx.arc(w * 0.75, h * 0.42, 52, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0D0B1E'; ctx.beginPath(); ctx.arc(w * 0.75 + 22 * Math.sin(k), h * 0.42 - 8, 50, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = LILAC; ctx.font = `bold 42px ${SANS}`; ctx.textAlign = 'left'; ctx.fillText('ORBITEL', 24, h / 2);
      ctx.fillStyle = WHITE; ctx.font = `18px ${SANS}`; ctx.fillText('appelez la Lune au prix local', 24, h / 2 + 34);
    },
    (ctx, w, h, k) => {
      ctx.fillStyle = '#2A0E2E'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = ROSE; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(w / 2, h * 0.62, 60, 0, Math.PI); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(w / 2 - 70, h * 0.62); ctx.lineTo(w / 2 + 70, h * 0.62); ctx.stroke();
      for (let i = 0; i < 3; i++) { ctx.beginPath(); const x = w / 2 - 30 + i * 30; ctx.moveTo(x, h * 0.5); ctx.bezierCurveTo(x - 12, h * 0.4 - Math.sin(k * 2 + i) * 6, x + 12, h * 0.3, x, h * 0.2); ctx.stroke(); }
      ctx.fillStyle = WHITE; ctx.font = `bold 30px ${SANS}`; ctx.textAlign = 'center'; ctx.fillText('NÉO-RAMEN 24/24', w / 2, h - 18);
    },
  ];
  return {
    tex: t0.tex,
    paint(t) {
      const i = Math.floor(t / 7) % ads.length;
      t0.redraw((ctx, w, h) => {
        ads[i](ctx, w, h, t);
        ctx.fillStyle = 'rgba(0,0,0,.16)'; for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
      });
    },
  };
}

// Petit halo doux (vapeur, lueurs).
let dot = null;
export function dotTex() {
  if (dot) return dot;
  dot = canvasTexture(64, 64, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }).tex;
  return dot;
}

// ---------- Mégapole : le viaduc ----------
// Les arches du viaduc de briques, comme sous les voies de Yūrakuchō : un motif de 32 m × 6 m (32 px par mètre), huit
// arches de 4 m occupées (bars, échoppe d'izakaya, réparateur de vélos, laverie, rideaux de fer tagués, un passage
// noir). day : briques noircies par la suie, devantures sous les voies ; night : seulement ce qui s'allume.
let archCache = null;
export function archTex() {
  if (archCache) return archCache;
  const W = 1024, H = 192, PX = 32, r = rng(91);
  const kinds = ['bar', 'volet', 'velos', 'laverie', 'izakaya', 'volet', 'bar', 'noir'];
  const LIGHT = { bar: '#FFC9A8', izakaya: '#FFD9C2', velos: '#E3E8FF', laverie: '#EEE9FF' };
  const tags = kinds.map(() => [r(), r(), r()]);
  // Une ouverture d'arche : 2,9 m de large, naissance à 3 m, clé à 4,45 m.
  const opening = (ctx, i) => {
    const x0 = i * 128 + 17.5, w = 93, R = w / 2, top = H - 4.45 * PX;
    ctx.beginPath(); ctx.moveTo(x0, H); ctx.lineTo(x0, top + R); ctx.arc(x0 + R, top + R, R, Math.PI, 0); ctx.lineTo(x0 + w, H); ctx.closePath();
    return { x0, w, top, R };
  };
  const day = canvasTexture(W, H, (ctx) => {
    ctx.fillStyle = '#6A4740'; ctx.fillRect(0, 0, W, H);
    // Les briques : rangs de 7 cm, joints décalés, quelques briques plus sombres ; la suie en haut.
    for (let y = 0; y < H; y += 3) {
      ctx.fillStyle = 'rgba(30, 18, 16, .35)'; ctx.fillRect(0, y, W, 1);
      for (let x = (y / 3) % 2 ? 0 : 4; x < W; x += 8) { ctx.fillRect(x, y, 1, 3); if (r() < 0.08) { ctx.fillStyle = r() < 0.5 ? 'rgba(20,10,10,.25)' : 'rgba(160,110,90,.18)'; ctx.fillRect(x + 1, y + 1, 7, 2); ctx.fillStyle = 'rgba(30, 18, 16, .35)'; } }
    }
    const soot = ctx.createLinearGradient(0, 0, 0, H * 0.45);
    soot.addColorStop(0, 'rgba(18, 14, 18, .75)'); soot.addColorStop(1, 'rgba(18, 14, 18, 0)');
    ctx.fillStyle = soot; ctx.fillRect(0, 0, W, H * 0.45);
    // Le bandeau de pierre sous le tablier, les coulures, les pilastres entre les arches.
    ctx.fillStyle = '#4E4A50'; ctx.fillRect(0, 0, W, 9);
    for (let i = 0; i < 40; i++) { ctx.fillStyle = 'rgba(15, 12, 18, .3)'; ctx.fillRect(r() * W, 9, 2 + r() * 3, 10 + r() * 50); }
    for (let i = 0; i < 8; i++) { ctx.fillStyle = 'rgba(40, 26, 24, .45)'; ctx.fillRect(i * 128 - 6, 9, 12, H); }
    kinds.forEach((k, i) => {
      const { x0, w, top, R } = opening(ctx, i);
      if (k === 'volet') {
        ctx.fillStyle = '#5C5A64'; ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,.28)'; for (let y = top; y < H; y += 4) ctx.fillRect(x0, y, w, 1.5);
        const [a, b, c] = tags[i];
        ctx.lineWidth = 5; ctx.strokeStyle = a < 0.5 ? MAGENTA : ROSE;
        ctx.beginPath(); ctx.moveTo(x0 + 10, H - 30 - b * 20); ctx.bezierCurveTo(x0 + 30, H - 70, x0 + 55, H - 10, x0 + 84, H - 40 - c * 20); ctx.stroke();
        ctx.lineWidth = 3; ctx.strokeStyle = WHITE; ctx.beginPath(); ctx.moveTo(x0 + 18, H - 18); ctx.lineTo(x0 + 40, H - 50); ctx.lineTo(x0 + 62, H - 20); ctx.stroke();
      } else if (k === 'noir') {
        ctx.fillStyle = '#121016'; ctx.fill();
      } else {
        const g = ctx.createLinearGradient(0, top, 0, H);
        g.addColorStop(0, '#2E2428'); g.addColorStop(1, '#16121A');
        ctx.fillStyle = g; ctx.fill();
        // Le noren (rideau court) ou l'enseigne au-dessus de l'entrée, le comptoir, la vitre.
        ctx.fillStyle = k === 'laverie' ? '#D9D6E2' : '#2A2140'; ctx.fillRect(x0, top + R - 4, w, 16);
        ctx.fillStyle = k === 'laverie' ? '#3B2F5A' : '#E9E4F5'; ctx.font = 'bold 11px monospace'; ctx.textAlign = 'center';
        ctx.fillText({ bar: 'BAR', izakaya: 'IZAKAYA', velos: 'VÉLOS', laverie: 'LAVERIE' }[k], x0 + w / 2, top + R + 8);
        ctx.fillStyle = 'rgba(200, 196, 220, .12)'; ctx.fillRect(x0 + 4, top + R + 14, w - 8, H - top - R - 30);
        ctx.fillStyle = '#3A3036'; ctx.fillRect(x0 + 4, H - 26, w - 8, 8);
        if (k === 'laverie') { ctx.fillStyle = '#C9C6D4'; for (let j = 0; j < 3; j++) { ctx.beginPath(); ctx.arc(x0 + 20 + j * 26, H - 42, 9, 0, Math.PI * 2); ctx.fill(); } }
        if (k === 'velos') { ctx.strokeStyle = '#8A8698'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x0 + 30, H - 18, 11, 0, Math.PI * 2); ctx.moveTo(x0 + 73, H - 18); ctx.arc(x0 + 62, H - 18, 11, 0, Math.PI * 2); ctx.stroke(); }
      }
      // L'arc de briques posées de chant autour de l'ouverture.
      ctx.strokeStyle = '#4A2E2A'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(x0 + R, top + R, R + 3, Math.PI, 0); ctx.stroke();
    });
  }, { repeat: [1, 1] });
  const night = canvasTexture(W, H, (ctx) => {
    ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, W, H);
    kinds.forEach((k, i) => {
      const c = LIGHT[k];
      if (!c) return;
      const { x0, w, top, R } = opening(ctx, i);
      const g = ctx.createLinearGradient(0, top, 0, H);
      g.addColorStop(0, c); g.addColorStop(0.55, '#8A5A70'); g.addColorStop(1, '#2A1622');
      ctx.fillStyle = g; ctx.fill();
      ctx.fillStyle = '#000000'; ctx.fillRect(x0, top + R - 4, w, 16); ctx.fillRect(x0 + 4, H - 26, w - 8, 8);
      if (k === 'bar' || k === 'izakaya') for (let j = 0; j < 4; j++) {
        ctx.fillStyle = j % 2 ? PEACH : ROSE; ctx.shadowColor = ROSE; ctx.shadowBlur = 8;
        ctx.beginPath(); ctx.arc(x0 + 14 + j * 21, top + R - 12, 5, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
      }
    });
  }, { repeat: [1, 1] });
  return (archCache = { day, night });
}
// Le hall de la gare « Carrefour », sous les voies, ouvert sur la place (5 m × 4,2 m) : une façade vitrée, le nom en
// bandeau, les tourniquets. day : vitres sombres qui reflètent le ciel ; night : le hall éclairé.
export function hallTex() {
  const W = 320, H = 268, band = 56;
  const draw = (night) => (ctx) => {
    const g = ctx.createLinearGradient(0, band, 0, H);
    if (night) { g.addColorStop(0, '#F3EEFF'); g.addColorStop(1, '#9A84D4'); } else { g.addColorStop(0, '#3E4252'); g.addColorStop(0.5, '#262A36'); g.addColorStop(1, '#1C1E28'); }
    ctx.fillStyle = g; ctx.fillRect(0, band, W, H - band);
    if (!night) { ctx.fillStyle = 'rgba(200, 205, 225, .16)'; ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(W * 0.4, band); ctx.lineTo(W * 0.55, band); ctx.lineTo(W * 0.15, H); ctx.fill(); }
    // Les tourniquets, les meneaux, l'écran des départs.
    ctx.fillStyle = night ? 'rgba(40, 28, 70, .75)' : '#121218';
    for (let x = 22; x < W - 10; x += 46) ctx.fillRect(x, H - 64, 12, 64);
    ctx.fillStyle = night ? 'rgba(40, 28, 70, .5)' : '#2E2C36';
    for (let x = 0; x <= W; x += 80) ctx.fillRect(x - 3, band, 6, H - band);
    ctx.fillStyle = night ? '#2A1E48' : '#18161E'; ctx.fillRect(W / 2 - 60, band + 26, 120, 36);
    ctx.fillStyle = night ? '#FFD9C2' : '#5A5468'; ctx.font = 'bold 13px monospace'; ctx.textAlign = 'center';
    ctx.fillText('L2  ⟶  23 h 41', W / 2, band + 49);
    // Le bandeau du nom.
    ctx.fillStyle = night ? '#000000' : '#2A2140'; ctx.fillRect(0, 0, W, band);
    ctx.fillStyle = night ? '#F4F0FF' : '#E9E4F5'; ctx.font = 'bold 30px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('GARE CARREFOUR', W / 2, 38);
  };
  return { day: canvasTexture(W, H, draw(false)), night: canvasTexture(W, H, draw(true)) };
}

// ---------- Mégapole : train, reflets ----------
// Flanc d'une voiture du train aérien (lumière seulement) : rangée de fenêtres éclairées (dossiers des sièges en
// bas, barre de maintien en haut), bandeau.
export function trainTex() {
  return canvasTexture(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, w, h);
    const r = rng(41);
    for (let i = 0; i < 9; i++) {
      const x = 8 + i * 27;
      ctx.fillStyle = r() < 0.8 ? '#E9E2FF' : '#F9C8E4';
      ctx.fillRect(x, 14, 20, 20);
      ctx.fillStyle = 'rgba(30, 24, 48, .7)'; ctx.fillRect(x, 28, 20, 6); ctx.fillRect(x, 17, 20, 1);
    }
    ctx.fillStyle = MAGENTA; ctx.fillRect(0, 42, w, 3);
    ctx.fillStyle = '#6A4AA0'; ctx.fillRect(0, 48, w, 2);
  }).tex;
}

// Panorama des reflets (équirectangulaire, flou ensuite par le moteur) : la nuit, l'horizon de néons et de fenêtres ;
// le jour, un ciel couvert. Donne aux surfaces lisses (flaques, chrome, cuir) quelque chose à refléter.
export function envTex(night) {
  const t = canvasTexture(512, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    if (night) { g.addColorStop(0, '#05040A'); g.addColorStop(0.4, '#140E24'); g.addColorStop(0.5, '#3A2452'); g.addColorStop(0.56, '#0E0B16'); g.addColorStop(1, '#06050A'); } else { g.addColorStop(0, '#8E93A6'); g.addColorStop(0.45, '#C2C2CE'); g.addColorStop(0.52, '#9A98A8'); g.addColorStop(1, '#3E3C4A'); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const r = rng(73);
    for (let x = 0; x < w;) {
      const bw = 10 + r() * 30, bh = 18 + r() * 60;
      ctx.fillStyle = night ? '#0C0A16' : '#7A7C8E';
      ctx.fillRect(x, h / 2 - bh, bw - 1, bh + 2);
      if (night) {
        for (let k = 0; k < bh / 4; k++) if (r() < 0.4) { ctx.fillStyle = r() < 0.6 ? 'rgba(255,224,200,.9)' : 'rgba(210,196,255,.9)'; ctx.fillRect(x + 2 + r() * (bw - 5), h / 2 - bh + r() * bh, 2, 2); }
        if (r() < 0.45) {
          const c = [ROSE, MAGENTA, VIOLET, LILAC, WHITE][Math.floor(r() * 5)];
          ctx.shadowColor = c; ctx.shadowBlur = 10; ctx.fillStyle = c;
          ctx.fillRect(x + 2, h / 2 - bh * (0.3 + r() * 0.6), Math.max(4, bw * 0.6), 4 + r() * 6);
          ctx.shadowBlur = 0;
        }
      }
      x += bw;
    }
  });
  t.tex.mapping = THREE.EquirectangularReflectionMapping;
  return t.tex;
}
