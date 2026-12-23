// Les peintures des Alizés, dessinées en code une fois au chargement : le sol de l'île (sable, sable mouillé, herbe,
// sentiers), les masques de l'eau (où est le rivage, le haut-fond, le lagon, le récif : eau.js en fait la couleur et
// l'écume), et les matières des bâtiments (chaume, planches, tôle, enseignes, rayures de toile).
// Une palette nuancée : jamais les couleurs d'état (bleu, or, vermillon, vert).
import * as THREE from 'three';
import { canvasTexture, rng } from '../../kit.js';
import { SHORE, NORTH, REEF, GROUND, offsetShore } from './plan.js';

export const C = {
  ocean: '#33626E', lagoon: '#729FA2', shallow: '#86ABAD', clear: '#A2C2C0', wet: '#D9CBAA', sand: '#EADFC6',
  grass: '#A3AE82', grass2: '#8E9C6C', jungle: '#6A7C4E', jungleD: '#56673F', palm: '#6F7C50', rock: '#B2A796', rockD: '#958B7E',
  thatch: '#C4AD86', wood: '#B8936C', woodD: '#8A6A4C', bamboo: '#C9B27A', chaux: '#F3EEE3', slate: '#6F7B88', slateD: '#46606A',
  rose: '#E7C2BC', hibiscus: '#E7A9B8', boug: '#8E3A63', lav: '#B9A9DC', glass: '#9EC1BE', foam: '#F4F1E8', volcano: '#93A39E',
  light: '#FFF4CF', ink: '#2E2A26',
};

// Du plan (x, z) au pixel d'une peinture qui couvre GROUND (le nord en haut).
function painter(W) {
  const { x0, x1, z0, z1 } = GROUND, H = Math.round((W * (z1 - z0)) / (x1 - x0));
  const px = ([x, z]) => [((x - x0) / (x1 - x0)) * W, ((z - z0) / (z1 - z0)) * H];
  const perM = W / (x1 - x0);
  const path = (ctx, pts, close = true) => { ctx.beginPath(); pts.forEach((p, i) => { const [u, v] = px(p); if (i) ctx.lineTo(u, v); else ctx.moveTo(u, v); }); if (close) ctx.closePath(); };
  return { W, H, px, perM, path };
}

// Les sentiers de sable battu, dans l'herbe : de la plage à l'office du tourisme et au phare, et derrière la paillote.
export const SENTIERS = [
  [[21.5, -3.5], [27, -1.5], [33, 1.5], [40, 4.2], [44, 5.6]],
  [[44, 6.5], [41.5, 10], [39.6, 13.8], [37.6, 17.5], [36.6, 19.4]],
  [[-27, 2.8], [-25.5, 6], [-28.5, 9.5]],
  [[-18.5, -11], [-21, -15.5], [-23.5, -19]],
];

// ---------- Le sol ----------
export function groundTexture() {
  const P = painter(2048);
  return canvasTexture(P.W, P.H, (ctx) => {
    const R = rng(7);
    const poly = (pts, fill) => { P.path(ctx, pts); ctx.fillStyle = fill; ctx.fill(); };
    ctx.fillStyle = C.wet; ctx.fillRect(0, 0, P.W, P.H);
    // Sous l'eau (eau.js la recouvre) : du sable mouillé, pour que rien ne jure au bord.
    poly([...SHORE, ...NORTH], C.wet);
    poly([...offsetShore(SHORE, -1.1), ...NORTH], C.sand);
    // Les rides laissées par le vent sur le sable sec : de fines lignes ondulées, à peine marquées.
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 520; i++) {
      const u = R() * P.W, v = R() * P.H, len = (1.5 + R() * 3) * P.perM;
      ctx.strokeStyle = R() > 0.5 ? 'rgba(255,250,236,.20)' : 'rgba(170,150,115,.16)';
      ctx.beginPath(); ctx.moveTo(u, v);
      ctx.quadraticCurveTo(u + len / 2, v - 3, u + len, v);
      ctx.stroke();
    }
    // L'herbe, sa lisière irrégulière, et des taches plus sombres.
    const veg = offsetShore(SHORE, -9, true);
    poly([...veg, ...NORTH], C.grass);
    for (let i = 0; i < veg.length - 1; i++) {
      const [ax, az] = veg[i], [bx, bz] = veg[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 1.4);
      for (let j = 0; j < n; j++) {
        const t = j / n, [u, v] = P.px([ax + (bx - ax) * t, az + (bz - az) * t]);
        ctx.fillStyle = R() > 0.5 ? C.grass : '#B4B98F';
        ctx.beginPath(); ctx.ellipse(u + (R() - 0.5) * 6, v + (R() - 0.5) * 6, (0.7 + R() * 1.2) * P.perM, (0.5 + R() * 0.8) * P.perM, R() * 3, 0, Math.PI * 2); ctx.fill();
      }
    }
    poly([...veg.map(([x, z]) => [x, z - 3]), ...NORTH], C.grass2);
    for (let i = 0; i < 900; i++) {
      const u = R() * P.W, v = R() * P.H * 0.75, r = (1.5 + R() * 5) * P.perM;
      ctx.fillStyle = R() > 0.5 ? 'rgba(86,103,63,.16)' : 'rgba(170,180,130,.14)';
      ctx.beginPath(); ctx.ellipse(u, v, r, r * 0.6, R() * 3, 0, Math.PI * 2); ctx.fill();
    }
    // Les sentiers de sable battu.
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const s of SENTIERS) {
      P.path(ctx, s, false); ctx.strokeStyle = '#D9CBAA'; ctx.lineWidth = 1.9 * P.perM; ctx.stroke();
      P.path(ctx, s, false); ctx.strokeStyle = '#E2D6BB'; ctx.lineWidth = 1.2 * P.perM; ctx.stroke();
    }
    // Le grain, partout.
    for (let i = 0; i < 26000; i++) {
      ctx.fillStyle = R() > 0.5 ? 'rgba(255,255,255,.09)' : 'rgba(70,60,40,.07)';
      ctx.fillRect(R() * P.W, R() * P.H, 2, 2);
    }
  });
}

