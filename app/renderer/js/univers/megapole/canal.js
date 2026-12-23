// Le canal de Mégapole (plan.js : CANAL), du nord au sud : l'eau noire sous la rue, qui reflète le ciel et, la nuit,
// les néons en longues traînées tremblantes ; les murs de quai et leur margelle, les bittes d'amarrage, deux échelles ;
// le pont des Néons (le boulevard), sa rambarde et son nom sur le tablier ; la passerelle du square ; la péniche-bar
// amarrée au quai ouest, ses fenêtres allumées et sa guirlande ; des arbres et des réverbères sur les quais.
// Tout se construit dans un groupe aligné sur le canal : son x local va vers l'est (u), son z local vers le sud (-v).
import * as THREE from 'three';
import { place, cyl, canvasTexture } from '../../kit.js';
import { CANAL, GROUND, RAIL, B_EDGE, P, rotUV } from './plan.js';
import { ROSE, LILAC, PEACH, WHITE, MAGENTA, neonTex } from './peintures.js';
import { block, neon, signPlane, railing, lantern, cables, lamp, tree, DARK, STEEL } from './mobilier.js';

const CV = (GROUND.v0 + GROUND.v1) / 2, LEN = GROUND.v1 - GROUND.v0, HW = CANAL.w / 2, Y = CANAL.y;
// Du repère du boulevard vers le repère du groupe : [x, z].
const L = (u, v) => [u - CANAL.u, -(v - CV)];
// Les réverbères des quais : [u, v, côté de l'eau (1 : à l'est), éclaire vraiment].
const QUAY_LAMPS = [
  [CANAL.water[0] - 0.55, 10.5, 1, true], [CANAL.water[0] - 0.55, 15.2, 1], [CANAL.water[0] - 0.55, -11, 1], [CANAL.water[0] - 0.55, -20.5, 1],
  [CANAL.water[1] + 0.55, 14.5, -1], [CANAL.water[1] + 0.55, 8.5, -1], [CANAL.water[1] + 0.55, -20.5, -1],
];

// Les reflets des néons sur l'eau (une texture d'émission : noire là où rien ne brille). En travers, les 9 m de l'eau ;
// en long, tout le canal, le nord en haut. Chaque lumière proche s'étire en traînée vers la caméra (vers le sud, un peu
// vers l'est : à l'écran, à la verticale), faite de petits éclats que les rides de l'eau décalent.
function reflectionTex() {
  const W = 256, H = 2048, px = (u) => ((u - CANAL.water[0]) / CANAL.w) * W, py = (v) => ((GROUND.v1 - v) / LEN) * H;
  let seed = 7;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return canvasTexture(W, H, (ctx) => {
    ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    // Une traînée : partie de (u, v), vers la caméra sur len mètres, large de w mètres (plus étroite au loin).
    const streak = (u, v, len, w, color, a = 0.55) => {
      ctx.shadowColor = color; ctx.shadowBlur = 6; ctx.fillStyle = color;
      for (let d = 0; d < len; d += 0.12 + r() * 0.16) {
        const k = 1 - d / len, x = px(u + d * 0.42 + (r() - 0.5) * w * 0.7), half = Math.max(1.5, (w * (0.25 + 0.5 * r()) * (0.4 + 0.6 * k) * W) / CANAL.w / 2);
        ctx.globalAlpha = a * k * (0.35 + r() * 0.65);
        ctx.fillRect(x - half, py(v - d), half * 2, Math.max(2, (0.05 + r() * 0.08) * (H / LEN)));
      }
    };
    // Sous le pont des Néons : la rambarde lumineuse et les réverbères du pont.
    for (let u = CANAL.water[0] + 0.5; u < CANAL.water[1]; u += 0.9) streak(u, -B_EDGE - 0.2, 3 + r() * 3, 0.35, LILAC, 0.35);
    streak(CANAL.u - 1.5, -B_EDGE - 1, 9, 0.9, '#E6E0FF', 0.6);
    streak(CANAL.u + 2.0, -B_EDGE - 1, 7, 0.8, '#E6E0FF', 0.5);
    // Au nord du pont : le hall et les vitres des services, le pont en treillis et sa rampe lilas.
    const w0 = CANAL.water[0], front = RAIL.off - RAIL.half;
    for (const [u, v, len, w, c, a] of [[w0 + 1.1, front - 4.5, 6, 1.0, LILAC, 0.45], [w0 + 1.9, front - 1, 5, 0.8, ROSE, 0.35], [w0 + 2.4, front, 5, 2.0, LILAC, 0.3], [w0 + 4.8, front, 5, 2.0, LILAC, 0.3], [w0 + 0.9, front - 8.5, 5, 0.7, PEACH, 0.35]]) streak(u, v, len, w, c, a);
    // La péniche : ses fenêtres et sa guirlande, à l'est de la coque.
    for (const [u, len, c] of [[CANAL.boat.u + 1.6, 6, PEACH], [CANAL.boat.u + 2.2, 4.5, ROSE], [CANAL.boat.u + 2.8, 5, PEACH]]) streak(u, CANAL.boat.v0 + 0.5, len, 0.5, c, 0.5);
    // La passerelle et ses lanternes ; le marché, plus loin, en reflets roses et diffus.
    for (const u of [CANAL.water[0] + 1, CANAL.water[1] - 1]) streak(u, CANAL.foot - CANAL.footW / 2 - 0.2, 6, 0.6, ROSE, 0.5);
    for (let i = 0; i < 6; i++) streak(CANAL.water[1] - 0.6 - r() * 1.4, 4.5 + r() * 6, 3 + r() * 3, 0.35, MAGENTA, 0.25);
    // Les réverbères du quai ouest : leur lumière tombe sur l'eau, devant eux (ceux du quai est se reflètent hors du
    // canal, vus d'ici).
    for (const [u, v, side] of QUAY_LAMPS) if (side > 0) { streak(u + 0.9, v - 0.6, 9, 1.1, '#E6E0FF', 0.6); streak(u + 1.6, v - 1.5, 6, 0.6, LILAC, 0.35); }
    // Des éclats épars, ailleurs.
    for (let i = 0; i < 26; i++) streak(CANAL.water[0] + 0.4 + r() * (CANAL.w - 0.8), GROUND.v0 + r() * LEN, 1 + r() * 2.5, 0.25, [LILAC, ROSE, WHITE][i % 3], 0.18);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.shadowBlur = 0;
  });
}

