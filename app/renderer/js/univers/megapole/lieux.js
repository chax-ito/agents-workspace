// Les quatre lieux de Mégapole vus de la ville : quatre bâtiments fermés, chacun tourné vers sa rue (plan.js), avec
// une vraie vitrine. Quand quelqu'un y travaille, la vitrine est ouverte : on voit l'intérieur éclairé à travers la
// vitre, l'enseigne « OUVERT » s'allume et la lumière déborde sur le trottoir. Sinon, elle est fermée : une vitre
// sombre qui reflète les néons de la ville. Sur le toit, un liseré lumineux dit que le lieu a une tâche. Une enseigne
// flottante (main.js) dit ce qui s'y passe ; un clic fait entrer dans la pièce, construite à part (interieurs.js).
import * as THREE from 'three';
import { cyl, place, canvasTexture, mergeStatic } from '../../kit.js';
import { LIEUX } from './plan.js';
import { VIOLET, ROSE, MAGENTA, LILAC, WHITE, neonTex, posterTex, graffitiTex } from './peintures.js';
import { block, neon, signPlane, acUnit, DARK, STEEL } from './mobilier.js';

const WALL = '#34304A';
const ACCENTS = { netcafe: VIOLET, nouilles: ROSE, atelier: LILAC, marche: MAGENTA };
const NAMES = { netcafe: 'NETCAFÉ', nouilles: 'NOUILLES', atelier: 'ATELIER', marche: 'MARCHÉ DE NUIT' };
// La lumière de la vitrine ouverte, qui déborde sur le trottoir (et, une fois entré, celle de la pièce : decor.js).
const SPILL = { netcafe: '#C4B5FD', nouilles: '#FFD9C2', atelier: '#E6E1FF', marche: '#F9A8D4' };

export const buildingOf = (cell) => LIEUX[cell];

