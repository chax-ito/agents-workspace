// Les effets de lumière et d'atmosphère de Mégapole, calculés par la carte graphique : chaque famille d'effets est
// un seul maillage (un appel de dessin), animé par l'heure dans ses shaders, sans travail du processeur à chaque
// image. Halos des néons et des lampes (une lueur « bloom » sans post-traitement), faisceaux sous les lampadaires,
// flaques de lumière au sol, reflets des enseignes sur la chaussée mouillée (qui suivent le regard),
// enseignes lumineuses des immeubles.
import * as THREE from 'three';
import { canvasTexture } from '../../kit.js';

// Les uniformes communs, mis à jour une fois par image (tick, depuis decor.js).
export const U = {
  uTime: { value: 0 }, uViewH: { value: 900 }, uGain: { value: 1 },
};
// L'heure boucle sur une heure (précision des flottants).
export function tick(t, renderer, gain) {
  U.uTime.value = t % 3600;
  U.uViewH.value = renderer.domElement.height;
  U.uGain.value = gain;
}

// Couleur CSS → composantes telles quelles (les shaders écrivent directement dans l'image).
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

const HEAD = `
uniform float uTime, uViewH, uGain;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
float flicker(float k, float ph) {
  if (k <= 0.0) return 1.0;
  float s = sin(uTime * (2.0 + k * 5.0) + ph * 6.2831);
  float off = step(0.92, hash(vec2(floor(uTime * 8.0), ph * 17.0)));
  return mix(1.0, (0.8 + 0.2 * s) * (1.0 - 0.85 * off), k);
}
`;
// Taille à l'écran (pixels) d'un objet de s mètres, en perspective comme en vue isométrique (sommets seulement).
const VS_HEAD = `${HEAD}float pxSize(float s, vec4 clip) { return s * projectionMatrix[1][1] * uViewH * 0.5 / clip.w; }\n`;

function shaderMat(vs, fs, extra = {}, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, ...extra }, vertexShader: VS_HEAD + vs, fragmentShader: HEAD + fs,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...opts,
  });
}
function finish(obj, order = 4) {
  obj.frustumCulled = false;
  obj.renderOrder = order;
  obj.userData.noMerge = true;
  return obj;
}
const attr = (g, name, arr, n) => g.setAttribute(name, new THREE.BufferAttribute(arr, n));

// ---------- Halos ----------
// list : [x, y, z, couleur, diamètre (m), scintillement 0..1].
export function halos(list) {
  const n = list.length, pos = new Float32Array(n * 3), tint = new Float32Array(n * 3), size = new Float32Array(n), fl = new Float32Array(n), ph = new Float32Array(n);
  list.forEach(([x, y, z, color, s, f = 0], i) => { pos.set([x, y, z], i * 3); tint.set(rgb(color), i * 3); size[i] = s; fl[i] = f; ph[i] = (i * 0.618) % 1; });
  const g = new THREE.BufferGeometry();
  attr(g, 'position', pos, 3); attr(g, 'tint', tint, 3); attr(g, 'size', size, 1); attr(g, 'flick', fl, 1); attr(g, 'phase', ph, 1);
  const m = shaderMat(`
    attribute vec3 tint; attribute float size, flick, phase;
    varying vec3 vTint; varying float vA;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = clamp(pxSize(size, gl_Position), 1.0, 420.0);
      vA = flicker(flick, phase);
      vTint = tint;
    }`, `
    varying vec3 vTint; varying float vA;
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      float d = dot(p, p);
      if (d > 1.0) discard;
      gl_FragColor = vec4(vTint, (exp(-d * 5.0) - 0.0067) * vA * uGain * 0.85);
    }`);
  return finish(new THREE.Points(g, m), 6);
}

