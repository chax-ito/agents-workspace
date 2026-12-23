// L'eau des Alizés : une seule nappe, dessinée par la carte graphique, qui couvre la mer et le lagon (la terre, elle,
// est peinte sur le sol : la nappe s'arrête au rivage). Sa couleur dit sa profondeur, d'après les masques de
// peintures.js : le large gris-bleu, le lagon, les hauts-fonds, l'eau claire où l'on devine le sable au bord de la
// plage. La surface frissonne (deux houles croisées), le soleil y fait des reflets, l'écume lèche la plage en vagues
// qui avancent, et se brise sur le récif. La nuit, la lune remplace le soleil (decor.js règle la lumière : setLight),
// et le lagon luit là où l'eau se brise : des étincelles bleu-vert dans l'écume (setGlow).
// Une seule matière, opaque : aucun tri, aucun coût de transparence.
import * as THREE from 'three';
import { GROUND } from './plan.js';
import { C, waterMask } from './peintures.js';

const vertex = /* glsl */`
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const fragment = /* glsl */`
  uniform sampler2D uMask;
  uniform vec4 uBounds; // x0, z0, largeur, profondeur
  uniform float uTime;
  uniform vec3 uDeep, uLagoon, uShallow, uClear, uSand, uFoam;
  uniform vec3 uLight, uSunColor, uSunDir, uView, uSky, uGlowColor;
  uniform float uGlow;
  varying vec3 vWorld;

  // La houle : deux trains d'ondes croisés et une ride plus fine ; renvoie la pente (dx, dz).
  vec2 slope(vec2 p, float t) {
    vec2 s = vec2(0.0);
    s += vec2(0.9, 0.35) * cos(dot(p, vec2(0.9, 0.35)) * 0.9 + t * 1.1) * 0.05;
    s += vec2(-0.4, 0.8) * cos(dot(p, vec2(-0.4, 0.8)) * 1.3 + t * 1.5) * 0.04;
    s += vec2(0.7, -0.6) * cos(dot(p, vec2(0.7, -0.6)) * 3.1 + t * 2.3) * 0.03;
    s += vec2(-0.8, -0.5) * cos(dot(p, vec2(-0.8, -0.5)) * 5.7 + t * 3.1) * 0.025;
    return s;
  }

  void main() {
    vec2 uv = vec2((vWorld.x - uBounds.x) / uBounds.z, (vWorld.z - uBounds.y) / uBounds.w);
    vec4 m = texture2D(uMask, uv);
    float shore = m.r, shelf = m.g, lagoon = m.b, reef = m.a;
    // Sur la terre, rien : le sol peint se voit.
    if (shore > 0.5) discard;

    // La couleur de l'eau selon sa profondeur.
    vec3 col = mix(uDeep, uLagoon, smoothstep(0.1, 0.9, lagoon));
    col = mix(col, uShallow, smoothstep(0.05, 0.55, shelf));
    col = mix(col, uClear, smoothstep(0.45, 0.85, shelf));
    col = mix(col, uSand, smoothstep(0.7, 1.0, shelf) * 0.55);
    // Des patates de corail dans le lagon : des taches plus sombres, loin du bord.
    vec2 q = vWorld.xz;
    float coral = sin(q.x * 0.23 + sin(q.y * 0.19) * 2.0) * sin(q.y * 0.27 + sin(q.x * 0.17) * 2.0);
    col = mix(col, uDeep, 0.14 * smoothstep(0.55, 0.9, coral) * lagoon * (1.0 - smoothstep(0.2, 0.6, shelf)));

    // La lumière : celle du ciel, plus les reflets du soleil (ou de la lune) sur la houle.
    vec2 s = slope(vWorld.xz, uTime);
    vec3 n = normalize(vec3(-s.x, 1.0, -s.y));
    float diffuse = 0.85 + 0.15 * dot(n, normalize(uSunDir));
    col *= uLight * diffuse;
    // Le ciel s'y reflète : un peu de sa teinte (rose le soir, bleue la nuit), sans rien ôter à celle de l'eau.
    col += max(uSky - vec3(dot(uSky, vec3(0.3333))), vec3(0.0)) * 0.16;
    // Les reflets : de petites étincelles qui scintillent sur la houle.
    float glint = pow(max(dot(reflect(-normalize(uSunDir), n), normalize(uView)), 0.0), 140.0);
    float sparkle = step(0.93, fract(sin(dot(floor(vWorld.xz * 3.0), vec2(12.9898, 78.233))) * 43758.5453 + uTime * 0.35));
    col += uSunColor * glint * (0.25 + 1.2 * sparkle);

    // L'écume : un liseré au ras du sable qui respire, des vagues qui avancent vers la plage, et le récif qui brise.
    float edge = smoothstep(0.30, 0.47, shore) * (0.75 + 0.25 * sin(uTime * 1.6 + vWorld.x * 0.4));
    float phase = shelf * 26.0 - uTime * 1.25 + sin(vWorld.x * 0.15) * 1.5;
    float waves = smoothstep(0.82, 0.98, sin(phase)) * smoothstep(0.25, 0.55, shelf) * (1.0 - smoothstep(0.2, 0.45, shore));
    float breaker = reef * (0.55 + 0.45 * sin(vWorld.x * 0.9 + uTime * 2.2) * sin(vWorld.z * 0.7 - uTime * 1.3));
    float foam = clamp(edge + waves * 0.55 + smoothstep(0.35, 0.9, breaker), 0.0, 1.0);
    col = mix(col, uFoam * max(uLight, vec3(0.18)), foam * 0.85);
    // La nuit, le plancton luit là où l'eau se brise : au bord du sable, dans les vagues, sur le récif.
    if (uGlow > 0.0) {
      // (Des points ronds qui s'allument et s'éteignent, sur une grille fine : pas de carrés au zoom.)
      vec2 gp = vWorld.xz * 7.0;
      float rnd = fract(sin(dot(floor(gp), vec2(39.3468, 11.135))) * 24634.63);
      float twinkle = step(0.8, fract(rnd + uTime * 0.35)) * smoothstep(0.45, 0.12, length(fract(gp) - 0.5));
      float lum = edge * 0.55 + waves * 0.9 + smoothstep(0.35, 0.9, breaker) * 0.45;
      col += uGlowColor * lum * (0.3 + 1.4 * twinkle) * uGlow;
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// La nappe d'eau : à poser dans la scène ; update(t) l'anime ; setLight(...) suit l'heure.
export function createWater() {
  const { x0, x1, z0, z1 } = GROUND;
  const color = (hex) => new THREE.Color(hex);
  const uniforms = {
    uMask: { value: waterMask() },
    uBounds: { value: new THREE.Vector4(x0, z0, x1 - x0, z1 - z0) },
    uTime: { value: 0 },
    uDeep: { value: color(C.ocean) }, uLagoon: { value: color(C.lagoon) }, uShallow: { value: color(C.shallow) },
    uClear: { value: color(C.clear) }, uSand: { value: color(C.wet) }, uFoam: { value: color(C.foam) },
    uLight: { value: new THREE.Color(1, 1, 1) }, uSunColor: { value: new THREE.Color(1, 1, 1) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) }, uView: { value: new THREE.Vector3(20, 19, 20).normalize() },
    uSky: { value: new THREE.Color(1, 1, 1) },
    uGlow: { value: 0 }, uGlowColor: { value: color('#6FD8CC') },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: vertex, fragmentShader: fragment });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set((x0 + x1) / 2, 0.03, (z0 + z1) / 2);
  mesh.userData.noMerge = true;
  mesh.raycast = () => {};
  return {
    mesh,
    update(t) { uniforms.uTime.value = t; },
    // light : la lumière du ciel (couleur multipliée) ; sun : la couleur des reflets ; dir : d'où vient la lumière ;
    // sky : le ciel, dont la teinte se reflète.
    setLight(light, sun, dir, sky = null) {
      uniforms.uLight.value.copy(light);
      if (sky) uniforms.uSky.value.copy(sky);
      uniforms.uSunColor.value.copy(sun);
      uniforms.uSunDir.value.copy(dir).normalize();
    },
    // La luminescence du lagon (0 : rien, le jour ; 1 : la nuit noire).
    setGlow(v) { uniforms.uGlow.value = v; },
  };
}