// L'intérieur deviné à travers la vitre ouverte : une image par lieu (écrans, comptoir et lanternes, établi, étals).
function shopTex(id) {
  return canvasTexture(512, 192, (ctx, w, h) => {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, { netcafe: '#24174A', nouilles: '#4A2430', atelier: '#2E2A40', marche: '#3E1E44' }[id]);
    bg.addColorStop(1, '#0E0B16');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,240,230,.10)'; ctx.fillRect(0, 0, w, 14);
    if (id === 'netcafe') {
      for (let i = 0; i < 7; i++) {
        const x = 20 + i * 70;
        ctx.fillStyle = i % 2 ? '#C4B5FD' : '#F9A8D4'; ctx.fillRect(x, 70, 46, 30);
        ctx.fillStyle = '#0B0912'; ctx.fillRect(x - 6, 104, 58, 10); ctx.fillRect(x + 8, 120, 26, 50);
      }
      ctx.fillStyle = '#E879F9'; ctx.font = 'bold 22px Consolas, monospace'; ctx.fillText('TOURNOI · 22 H', 150, 44);
    } else if (id === 'nouilles') {
      for (let i = 0; i < 6; i++) { ctx.fillStyle = '#F9A8D4'; ctx.beginPath(); ctx.arc(40 + i * 86, 46, 15, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#5A3A48'; ctx.fillRect(0, 118, w, 22);
      ctx.fillStyle = '#FFE8DA'; for (let i = 0; i < 9; i++) ctx.fillRect(20 + i * 56, 106, 26, 12);
      ctx.fillStyle = '#0B0912'; for (let i = 0; i < 6; i++) ctx.fillRect(30 + i * 82, 146, 12, 46);
      ctx.strokeStyle = 'rgba(255,232,218,.35)'; ctx.lineWidth = 3;
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(60 + i * 120, 104); ctx.bezierCurveTo(50 + i * 120, 84, 74 + i * 120, 74, 62 + i * 120, 56); ctx.stroke(); }
    } else if (id === 'atelier') {
      ctx.fillStyle = '#3B3654'; ctx.fillRect(20, 30, 200, 70);
      ctx.strokeStyle = '#C4B5FD'; ctx.lineWidth = 3; for (let i = 0; i < 8; i++) { ctx.beginPath(); ctx.moveTo(34 + i * 24, 40); ctx.lineTo(34 + i * 24, 86); ctx.stroke(); }
      ctx.fillStyle = '#FFF1E6'; ctx.beginPath(); ctx.arc(330, 40, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5E3A7A'; ctx.beginPath(); ctx.ellipse(380, 130, 110, 28, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0B0912'; ctx.fillRect(10, 120, 220, 16); ctx.fillRect(30, 136, 14, 56); ctx.fillRect(190, 136, 14, 56);
    } else {
      for (let i = 0; i < 4; i++) {
        const x = 14 + i * 126;
        for (let k = 0; k < 6; k++) { ctx.fillStyle = k % 2 ? '#F4F0FF' : '#E879F9'; ctx.fillRect(x + k * 18, 40, 18, 22); }
        ctx.fillStyle = '#4A2A4E'; ctx.fillRect(x, 110, 108, 26);
        for (let k = 0; k < 7; k++) { ctx.fillStyle = ['#F472B6', '#C4B5FD', '#F4F0FF'][k % 3]; ctx.beginPath(); ctx.arc(x + 10 + k * 14, 106, 6, 0, Math.PI * 2); ctx.fill(); }
      }
      ctx.fillStyle = '#FFE8DA'; for (let i = 0; i < 16; i++) { ctx.beginPath(); ctx.arc(16 + i * 32, 22 + Math.sin(i) * 4, 4, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.fillStyle = 'rgba(0,0,0,.18)'; for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
  }).tex;
}

// Le toit : dalle, acrotère, climatiseurs, conduits, antenne, et un liseré néon sur les quatre bords, qui s'allume
// quand le lieu a une tâche (son matériau lui est propre, voir setOccupied).
function roof(g, L, accent) {
  const { w, d, h } = L, W = w + 0.3, D = d + 0.3;
  place(block(W, 0.2, D, '#2B2838'), g, 0, h + 0.1, 0);
  for (const s of [-1, 1]) {
    place(block(W, 0.3, 0.12, '#3B3850'), g, 0, h + 0.35, s * (D / 2 - 0.06));
    place(block(0.12, 0.3, D, '#3B3850'), g, s * (W / 2 - 0.06), h + 0.35, 0);
  }
  for (const [dx, dz] of [[-w * 0.22, -d * 0.15], [w * 0.12, -d * 0.22], [w * 0.28, d * 0.12]]) {
    place(block(0.9, 0.55, 0.62, '#4A4658'), g, dx, h + 0.48, dz);
    for (const o of [-0.2, 0.2]) place(cyl(0.2, 0.2, 0.03, '#1A1824', 14), g, dx + o, h + 0.77, dz);
  }
  for (const [dx, dz, ch] of [[-w * 0.38, d * 0.25, 0.7], [-w * 0.33, d * 0.32, 0.45]]) place(cyl(0.1, 0.1, ch, '#6B6680', 10), g, dx, h + 0.2 + ch / 2, dz);
  place(cyl(0.025, 0.035, 1.7, STEEL, 6), g, -W / 2 + 0.35, h + 1.05, -D / 2 + 0.35);
  place(block(0.08, 0.08, 0.08, LILAC, neon(LILAC, 2)), g, -W / 2 + 0.35, h + 1.92, -D / 2 + 0.35);
  const rim = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.25, roughness: 0.5 });
  for (const [sw, sd, x, z] of [[W, 0.06, 0, D / 2 - 0.02], [W, 0.06, 0, -D / 2 + 0.02], [0.06, D, W / 2 - 0.02, 0], [0.06, D, -W / 2 + 0.02, 0]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sw, 0.05, sd), rim);
    m.position.set(x, h + 0.52, z);
    m.userData.noMerge = true;
    g.add(m);
  }
  return rim;
}