// ---------- Les masques de l'eau ----------
// Une texture de données (RGBA, sans prémultiplication) : R, le rivage (1 sur la terre, retombe en 1 m vers le large) ;
// G, le haut-fond (retombe sur une dizaine de mètres) ; B, le lagon (1 dedans, 0 au large) ; A, le récif (1 sur sa
// ligne, quelques mètres de part et d'autre).
export function waterMask() {
  const P = painter(1024);
  const layer = (draw, blur) => {
    const c = document.createElement('canvas');
    c.width = P.W; c.height = P.H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, P.W, P.H);
    ctx.filter = blur ? `blur(${blur}px)` : 'none';
    ctx.fillStyle = '#FFF'; ctx.strokeStyle = '#FFF';
    draw(ctx);
    return ctx.getImageData(0, 0, P.W, P.H).data;
  };
  const land = (ctx) => { P.path(ctx, [...SHORE, ...NORTH]); ctx.fill(); };
  const r = layer(land, 0.9 * P.perM);
  const g = layer(land, 7 * P.perM);
  const b = layer((ctx) => { P.path(ctx, [...REEF, [33, -70], [-33, -70]]); ctx.fill(); }, 2.5 * P.perM);
  const a = layer((ctx) => { P.path(ctx, REEF, false); ctx.lineWidth = 1.2 * P.perM; ctx.stroke(); }, 2.2 * P.perM);
  const data = new Uint8Array(P.W * P.H * 4);
  for (let i = 0; i < P.W * P.H; i++) {
    data[i * 4] = r[i * 4];
    data[i * 4 + 1] = g[i * 4];
    data[i * 4 + 2] = b[i * 4];
    data[i * 4 + 3] = Math.min(255, a[i * 4] * 2.2);
  }
  const tex = new THREE.DataTexture(data, P.W, P.H, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// ---------- Les matières ----------
// Le chaume : des brins en biais, des rangs plus sombres.
export const thatchTex = () => canvasTexture(256, 256, (ctx, w, h) => {
  const R = rng(3);
  ctx.fillStyle = C.thatch; ctx.fillRect(0, 0, w, h);
  for (let row = 0; row < 8; row++) {
    ctx.fillStyle = 'rgba(90,70,40,.18)'; ctx.fillRect(0, row * 32 + 26, w, 6);
    for (let i = 0; i < 90; i++) {
      const x = R() * w, y = row * 32 + R() * 28;
      ctx.strokeStyle = R() > 0.5 ? 'rgba(255,240,200,.35)' : 'rgba(110,85,50,.30)';
      ctx.lineWidth = 1 + R();
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (R() - 0.5) * 6, y + 8 + R() * 10); ctx.stroke();
    }
  }
}, { repeat: [2, 2] });
// Les planches : horizontales (vertical : les lames montent), une teinte de base.
export const planksTex = (base, vertical = false, seed = 5) => canvasTexture(256, 256, (ctx, w, h) => {
  const R = rng(seed);
  ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * (vertical ? w : h);
    ctx.fillStyle = `rgba(${R() > 0.5 ? '255,250,240' : '60,45,30'},${0.05 + R() * 0.08})`;
    if (vertical) ctx.fillRect(t, 0, w / n, h); else ctx.fillRect(0, t, w, h / n);
    ctx.fillStyle = 'rgba(40,30,20,.35)';
    if (vertical) ctx.fillRect(t, 0, 2, h); else ctx.fillRect(0, t, w, 2);
  }
  for (let i = 0; i < 60; i++) { ctx.fillStyle = 'rgba(50,40,30,.12)'; ctx.fillRect(R() * w, R() * h, vertical ? 1 : 10 + R() * 30, vertical ? 10 + R() * 30 : 1); }
}, { repeat: [1, 1] });
// La tôle ondulée.
export const tinTex = () => canvasTexture(128, 128, (ctx, w, h) => {
  const g = ctx.createLinearGradient(0, 0, 16, 0);
  g.addColorStop(0, '#7D8388'); g.addColorStop(0.5, '#A3A9AD'); g.addColorStop(1, '#7D8388');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 16) { ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fillRect(x + 7, 0, 2, h); }
  ctx.fillStyle = 'rgba(120,80,50,.18)'; ctx.fillRect(0, h - 18, w, 18);
}, { repeat: [4, 1] });
// La toile rayée (transat, parasol, auvent).
export const stripesTex = (a, b, n = 6) => canvasTexture(128, 128, (ctx, w, h) => {
  for (let i = 0; i < n; i++) { ctx.fillStyle = i % 2 ? a : b; ctx.fillRect((i * w) / n, 0, w / n + 1, h); }
});

