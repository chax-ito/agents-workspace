// La nuit des Alizés (plan.js : NUIT, où sont le feu et les torches) : au crépuscule, les torches de bambou
// s'allument (au pied de ton ponton, autour du feu, sur l'embarcadère) et leurs flammes dansent ; le feu de camp, en haut de
// la plage est, prend, crépite, lance des étincelles et éclaire le sable autour de lui ; des lucioles flottent à la lisière
// de la jungle. (Le lagon qui luit au bord de l'eau est dans eau.js.) Le jour, il ne reste que les torches éteintes et
// le cercle de pierres, ses bûches et ses cendres.
import * as THREE from 'three';
import { place, rng, canvasTexture } from '../../kit.js';
import { NUIT } from './plan.js';
import { C } from './peintures.js';
import { solid, post } from './mobilier.js';

// Les flammes : une matière qui luit (son intensité suit la nuit), deux tons.
const flameMat = (color) => new THREE.MeshStandardMaterial({ color: '#2A2018', emissive: color, emissiveIntensity: 0, roughness: 1 });
const FLAME = new THREE.ConeGeometry(0.09, 0.32, 7).translate(0, 0.16, 0);
let glowTex = null;
const softDot = () => (glowTex ??= canvasTexture(64, 64, (ctx, w) => {
  const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, w);
}).tex);

// Une torche de bambou : la hampe, la coupelle de fibres, la flamme (et sa petite sœur, plus claire, dedans).
function torch(parent, [x, z, y0 = 0], outer, inner) {
  post(parent, x, y0, y0 + 1.55, z, 0.035, C.bamboo, 6);
  place(solid(new THREE.CylinderGeometry(0.1, 0.07, 0.16, 8), C.thatch), parent, x, y0 + 1.6, z);
  const flame = new THREE.Group();
  flame.position.set(x, y0 + 1.68, z);
  flame.userData.noMerge = true;
  parent.add(flame);
  const a = new THREE.Mesh(FLAME, outer), b = new THREE.Mesh(FLAME, inner);
  b.scale.setScalar(0.55);
  b.position.y = 0.01;
  for (const m of [a, b]) { m.castShadow = false; m.raycast = () => {}; flame.add(m); }
  return flame;
}

// Le feu de camp : le cercle de pierres, les cendres, deux bûches croisées, les flammes, les étincelles, sa lumière.
function campfire(parent, scene, [x, z], outer, inner) {
  const R = rng(5);
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  parent.add(g);
  place(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 0.03, 16), new THREE.MeshStandardMaterial({ color: '#5A534C', roughness: 1 })), g, 0, 0.015, 0);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const s = place(solid(new THREE.IcosahedronGeometry(0.12 + R() * 0.05, 0), i % 2 ? C.rock : C.rockD), g, Math.cos(a) * 0.62, 0.06, Math.sin(a) * 0.62);
    s.rotation.set(R() * 3, R() * 3, 0);
  }
  for (const r of [0.5, -0.6]) {
    const log = place(solid(new THREE.CylinderGeometry(0.07, 0.08, 0.85, 7), '#6B4E36'), g, 0, 0.09, 0);
    log.rotation.set(Math.PI / 2, r, 0.25);
  }
  const flames = new THREE.Group();
  flames.position.y = 0.1;
  flames.userData.noMerge = true;
  g.add(flames);
  const tongues = [[0, 0, 2.2], [0.12, 0.06, 1.6], [-0.1, 0.08, 1.5], [0.03, -0.12, 1.4]].map(([fx, fz, h], i) => {
    const m = new THREE.Mesh(FLAME, i ? outer : inner);
    m.position.set(fx, 0, fz);
    m.scale.set(1.6, h, 1.6);
    m.castShadow = false;
    m.raycast = () => {};
    flames.add(m);
    return { m, h, phase: i * 1.7 };
  });
  // Les étincelles : de petits points qui montent et s'éteignent.
  const sparks = Array.from({ length: 10 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: '#FFD9A8', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    s.scale.setScalar(0.09);
    s.raycast = () => {};
    flames.add(s);
    return { s, phase: i / 10, drift: R() * Math.PI * 2 };
  });
  const light = new THREE.PointLight('#FFB877', 0, 10, 1.7);
  light.position.set(x, 1.1, z);
  scene.add(light);
  return { flames, tongues, sparks, light };
}