// Un bâtiment de lieu, dans son repère (sa façade et sa vitrine du côté +z, vers la rue).
function building(scene, cell) {
  const L = LIEUX[cell], { id, w, d, h } = L, accent = ACCENTS[id];
  const g = new THREE.Group();
  g.position.set(L.x, 0, L.z);
  g.rotation.y = L.rot;
  g.userData.cell = cell;
  scene.add(g);
  // Le volume, son socle et sa corniche.
  place(block(w, h, d, WALL), g, 0, h / 2, 0);
  place(block(w + 0.08, 0.25, d + 0.08, '#1E1C28'), g, 0, 0.125, 0);
  place(block(w + 0.2, 0.18, d + 0.2, '#2A2738'), g, 0, h - 0.09, 0);
  // La devanture : vitrine (la vitre change selon qu'on y travaille ou non), montants, porte vitrée, enseigne.
  const fz = d / 2, doorW = 1.1, vx0 = -w / 2 + 0.4, vx1 = w / 2 - 0.55 - doorW, vy0 = 0.35, vy1 = Math.min(2.55, h - 0.85);
  const glass = new THREE.MeshStandardMaterial({ color: '#121018', roughness: 0.08, metalness: 0.75, emissive: '#FFFFFF', emissiveMap: shopTex(id), emissiveIntensity: 0 });
  const vit = new THREE.Mesh(new THREE.PlaneGeometry(vx1 - vx0, vy1 - vy0), glass);
  vit.position.set((vx0 + vx1) / 2, (vy0 + vy1) / 2, fz + 0.02);
  vit.userData.noMerge = true;
  g.add(vit);
  place(block(vx1 - vx0 + 0.16, 0.1, 0.12, DARK), g, (vx0 + vx1) / 2, vy0 - 0.05, fz + 0.04);
  place(block(vx1 - vx0 + 0.16, 0.12, 0.12, DARK), g, (vx0 + vx1) / 2, vy1 + 0.06, fz + 0.04);
  const n = Math.max(2, Math.round((vx1 - vx0) / 1.4));
  for (let i = 0; i <= n; i++) place(block(0.07, vy1 - vy0, 0.08, DARK), g, vx0 + ((vx1 - vx0) * i) / n, (vy0 + vy1) / 2, fz + 0.04);
  const dx = w / 2 - 0.4 - doorW / 2;
  const door = new THREE.Mesh(new THREE.PlaneGeometry(doorW - 0.1, 2.2), glass);
  door.position.set(dx, 1.1, fz + 0.02);
  door.userData.noMerge = true;
  g.add(door);
  for (const sx of [-1, 1]) place(block(0.07, 2.3, 0.08, DARK), g, dx + sx * doorW / 2, 1.15, fz + 0.04);
  place(block(doorW + 0.07, 0.08, 0.08, DARK), g, dx, 2.27, fz + 0.04);
  place(block(0.03, 0.4, 0.04, STEEL), g, dx - doorW / 2 + 0.18, 1.1, fz + 0.06);
  // L'enseigne au-dessus de la devanture, au nom du lieu.
  const bandY = vy1 + 0.48;
  place(block(w - 0.3, 0.62, 0.12, DARK), g, 0, bandY, fz + 0.06);
  signPlane(g, neonTex(NAMES[id], accent, { w: 512, h: 128 }).tex, Math.min(w - 0.6, 3.6), 0.5, -0.2, bandY, fz + 0.13);
  const nameSign = g.children[g.children.length - 1].material;
  // « OUVERT » dans un coin de la vitrine : allumé seulement quand on y travaille.
  const open = signPlane(g, neonTex('OUVERT', '#F4F0FF', { w: 256, h: 64 }).tex, 0.8, 0.2, vx0 + 0.6, vy1 - 0.3, fz + 0.035);
  const openSign = g.children[g.children.length - 1];
  openSign.visible = false;
  // Un auvent rayé (bar à nouilles, marché), sinon un bandeau lumineux sous l'enseigne.
  if (id === 'nouilles' || id === 'marche') {
    for (let i = 0; i < 10; i++) {
      const sw = (w - 0.2) / 10;
      place(block(sw, 0.03, 0.9, i % 2 ? WHITE : accent), g, -w / 2 + 0.1 + sw * (i + 0.5), vy1 + 0.1, fz + 0.45).rotation.x = 0.32;
    }
  } else place(block(vx1 - vx0, 0.03, 0.05, accent, { shadow: false, ...neon(accent, 1.8) }), g, (vx0 + vx1) / 2, vy1 + 0.16, fz + 0.1);
  // Les côtés : tag et affiches à gauche, climatiseur, gouttière et porte de service à droite ; derrière, climatiseurs.
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(d - 0.6, 3.2), 1.5), new THREE.MeshStandardMaterial({ map: graffitiTex(cell + 1).tex, transparent: true, roughness: 0.9 }));
  tag.position.set(-w / 2 - 0.01, 1.3, 0);
  tag.rotation.y = -Math.PI / 2;
  g.add(tag);
  for (const [k, z] of [[cell, -d * 0.3], [cell + 3, d * 0.28]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.7), new THREE.MeshStandardMaterial({ map: posterTex(k).tex, roughness: 0.9 }));
    p.position.set(-w / 2 - 0.012, 1.7, z);
    p.rotation.y = -Math.PI / 2;
    g.add(p);
  }
  acUnit(g, w / 2 + 0.2, h - 1.0, -d * 0.2, Math.PI / 2);
  place(block(0.1, h, 0.1, '#4A4560'), g, w / 2 + 0.06, h / 2, d / 2 - 0.25);
  place(block(0.06, 2.1, 0.9, '#24213A'), g, w / 2 + 0.03, 1.05, -d * 0.05);
  acUnit(g, -w * 0.2, h - 1.1, -d / 2 - 0.2, Math.PI);
  acUnit(g, w * 0.25, 1.6, -d / 2 - 0.2, Math.PI);
  const rim = roof(g, L, accent);
  return { g, glass, openSign, openMat: open, nameSign, rim, accent, L };
}

