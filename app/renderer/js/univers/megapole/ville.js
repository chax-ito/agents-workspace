// La ville autour des lieux, d'après le plan (plan.js) : « Les Deux Rives ». Un boulevard en diagonale qui passe le
// canal sur un pont, la rue du Métro qui tourne au carrefour, la rue de l'Est, une ruelle, la place des Quais ouverte
// sur l'eau, le square du Canal (un jardin public : pelouses, fontaine, bancs). Le sol mouillé est peint d'un seul tenant (chaussées, marquages, passages piétons,
// place, quais, usure : rustines, fissures, taches d'huile, grilles d'égout, détritus dans les caniveaux) ; une vraie
// bordure de trottoir le suit. Les immeubles suivent leurs rues, chacun de son type (bureaux, logements, brique,
// bandeaux, hôtel, ancien), avec un commerce au rez-de-chaussée, des climatiseurs aux façades et leurs descentes
// d'eau ; quelques enseignes, un grand écran, un hologramme sur un toit ; la bouche de métro, ton banc sur la place (le
// chef), un mobilier urbain à l'échelle, les poubelles qui débordent et les sacs entassés, les poteaux électriques et
// leurs câbles, la ruelle et son chat, une carriole de brochettes, deux terrains vagues derrière leurs palissades ; le
// viaduc de briques du train aérien derrière la place et les lieux, ses arches occupées, la gare du carrefour et le pont
// en treillis sur le canal ; et ce qui bouge : deux rames qui s'arrêtent en gare, quelques voitures dans leur voie. Le
// canal lui-même (l'eau, les quais, les ponts, la péniche) est dans canal.js.
// Les lueurs (halos, faisceaux, reflets, flaques de lumière, hologramme) sont listées ici et dessinées par effets.js ;
// seules quelques lampes éclairent vraiment (chaque vraie lumière coûte sur toute l'image). Les quatre lieux, eux,
// sont des bâtiments à part (lieux.js).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';
import { place, cyl, label, mat, rng, canvasTexture, bakeMerge } from '../../kit.js';
import {
  ROADS, GROUND, RAIL, RAIL_GAPS, RAIL_PIECES, PLAZA, SQUARE, PARK, BENCH, METRO, TOWERS, LIEUX, SERVICES, HOARDINGS, CANAL, B_EDGE, BU0,
  segments, at, ub, sOn, rEast, corners, toWorld, railLine, roadLength, inGround, P, UV, rotUV,
} from './plan.js';
import { buildCanal } from './canal.js';
import { VIOLET, ROSE, MAGENTA, LILAC, WHITE, PEACH, neonTex, facadeTex, shopfrontTex, shopUV, SHOPS, graffitiTex, posterWallTex, billboard, trainTex, dotTex, archTex, hallTex } from './peintures.js';
import {
  block, neon, signPlane, lamp, bench, tree, vending, bin, dumpster, crates, scooter, car, carLength, fireEscape, cables, blade,
  railing, cat, busStop, waterTower, roofTank, hvac, stairHut, acUnit, downpipe, trashBags, cardboard, wheelieBin, utilityPole,
  cctv, cabinet, foodCart, lantern, DARK, STEEL,
} from './mobilier.js';
import { newDesk } from './postes.js';

const V3 = THREE.Vector3;
const v3 = ([x, z], y = 0) => new V3(x, y, z);
// Côté gauche (+1) ou droit (-1) d'une rue : la rotation d'un objet tourné vers la chaussée.
const towardRoad = (p, side) => Math.atan2(-side * p.nx, -side * p.nz);

// Où se croisent deux rues (première intersection de leurs lignes médianes).
const EPS = 1e-6;
function crossing(ka, kb) {
  for (const a of segments(ka)) for (const b of segments(kb)) {
    const den = a.ux * b.uz - a.uz * b.ux;
    if (Math.abs(den) < 1e-6) continue;
    const dx = b.ax - a.ax, dz = b.az - a.az;
    const t = (dx * b.uz - dz * b.ux) / den, u = (dx * a.uz - dz * a.ux) / den;
    // Une petite tolérance : la rue du Métro coude pile sur l'axe du boulevard, le croisement tombe donc au bout d'un
    // segment, et Firefox n'arrondit pas sin et cos comme Chromium (sans elle, il ne le trouvait pas).
    if (t >= -EPS && t <= a.L + EPS && u >= -EPS && u <= b.L + EPS) return { x: a.ax + a.ux * t, z: a.az + a.uz * t, sa: a.s0 + t, sb: b.s0 + u };
  }
  return null;
}
// Les deux carrefours du boulevard : avec la rue du Métro (le grand) et avec la rue de l'Est.
const JUNCTION = crossing('B', 'R'), JUNCTION_E = crossing('B', 'E');
const JUNCTIONS = [{ ...JUNCTION, key: 'R', r: 4.9 }, { ...JUNCTION_E, key: 'E', r: 4.4 }];
// Les passages piétons (abscisse le long de leur rue), de part et d'autre de chaque carrefour.
const around = (s, d) => [s - d, s + d];
const CROSSWALKS = {
  B: [...around(JUNCTION.sa, ROADS.R.w / 2 + ROADS.R.walk + 1.2), ...around(JUNCTION_E.sa, ROADS.E.w / 2 + ROADS.E.walk + 1.2)],
  R: around(JUNCTION.sb, B_EDGE + 1.4),
  E: around(JUNCTION_E.sb, B_EDGE + 1.4),
};
const inJunction = (x, z, margin = 0) => JUNCTIONS.some((j) => Math.hypot(x - j.x, z - j.z) < j.r + margin);
// Les rues à chaussée (la ruelle à part) et toutes les rues.
const STREETS = ['B', 'R', 'E'], ALL = ['A', 'B', 'R', 'E'];