// ---------- Faisceaux ----------
// list : { x, y, z (haut du cône), h, r0 (rayon en haut), r1 (en bas), color, a }. Les bords s'estompent.
export function cones(list) {
  const geos = list.map(({ x, y, z, h, r0, r1, color, a }) => {
    const g = new THREE.CylinderGeometry(r0, r1, h, 16, 1, true);
    g.translate(x, y - h / 2, z);
    const n = g.attributes.position.count, tint = new Float32Array(n * 4), c = rgb(color);
    for (let i = 0; i < n; i++) tint.set([...c, g.attributes.position.getY(i) > y - h / 2 ? a : a * 0.12], i * 4);
    attr(g, 'tint', tint, 4);
    g.deleteAttribute('uv');
    return g;
  });
  const geo = mergeAll(geos);
  const m = shaderMat(`
    attribute vec4 tint;
    varying vec4 vTint; varying vec3 vN, vV;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal);
      vV = projectionMatrix[3][3] == 1.0 ? vec3(0.0, 0.0, 1.0) : normalize(-mv.xyz);
      vTint = tint;
      gl_Position = projectionMatrix * mv;
    }`, `
    varying vec4 vTint; varying vec3 vN, vV;
    void main() {
      float rim = abs(dot(normalize(vN), normalize(vV)));
      gl_FragColor = vec4(vTint.rgb, vTint.a * rim * rim * uGain);
    }`, {}, { side: THREE.DoubleSide });
  return finish(new THREE.Mesh(geo, m), 5);
}