// Construit les quatre bâtiments. La lampe de chaque lieu reste à la racine de la scène (cacher une lumière ferait
// recompiler les matériaux) : devant la vitrine ouverte dans la ville, dans la pièce une fois entré (decor.js).
const shells = [];
export function buildShells(scene) {
  shells.length = 0;
  LIEUX.forEach((L, cell) => {
    const b = building(scene, cell);
    mergeStatic(b.g);
    b.g.userData.noMerge = true;
    const spill = [L.x + Math.sin(L.rot) * (L.d / 2 + 1.3), 2.2, L.z + Math.cos(L.rot) * (L.d / 2 + 1.3), SPILL[L.id], 5];
    const lamp = new THREE.PointLight(spill[3], 0, 9, 1.6);
    lamp.position.set(spill[0], spill[1], spill[2]);
    lamp.userData.power = spill[4];
    scene.add(lamp);
    shells.push({ cell, group: b.g, glass: b.glass, openSign: b.openSign, nameSign: b.nameSign, rim: b.rim, lamp, light: spill, open: false, k: 0 });
  });
  return shells;
}

// Les lieux qui ont une tâche : le liseré du toit s'allume.
export function setOccupied(cells) {
  for (const s of shells) s.rim.emissiveIntensity = cells.has(s.cell) ? 2.2 : 0.25;
}
// Les lieux où quelqu'un travaille : leur vitrine s'ouvre (animateShells).
export function setWorking(cells) {
  for (const s of shells) s.open = cells.has(s.cell);
}

// À chaque image, dans la ville : les vitrines s'allument ou s'éteignent doucement, avec la lumière sur le trottoir.
// Fermée, la vitrine laisse deviner la boutique éteinte derrière la vitre, et l'enseigne baisse.
export function animateShells(t, dt, nightK) {
  for (const s of shells) {
    const target = s.open ? 1 : 0;
    s.k += (target - s.k) * Math.min(1, dt * 2.2);
    if (Math.abs(target - s.k) < 0.002) s.k = target;
    s.glass.emissiveIntensity = 0.07 + s.k * 0.98;
    s.nameSign.opacity = 0.4 + s.k * 0.6;
    s.openSign.visible = s.k > 0.5;
    s.lamp.intensity = s.lamp.userData.power * s.k * nightK;
  }
}