// Les lucioles, à la lisière de la jungle (derrière la plage, et autour des hamacs) : des points qui errent.
function fireflies(parent) {
  const R = rng(17), n = 46;
  const zones = [[-20, 18, -23.5, -21], [-31, -26, 2, 12], [24, 30, -10, 2]];
  const base = [], pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const [x0, x1, z0, z1] = zones[i % zones.length];
    base.push({ x: x0 + R() * (x1 - x0), y: 0.6 + R() * 1.8, z: z0 + R() * (z1 - z0), p: R() * 10 });
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ map: softDot(), color: '#D6F2B0', size: 7, sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  points.frustumCulled = false;
  points.raycast = () => {};
  points.userData.noMerge = true;
  parent.add(points);
  return {
    points,
    update(t) {
      base.forEach((b, i) => {
        pos[i * 3] = b.x + Math.sin(t * 0.3 + b.p) * 0.8;
        pos[i * 3 + 1] = b.y + Math.sin(t * 0.7 + b.p * 2) * 0.3;
        pos[i * 3 + 2] = b.z + Math.cos(t * 0.25 + b.p) * 0.8;
      });
      geo.attributes.position.needsUpdate = true;
    },
  };
}

// La nuit, dans parent (l'île) ; la lumière du feu va dans scene. update(t, dt, night) : tout s'allume avec la nuit
// (night : 0 le jour, 1 la nuit ; les flammes prennent dès le crépuscule).
export function createNuit(parent, scene) {
  const outer = flameMat('#FFB066'), inner = flameMat('#FFE2B0');
  const torches = NUIT.torches.map((t, i) => ({ f: torch(parent, t, outer, inner), phase: i * 1.37 }));
  const fire = campfire(parent, scene, NUIT.feu, outer, inner);
  const flies = fireflies(parent);
  return {
    update(t, dt, night) {
      // Allumées un peu avant la nuit noire : dès le premier quart du crépuscule.
      const lit = Math.min(1, Math.max(0, (night - 0.08) / 0.4));
      outer.emissiveIntensity = 2.2 * lit;
      inner.emissiveIntensity = 3.0 * lit;
      for (const { f, phase } of torches) {
        f.visible = lit > 0.01;
        if (!f.visible) continue;
        const k = 0.85 + 0.2 * Math.sin(t * 9 + phase) * Math.sin(t * 5.3 + phase * 2);
        f.scale.set(1, k, 1);
        f.rotation.z = Math.sin(t * 3 + phase) * 0.08;
      }
      fire.flames.visible = lit > 0.01;
      fire.light.intensity = lit * (5.5 + Math.sin(t * 13) * 0.6 + Math.sin(t * 7.3) * 0.8);
      if (fire.flames.visible) {
        for (const { m, h, phase } of fire.tongues) m.scale.y = h * (0.8 + 0.25 * Math.sin(t * 10 + phase) * Math.sin(t * 6.1 + phase));
        for (const s of fire.sparks) {
          const age = (t * 0.45 + s.phase) % 1;
          s.s.position.set(Math.sin(s.drift + age * 3) * 0.25 * age, 0.3 + age * 1.9, Math.cos(s.drift + age * 2) * 0.25 * age);
          s.s.material.opacity = lit * (1 - age) * 0.9;
        }
      }
      flies.points.visible = night > 0.5;
      if (flies.points.visible) {
        flies.points.material.opacity = Math.min(1, (night - 0.5) * 2) * (0.75 + 0.25 * Math.sin(t * 2.7));
        flies.update(t);
      }
    },
  };
}
