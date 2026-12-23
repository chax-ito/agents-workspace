// Les textures du Quai 0, dessinées en code (même rendu à chaque lancement) : le carrelage crème des murs, encrassé vers
// le bas ; le sol du quai et sa bande d'éveil ; le ballast de la voie ; les plaques émaillées au nom de la station ; le
// tableau des départs (qui n'annonce plus rien) ; le plan de la ligne dans ta cabine. Aucune couleur d'état (bleu, or,
// vermillon, vert) dans le décor.
import { canvasTexture, rng } from '../../kit.js';

export const RUBIS = '#FF3D7F', UV = '#9D7BFF', CREME = '#EDE6DA', TUBE = '#EEF0FF', ROSE_PALE = '#FFD1E0', SANG = '#B8164F';
const MONO = 'Consolas, "Cascadia Mono", "Courier New", monospace';
const SANS = '"Segoe UI", system-ui, sans-serif';

// Carreaux de métro biseautés (posés en quinconce), plus sales vers le bas, avec des coulures, des carreaux cassés et
// quelques tags. Un motif = 2 m × 1 m.
export function tileTex(seed = 1, { dirt = 1 } = {}) {
  return canvasTexture(512, 256, (ctx, w, h) => {
    const r = rng(90 + seed);
    ctx.fillStyle = '#7E786E'; ctx.fillRect(0, 0, w, h);
    const tw = 38, th = 19;
    for (let row = 0; row * th < h; row++) {
      const off = row % 2 ? tw / 2 : 0;
      for (let x = -tw; x < w + tw; x += tw) {
        const k = 0.9 + r() * 0.1, broken = r() < 0.012;
        const L = Math.round((broken ? 38 : 82) * k);
        ctx.fillStyle = `rgb(${L + 6}, ${L + 2}, ${L - 6})`;
        ctx.fillRect(x + off + 1, row * th + 1, tw - 2, th - 2);
        if (!broken) {
          // Le biseau : un reflet en haut, une ombre en bas.
          ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fillRect(x + off + 2, row * th + 2, tw - 4, 2);
          ctx.fillStyle = 'rgba(0,0,0,.14)'; ctx.fillRect(x + off + 2, row * th + th - 4, tw - 4, 2);
        }
      }
    }
    // La crasse monte du sol ; les coulures descendent des joints.
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, `rgba(40, 30, 40, ${0.08 * dirt})`); g.addColorStop(0.6, `rgba(40, 30, 40, ${0.2 * dirt})`); g.addColorStop(1, `rgba(25, 18, 25, ${0.55 * dirt})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 14 * dirt; i++) {
      const x = r() * w, len = 30 + r() * 160;
      const s = ctx.createLinearGradient(0, 0, 0, len);
      s.addColorStop(0, 'rgba(60, 45, 40, .35)'); s.addColorStop(1, 'rgba(60, 45, 40, 0)');
      ctx.fillStyle = s; ctx.fillRect(x, 0, 2 + r() * 4, len);
    }
  }, { repeat: [1, 1] });
}

// Le sol du quai : dalles de béton usées, taches, chewing-gums. Un motif = 2 m × 2 m.
export function platformTex() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const r = rng(21);
    ctx.fillStyle = '#4A4550'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { ctx.fillStyle = r() < 0.5 ? 'rgba(0,0,0,.12)' : 'rgba(255,255,255,.04)'; ctx.fillRect(r() * w, r() * h, 2, 2); }
    for (let i = 0; i < 5; i++) { ctx.fillStyle = 'rgba(12, 10, 16, .28)'; ctx.beginPath(); ctx.ellipse(r() * w, r() * h, 8 + r() * 22, 5 + r() * 12, r() * 3, 0, Math.PI * 2); ctx.fill(); }
    for (let i = 0; i < 9; i++) { ctx.fillStyle = 'rgba(20, 18, 24, .5)'; ctx.beginPath(); ctx.arc(r() * w, r() * h, 1.5 + r() * 2, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 0, w, 2); ctx.fillRect(0, 0, 2, h); ctx.fillRect(0, h / 2, w, 1); ctx.fillRect(w / 2, 0, 1, h);
  }, { repeat: [1, 1] });
}

// La bande d'éveil au bord du quai : des plots en relief, crème, sur fond sombre.
export function edgeTex() {
  return canvasTexture(128, 32, (ctx, w, h) => {
    ctx.fillStyle = '#2A2630'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#CFC6B6';
    for (let x = 4; x < w; x += 10) for (let y = 4; y < h; y += 10) { ctx.beginPath(); ctx.arc(x + 2, y + 2, 2.6, 0, Math.PI * 2); ctx.fill(); }
  }, { repeat: [1, 1] });
}

// Le ballast de la voie : cailloux sombres, traverses à part (géométrie), papiers et canettes.
export function ballastTex() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const r = rng(37);
    ctx.fillStyle = '#1E1C22'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      const L = 22 + r() * 30;
      ctx.fillStyle = `rgb(${L}, ${L - 2}, ${L + 4})`;
      ctx.beginPath(); ctx.ellipse(r() * w, r() * h, 2 + r() * 3, 1.5 + r() * 2.5, r() * 3, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 6; i++) { ctx.fillStyle = ['#BDB4A6', '#6B5A6E', '#C9C4D6'][i % 3]; ctx.fillRect(r() * w, r() * h, 5 + r() * 8, 3 + r() * 4); }
  }, { repeat: [1, 1] });
}

// Plaque émaillée au nom de la station : lettres crème sur fond bordeaux, cadre clair, écaillée par endroits.
export function plateTex(text = 'QUAI 0') {
  return canvasTexture(512, 128, (ctx, w, h) => {
    const r = rng(text.length * 7);
    ctx.fillStyle = '#E2D9C8'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#3A0F22'; ctx.fillRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = CREME; ctx.font = `bold 64px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 4);
    for (let i = 0; i < 7; i++) { ctx.fillStyle = 'rgba(20, 14, 18, .75)'; ctx.beginPath(); ctx.arc(r() * w, r() < 0.5 ? 10 + r() * 14 : h - 10 - r() * 14, 2 + r() * 5, 0, Math.PI * 2); ctx.fill(); }
  });
}