// ---------- Flaques de lumière ----------
// list : [x, z, rayon, couleur, intensité] : la lumière d'un lampadaire, d'un distributeur, d'une vitrine sur le sol.
export function pools(list) {
  const geos = list.map(([x, z, r, color, a, sx = 1]) => {
    const g = new THREE.PlaneGeometry(r * 2 * sx, r * 2);
    g.rotateX(-Math.PI / 2);
    g.translate(x, 0.025, z);
    const n = g.attributes.position.count, tint = new Float32Array(n * 4), c = rgb(color);
    for (let i = 0; i < n; i++) tint.set([...c, a], i * 4);
    attr(g, 'tint', tint, 4);
    g.deleteAttribute('normal');
    return g;
  });
  const m = shaderMat(`
    attribute vec4 tint;
    varying vec4 vTint; varying vec2 vUv; varying vec3 vW;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vec4 mv = viewMatrix * w;
      vTint = tint; vUv = uv; vW = w.xyz;
      gl_Position = projectionMatrix * mv;
    }`, `
    varying vec4 vTint; varying vec2 vUv; varying vec3 vW;
    void main() {
      vec2 p = vUv * 2.0 - 1.0;
      float a = max(0.0, 1.0 - dot(p, p)); a *= a;
      a *= 0.7 + 0.3 * noise(vW.xz * 2.2);
      gl_FragColor = vec4(vTint.rgb, a * vTint.a * uGain);
    }`, {}, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return finish(new THREE.Mesh(mergeAll(geos), m), 2);
}

// ---------- Reflets sur la chaussée mouillée ----------
// list : { x, z (pied de l'enseigne), facing: [dx, dz] (vers où elle regarde), len, w, color, a }. Le reflet part
// du pied de l'enseigne vers l'œil, jamais derrière le mur ; plus vif en rasant.
export function streaks(list) {
  const n = list.length * 4;
  const pos = new Float32Array(n * 3), facing = new Float32Array(n * 2), corner = new Float32Array(n * 2), dims = new Float32Array(n * 2), tint = new Float32Array(n * 4);
  const idx = [];
  list.forEach(({ x, z, facing: [fx, fz], len, w, color, a }, i) => {
    const l = Math.hypot(fx, fz) || 1, c = rgb(color);
    [[-1, 0], [1, 0], [1, 1], [-1, 1]].forEach(([u, v], k) => {
      const j = i * 4 + k;
      pos.set([x, 0, z], j * 3); facing.set([fx / l, fz / l], j * 2); corner.set([u, v], j * 2); dims.set([w, len], j * 2); tint.set([...c, a], j * 4);
    });
    const b = i * 4;
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
  });
  const g = new THREE.BufferGeometry();
  attr(g, 'position', pos, 3); attr(g, 'facing', facing, 2); attr(g, 'corner', corner, 2); attr(g, 'dims', dims, 2); attr(g, 'tint', tint, 4);
  g.setIndex(idx);
  const m = shaderMat(`
    attribute vec2 facing, corner, dims; attribute vec4 tint;
    varying vec2 vUv; varying vec4 vTint; varying vec3 vW;
    void main() {
      vec2 toCam = cameraPosition.xz - position.xz;
      vec2 dir = toCam / max(length(toCam), 0.001);
      float front = dot(dir, facing);
      vec2 d = front > 0.0 ? normalize(mix(facing, dir, 0.85)) : facing;
      vec2 perp = vec2(d.y, -d.x);
      vec2 p = position.xz + d * (corner.y * dims.y + 0.1) + perp * corner.x * dims.x * 0.5;
      vec4 mv = viewMatrix * vec4(p.x, 0.03, p.y, 1.0);
      gl_Position = projectionMatrix * mv;
      float elev = clamp((cameraPosition.y) / max(length(cameraPosition - position), 0.001), 0.0, 1.0);
      vTint = vec4(tint.rgb, tint.a * smoothstep(-0.05, 0.35, front) * mix(1.15, 0.55, elev));
      vUv = vec2(corner.x * 0.5 + 0.5, corner.y);
      vW = vec3(p.x, 0.0, p.y);
    }`, `
    varying vec2 vUv; varying vec4 vTint; varying vec3 vW;
    void main() {
      float x = vUv.x * 2.0 - 1.0, v = vUv.y;
      float a = pow(1.0 - v, 1.4) * exp(-x * x * 3.5) * smoothstep(0.0, 0.06, v);
      float n = noise(vec2(vW.x * 2.5 + uTime * 0.25, vW.z * 2.5)) * 0.55 + noise(vW.xz * 8.0 - uTime * 0.6) * 0.45;
      a *= 0.3 + 0.7 * n;
      gl_FragColor = vec4(vTint.rgb, a * vTint.a * uGain);
    }`, {}, { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  return finish(new THREE.Mesh(g, m), 3);
}

// ---------- Vapeur et étincelles ----------
// n halos doux dont le processeur place chaque image la position, la taille et l'opacité (set, puis commit) :
// un seul appel de dessin pour toute la vapeur, un autre pour les étincelles.
export function puffs(n, color, additive) {
  const pos = new Float32Array(n * 3), size = new Float32Array(n), alpha = new Float32Array(n);
  const g = new THREE.BufferGeometry();
  attr(g, 'position', pos, 3); attr(g, 'size', size, 1); attr(g, 'alpha', alpha, 1);
  const m = shaderMat(`
    attribute float size, alpha;
    varying float vA;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = clamp(pxSize(size, gl_Position), 1.0, 300.0);
      vA = alpha;
    }`, `
    uniform vec3 uColor;
    varying float vA;
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      float d = dot(p, p);
      if (d > 1.0 || vA < 0.003) discard;
      gl_FragColor = vec4(uColor, (1.0 - d) * (1.0 - d) * vA);
    }`, { uColor: { value: new THREE.Vector3(...rgb(color)) } }, { blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
  const points = finish(new THREE.Points(g, m), 5);
  return {
    points,
    set(i, x, y, z, s, a) { pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; size[i] = s; alpha[i] = a; },
    commit() { g.attributes.position.needsUpdate = true; g.attributes.size.needsUpdate = true; g.attributes.alpha.needsUpdate = true; },
  };
}

// ---------- Enseignes en plus ----------
// Un atlas de textes lumineux blancs (8 bandeaux, 4 enseignes verticales), teintés et posés sur les façades : les
// enseignes des immeubles en un seul appel de dessin, certaines qui grésillent.
const H_TEXTS = ['HÔTEL', 'CINÉMA', 'CAFÉ', 'CLINIQUE', 'PACHINKO', 'KARAOKÉ', 'BAR', 'RAMEN'];
const V_TEXTS = ['SUSHI', 'BAR', 'KARAOKÉ', 'HÔTEL'];
let atlas = null;
function atlasTex() {
  if (atlas) return atlas;
  atlas = canvasTexture(1024, 1024, (ctx) => {
    ctx.clearRect(0, 0, 1024, 1024);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const draw = (text, cx, cy, size) => {
      ctx.font = `bold ${size}px Consolas, "Cascadia Mono", monospace`;
      for (const [blur, alpha] of [[20, 0.55], [7, 0.8], [0, 1]]) {
        ctx.shadowColor = '#FFFFFF'; ctx.shadowBlur = blur; ctx.globalAlpha = alpha; ctx.fillStyle = '#FFFFFF';
        ctx.fillText(text, cx, cy);
      }
      ctx.globalAlpha = 1; ctx.shadowBlur = 0;
    };
    H_TEXTS.forEach((t, i) => draw(t, 256, i * 128 + 64, Math.min(70, 860 / Math.max(5, t.length))));
    V_TEXTS.forEach((t, i) => [...t].forEach((ch, k) => draw(ch, 512 + i * 128 + 64, 60 + k * (900 / t.length) + 450 / t.length - 60 + 40, 96)));
  });
  return atlas;
}
// list : { text (dans H_TEXTS, ou dans V_TEXTS si vertical), x, y, z, rotY, w, h, color, flick }.
export function signs(list) {
  const n = list.length * 4, pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), tint = new Float32Array(n * 3), fl = new Float32Array(n * 2);
  const idx = [];
  list.forEach(({ text, vertical = false, x, y, z, rotY = 0, w, h, color, flick = 0 }, i) => {
    const hi = vertical ? -1 : H_TEXTS.indexOf(text), vi = V_TEXTS.indexOf(text);
    const [u0, u1, v0, v1] = hi >= 0 ? [0, 0.5, 1 - (hi + 1) / 8, 1 - hi / 8] : [0.5 + vi / 8, 0.5 + (vi + 1) / 8, 0, 1];
    const cs = Math.cos(rotY), sn = Math.sin(rotY);
    [[-1, -1, u0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, 1, u0, v1]].forEach(([a, b, u, v], k) => {
      const lx = a * w / 2, j = i * 4 + k;
      pos.set([x + lx * cs, y + b * h / 2, z - lx * sn], j * 3);
      uv.set([u, v], j * 2); tint.set(rgb(color), j * 3); fl.set([flick, (i * 0.37) % 1], j * 2);
    });
    const o = i * 4;
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  const g = new THREE.BufferGeometry();
  attr(g, 'position', pos, 3); attr(g, 'uv', uv, 2); attr(g, 'tint', tint, 3); attr(g, 'fl', fl, 2);
  g.setIndex(idx);
  const m = shaderMat(`
    attribute vec3 tint; attribute vec2 fl;
    varying vec2 vUv; varying vec3 vTint; varying float vA;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      vUv = uv; vTint = tint; vA = flicker(fl.x, fl.y);
    }`, `
    uniform sampler2D uMap;
    varying vec2 vUv; varying vec3 vTint; varying float vA;
    void main() {
      float a = texture2D(uMap, vUv).a;
      vec3 col = mix(vTint, vec3(1.0), smoothstep(0.88, 1.0, a) * 0.55);
      gl_FragColor = vec4(col, a * vA * (0.45 + 0.55 * uGain));
    }`, { uMap: { value: atlasTex().tex } });
  return finish(new THREE.Mesh(g, m), 4);
}

// ---------- Hologrammes ----------
// list : { x, y, z (pied de l'image), w, h, color, spin (tours par seconde, 0 : fixe) }, tex : l'image en blanc. Une
// image qui se tourne toujours vers l'œil autour de la verticale et semble pivoter (sa largeur suit le cosinus de son
// angle, l'envers est en miroir), balayée de lignes, qui grésille et se décale par moments. Un seul appel de dessin.
export function holograms(list, tex) {
  const n = list.length * 4, pos = new Float32Array(n * 3), corner = new Float32Array(n * 2), dims = new Float32Array(n * 3), tint = new Float32Array(n * 3);
  const idx = [];
  list.forEach(({ x, y, z, w, h, color, spin = 0.12 }, i) => {
    [[-1, 0], [1, 0], [1, 1], [-1, 1]].forEach(([u, v], k) => {
      const j = i * 4 + k;
      pos.set([x, y, z], j * 3); corner.set([u, v], j * 2); dims.set([w, h, spin], j * 3); tint.set(rgb(color), j * 3);
    });
    const b = i * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const g = new THREE.BufferGeometry();
  attr(g, 'position', pos, 3); attr(g, 'corner', corner, 2); attr(g, 'dims', dims, 3); attr(g, 'tint', tint, 3);
  g.setIndex(idx);
  const m = shaderMat(`
    attribute vec2 corner; attribute vec3 dims, tint;
    varying vec2 vUv; varying vec3 vTint; varying float vMirror, vEdge;
    void main() {
      vec3 toCam = cameraPosition - position;
      vec2 d = normalize(toCam.xz + vec2(1e-4));
      vec2 right = vec2(d.y, -d.x);
      float c = cos(uTime * dims.z * 6.2831 + position.x);
      float sx = dims.z > 0.0 ? max(abs(c), 0.06) : 1.0;
      vec3 p = position + vec3(right.x, 0.0, right.y) * corner.x * dims.x * 0.5 * sx + vec3(0.0, corner.y * dims.y, 0.0);
      vec4 mv = viewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      vUv = vec2(corner.x * 0.5 + 0.5, corner.y);
      vMirror = c < 0.0 && dims.z > 0.0 ? 1.0 : 0.0;
      vEdge = sx;
      vTint = tint;
    }`, `
    uniform sampler2D uMap;
    varying vec2 vUv; varying vec3 vTint; varying float vMirror, vEdge;
    void main() {
      float band = floor(vUv.y * 24.0 + floor(uTime * 3.0) * 7.0);
      float glitch = step(0.94, hash(vec2(band, floor(uTime * 6.0)))) * (hash(vec2(band, 3.0)) - 0.5) * 0.12;
      vec2 uv = vec2(mix(vUv.x, 1.0 - vUv.x, vMirror) + glitch, vUv.y);
      float a = texture2D(uMap, uv).a;
      float scan = 0.6 + 0.4 * sin(vUv.y * 420.0 - uTime * 9.0);
      float fill = 0.07 * (1.0 - smoothstep(0.0, 1.0, vUv.y)) * (1.0 - abs(vUv.x * 2.0 - 1.0));
      float on = flicker(0.35, 0.3) * (0.55 + 0.45 * vEdge);
      gl_FragColor = vec4(mix(vTint, vec3(1.0), a * 0.35), (a * scan + fill) * on * uGain);
    }`, { uMap: { value: tex } }, { side: THREE.DoubleSide });
  return finish(new THREE.Mesh(g, m), 4);
}

// Fusion de géométries aux mêmes attributs (toutes indexées ou toutes non indexées).
function mergeAll(geos) {
  const indexed = geos.every((g) => g.index);
  const list = indexed ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const names = Object.keys(list[0].attributes);
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const size = list[0].attributes[name].itemSize;
    const total = list.reduce((s, g) => s + g.attributes[name].count, 0);
    const arr = new Float32Array(total * size);
    let o = 0;
    for (const g of list) { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  if (indexed) {
    const idx = [];
    let base = 0;
    for (const g of list) { for (const i of g.index.array) idx.push(i + base); base += g.attributes.position.count; }
    out.setIndex(idx);
  }
  return out;
}
