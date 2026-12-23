// Les graffitis du mur sous le pont du métro (pauses.js) : des dessins simples mais aux vraies formes, peints comme
// le ferait un graffeur, en trois couches. 1 : le remplissage (les aplats, les dégradés) ; 2 : le contour épais, le
// relief et le liseré clair qui détache la pièce du mur ; 3 : les détails (reflets, étincelles, coulures, signature).
// Chaque dessin se dessine sur une toile de W × H pixels, fond transparent, jusqu'à une couche donnée (draw(ctx,
// stage)). Ses couleurs de bombe (cans) vont à la main du tagueur, une par couche.
// Lettrages en bulles (un mot, une palette), renard géométrique, chat sur la lune, hirondelle, robot.
import { rng } from '../../kit.js';

export const W = 512, H = 320;
const FONT = '"Arial Black", "Segoe UI Black", Impact, sans-serif';
const INK = '#16101F'; // le noir des contours
const CREAM = '#F4F0FF'; // le liseré clair, les reflets

// Une étoile à quatre branches (les étincelles des graffeurs).
function sparkle(ctx, x, y, r, color = CREAM) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
  ctx.restore();
}
// Une coulure : la peinture qui a trop chargé, avec sa goutte au bout.
function drip(ctx, x, y, len, color) {
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineCap = 'round'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + len); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(x, y + len + 2, 3.4, 4.6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
// La signature, petite, penchée, à la bombe fine.
function signature(ctx, text, x, y, color = CREAM, rot = -0.12) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot);
  ctx.font = `italic bold 17px ${FONT}`;
  ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.lineJoin = 'round';
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = color; ctx.fillText(text, 0, 0);
  ctx.restore();
}
// Une forme (chemin) remplie, puis cernée à la couche 2 : path(ctx) trace le chemin.
const shape = (ctx, path, fill) => { ctx.beginPath(); path(ctx); ctx.fillStyle = fill; ctx.fill(); };
const outline = (ctx, path, width = 7, color = INK) => { ctx.beginPath(); path(ctx); ctx.lineWidth = width; ctx.strokeStyle = color; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(); };
// Ce qui va derrière ce qui est déjà peint (relief, liseré clair) : dessiné « par-dessous ».
const behind = (ctx, fn) => { ctx.save(); ctx.globalCompositeOperation = 'destination-over'; fn(); ctx.restore(); };
const poly = (pts) => (ctx) => { pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };

// ---------- Le lettrage en bulles ----------
const WORDS = ['KAOS', 'NEON', 'BYTE', 'FLUX', 'ZERO', 'MERGE', 'VOLT', 'RUSH'];
const PALETTES = [
  { top: '#FF8FD0', bottom: '#8B3DFF', bubbles: '#FFE3F4', depth: '#3A1766', halo: CREAM, cans: ['#F472B6', INK, CREAM] },
  { top: '#8BE9FD', bottom: '#6D5BFF', bubbles: '#F9A8D4', depth: '#1D1A5C', halo: '#FFE3F4', cans: ['#8BE9FD', INK, '#F9A8D4'] },
  { top: '#FFD3B8', bottom: '#E8467C', bubbles: '#FFF5EC', depth: '#5C1638', halo: CREAM, cans: ['#FF9EB0', INK, CREAM] },
  { top: '#F4F0FF', bottom: '#B9A6FF', bubbles: '#E879F9', depth: '#4A2878', halo: '#E879F9', cans: ['#D8CCFF', INK, '#E879F9'] },
];
function lettering(seed) {
  const r = rng(900 + seed);
  const word = WORDS[Math.floor(r() * WORDS.length)];
  const pal = PALETTES[Math.floor(r() * PALETTES.length)];
  // La mise en page : chaque lettre penchée, décalée en hauteur, un peu chevauchante (comme un « throw-up »).
  const size = word.length > 4 ? 128 : 150;
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = `900 ${size}px ${FONT}`;
  const widths = [...word].map((ch) => probe.measureText(ch).width * 0.88);
  const total = widths.reduce((a, b) => a + b, 0);
  const k = Math.min(1, 440 / total);
  let x = (W - total * k) / 2;
  const letters = [...word].map((ch, i) => {
    const w = widths[i] * k;
    const l = { ch, x: x + w / 2, y: 196 + (r() - 0.5) * 30, rot: (r() - 0.5) * 0.28, s: k * (0.92 + r() * 0.16), w };
    x += w;
    return l;
  });
  const depth = { dx: 9, dy: 11 };
  // Les lettres, pleines ou en contour, à leur place (dx, dy : décalage).
  const each = (ctx, fn, dx = 0, dy = 0) => {
    for (const l of letters) {
      ctx.save();
      ctx.translate(l.x + dx, l.y + dy); ctx.rotate(l.rot); ctx.scale(l.s, l.s);
      ctx.font = `900 ${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      fn(ctx, l);
      ctx.restore();
    }
  };
  return {
    cans: pal.cans,
    draw(ctx, stage) {
      // 1. Le remplissage : un dégradé, une bande et des bulles, seulement dans les lettres (toile à part).
      const tmp = document.createElement('canvas');
      tmp.width = W; tmp.height = H;
      const t = tmp.getContext('2d');
      each(t, (c, l) => { c.fillStyle = '#FFF'; c.fillText(l.ch, 0, 0); c.lineWidth = 6; c.strokeStyle = '#FFF'; c.strokeText(l.ch, 0, 0); });
      t.globalCompositeOperation = 'source-in';
      const g = t.createLinearGradient(0, 120, 0, 270);
      g.addColorStop(0, pal.top); g.addColorStop(1, pal.bottom);
      t.fillStyle = g; t.fillRect(0, 0, W, H);
      // Par-dessus le dégradé, seulement là où il y a déjà de la peinture (les lettres).
      t.globalCompositeOperation = 'source-atop';
      t.fillStyle = pal.bubbles; t.globalAlpha = 0.85;
      t.beginPath();
      for (let i = 0; i < 14; i++) { const bx = 40 + r() * 430, by = 140 + r() * 110, br = 4 + r() * 10; t.moveTo(bx + br, by); t.arc(bx, by, br, 0, Math.PI * 2); }
      t.fill();
      t.globalAlpha = 0.5; t.lineWidth = 10; t.strokeStyle = pal.bubbles;
      t.beginPath(); t.moveTo(0, 222); t.bezierCurveTo(140, 200, 330, 250, W, 214); t.stroke();
      ctx.drawImage(tmp, 0, 0);
      if (stage < 2) return;
      // 2. Le contour, le relief (vers le bas à droite) et le liseré clair autour de tout, par-dessous.
      each(ctx, (c, l) => { c.lineWidth = 9; c.strokeStyle = INK; c.strokeText(l.ch, 0, 0); });
      behind(ctx, () => {
        for (let s = 1; s <= 10; s++) each(ctx, (c, l) => { c.fillStyle = s === 10 ? INK : pal.depth; c.fillText(l.ch, 0, 0); c.lineWidth = 9; c.strokeStyle = s === 10 ? INK : pal.depth; c.strokeText(l.ch, 0, 0); }, depth.dx * s / 10, depth.dy * s / 10);
        each(ctx, (c, l) => { c.lineWidth = 26; c.strokeStyle = pal.halo; c.strokeText(l.ch, 0, 0); }, depth.dx, depth.dy);
        each(ctx, (c, l) => { c.lineWidth = 26; c.strokeStyle = pal.halo; c.strokeText(l.ch, 0, 0); });
      });
      if (stage < 3) return;
      // 3. Les reflets en haut à gauche de chaque lettre, les étincelles, deux coulures, la signature.
      each(ctx, (c, l) => {
        c.strokeStyle = CREAM; c.lineWidth = 5;
        c.beginPath(); c.moveTo(-l.w * 0.32 / l.s, -size * 0.2); c.quadraticCurveTo(-l.w * 0.3 / l.s, -size * 0.32, -l.w * 0.12 / l.s, -size * 0.33); c.stroke();
        c.fillStyle = CREAM; c.beginPath(); c.arc(-l.w * 0.36 / l.s, -size * 0.1, 3.5, 0, Math.PI * 2); c.fill();
      });
      for (const i of [0, letters.length - 1]) sparkle(ctx, letters[i].x + (i ? 1 : -1) * letters[i].w * 0.45, letters[i].y - 62, 14);
      sparkle(ctx, letters[1].x + 10, letters[1].y - 78, 9);
      for (const i of [1, letters.length - 2]) drip(ctx, letters[i].x - 6 + r() * 12, letters[i].y + size * 0.3 * letters[i].s, 14 + r() * 22, pal.bottom);
      signature(ctx, `${word.slice(0, 2).toLowerCase()}${Math.floor(r() * 90 + 10)}`, W - 98, H - 26);
    },
  };
}

// ---------- Le renard géométrique ----------
function fox(seed) {
  const r = rng(1300 + seed);
  const C = { a: '#FF8F7A', b: '#F26B8A', c: '#C9437A', w: '#FFF3EE', ear: '#5C1A44' };
  const X = (x) => x + 2; // un peu à droite du centre (place pour la signature)
  const facets = [
    [[[205, 120], [256, 108], [256, 176]], C.a], [[[256, 108], [307, 120], [256, 176]], C.b],
    [[[128, 152], [205, 120], [256, 176]], C.b], [[[384, 152], [307, 120], [256, 176]], C.a],
    [[[128, 152], [256, 176], [198, 216]], C.c], [[[384, 152], [256, 176], [314, 216]], C.c],
    [[[110, 198], [128, 152], [198, 216]], C.w], [[[402, 198], [384, 152], [314, 216]], C.w],
    [[[198, 216], [256, 176], [256, 292]], C.a], [[[314, 216], [256, 176], [256, 292]], C.b],
    [[[110, 198], [198, 216], [256, 292]], C.w], [[[402, 198], [314, 216], [256, 292]], '#F7E2EC'],
  ];
  const ears = [[[150, 34], [128, 152], [205, 120]], [[362, 34], [384, 152], [307, 120]]];
  const inner = [[[156, 64], [146, 140], [190, 122]], [[356, 64], [366, 140], [322, 122]]];
  const head = poly([[150, 34], [205, 120], [256, 108], [307, 120], [362, 34], [384, 152], [402, 198], [256, 292], [110, 198], [128, 152]].map(([x, y]) => [X(x), y]));
  const P = (pts) => poly(pts.map(([x, y]) => [X(x), y]));
  return {
    cans: ['#FF8F7A', INK, CREAM],
    draw(ctx, stage) {
      for (const [pts, col] of [...ears.map((e) => [e, C.b]), ...inner.map((e) => [e, C.ear]), ...facets]) shape(ctx, P(pts), col);
      if (stage < 2) return;
      for (const [pts] of facets) outline(ctx, P(pts), 2.5, 'rgba(22,16,31,.55)');
      for (const e of inner) outline(ctx, P(e), 2.5, 'rgba(22,16,31,.55)');
      // Les yeux en amande, le nez.
      for (const s of [-1, 1]) {
        ctx.save(); ctx.translate(X(256 + s * 52), 186); ctx.rotate(s * 0.35);
        ctx.fillStyle = INK; ctx.beginPath(); ctx.ellipse(0, 0, 20, 9, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      shape(ctx, P([[236, 266], [276, 266], [256, 294]]), INK);
      outline(ctx, head, 8);
      behind(ctx, () => { ctx.save(); ctx.translate(7, 8); shape(ctx, head, '#3A1430'); ctx.restore(); outline(ctx, head, 24, CREAM); });
      if (stage < 3) return;
      for (const s of [-1, 1]) { ctx.fillStyle = CREAM; ctx.beginPath(); ctx.arc(X(256 + s * 52 - 6), 182, 3.6, 0, Math.PI * 2); ctx.fill(); }
      ctx.strokeStyle = CREAM; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(X(214), 130); ctx.lineTo(X(240), 120); ctx.stroke();
      sparkle(ctx, X(96), 92, 16); sparkle(ctx, X(424), 70, 11); sparkle(ctx, X(430), 250, 8);
      drip(ctx, X(170), 226, 18 + r() * 14, C.w); drip(ctx, X(330), 238, 12 + r() * 18, C.b);
      signature(ctx, `rnrd${Math.floor(r() * 9)}`, W - 96, H - 22);
    },
  };
}

// ---------- Le chat sur la lune ----------
function cat(seed) {
  const r = rng(1700 + seed);
  const BODY = '#2A1840';
  const sil = (ctx) => {
    // Le corps assis, la tête, les oreilles.
    ctx.moveTo(258, 292);
    ctx.bezierCurveTo(212, 292, 214, 220, 240, 186);
    ctx.bezierCurveTo(226, 168, 222, 140, 232, 118);
    ctx.lineTo(228, 74); ctx.lineTo(258, 98);
    ctx.bezierCurveTo(272, 92, 290, 92, 304, 98);
    ctx.lineTo(334, 74); ctx.lineTo(330, 118);
    ctx.bezierCurveTo(340, 140, 336, 168, 322, 186);
    ctx.bezierCurveTo(352, 222, 356, 292, 306, 292);
    ctx.closePath();
  };
  const tail = (ctx) => { ctx.moveTo(318, 286); ctx.bezierCurveTo(380, 292, 404, 262, 388, 226); ctx.bezierCurveTo(378, 206, 396, 190, 410, 198); };
  return {
    cans: ['#FFD9C2', INK, '#FFF1A8'],
    draw(ctx, stage) {
      const g = ctx.createRadialGradient(214, 140, 20, 230, 164, 128);
      g.addColorStop(0, '#FFF3E0'); g.addColorStop(0.7, '#FFD0C0'); g.addColorStop(1, '#F9A8D4');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(230, 162, 126, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(232,140,170,.45)';
      for (const [cx, cy, cr] of [[170, 120, 18], [200, 220, 12], [150, 190, 9], [252, 70, 8]]) { ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.fill(); }
      ctx.beginPath(); sil(ctx); ctx.fillStyle = BODY; ctx.fill();
      ctx.beginPath(); tail(ctx); ctx.lineWidth = 22; ctx.strokeStyle = BODY; ctx.lineCap = 'round'; ctx.stroke();
      if (stage < 2) return;
      ctx.beginPath(); ctx.arc(230, 162, 126, 0, Math.PI * 2); ctx.lineWidth = 7; ctx.strokeStyle = INK; ctx.stroke();
      ctx.beginPath(); sil(ctx); ctx.lineWidth = 5; ctx.strokeStyle = CREAM; ctx.stroke();
      ctx.beginPath(); tail(ctx); ctx.lineWidth = 30; ctx.strokeStyle = CREAM; behind(ctx, () => ctx.stroke());
      ctx.beginPath(); tail(ctx); ctx.lineWidth = 22; ctx.strokeStyle = BODY; ctx.stroke();
      behind(ctx, () => { ctx.beginPath(); ctx.arc(236, 169, 128, 0, Math.PI * 2); ctx.fillStyle = '#4A2264'; ctx.fill(); ctx.beginPath(); ctx.arc(232, 165, 140, 0, Math.PI * 2); ctx.fillStyle = CREAM; ctx.fill(); });
      if (stage < 3) return;
      // Les yeux qui brillent, fendus ; les moustaches ; des étoiles.
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#FFF1A8'; ctx.beginPath(); ctx.ellipse(281 + s * 20, 140, 11, 8, s * 0.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = INK; ctx.beginPath(); ctx.ellipse(281 + s * 20, 140, 2.6, 7, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = CREAM; ctx.lineWidth = 2;
        for (const k of [-1, 1]) { ctx.beginPath(); ctx.moveTo(281 + s * 14, 160 + k * 3); ctx.lineTo(281 + s * 58, 154 + k * 9); ctx.stroke(); }
      }
      sparkle(ctx, 404, 70, 14); sparkle(ctx, 440, 128, 8); sparkle(ctx, 96, 270, 10); sparkle(ctx, 120, 40, 7);
      drip(ctx, 172, 280, 14 + r() * 14, '#F9A8D4');
      signature(ctx, `mi${Math.floor(r() * 90 + 10)}`, W - 92, H - 20);
    },
  };
}

// ---------- L'hirondelle ----------
function swallow(seed) {
  const r = rng(2100 + seed);
  const BACK = '#4C3EA8', THROAT = '#F0527E';
  const wingUp = (ctx) => { ctx.moveTo(250, 150); ctx.bezierCurveTo(240, 96, 160, 50, 64, 40); ctx.bezierCurveTo(120, 76, 168, 120, 196, 170); ctx.closePath(); };
  const wingDown = (ctx) => { ctx.moveTo(276, 176); ctx.bezierCurveTo(330, 196, 400, 236, 462, 292); ctx.bezierCurveTo(400, 278, 330, 252, 262, 214); ctx.closePath(); };
  const body = (ctx) => {
    ctx.moveTo(376, 110); // le bec
    ctx.bezierCurveTo(352, 92, 316, 96, 300, 116);
    ctx.bezierCurveTo(256, 140, 214, 170, 176, 214);
    ctx.lineTo(96, 262); ctx.lineTo(176, 230); // la queue fourchue
    ctx.lineTo(140, 290); ctx.lineTo(206, 230);
    ctx.bezierCurveTo(258, 210, 320, 170, 344, 138);
    ctx.bezierCurveTo(356, 124, 366, 118, 376, 110);
    ctx.closePath();
  };
  return {
    cans: ['#7B6CFF', INK, CREAM],
    draw(ctx, stage) {
      for (const w of [wingUp, wingDown]) shape(ctx, w, BACK);
      shape(ctx, body, BACK);
      // Le ventre clair, la gorge rouge.
      shape(ctx, (c) => { c.moveTo(344, 138); c.bezierCurveTo(320, 170, 262, 208, 206, 230); c.bezierCurveTo(250, 196, 300, 160, 318, 132); c.closePath(); }, CREAM);
      shape(ctx, (c) => { c.moveTo(372, 112); c.bezierCurveTo(362, 124, 352, 132, 342, 140); c.bezierCurveTo(334, 128, 334, 118, 344, 108); c.closePath(); }, THROAT);
      if (stage < 2) return;
      ctx.strokeStyle = 'rgba(22,16,31,.6)'; ctx.lineWidth = 3;
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(214 - i * 34, 140 - i * 14); ctx.quadraticCurveTo(190 - i * 30, 110 - i * 12, 150 - i * 26, 86 - i * 10); ctx.stroke(); }
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(318 + i * 36, 200 + i * 20); ctx.quadraticCurveTo(350 + i * 34, 226 + i * 18, 380 + i * 30, 250 + i * 14); ctx.stroke(); }
      for (const w of [wingUp, wingDown, body]) outline(ctx, w, 6);
      behind(ctx, () => {
        ctx.save(); ctx.translate(7, 8); for (const w of [wingUp, wingDown, body]) shape(ctx, w, '#1D1650'); ctx.restore();
        for (const w of [wingUp, wingDown, body]) outline(ctx, w, 22, '#FFE3F4');
      });
      if (stage < 3) return;
      ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(352, 112, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = CREAM; ctx.beginPath(); ctx.arc(350, 110, 1.8, 0, Math.PI * 2); ctx.fill();
      // Les traits de vitesse, derrière la queue.
      ctx.strokeStyle = CREAM; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (const [x, y, l] of [[60, 200, 50], [40, 228, 70], [70, 300, 40]]) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + l, y - l * 0.45); ctx.stroke(); }
      sparkle(ctx, 420, 70, 15); sparkle(ctx, 452, 120, 8); sparkle(ctx, 110, 120, 9);
      drip(ctx, 300, 214, 12 + r() * 16, BACK);
      signature(ctx, `swl${Math.floor(r() * 9)}`, 24, H - 18, CREAM, -0.08);
    },
  };
}

// ---------- Le robot ----------
function robot(seed) {
  const r = rng(2500 + seed);
  const rr = (ctx, x, y, w, h, rad) => { ctx.moveTo(x + rad, y); ctx.arcTo(x + w, y, x + w, y + h, rad); ctx.arcTo(x + w, y + h, x, y + h, rad); ctx.arcTo(x, y + h, x, y, rad); ctx.arcTo(x, y, x + w, y, rad); ctx.closePath(); };
  const head = (ctx) => rr(ctx, 166, 96, 180, 150, 34);
  const ears = (ctx) => { rr(ctx, 138, 140, 30, 60, 10); rr(ctx, 344, 140, 30, 60, 10); };
  const neck = (ctx) => rr(ctx, 226, 244, 60, 30, 8);
  const mast = (ctx) => { rr(ctx, 250, 52, 12, 46, 5); ctx.moveTo(272, 46); ctx.arc(256, 46, 16, 0, Math.PI * 2); };
  return {
    cans: ['#C9B8FF', INK, '#FF8FD0'],
    draw(ctx, stage) {
      const g = ctx.createLinearGradient(0, 96, 0, 246);
      g.addColorStop(0, '#E9E2FF'); g.addColorStop(1, '#9C86F0');
      for (const [p, c] of [[ears, '#7A64D8'], [neck, '#6A56C0'], [mast, '#7A64D8'], [head, g]]) shape(ctx, p, c);
      // L'écran du visage.
      shape(ctx, (c) => rr(c, 192, 126, 128, 92, 22), '#2A1F4E');
      if (stage < 2) return;
      for (const p of [ears, neck, mast, head]) outline(ctx, p, 7);
      outline(ctx, (c) => rr(c, 192, 126, 128, 92, 22), 4);
      // Les yeux et la bouche en grille.
      for (const s of [-1, 1]) { ctx.fillStyle = '#FF8FD0'; ctx.beginPath(); ctx.arc(256 + s * 30, 160, 15, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#FF8FD0';
      for (let i = 0; i < 5; i++) ctx.fillRect(222 + i * 14, 190, 9, 12);
      behind(ctx, () => {
        ctx.save(); ctx.translate(8, 9); for (const p of [ears, neck, mast, head]) shape(ctx, p, '#2C2260'); ctx.restore();
        for (const p of [ears, neck, mast, head]) outline(ctx, p, 24, CREAM);
      });
      if (stage < 3) return;
      for (const s of [-1, 1]) { ctx.fillStyle = CREAM; ctx.beginPath(); ctx.arc(256 + s * 30 - 5, 155, 4.5, 0, Math.PI * 2); ctx.fill(); }
      ctx.strokeStyle = CREAM; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(184, 150); ctx.quadraticCurveTo(184, 116, 210, 108); ctx.stroke();
      // Les ondes de l'antenne, une bulle « BIP ».
      ctx.lineWidth = 3;
      for (const k of [1, 2]) { ctx.beginPath(); ctx.arc(256, 46, 16 + k * 12, -2.4, -0.7); ctx.stroke(); }
      ctx.save(); ctx.translate(392, 92); ctx.rotate(0.08);
      shape(ctx, (c) => { rr(c, -44, -26, 88, 50, 16); c.moveTo(-26, 22); c.lineTo(-40, 42); c.lineTo(-8, 24); }, CREAM);
      outline(ctx, (c) => { rr(c, -44, -26, 88, 50, 16); }, 4);
      ctx.fillStyle = INK; ctx.font = `bold 26px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('BIP', 0, 0);
      ctx.restore();
      sparkle(ctx, 116, 80, 13); sparkle(ctx, 120, 260, 8);
      drip(ctx, 210, 246, 14 + r() * 14, '#9C86F0');
      signature(ctx, `b0t${Math.floor(r() * 9)}`, W - 100, H - 22);
    },
  };
}

// Les dessins possibles : un lettrage une fois sur trois environ, sinon une figure.
const KINDS = [lettering, lettering, fox, cat, swallow, robot];
export const DESIGNS = KINDS.length;
// Le dessin numéro kind (dans KINDS), varié par seed (le mot, la palette, les coulures…).
export function graff(kind, seed) {
  return KINDS[((kind % KINDS.length) + KINDS.length) % KINDS.length](seed);
}