export function buildCanal(scene) {
  const g = new THREE.Group();
  const [cx, cz] = P(CANAL.u, CV);
  g.position.set(cx, 0, cz);
  g.rotation.y = rotUV(0, -1);
  scene.add(g);
  const halos = [], pools = [], heads = [];

  // L'eau : un plan sombre et lisse (il reflète le panorama de la ville), et les traînées des néons qui tremblent.
  const refl = reflectionTex();
  refl.tex.wrapT = THREE.RepeatWrapping;
  const waterMat = new THREE.MeshStandardMaterial({ color: '#100E22', roughness: 0.1, metalness: 0.55, emissive: '#FFFFFF', emissiveMap: refl.tex, emissiveIntensity: 1 });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(CANAL.w + 0.1, LEN), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, Y, 0);
  water.receiveShadow = true;
  water.userData.noMerge = true;
  g.add(water);

  // Les murs de quai, de la margelle jusque sous l'eau, une bande sombre au ras de l'eau ; la margelle claire (pas sur
  // le pont : la chaussée passe par-dessus).
  for (const s of [-1, 1]) {
    place(block(0.3, -Y + 0.7, LEN, '#3B3748', { shadow: false }), g, s * (HW + 0.15), (Y - 0.7) / 2, 0);
    place(block(0.02, 0.22, LEN, '#1C1A26', { shadow: false }), g, s * (HW - 0.005), Y + 0.12, 0);
    for (const [v0, v1] of [[GROUND.v0, -B_EDGE], [B_EDGE, GROUND.v1]]) {
      const [, za] = L(0, v0), [, zb] = L(0, v1);
      place(block(0.42, 0.06, Math.abs(za - zb), '#6E6A80', { shadow: false }), g, s * (HW + 0.18), 0.03, (za + zb) / 2);
    }
  }
  // Les bittes d'amarrage (pas sous le pont), deux échelles scellées dans le quai ouest.
  for (const s of [-1, 1]) for (let v = GROUND.v0 + 3; v < GROUND.v1 - 2; v += 6.5) {
    if (Math.abs(v) < B_EDGE + 0.6 || Math.abs(v - CANAL.foot) < 1.6) continue;
    const [, lz] = L(0, v);
    place(cyl(0.11, 0.14, 0.38, '#2A2834', 8), g, s * (HW + 0.45), 0.19, lz);
    place(cyl(0.16, 0.16, 0.06, '#2A2834', 8), g, s * (HW + 0.45), 0.38, lz);
  }
  for (const v of [-22, 12]) {
    const [, lz] = L(0, v);
    for (const dz of [-0.22, 0.22]) place(block(0.05, -Y + 0.4, 0.05, STEEL), g, -HW + 0.05, (Y - 0.4) / 2 + 0.2, lz + dz);
    for (let y = Y + 0.1; y < 0.2; y += 0.28) place(block(0.05, 0.04, 0.48, STEEL), g, -HW + 0.06, y, lz);
  }

  // Le pont des Néons : la tranche du tablier au-dessus de l'eau, son nom en néon côté sud ; les rambardes et leur
  // liseré lilas, de chaque côté du boulevard.
  for (const s of [-1, 1]) {
    const [, lz] = L(0, s * B_EDGE);
    place(block(CANAL.w + 0.6, 0.85, 0.3, '#2E2B3C'), g, 0, -0.42, lz - s * 0.15);
    place(block(CANAL.w + 0.6, 0.05, 0.04, LILAC, { shadow: false, ...neon(LILAC, 1.6) }), g, 0, -0.05, lz - s * 0.31);
    railing(g, -HW - 0.3, lz + s * 0.06, HW + 0.3, lz + s * 0.06, 1.0, '#4A4656');
    place(block(CANAL.w + 0.6, 0.04, 0.05, LILAC, { shadow: false, ...neon(LILAC, 1.2) }), g, 0, 1.03, lz + s * 0.06);
  }
  {
    const [, lz] = L(0, -B_EDGE);
    signPlane(g, neonTex('PONT DES NÉONS', ROSE, { w: 512, h: 64 }).tex, 3.4, 0.42, 0, -0.42, lz + 0.32);
    const [hx, hz] = P(CANAL.u, -B_EDGE - 0.7);
    halos.push([hx, -0.3, hz, ROSE, 2.2]);
  }

  // La passerelle du square : un tablier de planches, ses garde-corps et leur liseré rose, une lanterne à chaque bout.
  {
    const [, lz] = L(0, CANAL.foot), len = CANAL.w + 1.2, w = CANAL.footW;
    place(block(len, 0.22, w, '#4A4256'), g, 0, -0.1, lz);
    for (let k = -len / 2 + 0.15; k < len / 2; k += 0.3) place(block(0.02, 0.005, w - 0.1, '#2E2836', { shadow: false }), g, k, 0.012, lz);
    for (const s of [-1, 1]) {
      railing(g, -len / 2, lz + s * (w / 2 - 0.05), len / 2, lz + s * (w / 2 - 0.05), 1.0, '#4A4656');
      place(block(len, 0.04, 0.05, ROSE, { shadow: false, ...neon(ROSE, 1.4) }), g, 0, 1.03, lz + s * (w / 2 - 0.05));
    }
    place(block(len - 0.4, 0.06, 0.06, ROSE, { shadow: false, ...neon(ROSE, 1.1) }), g, 0, -0.22, lz + w / 2);
    for (const s of [-1, 1]) {
      const x = s * (len / 2 - 0.1), z = lz + w / 2 - 0.05;
      place(block(0.08, 1.6, 0.08, DARK), g, x, 0.8, z);
      g.updateMatrixWorld(true);
      const p = g.localToWorld(new THREE.Vector3(x, 1.75, z));
      lantern(scene, p.x, p.y, p.z, ROSE);
      halos.push([p.x, p.y, p.z, ROSE, 1.3]);
      pools.push([p.x, p.z, 1.4, ROSE, 0.22]);
    }
  }

  // La péniche-bar : coque sombre, pont, cabine aux fenêtres allumées, toit, son nom en néon tourné vers l'eau, une
  // guirlande de lanternes, la passerelle d'embarquement jusqu'au quai.
  {
    const B = CANAL.boat, [bx] = L(B.u, 0), [, z0] = L(0, B.v0), [, z1] = L(0, B.v1), bz = (z0 + z1) / 2, len = Math.abs(z0 - z1);
    const boat = new THREE.Group();
    boat.position.set(bx, Y, bz);
    g.add(boat);
    place(block(B.w, 0.95, len, '#2B2338'), boat, 0, 0.12, 0);
    place(block(B.w * 0.7, 0.95, 0.9, '#2B2338'), boat, 0, 0.12, len / 2 + 0.3).rotation.y = Math.PI / 4;
    place(block(B.w + 0.04, 0.08, len + 0.04, '#5A4A6A'), boat, 0, 0.6, 0);
    place(block(B.w - 0.1, 0.05, len - 0.2, '#4A3F5E'), boat, 0, 0.6, 0);
    const cl = len * 0.6, cz = -len * 0.08;
    place(block(B.w - 0.5, 1.2, cl, '#3B2F4F'), boat, 0, 1.22, cz);
    place(block(B.w - 0.3, 0.08, cl + 0.3, '#251E33'), boat, 0, 1.86, cz);
    for (let k = 0; k < 5; k++) place(block(0.03, 0.42, cl / 5 - 0.25, PEACH, { shadow: false, ...neon(PEACH, 1.4) }), boat, (B.w - 0.5) / 2 + 0.01, 1.32, cz - cl / 2 + (k + 0.5) * (cl / 5));
    place(block(B.w - 0.9, 0.42, 0.03, PEACH, { shadow: false, ...neon(PEACH, 1.4) }), boat, 0, 1.32, cz + cl / 2 + 0.01);
    signPlane(boat, neonTex('PÉNICHE', ROSE, { w: 512, h: 96 }).tex, 1.9, 0.38, (B.w - 0.5) / 2 + 0.03, 2.15, cz, Math.PI / 2);
    // La guirlande, d'un mât à l'autre, au-dessus du pont, côté canal.
    const mastA = [B.w / 2 - 0.15, 2.4, -len / 2 + 0.4], mastB = [B.w / 2 - 0.15, 2.4, len / 2 - 0.4];
    for (const m of [mastA, mastB]) place(block(0.06, 1.8, 0.06, DARK), boat, m[0], 1.5, m[2]);
    boat.updateMatrixWorld(true);
    const wa = boat.localToWorld(new THREE.Vector3(...mastA)), wb = boat.localToWorld(new THREE.Vector3(...mastB));
    cables(scene, [[[wa.x, wa.y, wa.z], [wb.x, wb.y, wb.z], 0.5]]);
    for (let i = 0; i < 7; i++) {
      const k = (i + 0.5) / 7, y = wa.y - Math.sin(Math.PI * k) * 0.5 - 0.5, color = [ROSE, PEACH, LILAC][i % 3];
      const x = wa.x + (wb.x - wa.x) * k, z = wa.z + (wb.z - wa.z) * k;
      lantern(scene, x, y, z, color);
      if (i % 2 === 0) halos.push([x, y, z, color, 1.0]);
    }
    const win = boat.localToWorld(new THREE.Vector3(B.w / 2, 1.3, cz));
    halos.push([win.x, win.y, win.z, PEACH, 2.4]);
    // La passerelle d'embarquement, du pont au quai.
    const gang = place(block(0.6, 0.05, 1.2, '#5A5266'), boat, -B.w / 2 - 0.45, 0.72, cz + cl / 2 - 0.4);
    gang.rotation.z = -0.35;
  }

  // Sur le quai est, deux arbres.
  for (const [u, v, kind, seed] of [[CANAL.quays[1] - 1.0, 11.6, 'tilleul', 9], [CANAL.quays[1] - 1.0, -9.5, 'cerisier', 11]]) {
    const [x, z] = P(u, v);
    tree(scene, x, z, { kind, seed, scale: 0.9 });
  }
  // Les réverbères des quais (QUAY_LAMPS), tournés vers l'eau ; celui du quai ouest, au bord de la place, éclaire vraiment.
  const lights = [];
  for (const [u, v, side, lit] of QUAY_LAMPS) {
    const [x, z] = P(u, v), head = lamp(scene, x, z, rotUV(side, 0), 4.4);
    heads.push(head);
    if (lit) lights.push([head.x, head.y - 0.3, head.z, '#E0D8FF', 18, 16]);
  }
  return {
    group: g, heads, lights, glowMats: [waterMat], fx: { halos, pools },
    // L'eau frissonne : les reflets ondulent un peu.
    update(t) { refl.tex.offset.set(Math.sin(t * 0.9) * 0.004, Math.sin(t * 0.37) * 0.0015); },
  };
}