// Une enseigne peinte à la main : un panneau de bois, ses lettres. ink : la couleur des lettres ; sub : une ligne de
// plus, plus petite.
export function signTex(text, { sub = '', bg = '#E9DFC9', ink = C.ink, accent = C.boug, w = 512, h = 160 } = {}) {
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(80,60,40,.10)';
    for (let y = 0; y < h; y += 18) ctx.fillRect(0, y, w, 2);
    ctx.strokeStyle = accent; ctx.lineWidth = 8; ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const size = Math.min(h * (sub ? 0.42 : 0.55), (w * 1.6) / Math.max(4, text.length));
    ctx.font = `700 ${size}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(text, w / 2, sub ? h * 0.4 : h / 2 + 2);
    if (sub) { ctx.font = `600 ${h * 0.2}px "Segoe UI", system-ui, sans-serif`; ctx.fillStyle = accent; ctx.fillText(sub, w / 2, h * 0.76); }
  }).tex;
}
// Le panneau « OUVERT » ou « FERMÉ » d'un lieu.
export const openTex = (open) => signTex(open ? 'OUVERT' : 'FERMÉ', { bg: open ? '#F4EBD8' : '#BFB6A6', ink: open ? C.boug : '#6B6358', accent: open ? C.boug : '#8A8174', w: 256, h: 96 });
// Le filet de pêche : des mailles en losange, sur fond transparent.
export const netTex = () => canvasTexture(256, 256, (ctx, w, h) => {
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(225,218,200,.95)'; ctx.lineWidth = 2;
  for (let i = -h; i < w; i += 18) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + h, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i + h, 0); ctx.lineTo(i, h); ctx.stroke();
  }
}, { repeat: [2, 1] });
// Le lambrequin : la frise de bois découpé sous l'avant-toit d'une case créole (blanc, festons et petits trous).
export const lambrequinTex = () => canvasTexture(256, 64, (ctx, w, h) => {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#F6F1E7';
  ctx.fillRect(0, 0, w, h * 0.35);
  for (let x = 0; x < w; x += 32) {
    ctx.beginPath(); ctx.moveTo(x, h * 0.35); ctx.lineTo(x + 32, h * 0.35); ctx.lineTo(x + 16, h * 0.95); ctx.closePath(); ctx.fill();
  }
  ctx.globalCompositeOperation = 'destination-out';
  for (let x = 16; x < w; x += 32) { ctx.beginPath(); ctx.arc(x, h * 0.42, 4, 0, Math.PI * 2); ctx.fill(); }
  ctx.globalCompositeOperation = 'source-over';
}, { repeat: [3, 1] });

// ---------- Les intérieurs ----------
// La vue sur le lagon, par les baies et les fenêtres : le ciel, l'horizon, le lagon, une voile au loin.
export const vueTex = (seed = 1) => canvasTexture(512, 256, (ctx, w, h) => {
  const R = rng(seed);
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.55);
  sky.addColorStop(0, '#A9C6D4'); sky.addColorStop(1, '#E3ECEC');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h * 0.55);
  const sea = ctx.createLinearGradient(0, h * 0.55, 0, h);
  sea.addColorStop(0, '#5E8E96'); sea.addColorStop(0.4, '#729FA2'); sea.addColorStop(1, '#A2C2C0');
  ctx.fillStyle = sea; ctx.fillRect(0, h * 0.55, w, h);
  ctx.fillStyle = 'rgba(255,255,255,.75)';
  for (let i = 0; i < 4; i++) { const x = R() * w, y = 20 + R() * 60; ctx.beginPath(); ctx.ellipse(x, y, 30 + R() * 40, 8 + R() * 6, 0, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  for (let i = 0; i < 30; i++) ctx.fillRect(R() * w, h * 0.6 + R() * h * 0.35, 10 + R() * 30, 2);
  const sx = w * (0.25 + R() * 0.5), sy = h * 0.55;
  ctx.fillStyle = '#F4F1E8'; ctx.beginPath(); ctx.moveTo(sx, sy - 34); ctx.lineTo(sx + 18, sy - 4); ctx.lineTo(sx, sy - 4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#46606A'; ctx.fillRect(sx - 14, sy - 4, 34, 5);
});
// Une natte tressée, blanche (la matière la teinte à la couleur de la tâche), aux coins arrondis.
export const natteTex = () => canvasTexture(256, 180, (ctx, w, h) => {
  ctx.clearRect(0, 0, w, h);
  ctx.beginPath(); ctx.roundRect(6, 6, w - 12, h - 12, 14); ctx.fillStyle = '#FFFFFF'; ctx.fill();
  ctx.save(); ctx.clip();
  for (let y = 6; y < h; y += 10) for (let x = 6 + ((y / 10) % 2) * 10; x < w; x += 20) { ctx.fillStyle = 'rgba(0,0,0,.10)'; ctx.fillRect(x, y, 10, 10); }
  ctx.strokeStyle = 'rgba(255,255,255,1)'; ctx.lineWidth = 10; ctx.beginPath(); ctx.roundRect(11, 11, w - 22, h - 22, 10); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(18, 18, w - 36, h - 36, 8); ctx.stroke();
  ctx.restore();
});
// L'ardoise des cocktails, à la craie.
export const menuTex = () => canvasTexture(256, 320, (ctx, w, h) => {
  ctx.fillStyle = '#2F3A36'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#8A6A4C'; ctx.lineWidth = 14; ctx.strokeRect(0, 0, w, h);
  ctx.fillStyle = '#F4F1E8'; ctx.textAlign = 'center';
  ctx.font = '700 34px "Segoe UI", system-ui, sans-serif'; ctx.fillText('COCKTAILS', w / 2, 56);
  ctx.font = '500 21px "Segoe UI", system-ui, sans-serif';
  ['Ti-punch coco', 'Planteur', 'Jus de goyave', 'Mojito', 'Eau de coco'].forEach((t, i) => ctx.fillText(t, w / 2, 106 + i * 40));
  ctx.fillStyle = '#E7A9B8'; ctx.beginPath(); ctx.arc(w - 40, h - 36, 12, 0, Math.PI * 2); ctx.fill();
});
// L'affiche de la vague, à l'école de surf.
export const vagueTex = () => canvasTexture(256, 340, (ctx, w, h) => {
  ctx.fillStyle = '#F4EBD8'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#E9B49E'; ctx.beginPath(); ctx.arc(w * 0.7, h * 0.28, 44, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#46606A';
  ctx.beginPath(); ctx.moveTo(0, h * 0.72); ctx.bezierCurveTo(w * 0.2, h * 0.3, w * 0.6, h * 0.25, w * 0.75, h * 0.5);
  ctx.bezierCurveTo(w * 0.62, h * 0.45, w * 0.55, h * 0.55, w * 0.62, h * 0.64); ctx.lineTo(w, h * 0.66); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#729FA2'; ctx.fillRect(0, h * 0.82, w, h * 0.18);
  ctx.fillStyle = '#2E2A26'; ctx.textAlign = 'center'; ctx.font = '700 30px "Segoe UI", system-ui, sans-serif'; ctx.fillText('LES ALIZÉS', w / 2, h - 18);
});
// Le tableau des marées, à la craie.
export const mareesTex = () => canvasTexture(320, 200, (ctx, w, h) => {
  ctx.fillStyle = '#F6F1E7'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#8A6A4C'; ctx.lineWidth = 10; ctx.strokeRect(0, 0, w, h);
  ctx.fillStyle = '#46606A'; ctx.font = '700 26px "Segoe UI", system-ui, sans-serif'; ctx.fillText('MARÉES', 20, 42);
  ctx.strokeStyle = '#729FA2'; ctx.lineWidth = 4; ctx.beginPath();
  for (let x = 20; x < w - 20; x += 4) ctx.lineTo(x, 120 - Math.sin((x / (w - 40)) * Math.PI * 3) * 40);
  ctx.stroke();
  ctx.fillStyle = '#8E3A63'; ctx.font = '600 18px "Segoe UI", system-ui, sans-serif'; ctx.fillText('Houle 1,2 m · Vent N-E', 20, h - 22);
});