// ---------- Le sol ----------
// Un seul plan peint pour toute la ville, percé à l'endroit de la bouche de métro et du canal. La toile est alignée sur
// le boulevard (comme le sol peint) ; on y dessine en coordonnées de la ville, la toile tournée d'autant (orient).
const PPM = 32;
// Le rectangle de la ville qui couvre le sol peint (pour les motifs qui suivent les axes x et z).
const GB = (() => { const xs = GROUND.corners.map((c) => c[0]), zs = GROUND.corners.map((c) => c[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }; })();
// Tourne la toile : un point (x, z) de la ville, en pixels (x · ppm, z · ppm), tombe à sa place sur le sol peint.
function orient(ctx, ppm) {
  const [ux, uz] = P(1, 0), [nx, nz] = P(0, 1);
  ctx.setTransform(ux, -nx, uz, -nz, -GROUND.u0 * ppm, GROUND.v1 * ppm);
}
function groundTexture() {
  const G = GB, W = Math.round((GROUND.u1 - GROUND.u0) * PPM), H = Math.round((GROUND.v1 - GROUND.v0) * PPM);
  return canvasTexture(W, H, (ctx) => {
    const r = rng(11);
    orient(ctx, PPM);
    const X = (x) => x * PPM, Z = (z) => z * PPM;
    const path = (pts) => { ctx.beginPath(); pts.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z)))); ctx.closePath(); };
    const fill = (pts, color) => { path(pts); ctx.fillStyle = color; ctx.fill(); };
    const speckle = (x0, z0, x1, z1, n, colors, size = 2) => {
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = colors[Math.floor(r() * colors.length)];
        ctx.fillRect(X(x0 + r() * (x1 - x0)), Z(z0 + r() * (z1 - z0)), size, size);
      }
    };
    const clipped = (pts, draw) => { ctx.save(); path(pts); ctx.clip(); draw(); ctx.restore(); };
    const band = (g, h) => [[g.ax + g.nx * h, g.az + g.nz * h], [g.bx + g.nx * h, g.bz + g.nz * h], [g.bx - g.nx * h, g.bz - g.nz * h], [g.ax - g.nx * h, g.az - g.nz * h]];
    // Des grains sur une bande de rue (tronçon g, demi-largeur h), répartis sur sa surface.
    const speckleBand = (g, h, perM2, colors, size = 2) => {
      for (let i = 0, n = Math.round(g.L * 2 * h * perM2); i < n; i++) {
        const k = r() * g.L, o = (r() * 2 - 1) * h;
        ctx.fillStyle = colors[Math.floor(r() * colors.length)];
        ctx.fillRect(X(g.ax + g.ux * k + g.nx * o), Z(g.az + g.uz * k + g.nz * o), size, size);
      }
    };
    // Le repère du boulevard : un polygone [u, v] dans la ville.
    const uvPoly = (list) => list.map(([u, v]) => P(u, v));
    const bbox = (pts) => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
    // Un rectangle de lx × lz mètres centré en (x, z), tourné comme la direction (ux, uz) de sa rue.
    const oriented = (x, z, ux, uz, lx, lz, color) => {
      ctx.save(); ctx.translate(X(x), Z(z)); ctx.rotate(Math.atan2(uz, ux));
      ctx.fillStyle = color; ctx.fillRect(-lx * PPM / 2, -lz * PPM / 2, lx * PPM, lz * PPM); ctx.restore();
    };
    // Les trottoirs partout (dalles de 50 cm).
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#3E3B4C'; ctx.fillRect(0, 0, W, H); ctx.restore();
    ctx.strokeStyle = 'rgba(20, 18, 30, .55)'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = Math.floor(G.x0); x <= G.x1; x += 0.5) { ctx.moveTo(X(x), Z(G.z0)); ctx.lineTo(X(x), Z(G.z1)); }
    for (let z = Math.floor(G.z0); z <= G.z1; z += 0.5) { ctx.moveTo(X(G.x0), Z(z)); ctx.lineTo(X(G.x1), Z(z)); }
    ctx.stroke();
    speckle(G.x0, G.z0, G.x1, G.z1, 90000, ['#4A475A', '#34313F', '#454256'], 3);
    // Quelques dalles cassées ou remplacées (plus claires, plus sombres).
    for (let i = 0; i < 480; i++) {
      const x = Math.floor(G.x0) + Math.floor(r() * (G.x1 - G.x0) * 2) / 2, z = Math.floor(G.z0) + Math.floor(r() * (G.z1 - G.z0) * 2) / 2;
      ctx.fillStyle = r() < 0.5 ? 'rgba(10, 8, 18, .22)' : 'rgba(120, 116, 140, .12)';
      ctx.fillRect(X(x) + 1, Z(z) + 1, 0.5 * PPM - 2, 0.5 * PPM - 2);
    }
    // Les quais du canal : de grandes dalles de pierre dans le sens de l'eau, la margelle claire au bord, et l'eau
    // (sous le pont du boulevard, la chaussée la recouvre ; ailleurs, le sol est percé).
    const [q0, q1] = CANAL.quays, [w0, w1] = CANAL.water, V0 = GROUND.v0 - 1, V1 = GROUND.v1 + 1;
    for (const [a, b] of [[q0, w0], [w1, q1]]) {
      const quay = uvPoly([[a, V0], [b, V0], [b, V1], [a, V1]]);
      fill(quay, '#4B4757');
      clipped(quay, () => {
        ctx.strokeStyle = 'rgba(22, 20, 32, .6)'; ctx.lineWidth = 2;
        ctx.beginPath();
        for (let v = V0; v < V1; v += 1.2) { const [x0, z0] = P(a, v), [x1, z1] = P(b, v); ctx.moveTo(X(x0), Z(z0)); ctx.lineTo(X(x1), Z(z1)); }
        for (const u of [a + (b - a) / 2]) { const [x0, z0] = P(u, V0), [x1, z1] = P(u, V1); ctx.moveTo(X(x0), Z(z0)); ctx.lineTo(X(x1), Z(z1)); }
        ctx.stroke();
      });
      for (let i = 0; i < 2600; i++) { const [x, z] = P(a + r() * (b - a), V0 + r() * (V1 - V0)); ctx.fillStyle = ['#56526A', '#3E3B4C', '#5E5A70'][i % 3]; ctx.fillRect(X(x), Z(z), 3, 3); }
    }
    for (const u of [w0, w1]) { const k = u < CANAL.u ? -1 : 1; fill(uvPoly([[u + k * 0.36, V0], [u, V0], [u, V1], [u + k * 0.36, V1]]), '#6E6A80'); }
    fill(uvPoly([[w0, V0], [w1, V0], [w1, V1], [w0, V1]]), '#120F22');
    // Les chaussées (et la ruelle, en béton sale), coudes arrondis.
    const asphalt = (key) => (ROADS[key].alley ? '#34313E' : '#211F2B');
    for (const key of ALL) {
      const road = ROADS[key];
      for (const g of segments(key)) {
        fill(band(g, road.w / 2), asphalt(key));
        speckleBand(g, road.w / 2, 30, road.alley ? ['#2A2833', '#403D4B', '#26242E'] : ['#2C2938', '#1A1823', '#2A2735', '#33303F'], 2);
      }
      for (const [x, z] of road.pts.slice(1, -1)) { ctx.fillStyle = asphalt(key); ctx.beginPath(); ctx.arc(X(x), Z(z), (road.w / 2) * PPM, 0, Math.PI * 2); ctx.fill(); }
    }
    // Bordures de trottoir le long des chaussées (en relief : curbs), puis les carrefours repeints par-dessus.
    ctx.strokeStyle = '#6A6680'; ctx.lineWidth = 4;
    for (const key of STREETS) for (const g of segments(key)) for (const s of [-1, 1]) {
      const h = s * ROADS[key].w / 2;
      ctx.beginPath(); ctx.moveTo(X(g.ax + g.nx * h), Z(g.az + g.nz * h)); ctx.lineTo(X(g.bx + g.nx * h), Z(g.bz + g.nz * h)); ctx.stroke();
    }
    for (const J of JUNCTIONS) {
      ctx.save();
      ctx.beginPath(); ctx.arc(X(J.x), Z(J.z), J.r * PPM, 0, Math.PI * 2); ctx.clip();
      for (const key of ['B', J.key]) for (const g of segments(key)) fill(band(g, ROADS[key].w / 2), '#211F2B');
      speckle(J.x - J.r, J.z - J.r, J.x + J.r, J.z + J.r, 1500, ['#2C2938', '#1A1823', '#33303F'], 2);
      ctx.restore();
    }
    // L'usure de la chaussée : rustines d'enrobé, fissures, taches d'huile au milieu des voies, traces de pneus.
    for (const key of STREETS) {
      const road = ROADS[key], L = roadLength(key);
      for (let i = 0; i < Math.round(L / 8); i++) {
        const p = at(key, r() * L, (r() - 0.5) * (road.w - 1));
        oriented(p.x, p.z, p.ux, p.uz, 1.2 + r() * 2.5, 0.6 + r() * 1.0, r() < 0.5 ? '#2A2833' : '#1A1822');
      }
      for (let i = 0; i < Math.round(L / 2.2); i++) {
        const side = r() < 0.5 ? -1 : 1, p = at(key, r() * L, side * road.w * 0.25 + (r() - 0.5) * 0.3);
        ctx.fillStyle = `rgba(8, 6, 14, ${0.25 + r() * 0.3})`;
        ctx.beginPath(); ctx.ellipse(X(p.x), Z(p.z), (0.15 + r() * 0.35) * PPM, (0.1 + r() * 0.2) * PPM, r() * 3, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.strokeStyle = 'rgba(8, 6, 14, .5)'; ctx.lineWidth = 1.5;
    for (let i = 0; i < 170; i++) {
      let x = G.x0 + r() * (G.x1 - G.x0), z = G.z0 + r() * (G.z1 - G.z0);
      ctx.beginPath(); ctx.moveTo(X(x), Z(z));
      for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 0.9; z += (r() - 0.5) * 0.9; ctx.lineTo(X(x), Z(z)); }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(6, 4, 10, .35)'; ctx.lineWidth = 0.16 * PPM;
    for (const J of JUNCTIONS) for (let i = 0; i < 4; i++) {
      const a = r() * Math.PI * 2;
      ctx.beginPath(); ctx.arc(X(J.x + Math.cos(a) * 1.5), Z(J.z + Math.sin(a) * 1.5), (2 + r() * 2) * PPM, a, a + 0.9 + r() * 0.6); ctx.stroke();
    }
    // Marquages : ligne médiane en tirets (sauf aux carrefours), passages piétons de part et d'autre des carrefours.
    const paint = 'rgba(232, 228, 245, .75)';
    const dash = (cx, cz, ux, uz, len, wid) => oriented(cx, cz, ux, uz, len, wid, paint);
    for (const key of STREETS) {
      const L = roadLength(key);
      for (let s = 0.8; s < L; s += 2.4) {
        const p = at(key, s);
        if (inJunction(p.x, p.z, 1.2)) continue;
        dash(p.x, p.z, p.ux, p.uz, 1.4, 0.1);
      }
    }
    const zebra = (key, s) => {
      const road = ROADS[key], p = at(key, s);
      for (let o = -road.w / 2 + 0.35; o < road.w / 2 - 0.2; o += 0.7) dash(p.x + p.nx * o, p.z + p.nz * o, p.ux, p.uz, 1.1, 0.42);
      // Les dalles podotactiles au bout du passage, sur chaque trottoir.
      for (const side of [-1, 1]) {
        const q = at(key, s, side * (road.w / 2 + 0.35));
        oriented(q.x, q.z, q.ux, q.uz, 1.1, 0.5, '#5E5A70');
        ctx.fillStyle = '#7A7690';
        for (let a = -0.45; a <= 0.45; a += 0.15) for (let b = -0.18; b <= 0.18; b += 0.12) ctx.fillRect(X(q.x + q.ux * a + q.nx * b) - 1.5, Z(q.z + q.uz * a + q.nz * b) - 1.5, 3, 3);
      }
    };
    for (const key of STREETS) CROSSWALKS[key].forEach((s) => zebra(key, s));
    // Les lignes d'arrêt avant les passages, une flèche au sol dans la rue, « BUS » devant l'abribus.
    for (const [key, s, side] of [['R', CROSSWALKS.R[0] - 1.2, -1], ['B', CROSSWALKS.B[0] - 1.2, -1], ['B', CROSSWALKS.B[1] + 1.2, 1]]) {
      const p = at(key, s, side * ROADS[key].w / 4);
      oriented(p.x, p.z, p.nx, p.nz, ROADS[key].w / 2 - 0.2, 0.25, paint);
    }
    const arrow = (key, s, off) => {
      const p = at(key, s, off);
      ctx.save(); ctx.translate(X(p.x), Z(p.z)); ctx.rotate(Math.atan2(p.uz, p.ux)); ctx.scale(PPM, PPM);
      ctx.fillStyle = paint; ctx.beginPath();
      ctx.moveTo(-1.2, -0.08); ctx.lineTo(0.3, -0.08); ctx.lineTo(0.3, -0.28); ctx.lineTo(0.9, 0); ctx.lineTo(0.3, 0.28); ctx.lineTo(0.3, 0.08); ctx.lineTo(-1.2, 0.08);
      ctx.closePath(); ctx.fill(); ctx.restore();
    };
    arrow('R', CROSSWALKS.R[0] - 4, -ROADS.R.w / 4);
    arrow('B', CROSSWALKS.B[0] - 5, -ROADS.B.w / 4);
    {
      const p = ub(BUS_U, -ROADS.B.w / 4);
      ctx.save(); ctx.translate(X(p.x), Z(p.z)); ctx.rotate(Math.atan2(p.uz, p.ux) + Math.PI / 2);
      ctx.fillStyle = paint; ctx.font = `bold ${Math.round(0.8 * PPM)}px "Segoe UI", system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('BUS', 0, 0); ctx.restore();
    }
    // La ruelle : sa rigole centrale.
    ctx.strokeStyle = '#1E1C26'; ctx.lineWidth = 0.14 * PPM;
    ctx.beginPath(); ROADS.A.pts.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z)))); ctx.stroke();
    // La place : grandes dalles claires, alignées sur le boulevard ; le square, ses dalles.
    const gB = segments('B')[0];
    const slabs = (poly, base, step, colors) => {
      fill(poly, base);
      clipped(poly, () => {
        ctx.strokeStyle = 'rgba(25, 22, 36, .6)'; ctx.lineWidth = 2;
        const [x0, z0, x1, z1] = bbox(poly);
        ctx.save(); ctx.translate(X((x0 + x1) / 2), Z((z0 + z1) / 2)); ctx.rotate(Math.atan2(gB.uz, gB.ux));
        ctx.beginPath();
        for (let k = -30; k <= 30; k += step) { ctx.moveTo(k * PPM, -30 * PPM); ctx.lineTo(k * PPM, 30 * PPM); ctx.moveTo(-30 * PPM, k * PPM); ctx.lineTo(30 * PPM, k * PPM); }
        ctx.stroke(); ctx.restore();
        speckle(x0, z0, x1, z1, 7000, colors, 3);
      });
    };
    slabs(PLAZA, '#4A4659', 0.9, ['#55506A', '#3F3B4E']);
    // Le square du Canal (plan.js : PARK) : des pelouses (l'herbe, ses touffes, des taches de terre usée) ; dessus,
    // les allées en stabilisé clair (la diagonale, celle du boulevard), l'entrée pavée près du carrefour, la placette
    // pavée en rond autour de la fontaine (joints concentriques et rayons), la promenade dallée le long du quai, les
    // massifs de fleurs ; des bordures claires.
    {
      const K = PARK, F = K.fountain, [fx, fz] = P(F.u, F.v);
      fill(SQUARE, '#2B372C');
      const [x0, z0, x1, z1] = bbox(SQUARE);
      clipped(SQUARE, () => {
        speckle(x0, z0, x1, z1, 26000, ['#34432F', '#25302A', '#3A4A35', '#2E3C2E', '#41523B'], 3);
        for (let i = 0; i < 26; i++) {
          const [x, z] = P(K.prom[0] - r() * 10, -B_EDGE - r() * (B_EDGE - GROUND.v0));
          ctx.fillStyle = `rgba(${r() < 0.5 ? '58, 50, 44' : '20, 26, 22'}, ${0.25 + r() * 0.25})`;
          ctx.beginPath(); ctx.ellipse(X(x), Z(z), (0.3 + r() * 0.8) * PPM, (0.2 + r() * 0.5) * PPM, r() * 3, 0, Math.PI * 2); ctx.fill();
        }
      });
      const bandUV = (a, b, w) => { const du = b[0] - a[0], dv = b[1] - a[1], L = Math.hypot(du, dv), nu = (-dv / L) * (w / 2), nv = (du / L) * (w / 2); return uvPoly([[a[0] + nu, a[1] + nv], [b[0] + nu, b[1] + nv], [b[0] - nu, b[1] - nv], [a[0] - nu, a[1] - nv]]); };
      const surface = (poly, base, colors, perM2 = 45) => {
        fill(poly, base);
        const [a0, b0, a1, b1] = bbox(poly);
        clipped(poly, () => speckle(a0, b0, a1, b1, Math.round((a1 - a0) * (b1 - b0) * perM2), colors, 2));
      };
      const border = (poly) => { path(poly); ctx.strokeStyle = '#77718A'; ctx.lineWidth = 3; ctx.stroke(); };
      const GRAVEL = ['#6E6774', '#544E5C', '#7A7480', '#5E5866'];
      const diag = bandUV(K.gate, K.end, K.pathW), nord = bandUV([K.nord.u, -B_EDGE], [K.nord.u, F.v + F.plaza - 0.3], K.nord.w);
      const entrance = uvPoly(K.entrance);
      const prom = uvPoly([[K.prom[0], -B_EDGE], [K.prom[1], -B_EDGE], [K.prom[1], GROUND.v0], [K.prom[0], GROUND.v0]]);
      for (const q of [diag, nord]) { surface(q, '#615A68', GRAVEL); border(q); }
      surface(entrance, '#56506A', ['#5E5872', '#4A4560']); border(entrance);
      // La placette : un disque pavé, ses joints en cercles et en rayons, sa bordure.
      const disc = (rad) => { ctx.beginPath(); ctx.arc(X(fx), Z(fz), rad * PPM, 0, Math.PI * 2); };
      disc(F.plaza); ctx.fillStyle = '#58526B'; ctx.fill();
      ctx.save(); disc(F.plaza); ctx.clip();
      speckle(fx - F.plaza, fz - F.plaza, fx + F.plaza, fz + F.plaza, 1600, ['#625C76', '#4C4760', '#6A6480'], 2);
      ctx.strokeStyle = 'rgba(28, 24, 40, .55)'; ctx.lineWidth = 2;
      for (let rad = F.rim + 0.35; rad < F.plaza; rad += 0.45) { disc(rad); ctx.stroke(); }
      ctx.beginPath();
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 16) { ctx.moveTo(X(fx + Math.cos(a) * F.rim), Z(fz + Math.sin(a) * F.rim)); ctx.lineTo(X(fx + Math.cos(a) * F.plaza), Z(fz + Math.sin(a) * F.plaza)); }
      ctx.stroke(); ctx.restore();
      disc(F.plaza); ctx.strokeStyle = '#77718A'; ctx.lineWidth = 4; ctx.stroke();
      // La promenade : les dalles du quai, en travers.
      surface(prom, '#4B4757', ['#56526A', '#3E3B4C'], 30);
      clipped(prom, () => {
        ctx.strokeStyle = 'rgba(22, 20, 32, .6)'; ctx.lineWidth = 2; ctx.beginPath();
        for (let v = GROUND.v0; v < -B_EDGE; v += 1.2) { const [a0, b0] = P(K.prom[0], v), [a1, b1] = P(K.prom[1], v); ctx.moveTo(X(a0), Z(b0)); ctx.lineTo(X(a1), Z(b1)); }
        ctx.stroke();
      });
      border(uvPoly([[K.prom[0], -B_EDGE], [K.prom[0] + 0.001, -B_EDGE], [K.prom[0] + 0.001, GROUND.v0], [K.prom[0], GROUND.v0]]));
      // Les massifs : la terre, sous les fleurs (en relief : park).
      for (const b of K.beds) { const [x, z] = P(b.u, b.v); ctx.beginPath(); ctx.arc(X(x), Z(z), (b.r + 0.15) * PPM, 0, Math.PI * 2); ctx.fillStyle = '#2A2329'; ctx.fill(); }
    }
    // Les terrains vagues : de la terre, des gravats.
    for (const h of HOARDINGS) {
      const c = corners(h);
      fill(c, '#2C2832');
      const [x0, z0, x1, z1] = bbox(c);
      clipped(c, () => speckle(x0, z0, x1, z1, 2500, ['#3A3440', '#24202A', '#4A4250', '#5A5260'], 4));
    }
    // Sous ton banc, une dalle sombre usée par les pieds.
    ctx.fillStyle = 'rgba(20, 18, 28, .35)';
    ctx.beginPath(); ctx.ellipse(X(BENCH.x + Math.sin(BENCH.rot) * 0.5), Z(BENCH.z + Math.cos(BENCH.rot) * 0.5), 1.0 * PPM, 0.55 * PPM, -BENCH.rot, 0, Math.PI * 2); ctx.fill();
    // Sous les bâtiments, leur dalle ; autour de la bouche de métro, des dalles sombres.
    const SVC = Object.values(SERVICES);
    for (const b of [...LIEUX, ...TOWERS, ...RAIL_PIECES, ...SVC]) fill(corners({ ...b, w: b.w + 0.3, d: b.d + 0.3 }), '#2B2836');
    fill(corners({ ...METRO, w: METRO.w + 0.7, d: METRO.d + 0.7 }), '#2B2836');
    // Le pied des murs : la crasse et l'eau qui stagne.
    for (const b of [...LIEUX, ...TOWERS, ...RAIL_PIECES, ...SVC]) {
      path(corners({ ...b, w: b.w + 0.9, d: b.d + 0.9 }));
      ctx.strokeStyle = 'rgba(14, 12, 22, .35)'; ctx.lineWidth = 0.35 * PPM; ctx.stroke();
    }
    // Plaques d'égout ; grilles d'avaloir le long des bordures.
    for (const [x, z] of VENTS) {
      ctx.fillStyle = '#1A1822'; ctx.beginPath(); ctx.arc(X(x), Z(z), 0.36 * PPM, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#4A4658'; ctx.lineWidth = 3;
      for (let k = 0.1; k < 0.36; k += 0.08) { ctx.beginPath(); ctx.arc(X(x), Z(z), k * PPM, 0, Math.PI * 2); ctx.stroke(); }
    }
    for (const key of STREETS) {
      const road = ROADS[key], L = roadLength(key);
      for (let s = 3; s < L; s += 9.5) for (const side of [-1, 1]) {
        const p = at(key, s + side * 2.2, side * (road.w / 2 - 0.2));
        if (inJunction(p.x, p.z, 0.5) || onBridge(p.x, p.z)) continue;
        oriented(p.x, p.z, p.ux, p.uz, 0.7, 0.32, '#16141C');
        for (let k = -0.28; k <= 0.28; k += 0.08) oriented(p.x + p.ux * k, p.z + p.uz * k, p.ux, p.uz, 0.03, 0.26, '#4A4658');
      }
    }
    // Les détritus : poussés par la pluie dans les caniveaux, au pied des murs et autour des poubelles (papiers,
    // prospectus, canettes, mégots, gobelets).
    const LITTER = ['#6E6A7C', '#7E7A8C', '#5E5A6C', '#8A8496', '#6A5E72', '#9A96A6'];
    const bit = (x, z) => {
      const k = r();
      ctx.save(); ctx.translate(X(x), Z(z)); ctx.rotate(r() * Math.PI); ctx.globalAlpha = 0.35 + r() * 0.3;
      if (k < 0.5) { ctx.fillStyle = r() < 0.08 ? '#B98AA8' : LITTER[Math.floor(r() * LITTER.length)]; ctx.fillRect(-1.5 - r() * 2, -1 - r() * 1.5, 3 + r() * 4, 2 + r() * 3); }
      else if (k < 0.68) { ctx.fillStyle = '#7A7690'; ctx.fillRect(-2, -1, 4, 2); ctx.fillStyle = '#A6A2B6'; ctx.fillRect(-2, -1, 1, 2); }
      else if (k < 0.9) { ctx.fillStyle = '#9A9286'; ctx.fillRect(-1, -0.5, 2, 1); }
      else { ctx.fillStyle = '#8E8A9E'; ctx.beginPath(); ctx.arc(0, 0, 2, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    };
    for (const key of ALL) {
      const road = ROADS[key], L = roadLength(key);
      for (let i = 0; i < (road.alley ? 90 : Math.round(L * 2.6)); i++) {
        const side = r() < 0.5 ? -1 : 1, s = r() * L;
        const off = r() < 0.6 ? side * (road.w / 2 - 0.05 - r() * 0.3) : side * (road.w / 2 + road.walk - 0.05 - r() * 0.4);
        const p = at(key, s, off);
        if (!inJunction(p.x, p.z) && !onBridge(p.x, p.z)) bit(p.x, p.z);
      }
    }
    for (const [x, z, n, rad] of LITTER_SPOTS) for (let i = 0; i < n; i++) { const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad; bit(x + Math.cos(a) * d, z + Math.sin(a) * d); }
    // Taches de pluie qui brillent.
    for (let i = 0; i < 220; i++) {
      const x = G.x0 + r() * (G.x1 - G.x0), z = G.z0 + r() * (G.z1 - G.z0);
      ctx.fillStyle = `rgba(${r() < 0.5 ? '196, 181, 253' : '249, 168, 212'}, ${0.05 + r() * 0.08})`;
      ctx.beginPath(); ctx.ellipse(X(x), Z(z), (0.4 + r()) * PPM, (0.25 + r() * 0.5) * PPM, r() * 3, 0, Math.PI * 2); ctx.fill();
    }
  });
}
// Rugosité du sol (même emprise que groundTexture) : chaussées luisantes, trottoirs plus mats, la place entre les
// deux, flaques lisses comme des miroirs le long des bordures. Une texture de données (pas de correction de couleur).
function wetTexture() {
  const G = GB, PX = 12, W = Math.round((GROUND.u1 - GROUND.u0) * PX), H = Math.round((GROUND.v1 - GROUND.v0) * PX);
  const t = canvasTexture(W, H, (ctx) => {
    const r = rng(29);
    ctx.fillStyle = 'rgb(150,150,150)'; ctx.fillRect(0, 0, W, H);
    orient(ctx, PX);
    const X = (x) => x * PX, Z = (z) => z * PX;
    const grey = (v) => `rgb(${v},${v},${v})`;
    const fill = (pts, v) => { ctx.beginPath(); pts.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z)))); ctx.closePath(); ctx.fillStyle = grey(v); ctx.fill(); };
    // Les quais : la pierre mouillée, plus lisse que les trottoirs.
    for (const [a, b] of [[CANAL.quays[0], CANAL.water[0]], [CANAL.water[1], CANAL.quays[1]]]) fill([[a, GROUND.v0 - 1], [b, GROUND.v0 - 1], [b, GROUND.v1 + 1], [a, GROUND.v1 + 1]].map(([u, v]) => P(u, v)), 105);
    for (const key of ALL) {
      const road = ROADS[key], v = road.alley ? 100 : 78;
      for (const g of segments(key)) {
        const h = road.w / 2;
        fill([[g.ax + g.nx * h, g.az + g.nz * h], [g.bx + g.nx * h, g.bz + g.nz * h], [g.bx - g.nx * h, g.bz - g.nz * h], [g.ax - g.nx * h, g.az - g.nz * h]], v);
      }
      for (const [x, z] of road.pts.slice(1, -1)) { ctx.fillStyle = grey(v); ctx.beginPath(); ctx.arc(X(x), Z(z), (road.w / 2) * PX, 0, Math.PI * 2); ctx.fill(); }
    }
    fill(PLAZA, 112);
    // Le square : l'herbe, mate ; la placette et les allées, entre les deux.
    fill(SQUARE, 172);
    { const F = PARK.fountain, [fx, fz] = P(F.u, F.v); ctx.beginPath(); ctx.arc(X(fx), Z(fz), F.plaza * PX, 0, Math.PI * 2); ctx.fillStyle = grey(118); ctx.fill(); }
    const puddle = (x, z, rx, rz, rot) => {
      ctx.save(); ctx.translate(X(x), Z(z)); ctx.rotate(rot); ctx.scale(1, rz / rx);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx * PX);
      g.addColorStop(0, 'rgb(22,22,22)'); g.addColorStop(0.7, 'rgb(30,30,30)'); g.addColorStop(1, 'rgba(60,60,60,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rx * PX, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    };
    // Flaques : surtout le long des bordures des chaussées (dans le sens de la rue), quelques-unes ailleurs.
    for (const key of STREETS) {
      const road = ROADS[key], L = roadLength(key);
      for (let i = 0; i < Math.round(L * 0.6); i++) {
        const side = r() < 0.5 ? -1 : 1, p = at(key, r() * L, side * (road.w / 2 - 0.3 - r() * 0.5));
        puddle(p.x, p.z, 0.4 + r() * 1.2, 0.25 + r() * 0.45, Math.atan2(p.uz, p.ux) + r() * 0.5 - 0.25);
      }
    }
    for (let i = 0; i < 75; i++) puddle(G.x0 + r() * (G.x1 - G.x0), G.z0 + r() * (G.z1 - G.z0), 0.3 + r() * 0.8, 0.2 + r() * 0.4, r() * 3);
  });
  t.tex.colorSpace = THREE.NoColorSpace;
  t.tex.anisotropy = 4;
  return t.tex;
}

// Les plaques d'égout (leur vapeur : decor.js) : sur les chaussées, loin des carrefours.
const xz = (p) => [p.x, p.z];
const VENTS = [xz(ub(-18, -0.9)), xz(ub(30, 0.9)), xz(at('R', sOn('R', 0, 30), 0.4)), xz(at('A', 5, 0))];
// L'abribus, sur le trottoir sud du boulevard, en face du netcafé (son « BUS » est peint sur la chaussée).
const BUS_U = -8.5;
// Sur le pont du boulevard, au-dessus de l'eau (ni grille d'égout ni détritus dans le caniveau).
const onBridge = (x, z) => { const [u] = UV(x, z); return u > CANAL.water[0] - 0.3 && u < CANAL.water[1] + 0.3; };
// Là où les détritus s'accumulent (x, z, nombre, rayon) : autour des poubelles et des tas de sacs (voir streets).
const LITTER_SPOTS = [];

function ground(scene) {
  const G = GROUND;
  const path = (list, shape) => { list.forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z))); shape.closePath(); return shape; };
  const s = path(G.corners, new THREE.Shape());
  // Les trous : la trémie du métro, et l'eau du canal, de part et d'autre du pont du boulevard (au ras des bords du sol).
  s.holes.push(path(corners(METRO), new THREE.Path()));
  const [w0, w1] = CANAL.water;
  for (const [v0, v1] of [[G.v0 + 0.02, -B_EDGE], [B_EDGE, G.v1 - 0.02]]) s.holes.push(path([P(w0, v0), P(w1, v0), P(w1, v1), P(w0, v1)], new THREE.Path()));
  const geo = new THREE.ShapeGeometry(s);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const [u, v] = UV(pos.getX(i), -pos.getY(i));
    uv.setXY(i, (u - G.u0) / (G.u1 - G.u0), (v - G.v0) / (G.v1 - G.v0));
  }
  const tex = groundTexture();
  tex.tex.anisotropy = 8;
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex.tex, roughness: 1, roughnessMap: wetTexture(), metalness: 0.05 }));
  m.rotation.x = -Math.PI / 2;
  m.receiveShadow = true;
  scene.add(m);
  return m.material;
}

// Les bordures de trottoir en relief (12 cm) le long des chaussées : abaissées aux passages piétons, absentes au
// carrefour (son asphalte arrondit les angles). Une boîte par tronçon continu ; fusionnées ensuite.
function curbs(scene) {
  const step = 0.25;
  for (const key of STREETS) {
    const road = ROADS[key], cuts = CROSSWALKS[key];
    for (const g of segments(key)) for (const side of [-1, 1]) {
      const off = side * (road.w / 2 + 0.08);
      let s0 = null;
      const flush = (s1) => {
        if (s0 != null && s1 - s0 > 0.3) {
          const a = at(key, s0 + 0.01, off), b = at(key, s1 - 0.01, off), len = Math.hypot(b.x - a.x, b.z - a.z);
          const m = place(block(0.16, 0.12, len, '#625E76', { shadow: false }), scene, (a.x + b.x) / 2, 0.06, (a.z + b.z) / 2);
          m.rotation.y = Math.atan2(g.ux, g.uz);
        }
        s0 = null;
      };
      for (let s = g.s0; s <= g.s0 + g.L + 1e-6; s += step) {
        const p = at(key, Math.min(s, g.s0 + g.L - 0.001), off);
        const skip = inJunction(p.x, p.z, 0.2) || cuts.some((c) => Math.abs(s - c) < 0.75) || !inGround(p.x, p.z);
        if (skip) flush(s); else if (s0 == null) s0 = s;
      }
      flush(g.s0 + g.L);
    }
  }
}

// ---------- Les immeubles ----------
// Un immeuble : un bloc tourné vers sa rue et, sur ses quatre faces, un panneau de façade de son type (peintures.js :
// mur et fenêtres de jour, fenêtres allumées la nuit) ; au rez-de-chaussée côté rue, une devanture et son auvent ; en
// haut, une corniche. Performance : les panneaux de même type sont rassemblés (flushFacades) en un seul maillage par
// type et par groupe, au lieu d'un appel de dessin par face.
const facadeBuckets = new Map();
const M4 = new THREE.Matrix4();
const WALL = { bureaux: '#22262E', logements: '#5E5952', brique: '#4A3029', bandeaux: '#6A6762', hotel: '#86807A', mixte: '#4A4650' };
const CAP = { bureaux: '#1A1D24', logements: '#8A847B', brique: '#7E746B', bandeaux: '#5A5752', hotel: '#6E6862', mixte: '#3E3A42' };
function bucketOf(parent, key, shadow) {
  if (!facadeBuckets.has(parent)) facadeBuckets.set(parent, { shadow, keys: new Map() });
  const keys = facadeBuckets.get(parent).keys;
  if (!keys.has(key)) keys.set(key, []);
  return keys.get(key);
}
// Un volume d'immeuble, de y0 à y0 + h ; w, d : sa taille (les étages en retrait sont plus petits), dz : décalé vers
// l'arrière ; shop : la devanture et l'auvent (seulement au rez-de-chaussée).
function building(parent, t, r, { shadow = true, y0 = 0, h = t.h, w = t.w, d = t.d, dz = 0, shop = y0 === 0 } = {}) {
  const { rot, type } = t;
  const at3 = (lx, y, lz) => { const [wx, wz] = toWorld(t, lx, lz + dz); return [wx, y, wz]; };
  const [x, , z] = at3(0, 0, 0);
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(WALL[type]));
  b.position.set(x, y0 + h / 2, z);
  b.rotation.y = rot;
  b.castShadow = shadow;
  b.receiveShadow = true;
  parent.add(b);
  const bucket = bucketOf(parent, type, shadow);
  M4.makeRotationY(rot).setPosition(x, 0, z);
  const e = 0.006;
  for (const [len, lx, lz, ry] of [[w, 0, d / 2 + e, 0], [w, 0, -d / 2 - e, Math.PI], [d, w / 2 + e, 0, Math.PI / 2], [d, -w / 2 - e, 0, -Math.PI / 2]]) {
    const off = Math.floor(r() * 8) / 8;
    const g = new THREE.PlaneGeometry(len, h);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (len / 12) + off, (y0 + uv.getY(i) * h) / 12);
    g.rotateY(ry);
    g.translate(lx, y0 + h / 2, lz);
    g.applyMatrix4(M4);
    bucket.push(g);
  }
  if (shop && t.shop != null) {
    const g = new THREE.PlaneGeometry(w - 0.3, 3.0);
    const [u0, u1, v0, v1] = shopUV(t.shop);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
    g.translate(0, 1.5, d / 2 + 0.015);
    g.applyMatrix4(M4);
    bucketOf(parent, 'shop', shadow).push(g);
    place(block(w - 0.1, 0.12, 0.7, '#24222A', { shadow: false }), parent, ...at3(0, 3.08, d / 2 + 0.35)).rotation.y = rot;
  }
  place(block(w + 0.16, 0.36, d + 0.16, CAP[type]), parent, x, y0 + h + 0.18, z).rotation.y = rot;
}
function flushFacades(mats) {
  for (const [parent, { shadow, keys }] of facadeBuckets) {
    for (const [key, geos] of keys) {
      const { day, night } = key === 'shop' ? shopfrontTex() : facadeTex(key);
      const glassy = key === 'bureaux';
      const m = new THREE.MeshStandardMaterial({ map: day.tex, emissive: '#FFFFFF', emissiveMap: night.tex, emissiveIntensity: 1, roughness: glassy ? 0.35 : 0.85, metalness: glassy ? 0.35 : 0 });
      mats.push(m);
      const mesh = new THREE.Mesh(mergeGeometries(geos), m);
      geos.forEach((g) => g.dispose());
      mesh.castShadow = shadow && key !== 'shop';
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }
  facadeBuckets.clear();
}

// Les couleurs des enseignes (textes : atlas d'effets.js).
const SIGN_COLORS = [ROSE, LILAC, PEACH, WHITE, MAGENTA];

// Un mur d'affichage sauvage (4 m × 2 m) posé contre un mur ; un matériau par motif.
const wallMats = new Map();
function posterWall(parent, x, z, rotY, seed, w = 4) {
  if (!wallMats.has(seed)) wallMats.set(seed, new THREE.MeshStandardMaterial({ map: posterWallTex(seed).tex, transparent: true, roughness: 0.9, depthWrite: false }));
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 2), wallMats.get(seed));
  m.position.set(x, 1.25, z);
  m.rotation.y = rotY;
  m.renderOrder = 1;
  parent.add(m);
}

// Tous les immeubles et ce qui leur appartient : balcons (logements), escalier de secours et réservoir d'eau
// (brique), caisson de ventilation et cage d'escalier (bureaux), climatiseurs accrochés aux façades et descentes
// d'eau (sauf les bureaux, tout en verre), enseignes là où le plan en met, grand écran.
function towers(scene, mats, signs) {
  const r = rng(23), ra = rng(57);
  const atlas = [], shops = [];
  TOWERS.forEach((t, i) => {
    // Côté caméra : seulement le rez-de-chaussée (l'immeuble entier cacherait la ville).
    if (t.rdc) { building(scene, t, r, { shadow: false, h: 3.4, w: t.w - 0.3, d: t.d - 0.3, shop: false }); return; }
    const parent = scene;
    const at3 = (lx, y, lz) => { const [x, z] = toWorld(t, lx, lz); return [x, y, z]; };
    // Les plus hautes ont leurs derniers étages en retrait.
    const h0 = t.setback ? Math.round((t.h * 0.62) / 3) * 3 : t.h;
    building(parent, t, r, { h: h0 });
    if (t.setback) building(parent, t, r, { y0: h0, h: t.h - h0, w: t.w - 1.6, d: t.d - 1.6, dz: -0.4 });
    const roofY = t.h + 0.36, floors = Math.floor(t.h / 3);
    if (t.type === 'logements') {
      for (let y = 6; y < t.h - 1; y += 3) {
        place(block(t.w - 0.5, 0.12, 0.85, '#8A847B'), parent, ...at3(0, y + 0.06, t.d / 2 + 0.42)).rotation.y = t.rot;
        place(block(t.w - 0.5, 0.95, 0.04, '#5E5A55'), parent, ...at3(0, y + 0.6, t.d / 2 + 0.83)).rotation.y = t.rot;
      }
      roofTank(parent, ...at3(t.w * 0.18, roofY, -t.d * 0.15), t.rot);
    } else if (t.type === 'brique') {
      if (floors >= 4) { const [x, , z] = at3(t.w / 2 + 0.05, 0, t.d * 0.12); fireEscape(parent, x, z, t.rot + Math.PI / 2, floors - 1); }
      waterTower(parent, ...at3((t.holo ? 0.2 : -0.2) * t.w, roofY, t.d * 0.1));
    } else if (t.type === 'bureaux') {
      const dz = t.setback ? -0.4 : 0;
      hvac(parent, ...at3(-t.w * 0.12, roofY, dz - t.d * 0.12), t.rot, Math.min(2.4, t.w * 0.4));
      stairHut(parent, ...at3(t.w * 0.18, roofY, dz + t.d * 0.12), t.rot, '#2A2E36');
    } else if (t.type === 'bandeaux') stairHut(parent, ...at3(-t.w * 0.2, roofY, 0), t.rot, '#5A5752');
    else if (t.type === 'mixte') {
      stairHut(parent, ...at3(t.w * 0.2, roofY, -t.d * 0.15), t.rot, '#3E3A42');
      place(cyl(0.025, 0.035, 2.6, STEEL, 4), parent, ...at3(-t.w * 0.25, roofY + 1.3, t.d * 0.2));
    }
    // Climatiseurs sur les façades latérales (un étage sur trois ou quatre), quelques-uns sous les fenêtres de
    // l'immeuble ancien ; une descente d'eau au coin de la façade.
    if (t.type !== 'bureaux') {
      for (let f = 1; f < floors - 1; f++) for (const s of [-1, 1]) {
        if (t.type === 'brique' && s > 0) continue;
        if (ra() > 0.32) continue;
        const [x, y, z] = at3(s * (t.w / 2 + 0.2), f * 3 + 0.75, (ra() - 0.5) * (t.d - 1.6));
        acUnit(parent, x, y, z, t.rot + s * Math.PI / 2);
      }
      if (t.type === 'mixte') for (let f = 2; f < floors; f++) if (ra() < 0.5) {
        const [x, y, z] = at3((ra() - 0.5) * (t.w - 1.5), f * 3 + 0.35, t.d / 2 + 0.2);
        acUnit(parent, x, y, z, t.rot);
      }
      const [px, , pz] = at3(-t.w / 2 + 0.12, 0, t.d / 2 + 0.08);
      downpipe(parent, px, pz, t.h);
    }
    // Les enseignes : en bandeau au premier étage, verticale au coin, en drapeau.
    if (t.sign) { const [x, y, z] = at3(0, 4.3, t.d / 2 + 0.04); atlas.push({ text: t.sign, x, y, z, rotY: t.rot, w: Math.min(t.w - 1.4, 4.2), h: 0.8, color: SIGN_COLORS[i % SIGN_COLORS.length], flick: 0 }); }
    if (t.vert) { const [x, y, z] = at3(t.w / 2 - 0.5, 6.4, t.d / 2 + 0.04); atlas.push({ text: t.vert, vertical: true, x, y, z, rotY: t.rot, w: 0.8, h: 3.6, color: SIGN_COLORS[(i + 2) % SIGN_COLORS.length], flick: i % 4 === 1 ? 0.5 : 0 }); }
    if (t.blade) signs.push(...blade(parent, t.blade, ROSE, ...at3(-t.w / 2 + 0.5, 6.2, t.d / 2 + 0.6), t.rot, 3.4));
    // La lumière des vitrines allumées sur le trottoir mouillé.
    const shop = SHOPS[t.shop];
    if (shop && shop.kind !== 'ferme') { const [x, , z] = at3(0, 0, t.d / 2 + 0.02); shops.push({ x, z, rotY: t.rot, w: Math.min(t.w - 1, 4), color: shop.ink === '#3B1F6E' ? WHITE : shop.ink }); }
  });
  // Les murs d'affichage sauvage, sur les flancs aveugles du rez-de-chaussée qu'on longe à pied (tournés vers la
  // caméra) : l'immeuble au sud-ouest, côté terrain vague ; l'hôtel de la ruelle, côté netcafé.
  for (const [id, s, seed] of [['flanc', -1, 1], ['hotel', 1, 2]]) {
    const t = TOWERS.find((x) => x.id === id);
    const [x, z] = toWorld(t, s * (t.w / 2 + 0.012), t.d / 2 - 2.4);
    posterWall(scene, x, z, t.rot + s * Math.PI / 2, seed, 3.6);
  }
  // Le grand écran publicitaire, sur la façade de l'immeuble de bureaux au bout du boulevard.
  const ad = billboard();
  const host = TOWERS.find((t) => t.ad) || TOWERS[0];
  const [ax, az] = toWorld(host, 0, host.d / 2 + 0.11);
  const frame = place(block(4.0, 2.4, 0.2, DARK), scene, ax, 7.6, az);
  frame.rotation.y = host.rot;
  const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 2.08), new THREE.MeshBasicMaterial({ map: ad.tex, toneMapped: false, fog: false }));
  const [sx, sz] = toWorld(host, 0, host.d / 2 + 0.22);
  screenMesh.position.set(sx, 7.6, sz);
  screenMesh.rotation.y = host.rot;
  scene.add(screenMesh);
  // L'hologramme publicitaire sur le toit de l'immeuble de brique, derrière la place : son projecteur, et l'image
  // (effets.js). Sur la moitié ouest du toit.
  const hh = TOWERS.find((t) => t.holo), [hx, hz] = toWorld(hh, -hh.w * 0.34, -1.2), hy = hh.h + 0.36;
  place(block(1.1, 0.4, 1.1, '#2A2834'), scene, hx, hy + 0.2, hz).rotation.y = hh.rot;
  place(cyl(0.35, 0.42, 0.12, '#15131F', 12), scene, hx, hy + 0.46, hz);
  const ring = place(cyl(0.32, 0.32, 0.03, MAGENTA, 12), scene, hx, hy + 0.53, hz);
  ring.material = mat(MAGENTA, { emissive: MAGENTA, emissiveIntensity: 2.4 });
  const holo = { x: hx, y: hy + 0.6, z: hz, w: 3.4, h: 6.2, color: '#E9A8FF', spin: 0.07 };
  return { ad, atlas, shops, adAt: [sx, 7.6, sz, host.rot], holo };
}

// ---------- La ruelle ----------
// Entre deux immeubles, du boulevard vers le nord : une benne et ses sacs, un conteneur à roulettes, des
// cartons, deux caisses et un chat, une poubelle qui déborde, un scooter, la porte de service, des tags, une
// palissade de chantier au fond, du linge qui sèche et des câbles en travers.
function alley(scene, tails) {
  const A = (s, off) => at('A', s, off);
  const along = (p) => Math.atan2(p.ux, p.uz);
  const p1 = A(3.2, 0.85), p2 = A(6.5, -0.8), p3 = A(9.5, 0.7);
  dumpster(scene, p1.x, p1.z, along(p1) + Math.PI / 2, '#3E4046');
  crates(scene, p2.x, p2.z, 2, '#6B5A3E');
  tails.push(cat(scene, p2.x - 0.2, 0.37, p2.z, 0.9));
  bin(scene, p3.x, p3.z, { seed: 3 });
  const wb = A(11.2, -0.75);
  wheelieBin(scene, wb.x, wb.z, along(wb) - Math.PI / 2, '#3A3848');
  const tb = A(12.4, -0.85);
  trashBags(scene, tb.x, tb.z, 0, 5, 4);
  const cb = A(8.6, 1.0);
  cardboard(scene, cb.x, cb.z, Math.atan2(-cb.nx, -cb.nz), 2);
  LITTER_SPOTS.push([p1.x, p1.z, 22, 1.6], [tb.x, tb.z, 18, 1.2], [p3.x, p3.z, 10, 0.8]);
  scooter(scene, A(1.6, 0.9).x, A(1.6, 0.9).z, along(p1), '#2A2830');
  // La porte de service et son néon, sur le mur de l'hôtel, qui borde la ruelle à l'est.
  const door = A(4.8, -1.15), rotDoor = Math.atan2(door.nx, door.nz);
  place(block(1.1, 2.2, 0.08, '#24213A'), scene, door.x, 1.1, door.z).rotation.y = rotDoor;
  signPlane(scene, neonTex('SOUS-SOL', ROSE, { w: 256, h: 64 }).tex, 1.0, 0.25, door.x + door.nx * 0.06, 2.45, door.z + door.nz * 0.06, rotDoor);
  cctv(scene, door.x + door.nx * 0.05 + door.ux * 0.9, 2.9, door.z + door.nz * 0.05 + door.uz * 0.9, rotDoor - 0.6);
  for (const [seed, s, side] of [[4, 2.6, -1], [6, 5.0, 1]]) {
    const p = A(s, side * 1.22), m = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.5), new THREE.MeshStandardMaterial({ map: graffitiTex(seed).tex, transparent: true, roughness: 0.9 }));
    m.position.set(p.x, 1.3, p.z);
    m.rotation.y = Math.atan2(-side * p.nx, -side * p.nz);
    scene.add(m);
  }
  // Au fond, une palissade de chantier en tôle, taguée.
  const end = A(14.2, 0), rotEnd = along(end) + Math.PI;
  const fence = new THREE.Group();
  fence.position.set(end.x, 0, end.z);
  fence.rotation.y = rotEnd;
  scene.add(fence);
  for (let i = -2; i <= 2; i++) place(block(0.95, 2.1, 0.04, i % 2 ? '#5A5866' : '#4E4C5A'), fence, i * 0.96, 1.05, 0);
  for (const sx of [-2.4, 0, 2.4]) place(block(0.08, 2.2, 0.08, '#2A2834'), fence, sx, 1.1, -0.06);
  place(block(4.8, 0.3, 0.02, '#E9E4F5'), fence, 0, 1.75, 0.03);
  for (let i = 0; i < 8; i++) place(block(0.3, 0.3, 0.021, ROSE), fence, -2.1 + i * 0.6, 1.75, 0.035).rotation.z = Math.PI / 4;
  // Linge qui sèche au-dessus de la ruelle, câbles en travers.
  const la = A(5.5, -1.2), lb = A(5.5, 1.2);
  const wires = [[[la.x, 4.85, la.z], [lb.x, 4.85, lb.z], 0.2]];
  for (const [s, y] of [[2.5, 6.2], [12.8, 5.6]]) { const a = A(s, -1.2), b = A(s + 1.2, 1.2); wires.push([[a.x, y, a.z], [b.x, y - 0.4, b.z], 0.35]); }
  cables(scene, wires);
  for (let i = 0; i < 6; i++) {
    const k = (i + 0.5) / 6;
    const m = place(block(0.32, 0.45, 0.02, [ROSE, WHITE, '#6B5A8A', LILAC][i % 4]), scene, la.x + (lb.x - la.x) * k, 4.55 - Math.sin(k * Math.PI) * 0.2, la.z + (lb.z - la.z) * k);
    m.rotation.y = Math.atan2(lb.x - la.x, lb.z - la.z) + Math.PI / 2;
  }
  return { light: [door.x + door.nx * 0.8, 2.6, door.z + door.nz * 0.8, ROSE, 4], halo: [door.x + door.nx * 0.1, 2.45, door.z + door.nz * 0.1, ROSE, 1.0, 0.6], pool: [door.x + door.nx * 0.9, door.z + door.nz * 0.9, 1.1, ROSE, 0.22] };
}

// ---------- La bouche de métro ----------
// Sur la place, le long de la rue : l'escalier descend (dans son repère, vers +z) ; le totem lisible des deux côtés.
function metro(scene) {
  const { w: W, d: L, rot } = METRO;
  const g = new THREE.Group();
  g.position.set(METRO.x, 0, METRO.z);
  g.rotation.y = rot;
  scene.add(g);
  const x0 = -W / 2, x1 = W / 2, z0 = -L / 2, z1 = L / 2;
  const depth = 2.6, n = 12, rise = depth / n, run = (L - 0.6) / n;
  for (let i = 0; i < n; i++) {
    const top = -(i + 1) * rise, bottom = -depth - 0.1;
    place(block(W, top - bottom, run + 0.01, '#3A3648', { shadow: false }), g, 0, (top + bottom) / 2, z0 + (i + 0.5) * run);
    place(block(W, 0.01, 0.05, LILAC, { shadow: false, ...neon(LILAC, 1.2) }), g, 0, top + 0.006, z0 + i * run + 0.04);
  }
  place(block(W, 0.1, 0.6, '#3A3648', { shadow: false }), g, 0, -depth - 0.05, z1 - 0.3);
  for (const sx of [x0 - 0.08, x1 + 0.08]) place(block(0.16, depth + 0.2, L + 0.16, '#4A4560', { shadow: false }), g, sx, -depth / 2 - 0.05, 0);
  place(block(W + 0.32, depth + 0.2, 0.16, '#4A4560', { shadow: false }), g, 0, -depth / 2 - 0.05, z0 - 0.08);
  place(block(W + 0.32, 0.6, 0.16, '#4A4560', { shadow: false }), g, 0, -0.3, z1 + 0.08);
  const lightPlane = new THREE.Mesh(new THREE.PlaneGeometry(W, 2.0), new THREE.MeshBasicMaterial({ color: '#E9E4F5', toneMapped: false, fog: false }));
  lightPlane.position.set(0, -depth + 1.0, z1 + 0.02);
  lightPlane.rotation.y = Math.PI;
  g.add(lightPlane);
  for (const sx of [x0 + 0.02, x1 - 0.02]) place(block(0.02, 0.04, L, LILAC, { shadow: false, ...neon(LILAC, 1.6) }), g, sx, -0.5, 0);
  railing(g, x0 - 0.12, z0, x0 - 0.12, z1 + 0.12);
  railing(g, x1 + 0.12, z0, x1 + 0.12, z1 + 0.12);
  railing(g, x0 - 0.12, z1 + 0.12, x1 + 0.12, z1 + 0.12);
  // Des papiers et un gobelet tombés sur les marches.
  for (const [k, sx] of [[3, -0.3], [7, 0.4], [9, -0.1]]) place(block(0.14, 0.004, 0.1, '#C9C4D6', { shadow: false }), g, sx, -(k + 1) * rise + 0.004, z0 + (k + 0.5) * run).rotation.y = k;
  // Le totem : un M dans un disque, et « MÉTRO » dessous.
  const tl = [x0 - 0.5, z0 + 0.2], [tx, tz] = toWorld(METRO, ...tl);
  place(block(0.1, 3.0, 0.1, STEEL), g, tl[0], 1.5, tl[1]);
  const disc = canvasTexture(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = VIOLET; ctx.shadowColor = VIOLET; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(w / 2, h / 2, 54, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = WHITE; ctx.font = 'bold 80px "Segoe UI", system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('M', w / 2, h / 2 + 4);
  });
  signPlane(g, disc.tex, 0.7, 0.7, tl[0], 3.1, tl[1], Math.PI / 4, { double: true });
  signPlane(g, neonTex('MÉTRO', WHITE, { w: 256, h: 64 }).tex, 0.9, 0.24, tl[0], 2.55, tl[1], Math.PI / 4, { double: true });
  label('Métro', 'place-label', g, 0, 3.0, z0 + 0.6);
  // Le passage vers le Quai 0 : un volume invisible sur la trémie, cliquable (decor.js), que rien ne signale.
  const hit = new THREE.Mesh(new THREE.BoxGeometry(W + 0.5, 1.4, L + 0.5), new THREE.MeshBasicMaterial());
  hit.visible = false;
  hit.position.set(0, 0.2, 0);
  g.add(hit);
  const [lx, lz] = toWorld(METRO, 0, z1 - 0.2), [px, pz] = toWorld(METRO, 0, z0 - 0.2);
  return {
    hit,
    entrance: { door: v3(toWorld(METRO, 0, z0 + 0.15)), out: v3(toWorld(METRO, 0, z0 - 1.2)) },
    halos: [[lx, -1.0, lz, '#E9E4F5', 2.6], [tx, 3.1, tz, VIOLET, 1.4]],
    pools: [[px, pz, 0.9, '#E9E4F5', 0.25]],
  };
}

// ---------- Ton banc ----------
// Sur la place des Quais, tourné vers le boulevard et l'eau : un banc public, un lampadaire bas qui l'éclaire (une des
// vraies lumières de la ville), une poubelle qui déborde. Pas d'ordinateur : le chef (toi) s'y assied comme à un
// poste sans écran (newDesk, ses écrans restent vides).
function bossBench(scene) {
  const { x, z, rot } = BENCH;
  const g = bench(scene, x, z, rot);
  const desk = newDesk(g, rot, '');
  desk.seat = new V3(x - Math.sin(rot) * 0.02, 0, z - Math.cos(rot) * 0.02);
  desk.facing = rot;
  // Le lampadaire, derrière le bout gauche du banc, sa crosse au-dessus de toi.
  const [lx, lz] = toWorld(BENCH, -1.1, -0.55), [hx, hz] = toWorld(BENCH, -0.1, 0.25);
  const head = lamp(scene, lx, lz, Math.atan2(hx - lx, hz - lz), 4.2);
  const [bx, bz] = toWorld(BENCH, 1.2, -0.05);
  bin(scene, bx, bz, { seed: 1, rot });
  LITTER_SPOTS.push([bx, bz, 10, 0.7]);
  return { boss: { desk, center: new V3(x, 0, z) }, head, light: [head.x, head.y - 0.4, head.z, '#E6DCFF', 10, 12] };
}

// ---------- Le mobilier des rues ----------
// Lampadaires le long des rues (quatre éclairent vraiment), abribus, arbres, distributeurs, poubelles et sacs entassés,
// armoires techniques, poteaux électriques et leurs câbles, caméras, scooters et voitures garés. (Le square a les
// siens : park.)
function streets(scene, lights) {
  const heads = [];
  // Un point du repère du boulevard, comme un point de rue ({ x, z }).
  const Q = (u, v) => { const [x, z] = P(u, v); return { x, z }; };
  // Un point de la rue du Métro ou de la rue de l'Est (du nord au sud) à la hauteur v du repère du boulevard.
  const U_OF = { R: 0, E: 60 };
  const atV = (key, v, off = 0) => at(key, sOn(key, U_OF[key], v), off);
  const curb = (key) => ROADS[key].w / 2 + 0.35;
  // Les lampadaires : le long du boulevard, des deux côtés (sur le pont aussi), de la rue du Métro et de la rue de
  // l'Est ; sur la place des Quais, entre ton banc et les services, et dans le square, le long des allées. Quatre
  // éclairent vraiment : au bord et au milieu de la place, devant le marché, devant l'atelier.
  const lampAt = [
    ...[[-26, 1], [-20, -1], [-13.4, 1], [7.5, -1], [11, 1, true], [15.5, -1], [20.5, 1], [23.5, -1], [31.3, 1, true], [44.6, 1], [45.5, -1]].map(([u, side, lit]) => [ub(u, side * curb('B')), towardRoad(ub(u, side * curb('B')), side), lit]),
    ...[[29, 1], [35, -1], [-14, -1, true], [-20.5, 1]].map(([v, side, lit]) => { const p = atV('R', v, side * curb('R')); return [p, towardRoad(p, side), lit]; }),
    ...[[12, -1], [-16, 1]].map(([v, side]) => { const p = atV('E', v, side * curb('E')); return [p, towardRoad(p, side)]; }),
    [Q(10.8, 14.2), rotUV(0.3, -0.95), true],
  ];
  for (const [p, rot, lit] of lampAt) {
    const head = lamp(scene, p.x, p.z, rot);
    heads.push(head);
    if (lit) lights.push([head.x, head.y - 0.3, head.z, '#E0D8FF', 18, 16]);
  }
  // Sur le trottoir (k : de la bordure, 0, au fond, 1) : du boulevard à l'abscisse u, d'une autre rue à la hauteur v.
  const walkAt = (key, t, side, k = 0.5) => { const off = side * (ROADS[key].w / 2 + ROADS[key].walk * k); return key === 'B' ? ub(t, off) : atV(key, t, off); };
  // L'abribus sur le boulevard, côté sud, face à la place ; sa réclame.
  const ad = canvasTexture(128, 224, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#3B1F6E'); g.addColorStop(1, '#C0267A');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = WHITE; ctx.font = 'bold 22px "Segoe UI", system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('ORBITEL', w / 2, 60);
    ctx.font = '13px "Segoe UI", system-ui, sans-serif'; ctx.fillText('la Lune au prix local', w / 2, 84);
    ctx.fillStyle = '#E9E4F5'; ctx.beginPath(); ctx.arc(w / 2, 150, 34, 0, Math.PI * 2); ctx.fill();
  });
  const bs = ub(BUS_U, -(ROADS.B.w / 2 + ROADS.B.walk / 2 + 0.25));
  busStop(scene, bs.x, bs.z, towardRoad(bs, -1), ad.tex);
  // La place des Quais : un tilleul vers l'eau, entre le Commissariat et le quai. Les deux
  // distributeurs contre le flanc est du netcafé, un tas de canettes à côté.
  { const p = Q(16.2, 13.4); tree(scene, p.x, p.z, { kind: 'tilleul', seed: 2 }); }
  const nc = LIEUX[0], vrot = nc.rot + Math.PI / 2;
  const vd = toWorld(nc, nc.w / 2 + 0.42, -0.3), vd2 = toWorld(nc, nc.w / 2 + 0.42, -1.2);
  vending(scene, vd[0], vd[1], vrot, LILAC);
  vending(scene, vd2[0], vd2[1], vrot, ROSE);
  const vending2 = [vd, vd2].map(([x, z]) => ({ x, z, nx: -Math.sin(vrot), nz: -Math.cos(vrot) }));
  const cans = toWorld(nc, nc.w / 2 + 0.35, -2.0);
  trashBags(scene, cans[0], cans[1], 0, 2, 7);
  LITTER_SPOTS.push([cans[0], cans[1], 14, 0.8]);
  // Les sacs entassés au bord du trottoir, en attendant le ramassage ; cartons et caisses devant le marché ; un
  // conteneur à roulettes ; d'autres poubelles publiques.
  const mk = LIEUX[3], mkAt = (lx, lz) => { const [x, z] = toWorld(mk, lx, lz); return { x, z }; };
  for (const [p, rot, n, seed] of [
    [atV('R', 27.5, 2.9), rotUV(-1, 0), 6, 1], [atV('R', 32.5, -3.1), rotUV(1, 0), 3, 2], [mkAt(-2.3, mk.d / 2 + 0.4), mk.rot, 5, 3],
    [ub(-12, -4.45), rotUV(0, 1), 4, 5], [atV('E', -5.8, 2.75), rotUV(-1, 0), 3, 6], [ub(48, 4.45), rotUV(0, -1), 4, 8],
  ]) {
    trashBags(scene, p.x, p.z, rot, n, seed);
    LITTER_SPOTS.push([p.x, p.z, 12, 1.2]);
  }
  for (const [p, rot, seed] of [[atV('R', 29.5, -3.2), rotUV(1, 0), 3], [Q(35.5, 9.8), rotUV(1, 0), 4]]) cardboard(scene, p.x, p.z, rot, seed);
  { const p = mkAt(-3.1, mk.d / 2 + 0.45); crates(scene, p.x, p.z, 3, '#5B4A7A'); }
  { const p = atV('R', 27.2, -3.0); wheelieBin(scene, p.x, p.z, rotUV(1, 0), '#3E3A4E'); }
  for (const [p, side, seed] of [[walkAt('B', -20, 1, 0.25), 1, 4], [walkAt('B', 16.8, -1, 0.25), -1, 5], [walkAt('R', -12, -1, 0.25), -1, 6], [walkAt('B', 35, -1, 0.25), -1, 7]]) {
    bin(scene, p.x, p.z, { seed, rot: towardRoad(p, side) });
    LITTER_SPOTS.push([p.x, p.z, 8, 0.6]);
  }
  // Armoires techniques au fond du trottoir.
  for (const [p, side, seed] of [[walkAt('B', -18, -1, 0.82), -1, 1], [walkAt('R', 25.6, -1, 0.82), -1, 2], [walkAt('B', 47.5, -1, 0.82), -1, 3]]) cabinet(scene, p.x, p.z, towardRoad(p, side), seed);
  // Les poteaux électriques et leurs câbles : dans la rue du Métro au nord du viaduc, d'un poteau à l'autre, vers les
  // façades et au-dessus de la rue ; un au sud, son câble jusqu'au toit de l'atelier.
  const wires = [];
  const poles = [[33.5, 1, 1], [27.0, 1, 2], [-9.2, 1, 3], [-19.6, -1, 4]].map(([v, side, seed]) => {
    const p = atV('R', v, side * (ROADS.R.w / 2 + 0.3));
    return utilityPole(scene, p.x, p.z, Math.atan2(p.nx, p.nz), { seed, transformer: seed % 2 === 1 });
  });
  for (let k = 0; k < 6; k++) wires.push([poles[0][k], poles[1][k], 0.35 + (k % 3) * 0.08]);
  const tw = (id) => TOWERS.find((t) => t.id === id);
  const facadeAt = (id, lx, y, lz = tw(id).d / 2) => { const [x, z] = toWorld(tw(id), lx, lz); return [x, y, z]; };
  wires.push([poles[0][0], facadeAt('sushi', 1.2, 7.2), 0.5], [poles[1][2], facadeAt('sushi', -1.5, 6.8), 0.6], [poles[0][5], facadeAt('cinema', 1.2, 6.1), 0.5]);
  const at3 = LIEUX[2], [ax0, az0] = toWorld(at3, at3.w / 2 - 0.6, at3.d / 2);
  wires.push([poles[2][3], [ax0, at3.h - 0.3, az0], 0.4], [poles[2][1], poles[3][1], 0.5]);
  // Au-dessus de la rue, entre les tours qui se font face.
  wires.push([facadeAt('sushi', 2.2, 8.4), facadeAt('cinema', 2.2, 9.0), 1.0], [facadeAt('sushi', 0.4, 5.6), facadeAt('cinema', 2.8, 6.4), 0.9]);
  // Deux guirlandes de lanternes en papier, de la façade aux poteaux d'en face.
  const glows = [];
  for (const [a, b, n] of [[facadeAt('sushi', 1.6, 4.9), [poles[0][0][0], 4.7, poles[0][0][2]], 7], [facadeAt('sushi', -1.8, 4.6), [poles[1][0][0], 4.9, poles[1][0][2]], 8]]) {
    wires.push([a, b, 0.45]);
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n, y = a[1] + (b[1] - a[1]) * k - Math.sin(Math.PI * k) * 0.45 - 0.62;
      const x = a[0] + (b[0] - a[0]) * k, z = a[2] + (b[2] - a[2]) * k, color = [ROSE, PEACH, LILAC][i % 3];
      lantern(scene, x, y, z, color);
      if (i % 2 === 0) glows.push([x, y, z, color]);
    }
  }
  cables(scene, wires);
  // Les enseignes en drapeau de la rue du Métro : un salon de tatouage, un hôtel à capsules.
  const signs = [];
  for (const [id, text, color, lx, y] of [['sushi', 'TATOUAGE', MAGENTA, -1, 5.2], ['cinema', 'CAPSULES', LILAC, 1, 7.2]]) {
    const t = tw(id), [x, z] = toWorld(t, lx * (t.w / 2 - 0.5), t.d / 2 + 0.6);
    signs.push(...blade(scene, text, color, x, y, z, t.rot, 3.2));
    glows.push([x, y, z, color, 2.6]);
  }
  // Caméras de surveillance : sur le viaduc près du hall de la gare, devant la clinique.
  {
    const gR = RAIL_GAPS.find((g) => g.key === 'R'), c1 = at('B', gR.s1 + 0.5, RAIL.off - RAIL.half - 0.05);
    cctv(scene, c1.x, 3.6, c1.z, Math.atan2(-c1.nx, -c1.nz) + 0.6);
    const cl = TOWERS.find((t) => t.sign === 'CLINIQUE'), c2 = ub(UV(cl.x, cl.z)[0] + 2, -(B_EDGE + 0.35));
    cctv(scene, c2.x, 3.4, c2.z, towardRoad(c2, -1) + 0.4);
  }
  // Deux scooters garés sur le trottoir de la rue du Métro, près de l'atelier ; des voitures garées dans le sens de
  // leur voie : sur la voie est de la rue du Métro, et le long de la rue de l'Est (où rien ne circule).
  for (const [v, c] of [[-17.6, '#D8D4DE'], [-19.2, '#2A2830']]) { const p = atV('R', v, -(ROADS.R.w / 2 + 0.45)); scooter(scene, p.x, p.z, Math.atan2(p.ux, p.uz) + 0.15, c); }
  for (const [key, v, off, model, color, back] of [['R', 33, ROADS.R.w / 2 - 0.85, 'citadine', '#E6E4E8', true], ['R', -21, ROADS.R.w / 2 - 0.85, 'camionnette', '#6A6870', true], ['E', -17.5, -0.8, 'berline', '#3A3842'], ['E', -22.5, -0.8, 'suv', '#B9B6BF'], ['E', 28, 0.8, 'taxi', '#2E2456', true]]) {
    const p = atV(key, v, off), rot = Math.atan2(back ? -p.ux : p.ux, back ? -p.uz : p.uz);
    car(scene, p.x, 0, p.z, rot, color, model);
  }
  return { heads, busStop: bs, vending: vending2, glows, signs };
}
// Les palissades de chantier autour des terrains vagues : des tôles alternées et leurs poteaux, une bande claire à
// losanges, des tags et des affiches sauvages du côté qu'on voit, une lampe de chantier.
function hoardings(scene) {
  const lamps = [];
  HOARDINGS.forEach((h, k) => {
    const g = new THREE.Group();
    g.position.set(h.x, 0, h.z);
    g.rotation.y = h.rot;
    scene.add(g);
    [[h.w, 0, h.d / 2, 0], [h.w, 0, -h.d / 2, Math.PI], [h.d, h.w / 2, 0, Math.PI / 2], [h.d, -h.w / 2, 0, -Math.PI / 2]].forEach(([len, lx, lz, ry], i) => {
      const side = new THREE.Group();
      side.position.set(lx, 0, lz);
      side.rotation.y = ry;
      g.add(side);
      const n = Math.max(2, Math.round(len / 0.96));
      for (let j = 0; j < n; j++) place(block(len / n - 0.01, 2.1, 0.04, j % 2 ? '#5A5866' : '#4E4C5A'), side, -len / 2 + ((j + 0.5) * len) / n, 1.05, 0);
      for (let j = 0; j <= n; j += 2) place(block(0.08, 2.2, 0.08, '#2A2834'), side, -len / 2 + (j * len) / n, 1.1, -0.06);
      // Du côté de la caméra : la bande claire, des tags, une affiche.
      const a = h.rot + ry;
      if (Math.sin(a) + Math.cos(a) < 0.3) return;
      place(block(len, 0.3, 0.02, '#E9E4F5'), side, 0, 1.78, 0.03);
      for (let j = 0; j < Math.floor(len / 0.6); j++) place(block(0.3, 0.3, 0.021, ROSE), side, -len / 2 + 0.3 + j * 0.6, 1.78, 0.035).rotation.z = Math.PI / 4;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(3, len - 0.6), 1.4), new THREE.MeshStandardMaterial({ map: graffitiTex(7 + k * 2 + i).tex, transparent: true, roughness: 0.9 }));
      m.position.set(-len * 0.12, 0.85, 0.04);
      side.add(m);
      if (len > 5) posterWall(side, len * 0.3, 0.045, 0, 3 + k, 1.6);
    });
    // La lampe de chantier, en haut d'un poteau au coin.
    const [x, z] = toWorld(h, -h.w / 2 + 0.2, -h.d / 2 + 0.2);
    place(cyl(0.04, 0.05, 2.9, '#2A2834', 6), scene, x, 1.45, z);
    const bulb = place(block(0.18, 0.18, 0.18, LILAC), scene, x, 3.0, z);
    bulb.material = mat(LILAC, { emissive: LILAC, emissiveIntensity: 2.4 });
    lamps.push([x, 3.0, z]);
  });
  return lamps;
}
// Plaques de rue, aux coins du carrefour.
function plates(scene) {
  const plate = (text, x, y, z, rotY) => {
    const t = canvasTexture(256, 72, (ctx, w, h) => {
      ctx.fillStyle = '#3B1F6E'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = WHITE; ctx.lineWidth = 4; ctx.strokeRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = WHITE; ctx.font = 'bold 26px "Segoe UI", system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2, h / 2 + 1);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.25), new THREE.MeshStandardMaterial({ map: t.tex, roughness: 0.6 }));
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    scene.add(m);
  };
  for (const [text, key, s, side] of [[ROADS.B.name, 'B', JUNCTION.sa - 6.4, -1], [ROADS.R.name, 'R', JUNCTION.sb + 6.6, 1], ['Place des Quais', 'B', JUNCTION.sa + 6.2, 1], [ROADS.E.name, 'E', JUNCTION_E.sb + 6.2, -1]]) {
    const p = at(key, s, side * (ROADS[key].w / 2 + ROADS[key].walk - 0.1));
    place(block(0.06, 2.6, 0.06, STEEL), scene, p.x, 1.3, p.z);
    plate(text, p.x, 2.5, p.z, towardRoad(p, side));
  }
}

// ---------- Le square du Canal ----------
// Un petit jardin public en face de la place (plan.js : PARK) : sa grille basse et ses trois entrées, la fontaine au
// milieu de la placette (bassin de pierre, vasque, rideau d'eau, jet, une lueur lilas sous l'eau), une haie de buis
// autour de la placette, les bancs (autour de la fontaine et le long de la promenade : les membres en pause viennent
// parfois s'y asseoir), deux massifs de fleurs roses et lilas, des arbres, deux réverbères bas, deux poubelles, des
// pigeons ; la carriole de brochettes, sur le trottoir devant la grille.
const DEG = Math.PI / 180;
const FLOWERS = [ROSE, LILAC, '#F4F0FF', MAGENTA, '#F9C6E0'];
function park(scene) {
  const K = PARK, F = K.fountain, [fx, fz] = P(F.u, F.v), r = rng(41), heads = [];
  const Q = (u, v) => { const [x, z] = P(u, v); return { x, z }; };
  // La grille : le long du boulevard (de part et d'autre de l'allée de la fontaine, jusqu'à la promenade) et de la rue
  // du Métro ; des poteaux plus hauts aux entrées.
  const iron = '#2A2834', north = -B_EDGE - 0.15, west = (v) => rEast(v) + 0.15;
  const runs = [[[7.4, north], [F.u - K.nord.w / 2 - 0.1, north]], [[F.u + K.nord.w / 2 + 0.1, north], [K.prom[0] - 0.1, north]], [[west(-6.8), -6.8], [west(GROUND.v0 + 0.3), GROUND.v0 + 0.3]]];
  for (const [a, b] of runs) { const p = Q(...a), q = Q(...b); railing(scene, p.x, p.z, q.x, q.z, 0.85, iron); }
  for (const [u, v] of [runs[0][0], runs[0][1], runs[1][0], runs[1][1], runs[2][0]]) {
    const p = Q(u, v);
    place(block(0.12, 1.05, 0.12, iron), scene, p.x, 0.525, p.z);
    place(block(0.17, 0.06, 0.17, '#4A4656'), scene, p.x, 1.08, p.z);
  }
  // La fontaine.
  place(cyl(F.rim, F.rim + 0.06, 0.42, '#6E6A80', 32), scene, fx, 0.21, fz);
  place(cyl(F.rim + 0.02, F.rim + 0.02, 0.05, '#86829A', 32), scene, fx, 0.445, fz);
  const water = new THREE.Mesh(new THREE.CylinderGeometry(F.r, F.r, 0.04, 32), new THREE.MeshStandardMaterial({ color: '#141230', roughness: 0.06, metalness: 0.5, emissive: LILAC, emissiveIntensity: 0.14 }));
  water.position.set(fx, 0.38, fz);
  water.userData.noMerge = true;
  scene.add(water);
  place(cyl(0.16, 0.24, 0.95, '#7A7690', 12), scene, fx, 0.88, fz);
  place(cyl(0.52, 0.28, 0.14, '#7A7690', 18), scene, fx, 1.38, fz);
  const spray = new THREE.MeshStandardMaterial({ color: '#E9E4F5', transparent: true, opacity: 0.35, emissive: LILAC, emissiveIntensity: 0.45, roughness: 0.1, depthWrite: false, side: THREE.DoubleSide });
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.06, 0.75, 8, 1, true), spray);
  jet.position.set(fx, 1.82, fz);
  const curtain = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.58, 0.95, 20, 1, true), spray.clone());
  curtain.material.opacity = 0.16;
  curtain.position.set(fx, 0.9, fz);
  for (const m of [jet, curtain]) { m.userData.noMerge = true; m.raycast = () => {}; scene.add(m); }
  // La haie de buis, autour de la placette, ouverte aux trois entrées.
  for (let a = 0; a < 360; a += 12) {
    if (Object.values(K.entries).some((g) => Math.abs((((a - g) % 360) + 540) % 360 - 180) < 16)) continue;
    const [u, v] = K.ring(a, F.plaza + 0.25), p = Q(u, v), h = 0.32 + r() * 0.06;
    place(block(0.7, h, 0.3, '#36482F'), scene, p.x, h / 2, p.z).rotation.y = rotUV(Math.cos(a * DEG), Math.sin(a * DEG));
  }
  // Les massifs : une bordure de pierre, la terre, des fleurs et leurs feuilles.
  for (const b of K.beds) {
    const c = Q(b.u, b.v);
    place(cyl(b.r + 0.12, b.r + 0.14, 0.16, '#5E5A70', 20), scene, c.x, 0.08, c.z);
    place(cyl(b.r, b.r, 0.18, '#2A2228', 20), scene, c.x, 0.09, c.z);
    for (let i = 0; i < 52; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * (b.r - 0.1), x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
      if (i % 3 === 0) place(block(0.16, 0.08, 0.16, '#33452F', { shadow: false }), scene, x, 0.2, z).rotation.y = r() * 3;
      else place(block(0.09, 0.09, 0.09, FLOWERS[i % FLOWERS.length], { shadow: false }), scene, x, 0.24 + r() * 0.1, z).rotation.y = r() * 3;
    }
  }
  // Les arbres, sur les pelouses.
  K.trees.forEach(([u, v, kind, scale], i) => { const p = Q(u, v); tree(scene, p.x, p.z, { kind, scale, seed: 20 + i }); });
  // Les bancs ; deux poubelles (à l'entrée de l'allée du boulevard, sur la promenade).
  for (const b of K.benches) { const p = Q(b.u, b.v); bench(scene, p.x, p.z, rotUV(...b.facing)); }
  for (const [u, v, seed] of [[F.u + 1.25, -5.7, 3], [K.prom[0] + 0.3, -20.5, 4]]) { const p = Q(u, v); bin(scene, p.x, p.z, { seed }); LITTER_SPOTS.push([p.x, p.z, 6, 0.5]); }
  // Deux réverbères bas, le long de l'allée diagonale.
  for (const [u, v] of K.lamps) { const p = Q(u, v); heads.push(lamp(scene, p.x, p.z, rotUV(-K.dir[1], K.dir[0]), 4.2)); }
  // Des pigeons sur la placette : un corps, une tête, une queue ; certains picorent.
  for (let i = 0; i < 8; i++) {
    const a = r() * 360, [u, v] = K.ring(a, F.rim + 0.3 + r() * 1.0), p = Q(u, v), g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    g.rotation.y = r() * Math.PI * 2;
    scene.add(g);
    const peck = r() < 0.4;
    place(block(0.12, 0.09, 0.19, '#6E6A80', { shadow: false }), g, 0, 0.08, 0);
    place(block(0.07, 0.07, 0.07, '#4E4A62', { shadow: false }), g, 0, peck ? 0.06 : 0.15, peck ? 0.13 : 0.1);
    place(block(0.08, 0.02, 0.1, '#55516A', { shadow: false }), g, 0, 0.1, -0.13);
  }
  // La carriole de brochettes, sur le trottoir du boulevard, devant la grille.
  const fc = ub(K.nord.u + 2.3, -(ROADS.B.w / 2 + ROADS.B.walk * 0.62));
  const cart = foodCart(scene, fc.x, fc.z, towardRoad(fc, -1));
  LITTER_SPOTS.push([fc.x, fc.z, 10, 1.6]);
  return {
    heads, cart,
    halos: [[fx, 0.45, fz, LILAC, 1.9], [fx, 1.9, fz, '#E9E4F5', 1.0, 0.15]],
    pools: [[fx, fz, F.plaza + 0.2, LILAC, 0.2]],
    mist: new V3(fx, 1.3, fz),
  };
}

// ---------- La circulation ----------
// Des voitures au sol, chacune dans sa voie (on roule à droite) : deux places sur chaque voie du boulevard, une dans
// la rue du Métro. Chaque passage est une voiture tirée au hasard : sa silhouette (TRAFFIC, plus ou moins fréquente),
// sa teinte (métal sombre ou couleur franche), ses touches néon (lueur sous la caisse, liseré, jantes, phares en
// bandeau ; aucune, parfois) et son allure. Sortie de la ville, elle attend un temps au hasard avant de revenir par
// l'autre bout, sous une autre forme : les passages ne se ressemblent pas et n'ont pas de rythme fixe.
// Le boulevard a la priorité : la voiture de la rue du Métro marque l'arrêt avant le carrefour et ne repart que s'il
// est libre ; une voiture du boulevard attend si elle est déjà engagée. Chacune garde ses distances avec celle de
// devant, accélère et freine en douceur.
const TRAFFIC = [['berline', 3], ['citadine', 2], ['coupe', 2], ['suv', 2], ['taxi', 2], ['pickup', 1], ['camionnette', 1]];
const PAINTS = ['#1B1B20', '#26252D', '#3A3842', '#55535A', '#8E8B96', '#B9B6BF', '#E6E4E8', '#4B1D3F', '#6E1E3A', '#2E2456', '#5A2A82', '#8A2463', '#22303A', '#3D1F2B'];
const TAXIS = ['#1B1B20', '#2E2456', '#4B1D3F'];
const NEONS = [ROSE, MAGENTA, VIOLET, LILAC, WHITE, PEACH];
function traffic(scene, rand = Math.random) {
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const weight = TRAFFIC.reduce((n, [, w]) => n + w, 0);
  const pickModel = () => { let r = rand() * weight; for (const [m, w] of TRAFFIC) if ((r -= w) < 0) return m; return 'berline'; };
  const J = JUNCTION;
  // (vis : le tronçon de la voie au-dessus du sol peint ; hors de là, la voiture est cachée.)
  const visOf = (key) => { let a = Infinity, b = -Infinity; for (let s = 0; s <= roadLength(key); s += 0.5) { const p = at(key, s); if (inGround(p.x, p.z)) { a = Math.min(a, s); b = Math.max(b, s); } } return [a + 0.5, b - 0.5]; };
  const lanes = [
    { key: 'B', dir: 1, off: -1.3, from: -14, to: roadLength('B') + 14, vis: visOf('B') },
    { key: 'B', dir: -1, off: 1.3, from: roadLength('B') + 14, to: -14, vis: visOf('B') },
    { key: 'R', dir: 1, off: -0.9, from: -14, to: roadLength('R') + 14, vis: visOf('R') },
  ];
  // Les lignes d'arrêt, avant les passages piétons ; là s'arrête l'avant de la voiture.
  const crossB = ROADS.R.w / 2 + ROADS.R.walk + 2.2, crossR = ROADS.B.w / 2 + ROADS.B.walk + 2.2;
  lanes[0].stop = J.sa - crossB; lanes[1].stop = J.sa + crossB; lanes[2].stop = J.sb - crossR;
  // Une nouvelle voiture pour la place c (la précédente est retirée, sa silhouette fusionnée libérée).
  function dress(c) {
    if (c.g) {
      scene.remove(c.g);
      c.g.traverse((o) => { if (o.isMesh && !o.userData.shared) o.geometry.dispose(); });
    }
    const model = pickModel();
    const style = {
      glow: rand() < 0.45 ? pick(NEONS) : null,
      stripe: rand() < 0.35 ? pick(NEONS) : null,
      rims: rand() < 0.2 ? pick(NEONS) : null,
      bar: rand() < 0.5,
    };
    const g = car(scene, 0, 0, 0, 0, model === 'taxi' ? pick(TAXIS) : pick(PAINTS), model, style);
    g.userData.noMerge = true;
    g.userData.vehicle = model;
    bakeMerge(g.children.filter((o) => o.isMesh && !o.userData.noMerge), g);
    g.visible = false;
    Object.assign(c, { g, len: carLength(model), vmax: 4.2 + rand() * 2.8 });
  }
  // Au départ, certaines sont déjà en route (espacées sur leur voie), les autres attendent leur tour hors de la ville.
  const cars = [0, 0, 1, 1, 2].map((li, i, all) => {
    const L = lanes[li], k = all.slice(0, i).filter((x) => x === li).length;
    const c = { L, s: L.from, v: 0, wait: 0, go: false, hold: 0, g: null, len: 4 };
    dress(c);
    if (rand() < 0.6) { c.s = L.from + L.dir * (14 + k * 32 + rand() * 16); c.v = c.vmax * 0.8; } else c.hold = rand() * 8;
    return c;
  });
  const onRoad = (o) => o.hold <= 0;
  const front = (c) => c.s + (c.L.dir * c.len) / 2;
  // Une voiture du boulevard proche du carrefour (ou dedans) ; celle de la rue du Métro engagée sur le boulevard.
  const nearJunction = (o) => { const d = (J.sa - o.s) * o.L.dir; return d > -(ROADS.R.w / 2 + o.len / 2 + 0.8) && d < 15; };
  const engaged = (o) => o.go && (o.s - J.sb) * o.L.dir < ROADS.B.w / 2 + o.len / 2 + 0.6;
  return function update(t, dt = 1 / 60) {
    dt = Math.min(dt, 0.1);
    for (const c of cars) {
      const L = c.L, dir = L.dir;
      // Hors de la ville : elle entre quand son tour est venu, si l'entrée de sa voie est libre.
      if (c.hold > 0) {
        c.hold -= dt;
        if (c.hold <= 0 && cars.some((o) => o !== c && o.L === L && onRoad(o) && (o.s - L.from) * dir < (o.len + c.len) / 2 + 4)) c.hold = 1;
        if (c.hold > 0) { c.g.visible = false; continue; }
        c.s = L.from; c.v = c.vmax * 0.8; c.go = false; c.wait = 0;
      }
      let gap = Infinity;
      for (const o of cars) if (o !== c && o.L === L && onRoad(o)) { const d = (o.s - c.s) * dir; if (d > 0) gap = Math.min(gap, d - (o.len + c.len) / 2); }
      let want = Math.min(c.vmax, (gap - 1.8) * 1.1);
      const toStop = (L.stop - front(c)) * dir;
      let hold = false;
      if (L.key === 'R') {
        if (!c.go && toStop > -0.5) {
          if (toStop < 0.5 && c.v < 0.3) c.wait += dt;
          if (c.wait > 1.0 && cars.every((o) => o.L.key !== 'B' || !nearJunction(o))) c.go = true;
          else hold = true;
        }
      } else if (toStop > -0.5 && toStop < 12 && cars.some((o) => o.L.key === 'R' && engaged(o))) hold = true;
      if (hold) want = Math.min(want, (toStop - 0.2) * 1.1);
      want = Math.max(0, want);
      c.v += Math.max(-7 * dt, Math.min(2.5 * dt, want - c.v));
      c.s += dir * c.v * dt;
      // Sortie de la ville : une autre voiture reviendra, plus tard.
      if ((c.s - L.to) * dir > 0) { c.s = L.from; c.hold = 0.5 + rand() * 9; dress(c); continue; }
      const p1 = at(L.key, c.s - 1, L.off), p2 = at(L.key, c.s + 1, L.off);
      c.g.position.set((p1.x + p2.x) / 2, 0, (p1.z + p2.z) / 2);
      c.g.rotation.y = Math.atan2((p2.x - p1.x) * dir, (p2.z - p1.z) * dir);
      c.g.visible = c.s > L.vis[0] && c.s < L.vis[1];
    }
  };
}

// ---------- Le viaduc et le train aérien ----------
// Un viaduc de briques à deux voies, derrière la place et les lieux (plan.js : RAIL), comme ceux de Yūrakuchō : des
// arches occupées (bars, izakaya, vélos, laverie, rideaux de fer tagués), une arche au-dessus de la ruelle, un pont
// d'acier au-dessus de la rue du Métro et de la rue de l'Est, un pont en treillis au-dessus du canal et de ses quais,
// des caténaires. La gare « Carrefour » est posée sur le pont de la rue du Métro : deux quais, une marquise vitrée (de
// la vue d'ensemble, on voit la rame à travers), le nom sur la rive, et son hall sous les voies, ouvert sur la place.
// Une rame de quatre voitures dans chaque sens ; chacune freine, s'arrête six secondes en gare et repart.
const SPEED = 13, BRAKE = 22, DWELL = 6, TRAIN_LEN = 4 * 6.3 - 0.3;
function viaduct(scene) {
  const Y = RAIL.y, H = RAIL.half, ST = RAIL.station, g0 = segments('B')[0], rot = Math.atan2(g0.ux, g0.uz);
  const front = Math.atan2(-g0.nx, -g0.nz);
  // Un groupe tourné comme le viaduc, centré en s (abscisse du boulevard), décalé de off depuis son axe.
  const grp = (s, off = 0) => { const p = at('B', s, RAIL.off + off), g = new THREE.Group(); g.position.set(p.x, 0, p.z); g.rotation.y = rot; scene.add(g); return g; };
  const gapR = RAIL_GAPS.find((g) => g.key === 'R');
  // Le hall, sous les voies, entre la rue du Métro et le Commissariat : il s'ouvre sur la place.
  const hall = [gapR.s1 + 0.4, gapR.s1 + 5.4];

  // Les tronçons pleins : un bloc de briques chacun, et leurs arches peintes sur les deux faces (un seul maillage).
  const archGeos = [], hb = Y - 0.5;
  for (const p of RAIL_PIECES) {
    const g = grp((p.s0 + p.s1) / 2);
    place(block(2 * H, hb, p.d, '#5E3D38'), g, 0, hb / 2, 0);
    for (const side of [-1, 1]) {
      // Devant, le hall coupe la façade d'arches.
      const spans = side < 0 && hall[0] > p.s0 && hall[1] < p.s1 ? [[p.s0, hall[0]], [hall[1], p.s1]] : [[p.s0, p.s1]];
      for (const [a, b] of spans) {
        const len = b - a, geo = new THREE.PlaneGeometry(len, hb), uv = geo.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, side < 0 ? (a + uv.getX(i) * len) / 32 : (-b + uv.getX(i) * len) / 32, uv.getY(i) * hb / 6);
        geo.rotateY(side < 0 ? -Math.PI / 2 : Math.PI / 2);
        geo.translate(side * (H + 0.012), hb / 2, (a + b) / 2 - (p.s0 + p.s1) / 2);
        g.updateMatrixWorld();
        geo.applyMatrix4(g.matrixWorld);
        archGeos.push(geo);
      }
    }
  }
  const arch = archTex();
  const archMat = new THREE.MeshStandardMaterial({ map: arch.day.tex, emissive: '#FFFFFF', emissiveMap: arch.night.tex, emissiveIntensity: 1, roughness: 0.9 });
  const arches = new THREE.Mesh(mergeGeometries(archGeos), archMat);
  archGeos.forEach((geo) => geo.dispose());
  arches.receiveShadow = true;
  scene.add(arches);

  // Le tablier, d'un bout à l'autre ; les parapets, sauf le long des quais ; les caténaires.
  const deck = grp((RAIL.s0 + RAIL.s1) / 2);
  place(block(2 * H + 0.4, 0.5, RAIL.s1 - RAIL.s0, '#3A3846'), deck, 0, Y - 0.25, 0);
  for (const [a, b] of [[RAIL.s0, ST.s0], [ST.s1, RAIL.s1]]) {
    const pg = grp((a + b) / 2);
    for (const side of [-1, 1]) place(block(0.25, 0.7, b - a, '#4A4656'), pg, side * (H + 0.08), Y + 0.35, 0);
  }
  // (seulement au-dessus du sol peint : au-delà, la nuit les cache ; ni en gare, ni sur le pont en treillis).
  const canalGap = RAIL_GAPS.find((g) => g.key === 'canal');
  for (let s = GROUND.u0 - BU0 + 3; s < GROUND.u1 - BU0; s += 11) {
    if ((s > ST.s0 - 1 && s < ST.s1 + 1) || (s > canalGap.s0 - 1 && s < canalGap.s1 + 1)) continue;
    const mg = grp(s);
    for (const side of [-1, 1]) place(block(0.12, 3.0, 0.12, '#2E2C36', { shadow: false }), mg, side * (H + 0.1), Y + 1.5, 0);
    place(block(2 * H + 0.4, 0.1, 0.1, '#2E2C36', { shadow: false }), mg, 0, Y + 2.95, 0);
  }
  // Au-dessus des rues : un pont d'acier (rue du Métro, rue de l'Est) ou un linteau de briques (ruelle). Au-dessus du
  // canal : un pont en treillis, ses deux poutres de rive en N, ses entretoises ; dessous, un projecteur éclaire le
  // mur à taguer (pauses.js).
  const fx = { halos: [], pools: [] };
  for (const gp of RAIL_GAPS) {
    const len = gp.s1 - gp.s0 + 0.4, gg = grp((gp.s0 + gp.s1) / 2);
    if (gp.key === 'A') { place(block(2 * H + 0.1, 1.3, len, '#5E3D38'), gg, 0, Y - 1.15, 0); continue; }
    place(block(2 * H + 0.5, 1.4, len, '#2E2C36'), gg, 0, Y - 1.2, 0);
    if (gp.key !== 'canal') {
      for (const side of [-1, 1]) place(block(0.06, 0.1, len - 0.8, LILAC, { shadow: false, ...neon(LILAC, 1.4) }), gg, side * (H + 0.28), Y - 1.85, 0);
      const c = at('B', (gp.s0 + gp.s1) / 2, RAIL.off);
      fx.pools.push([c.x, c.z, 2.2, LILAC, 0.18]);
      continue;
    }
    const steel = '#3E4152', top = Y + 2.5, bottom = Y - 0.5, n = Math.round((len - 0.4) / 1.9), step = (len - 0.4) / n, z0 = -(len - 0.4) / 2;
    for (const side of [-1, 1]) {
      const x = side * (H + 0.38);
      place(block(0.2, 0.24, len - 0.4, steel), gg, x, top, 0);
      place(block(0.2, 0.3, len - 0.2, steel), gg, x, bottom, 0);
      for (let k = 0; k <= n; k++) place(block(0.14, top - bottom, 0.14, steel), gg, x, (top + bottom) / 2, z0 + k * step);
      for (let k = 0; k < n; k++) {
        const dz = step, dy = top - bottom, d = place(block(0.1, Math.hypot(dz, dy), 0.1, steel), gg, x, (top + bottom) / 2, z0 + (k + 0.5) * step);
        d.rotation.x = (k < n / 2 ? 1 : -1) * Math.atan2(dz, dy);
      }
    }
    for (let k = 0; k <= n; k += 2) place(block(2 * H + 0.9, 0.14, 0.14, steel), gg, 0, top, z0 + k * step);
    const w = at('B', gp.s0 + 0.35, RAIL.off + 0.4);
    fx.halos.push([w.x, 3.3, w.z, '#ECE6FF', 1.2]);
    fx.pools.push([w.x + w.ux * 0.6, w.z + w.uz * 0.6, 1.6, '#E6DCFF', 0.3]);
  }

  // La gare : deux quais latéraux, la marquise vitrée (deux poutres de rive, deux rampes de lumière), ses poteaux.
  const sl = ST.s1 - ST.s0, st = grp((ST.s0 + ST.s1) / 2);
  for (const side of [-1, 1]) {
    place(block(1.9, 0.3, sl, '#55515F'), st, side * (H + 0.95), Y + 0.3, 0);
    place(block(0.06, 0.02, sl, WHITE, { shadow: false, ...neon(WHITE, 1.2) }), st, side * (H + 0.1), Y + 0.46, 0);
    place(block(0.18, 0.24, sl + 1, '#2E2C36', { shadow: false }), st, side * (H + 2.11), Y + 3.3, 0);
    place(block(0.3, 0.05, sl, WHITE, { shadow: false, ...neon(WHITE, 1.6) }), st, side * (H + 0.95), Y + 3.17, 0);
    for (let z = -sl / 2 + 2; z <= sl / 2 - 2; z += 5.5) place(block(0.16, 3.0, 0.16, '#2E2C36', { shadow: false }), st, side * (H + 1.75), Y + 1.8, z);
  }
  const glass = new THREE.Mesh(new THREE.BoxGeometry(2 * H + 4.4, 0.06, sl + 1), new THREE.MeshStandardMaterial({ color: '#CFC6FF', transparent: true, opacity: 0.18, roughness: 0.1, metalness: 0.2, depthWrite: false }));
  glass.position.y = Y + 3.3;
  glass.userData.noMerge = true;
  st.add(glass);
  // Le nom de la gare sur la rive des quais, de part et d'autre de la rue ; les lueurs de la marquise.
  for (const s of [ST.s0 + 4.5, ST.s1 - 4.5]) {
    const p = at('B', s, RAIL.off - H - 1.92);
    signPlane(scene, neonTex('CARREFOUR · L2', WHITE, { w: 512, h: 64 }).tex, 4.2, 0.5, p.x, Y + 0.25, p.z, front);
  }
  for (let s = ST.s0 + 3; s < ST.s1; s += 6.5) for (const side of [-1, 1]) {
    const p = at('B', s, RAIL.off + side * (H + 0.95));
    fx.halos.push([p.x, Y + 3.0, p.z, '#ECE6FF', 1.6]);
  }
  // Le hall de la gare, vitré, sous les voies ; sa lumière se répand sur la place.
  const ht = hallTex(), hw = hall[1] - hall[0];
  const hallMat = new THREE.MeshStandardMaterial({ map: ht.day.tex, emissive: '#FFFFFF', emissiveMap: ht.night.tex, emissiveIntensity: 1, roughness: 0.25, metalness: 0.2 });
  const hp = at('B', (hall[0] + hall[1]) / 2, RAIL.off - H - 0.02);
  const hallMesh = new THREE.Mesh(new THREE.PlaneGeometry(hw, 4.2), hallMat);
  hallMesh.position.set(hp.x, 2.1, hp.z);
  hallMesh.rotation.y = front;
  hallMesh.userData.noMerge = true;
  scene.add(hallMesh);
  const hf = at('B', (hall[0] + hall[1]) / 2, RAIL.off - H - 1.6);
  fx.pools.push([hf.x, hf.z, 2.6, '#E6DCFF', 0.3, 1.6]);
  fx.halos.push([hp.x + Math.sin(front) * 0.3, 3.9, hp.z + Math.cos(front) * 0.3, '#ECE6FF', 2.4]);
  fx.streaks = [{ x: hp.x, z: hp.z, facing: [Math.sin(front), Math.cos(front)], len: 4.5, w: hw, color: '#E6DCFF', a: 0.4 }];
  return { fx, glowMats: [hallMat], archMat, gapR };
}

// Position de la tête d'une rame (distance parcourue depuis son départ, 40 m avant le bout du viaduc) à l'instant tc
// de son cycle : elle roule, freine sur 22 m, s'arrête six secondes à stop, repart.
function headAt(tc, stop) {
  const v = SPEED, s0 = -40, T = (2 * BRAKE) / v;
  const tA = (stop - BRAKE - s0) / v, tB = tA + T, tC = tB + DWELL, tD = tC + T;
  if (tc < tA) return s0 + v * tc;
  if (tc < tB) { const u = tc - tA; return stop - BRAKE + v * u - (v / T) * u * u / 2; }
  if (tc < tC) return stop;
  if (tc < tD) { const u = tc - tC; return stop + (v / T) * u * u / 2; }
  return stop + BRAKE + v * (tc - tD);
}
// Les deux rames : vers l'est sur la voie côté boulevard, vers l'ouest sur l'autre, à une demi-période d'écart.
function trains(scene) {
  // Les deux grands flancs gardent leurs coordonnées de texture (les fenêtres) ; les autres faces, un point sombre.
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const g = new THREE.BoxGeometry(6, 1.7, 1.6).toNonIndexed();
    const uv = g.attributes.uv;
    for (let v = 0; v < 24; v++) uv.setXY(v, 0.01, 0.02);
    g.translate(-i * 6.3, 0, 0);
    parts.push(g);
  }
  const nose = new THREE.CylinderGeometry(0.8, 0.8, 1.6, 10, 1, false, 0, Math.PI).toNonIndexed();
  nose.rotateX(Math.PI / 2);
  nose.scale(1.4, 1.06, 1);
  nose.translate(3, 0, 0);
  const nuv = nose.attributes.uv;
  for (let v = 0; v < nuv.count; v++) nuv.setXY(v, 0.01, 0.02);
  parts.push(nose);
  const geo = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  const material = new THREE.MeshStandardMaterial({ color: '#2B2838', roughness: 0.35, metalness: 0.55, emissive: '#FFFFFF', emissiveMap: trainTex(), emissiveIntensity: 1 });
  const stopC = (RAIL.station.s0 + RAIL.station.s1) / 2 - RAIL.s0;
  const runs = [-1, 1].map((side, i) => {
    const L = railLine(side * RAIL.track), dir = side < 0 ? 1 : -1;
    const mesh = new THREE.Mesh(geo, material);
    mesh.rotation.y = L.rot - Math.PI / 2 + (dir < 0 ? Math.PI : 0);
    mesh.userData.noMerge = true;
    scene.add(mesh);
    const head = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex(), color: WHITE, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    head.scale.set(2.4, 2.4, 1);
    head.position.set(4.2, -0.2, 0);
    mesh.add(head);
    const stop = (dir > 0 ? stopC : L.len - stopC) + TRAIN_LEN / 2;
    const period = (L.len + 80) / SPEED + (2 * BRAKE) / SPEED + DWELL + 4;
    return { L, dir, mesh, stop, period, phase: (i * period) / 2 };
  });
  return {
    material,
    update(t) {
      for (const r of runs) {
        const d = headAt((t + r.phase) % r.period, r.stop);
        r.mesh.visible = d > 0 && d - TRAIN_LEN < r.L.len;
        if (!r.mesh.visible) continue;
        // Le centre de la première voiture, 3 m derrière le nez.
        const s = r.dir > 0 ? d - 3 : r.L.len - d + 3;
        r.mesh.position.set(r.L.a[0] + r.L.ux * s, RAIL.y + 1.0, r.L.a[1] + r.L.uz * s);
      }
    },
  };
}

// Toute la ville.
export function buildCity(scene) {
  const facades = [], signs = [], tails = [], blinkers = [], lights = [];
  LITTER_SPOTS.length = 0;
  const tw = towers(scene, facades, signs);
  const vd = viaduct(scene);
  facades.push(vd.archMat);
  flushFacades(facades);
  const al = alley(scene, tails);
  const mt = metro(scene);
  const bb = bossBench(scene);
  const st = streets(scene, lights);
  signs.push(...st.signs);
  plates(scene);
  curbs(scene);
  const work = hoardings(scene);
  const pk = park(scene);
  const cn = buildCanal(scene);
  // Le sol en dernier : il peint les détritus là où le mobilier les a laissés.
  const groundMat = ground(scene);
  lights.push(al.light, bb.light, ...cn.lights);
  // Les lueurs (effets.js) : halos, faisceaux, flaques de lumière, reflets sur le sol mouillé, hologramme.
  const glowOf = (a, k = 0.6) => [a.x + Math.sin(a.rotY) * 0.4, a.y, a.z + Math.cos(a.rotY) * 0.4, a.color === WHITE ? LILAC : a.color, Math.max(a.w, a.h) * k, a.flick || 0];
  const bs = st.busStop, heads = [...st.heads, bb.head, ...cn.heads, ...pk.heads], H = tw.holo;
  // La flaque de lumière d'un lampadaire, de rayon r, qui ne déborde pas sur l'eau (elle flotterait au-dessus) : au
  // bord du quai, elle recule vers la terre ; sur le pont du boulevard, elle reste sur le tablier. null : rien à poser.
  const [w0, w1] = CANAL.water;
  const poolAt = (x, z, r) => {
    let [u, v] = UV(x, z);
    if (u < w0 - r || u > w1 + r) return [x, z, r];
    if (Math.abs(v) < B_EDGE) { r = Math.min(r, B_EDGE + 0.2); v = Math.sign(v) * Math.min(Math.abs(v), B_EDGE + 0.2 - r); }
    else if (u <= w0) u = Math.min(u, w0 + 0.15 - r);
    else if (u >= w1) u = Math.max(u, w1 - 0.15 + r);
    else return null;
    return [...P(u, v), r];
  };
  const byWater = (h) => { const [u] = UV(h.x, h.z); return u > w0 - 4 && u < w1 + 1; };
  const lampPools = heads.flatMap((h) => [poolAt(h.x, h.z, 3.5), byWater(h) ? null : [h.x, h.z, 6.6]].filter(Boolean).map(([x, z, r], i) => [x, z, r, '#D8D0FF', i ? 0.15 : 0.5]));
  // Devant les services de la place : la lumière de leurs vitres et des plaques du Mur des livraisons.
  const svcPools = Object.values(SERVICES).map((S) => { const [x, z] = toWorld(S, 0, S.d / 2 + 1.3); return [x, z, S.id === 'bibliotheque' ? 2.6 : 2.2, S.id === 'controle' ? ROSE : LILAC, 0.3]; });
  const fx = {
    halos: [
      ...heads.map((h) => [h.x, h.y + 0.15, h.z, '#E6E0FF', 2.0]), ...mt.halos, al.halo, ...cn.fx.halos,
      ...work.map(([x, y, z]) => [x, y, z, LILAC, 1.1, 0.1]),
      [tw.adAt[0], tw.adAt[1], tw.adAt[2], LILAC, 3.4, 0.15],
      [bs.x, 2.35, bs.z, LILAC, 2.4],
      ...st.vending.map((v, i) => [v.x, 1.9, v.z, i ? ROSE : LILAC, 1.4]),
      ...pk.cart.lanterns.map((p) => [p.x, p.y, p.z, ROSE, 1.3]), ...pk.halos,
      ...st.glows.map(([x, y, z, color, s = 0.9]) => [x, y, z, color, s, s > 2 ? 0 : 0.1]),
      [H.x, H.y + 0.1, H.z, MAGENTA, 2.2], [H.x, H.y + H.h * 0.45, H.z, MAGENTA, 6.5, 0.2], ...vd.fx.halos,
      ...tw.atlas.map((a) => glowOf(a)),
    ],
    cones: heads.map((h) => ({ x: h.x, y: h.y + 0.2, z: h.z, h: h.y + 0.1, r0: 0.2, r1: 2.3 * (h.y / 4.9), color: '#DCD4FF', a: 0.1 })),
    pools: [
      ...lampPools, ...svcPools, ...mt.pools, al.pool, ...vd.fx.pools, ...cn.fx.pools,
      [bs.x, bs.z, 1.6, LILAC, 0.22, 1.6],
      ...tw.shops.map(({ x, z, rotY, w, color }) => [x + Math.sin(rotY) * 1.1, z + Math.cos(rotY) * 1.1, 1.4, color, 0.26, w / 2.8]),
      ...st.vending.map((v, i) => [v.x - v.nx * 0.6, v.z - v.nz * 0.6, 1.0, i ? ROSE : LILAC, 0.35]),
      ...pk.cart.lanterns.map((p) => [p.x, p.z, 1.5, ROSE, 0.25]), ...pk.pools,
    ],
    streaks: [
      ...heads.filter((h) => !byWater(h)).map((h) => ({ x: h.x, z: h.z, facing: [1, 1], len: 4.2, w: 0.8, color: '#E6E0FF', a: 0.55 })),
      ...tw.atlas.filter((a) => a.y < 9).map((a) => ({ x: a.x + Math.sin(a.rotY) * 0.3, z: a.z + Math.cos(a.rotY) * 0.3, facing: [Math.sin(a.rotY), Math.cos(a.rotY)], len: 4.5, w: 1.0, color: a.color === WHITE ? LILAC : a.color, a: 0.45 })),
      { x: bs.x, z: bs.z, facing: [-bs.nx, -bs.nz], len: 2.6, w: 2.4, color: LILAC, a: 0.35 }, ...vd.fx.streaks,
      { x: tw.adAt[0], z: tw.adAt[2], facing: [Math.sin(tw.adAt[3]), Math.cos(tw.adAt[3])], len: 5.0, w: 3.0, color: WHITE, a: 0.18 },
      ...tw.shops.map(({ x, z, rotY, w, color }) => ({ x: x + Math.sin(rotY) * 0.2, z: z + Math.cos(rotY) * 0.2, facing: [Math.sin(rotY), Math.cos(rotY)], len: 4.0, w, color, a: 0.4 })),
    ],
    holograms: [H],
    signs: tw.atlas,
  };
  return {
    boss: bb.boss, entrance: mt.entrance, metroHit: mt.hit, facades, signs, tails, lights, ad: tw.ad, groundMat, fx,
    blinkers, traffic: traffic(scene), train: { ...trains(scene), glow: vd.glowMats }, water: cn,
    vents: [...VENTS.map(([x, z]) => new V3(x, 0, z)), pk.cart.steam, pk.mist],
  };
}