// Panneau émaillé (sortie, interdictions…) : texte sombre sur fond crème, ou crème sur rubis.
export function noticeTex(lines, { bg = CREME, ink = '#2A1420', w = 384, h = 128 } = {}) {
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = ink; ctx.lineWidth = 5; ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const size = lines.length > 1 ? 30 : 46;
    ctx.font = `bold ${size}px ${SANS}`;
    lines.forEach((l, i) => ctx.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * (size + 8)));
  });
}

// Le tableau des départs, en diodes rubis : il n'annonce plus que l'interruption du service (redessiné : clignote).
export function boardTex() {
  const t = canvasTexture(512, 128, () => {});
  t.paint = (on) => t.redraw((ctx, w, h) => {
    ctx.fillStyle = '#0A0709'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255, 61, 127, .07)';
    for (let x = 4; x < w; x += 6) for (let y = 4; y < h; y += 6) ctx.fillRect(x, y, 3, 3);
    ctx.font = `bold 34px ${MONO}`; ctx.textBaseline = 'middle';
    ctx.shadowColor = RUBIS; ctx.shadowBlur = 10; ctx.fillStyle = RUBIS;
    ctx.textAlign = 'left'; ctx.fillText('PROCHAIN TRAIN', 18, 36);
    ctx.textAlign = 'right'; ctx.fillText('-- min', w - 18, 36);
    ctx.textAlign = 'center'; ctx.fillStyle = on ? ROSE_PALE : 'rgba(255, 209, 224, .15)';
    ctx.fillText('SERVICE INTERROMPU', w / 2, 92);
    ctx.shadowBlur = 0;
  });
  t.paint(true);
  return t;
}

// Le plan de la ligne, dans ta cabine : une ligne rubis, ses stations, et « Quai 0 » cerclé, hors de toute carte.
export function lineMapTex() {
  return canvasTexture(384, 192, (ctx, w, h) => {
    ctx.fillStyle = '#E8E0D0'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = RUBIS; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(24, 120); ctx.lineTo(120, 120); ctx.lineTo(170, 70); ctx.lineTo(300, 70); ctx.lineTo(360, 120); ctx.stroke();
    ctx.setLineDash([6, 8]); ctx.strokeStyle = '#6B5A6E'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(170, 70); ctx.lineTo(170, 160); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = '#2A1420'; ctx.lineWidth = 3;
    for (const [x, y] of [[24, 120], [72, 120], [120, 120], [235, 70], [300, 70], [360, 120]]) { ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.fillStyle = RUBIS; ctx.beginPath(); ctx.arc(170, 160, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2A1420'; ctx.font = `bold 14px ${SANS}`; ctx.textAlign = 'left';
    ctx.fillText('Secteur 9', 178, 60); ctx.fillText('QUAI 0', 186, 165);
    ctx.font = `12px ${SANS}`; ctx.fillText('Carrefour', 228, 92); ctx.fillText('Ligne 9', 24, 30);
  });
}

// Le ventilateur de la salle des machines : une grille ronde (les pales tournent devant, en géométrie).
export function grilleTex() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#2A2630'; ctx.lineWidth = 3;
    for (let r = 20; r < 124; r += 14) { ctx.beginPath(); ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2); ctx.stroke(); }
    for (let a = 0; a < 8; a++) { ctx.beginPath(); ctx.moveTo(w / 2, h / 2); ctx.lineTo(w / 2 + Math.cos(a * Math.PI / 4) * 124, h / 2 + Math.sin(a * Math.PI / 4) * 124); ctx.stroke(); }
  });
}
