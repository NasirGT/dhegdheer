import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { humanize, SKIN } from './skin.js';
import { dressBoy, dressWoman, OUTFIT, recolorBoy } from './outfit.js';
import { runPose, hagPose, makeScaryHag } from './pose.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import * as Meta from './meta.js';
const { S, save } = Meta;

/* ================= config ================= */
let FINISH = 2000;
const MAXFIN = Meta.MAX_DIST;
const LANES = [-2.3, 0, 2.3];
const Q = new URLSearchParams(location.search);
const AUTO = Q.get('auto');            // run | win | caught  (testing)
const GOD = Q.has('god') || AUTO === 'run' || AUTO === 'win';
const START_D = +Q.get('d') || 0;
const SIM = +Q.get('sim') || 0;
const DBGCAM = Q.get('cam') ? Q.get('cam').split(',').map(Number) : null;
const MOBILE = matchMedia('(pointer:coarse)').matches || Q.has('mobile');
const HQ = S.set.hq && !Q.has('lq');
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const $ = id => document.getElementById(id);

/* ================= renderer / scene ================= */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
let PR = HQ ? Math.min(devicePixelRatio, MOBILE ? 1.25 : 1.75) : Math.min(devicePixelRatio, 1);
renderer.setPixelRatio(PR);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
const FOG = new THREE.Color('#c8c6bb');
scene.fog = new THREE.Fog(FOG, 45, 200);
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 900);

// bright afternoon sky: sun at u≈0.605, ~40° up. Rotate so the sun is behind-right of the camera (front-lit scene).
const SKY_U = 0.605, SKY_EL = 0.70;
const SKY_ROT = (SKY_U - .5) * Math.PI * 2 - (Math.PI / 2 - .55);
scene.backgroundRotation.set(0, SKY_ROT, 0);
scene.environmentRotation.set(0, SKY_ROT, 0);
const sunAz = (SKY_U - 0.5) * Math.PI * 2 - SKY_ROT;
const SUN_DIR = new THREE.Vector3(Math.cos(sunAz) * Math.cos(SKY_EL), Math.sin(SKY_EL), Math.sin(sunAz) * Math.cos(SKY_EL)).normalize();

const sun = new THREE.DirectionalLight('#fff0d8', 3.1);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(HQ && !MOBILE ? 2048 : 1024);
if (!HQ) renderer.shadowMap.type = THREE.PCFShadowMap;
Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 120 });
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const fill = new THREE.HemisphereLight('#d4e4ff', '#a88560', 0.9);
scene.add(fill);

// post
const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: HQ && !MOBILE ? 4 : 0 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.55, 0.86);
if (HQ && !MOBILE) composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({ // filmic grade: warm highlights, teal-ish shadows, vignette, fine grain
  uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uGrain: { value: HQ ? .02 : 0 }, uHeat: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uT; uniform float uGrain; uniform float uHeat; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + uT) * 43758.5453); }
    void main(){
      vec2 uv = vUv; // heat shimmer around the horizon on hot levels
      uv.x += sin(vUv.y * 140. + uT * 3.7699) * .0018 * uHeat * smoothstep(.2, .45, vUv.y) * smoothstep(.75, .5, vUv.y);
      vec3 c = texture2D(tDiffuse, uv).rgb;
      float l = dot(c, vec3(.299,.587,.114));
      c += (1. - smoothstep(.0,.35,l)) * .025;
      c = mix(c, c * vec3(1.04,1.0,.95), smoothstep(.45,1.,l) * .4);
      c = mix(vec3(l), c, 1.12);
      c = (c - .5) * 1.04 + .5;
      c *= mix(vec3(1.), vec3(1.09, .97, .84), uHeat * .8); // hotter = more orange
      vec2 d = vUv - .5; c *= 1. - dot(d, d) * .22;
      c += (h(vUv * 1000.) - .5) * uGrain;
      gl_FragColor = vec4(clamp(c, 0., 1.), 1.);
    }`
});
composer.addPass(grade);

/* ================= loading ================= */
const manager = new THREE.LoadingManager();
const loadBar = $('loadbar'), playBtn = $('play');
manager.onProgress = (u, l, tt) => { loadBar.style.width = Math.round(l / tt * 100) + '%'; };
const gltfLoader = new GLTFLoader(manager);
const texLoader = new THREE.TextureLoader(manager);
const load = url => new Promise((res, rej) => gltfLoader.load(url, res, undefined, rej));
const tex = (url, srgb = true) => {
  const tx = texLoader.load(url);
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.anisotropy = 8;
  if (srgb) tx.colorSpace = THREE.SRGBColorSpace;
  return tx;
};

/* ================= helpers ================= */
const MATS = {};
function M(color, o = {}) {
  const k = color + JSON.stringify(o);
  return MATS[k] || (MATS[k] = new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...o }));
}
function add(parent, geo, mat, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true;
  parent.add(m);
  return m;
}
function canvasTex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tx = new THREE.CanvasTexture(c);
  tx.colorSpace = THREE.SRGBColorSpace;
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
  tx.anisotropy = 8; tx.repeat.set(rx, ry);
  return tx;
}

/* ================= ground + road ================= */
const gd = tex('assets/env/tex/dry_ground_01_diff.jpg'), gr = tex('assets/env/tex/dry_ground_01_rough.jpg', false);
gd.repeat.set(80, (MAXFIN + 600) / 6.25); gr.repeat.copy(gd.repeat);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, MAXFIN + 600), new THREE.MeshStandardMaterial({ map: gd, roughnessMap: gr, color: '#e6c09a', roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0, -MAXFIN / 2 - 100);
ground.receiveShadow = true;
scene.add(ground);

const ROAD_LEN = MAXFIN + 60;
const roadAlpha = canvasTex(64, 4, (g, w, h) => {
  const grd = g.createLinearGradient(0, 0, w, 0);
  grd.addColorStop(0, '#000'); grd.addColorStop(.13, '#fff'); grd.addColorStop(.87, '#fff'); grd.addColorStop(1, '#000');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
});
roadAlpha.colorSpace = THREE.NoColorSpace;
const rd = tex('assets/env/tex/gravel_road_diff.jpg'), rn = tex('assets/env/tex/gravel_road_nor.jpg', false), rr = tex('assets/env/tex/gravel_road_rough.jpg', false);
for (const tx of [rd, rn, rr]) tx.repeat.set(2.2, ROAD_LEN / 4.3);
const road = new THREE.Mesh(new THREE.PlaneGeometry(9.4, ROAD_LEN), new THREE.MeshStandardMaterial({
  map: rd, normalMap: rn, roughnessMap: rr, alphaMap: roadAlpha, transparent: true, depthWrite: false,
  color: '#f4e2d0', normalScale: new THREE.Vector2(1.2, 1.2), polygonOffset: true, polygonOffsetFactor: -2
}));
road.rotation.x = -Math.PI / 2; road.position.set(0, 0.015, -ROAD_LEN / 2 + 20);
road.receiveShadow = true; road.renderOrder = 1;
scene.add(road);

/* ================= wind grass (instanced blades) ================= */
const windU = { value: 0 };
function makeGrassTile(count, len) {
  const g = new THREE.PlaneGeometry(.07, 1, 1, 4);
  g.translate(0, .5, 0);
  const pos = g.attributes.position, col = [];
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i); pos.setX(i, pos.getX(i) * (1 - y * .92));
    const c = new THREE.Color('#5d5a2a').lerp(new THREE.Color('#e3c98a'), y);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .95 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uWind = windU;
    sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      float w = sin(uWind * 1.7 + ip.x * .35 + ip.z * .22) * .5 + sin(uWind * 3.1 + ip.z * .9) * .2;
      transformed.x += w * position.y * position.y * .35;
      transformed.z += w * position.y * position.y * .12;`);
  };
  const im = new THREE.InstancedMesh(g, mat, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler(), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const x = (Math.random() < .55 ? rand(4.3, 11) : rand(4.3, 34)) * (Math.random() < .5 ? -1 : 1);
    p.set(x, 0, -Math.random() * len);
    e.set(rand(-.25, .25), rand(0, Math.PI), rand(-.25, .25)); q.setFromEuler(e);
    const h = rand(.35, 1.0) * (Math.abs(x) < 7 ? 1.15 : .9);
    s.set(rand(.8, 1.6), h, 1);
    m.compose(p, q, s); im.setMatrixAt(i, m);
    c.setHSL(rand(.1, .15), rand(.3, .55), rand(.5, .75)); im.setColorAt(i, c);
  }
  im.receiveShadow = true; im.frustumCulled = false;
  return im;
}
const GRASS_LEN = 90;
const grassTiles = [0, 1].map(() => { const tl = makeGrassTile(HQ ? (MOBILE ? 4500 : 11000) : 3000, GRASS_LEN); scene.add(tl); return tl; });

/* ================= acacia trees (smooth trunk + leaf cards) ================= */
const leafTex = canvasTex(256, 256, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 110;
    const x = w / 2 + Math.cos(a) * r, y = h / 2 + Math.sin(a) * r * .75;
    g.fillStyle = `hsl(${rand(68, 88)},${rand(32, 48)}%,${rand(22, 40)}%)`;
    g.beginPath(); g.ellipse(x, y, rand(5, 9), rand(2.5, 4), rand(0, Math.PI), 0, Math.PI * 2); g.fill();
  }
});
const leafMat = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: .5, side: THREE.DoubleSide, roughness: .9 });
const leafGeo = new THREE.PlaneGeometry(1.5, 1.5);
const barkMat = new THREE.MeshStandardMaterial({ color: '#4a3729', roughness: .95 });
function tube(points, r0, r1) {
  const curve = new THREE.CatmullRomCurve3(points);
  const segs = 12, radial = 7;
  const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const pos = g.attributes.position;
  const P = new THREE.Vector3(), C = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const seg = Math.floor(i / (radial + 1)), tt = Math.min(seg / segs, 1);
    curve.getPointAt(tt, C); P.fromBufferAttribute(pos, i).sub(C);
    P.multiplyScalar(r0 + (r1 - r0) * tt).add(C); pos.setXYZ(i, P.x, P.y, P.z);
  }
  g.computeVertexNormals();
  return g;
}
const acTex = canvasTex(256, 256, (g, w, h) => { // fine acacia leaflets in a soft clump
  g.clearRect(0, 0, w, h);
  for (let i = 0; i < 1400; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.pow(Math.random(), .65) * 118;
    const x = w / 2 + Math.cos(a) * r, y = h / 2 + Math.sin(a) * r * .8;
    g.fillStyle = `hsl(${rand(72, 98)},${rand(28, 46)}%,${rand(20, 42) + (y < h / 2 ? 6 : 0)}%)`;
    g.beginPath(); g.ellipse(x, y, rand(2, 4.2), rand(1, 2), rand(0, Math.PI), 0, Math.PI * 2); g.fill();
  }
});
const acMat = new THREE.MeshStandardMaterial({ map: acTex, alphaTest: .45, side: THREE.DoubleSide, roughness: .85 });
const acGeo = new THREE.PlaneGeometry(1.6, 1.6);
function acacia(big = 1, far = false) { // flat-topped umbrella thorn tree (Acacia tortilis)
  const g = new THREE.Group(), bm = barkRealM || barkMat, V = (x, y, z) => new THREE.Vector3(x, y, z);
  const H = rand(4.4, 6.2) * big, forkY = rand(.9, 1.9) * big, lx = rand(-.3, .3);
  add(g, tube([V(0, 0, 0), V(lx * .5, forkY * .5, 0), V(lx, forkY, 0)], .3 * big, .21 * big), bm);
  const tips = [], ns = 2 + (Math.random() * 2 | 0), a0 = rand(0, 6.28);
  for (let i = 0; i < ns; i++) {
    const a = a0 + i / ns * Math.PI * 2 + rand(-.4, .4), R = rand(1.3, 2.7) * big, top = V(lx + Math.cos(a) * R, H - rand(0, .5) * big, Math.sin(a) * R);
    const mid = V(lx + Math.cos(a) * R * .35, forkY + (H - forkY) * .55, Math.sin(a) * R * .35);
    add(g, tube([V(lx, forkY - .1, 0), mid, top], .19 * big, .08 * big), bm);
    for (let k = 0; k < 3; k++) {
      const b = a + rand(-1.1, 1.1), L = rand(1.1, 2.2) * big, end = top.clone().add(V(Math.cos(b) * L, rand(.15, .5) * big, Math.sin(b) * L));
      add(g, tube([top, top.clone().lerp(end, .5).add(V(0, .12 * big, 0)), end], .075 * big, .025 * big), bm, 0, 0, 0, !far);
      tips.push(end);
    }
  }
  const n = far ? 80 : (MOBILE ? 150 : 240), inst = new THREE.InstancedMesh(acGeo, acMat, n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const t0 = tips[i % tips.length], a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * rand(1.3, 2.1) * big;
    const dy = rand(-.25, .35) * big - (r / (2.1 * big)) ** 2 * .35 * big;
    p.set(t0.x + Math.cos(a) * r, t0.y + .25 * big + dy, t0.z + Math.sin(a) * r);
    e.set(-Math.PI / 2 + rand(-.6, .6), rand(0, 6.28), rand(-.5, .5)); q.setFromEuler(e);
    sc.set(rand(.9, 1.4) * big, rand(.9, 1.4) * big, 1);
    m.compose(p, q, sc); inst.setMatrixAt(i, m);
    const up = clamp((dy / big + .3) / .65, 0, 1); c.setRGB(.8 + up * .35, .85 + up * .3, .7 + up * .2); inst.setColorAt(i, c);
  }
  inst.castShadow = !far; inst.receiveShadow = !far;
  g.add(inst);
  return g;
}

/* ================= environment models ================= */
let BOULDER, SHRUB, BRANCHES;
const MD = {}; // real Poly Haven props
function prepModel(gltf, targetH, scale) {
  const root = gltf.scene;
  root.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const m = o.material; if (!m) return;
    m.envMapIntensity = .8;
    if (m.transparent && m.map) { m.transparent = false; m.alphaTest = .42; m.depthWrite = true; m.side = THREE.DoubleSide; m.alphaToCoverage = HQ; m.color.multiplyScalar(1.6); m.emissive = new THREE.Color('#5a5a30'); m.emissiveMap = m.map; m.emissiveIntensity = .8; }
  });
  const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
  const k = scale || targetH / size.y;
  root.scale.setScalar(k);
  root.position.set(-(box.min.x + box.max.x) / 2 * k, -box.min.y * k, -(box.min.z + box.max.z) / 2 * k);
  const wrap = new THREE.Group(); wrap.add(root);
  wrap.userData.size = size.multiplyScalar(k);
  return wrap;
}
const clone = o => { const c = o.clone(true); c.userData = { ...o.userData }; return c; };

/* ================= scenery ================= */
const SPAN = 240;
const scenery = [];
function placeScenery(o, z) {
  const side = Math.random() < .5 ? -1 : 1, d = o.userData.dist;
  o.position.set(side * rand(d[0], d[1]), 0, z);
  o.rotation.y = rand(0, Math.PI * 2);
  o.visible = !(z < -FINISH - 5 && z > -FINISH - 30 && Math.abs(o.position.x) < 12);
}
function mound() {
  const g = new THREE.Group(), h = rand(1.2, 2.8);
  const pts = []; for (let i = 0; i <= 10; i++) { const tt = i / 10; pts.push(new THREE.Vector2((1 - tt) ** .7 * rand(.45, .6) + .05, tt * h)); }
  add(g, new THREE.LatheGeometry(pts, 14), M('#b5683f', { roughness: 1 }));
  return g;
}
function buildScenery() {
  const list = [];
  const P_ = (src, n, sc, dist) => { for (let i = 0; i < n; i++) { const o = clone(src); o.scale.setScalar(rand(sc[0], sc[1])); o.userData.dist = dist; list.push(o); } };
  P_(MD.searsia_burchellii, 7, [1.1, 1.6], [9, 48]);
  P_(MD.searsia_lucida, 10, [1.2, 1.8], [8, 45]);
  P_(MD.quiver_tree_01, 6, [1.1, 1.6], [7, 40]);
  for (let i = 0; i < 12; i++) { const tr = acacia(rand(1.1, 1.6)); tr.userData.dist = [13, 55]; list.push(tr); }
  for (let i = 0; i < (MOBILE ? 18 : 30); i++) { const tr = acacia(rand(1.3, 2), true); tr.userData.dist = [55, 170]; list.push(tr); }
  P_(MD.wild_rooibos_bush, 14, [.8, 1.4], [5.2, 30]);
  P_(MD.didelta_spinosa, 10, [.5, .8], [5.5, 30]);
  P_(SHRUB, 10, [.6, 1.2], [5, 30]);
  P_(MD.namaqualand_boulder_04, 6, [.25, .6], [6, 30]);
  P_(MD.namaqualand_boulder_05, 10, [.4, 1.1], [5.2, 26]);
  P_(BOULDER, 10, [.25, .7], [5.2, 28]);
  P_(MD.namaqualand_boulder_04, 5, [1.2, 2.2], [26, 60]);
  P_(MD.namaqualand_stones_01, 26, [1, 2], [4.9, 9]);
  P_(MD.dead_tree_trunk_02, 4, [.5, .8], [6, 25]);
  P_(MD.tree_stump_01, 5, [.5, .9], [6, 25]);
  P_(MD.old_tyre, 2, [1, 1], [5.5, 12]);
  for (let i = 0; i < 6; i++) { const m = mound(); m.userData.dist = [9, 40]; list.push(m); }
  list.sort(() => Math.random() - .5);
  list.forEach((o, i) => { scene.add(o); scenery.push(o); placeScenery(o, 20 - (i / list.length) * SPAN - rand(0, 4)); });
}

/* ================= Dhegdheer's aqal (start) ================= */
const matTex = canvasTex(512, 256, (g, w, h) => {
  const cols = ['#a77b4c', '#82593a', '#c39d6a', '#6b4a2b', '#d2b588', '#93362a'];
  let y = 0;
  while (y < h) { const bh = rand(6, 16); g.fillStyle = pick(cols); g.fillRect(0, y, w, bh); y += bh; }
  g.strokeStyle = 'rgba(40,20,10,.3)';
  for (let x = 0; x < w; x += 5) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 3, h); g.stroke(); }
}, 3, 2);
const flameTex = canvasTex(64, 128, (g, w, h) => {
  const grd = g.createRadialGradient(32, 92, 2, 32, 80, 60);
  grd.addColorStop(0, 'rgba(255,240,200,1)'); grd.addColorStop(.35, 'rgba(255,150,40,.85)'); grd.addColorStop(1, 'rgba(255,60,0,0)');
  g.fillStyle = grd; g.beginPath(); g.moveTo(32, 2); g.quadraticCurveTo(62, 80, 32, 126); g.quadraticCurveTo(2, 80, 32, 2); g.fill();
});
let hut;
function buildHut() {
  const g = new THREE.Group();
  const dome = add(g, new THREE.SphereGeometry(2.5, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ map: matTex, roughness: 1 }));
  dome.scale.y = .85;
  const door = add(g, new THREE.CircleGeometry(.6, 24, 0, Math.PI), new THREE.MeshBasicMaterial({ color: '#0d0605' }), 2.47, 0, 0, false);
  door.rotation.y = Math.PI / 2; door.scale.set(1, 1.45, 1);
  const rings = new THREE.Group(); rings.scale.y = .85; g.add(rings);
  for (let i = 0; i < 3; i++) { const r = add(rings, new THREE.TorusGeometry(2.51, .035, 6, 48, Math.PI), M('#3a2516'), 0, 0, 0, false); r.rotation.y = i * 1.05; }
  const pit = clone(MD.stone_fire_pit); pit.scale.setScalar(.75); pit.position.set(3.6, 0, 1.6); g.add(pit);
  for (let i = 0; i < 4; i++) { const lg = add(g, new THREE.CylinderGeometry(.04, .05, .6, 8), barkMat, 3.6, .1, 1.6); lg.rotation.set(Math.PI / 2, i * .8, 0); lg.rotation.order = 'YXZ'; }
  const put = (src, x, z, s = 1, ry = rand(0, 6.3)) => { const o = clone(src); o.scale.setScalar(s); o.position.set(x, 0, z); o.rotation.y = ry; g.add(o); return o; };
  put(MD.ceramic_pot, 2.75, -1.25, 1.1); put(MD.ceramic_pot, 2.2, -1.95, .8); put(MD.jug_01, 2.95, -.85, 1.3);
  put(MD.wicker_basket_01, 2.9, 1.0, 1.4); put(MD.metal_jerrycan_green, 2.3, 2.2, 1, .4); put(MD.wooden_crate_02, 1.6, -2.4, 1, 1.2);
  put(MD.searsia_lucida, -1.8, -3.8, 1.4); put(MD.wild_rooibos_bush, 1.5, 3.6, 1);
  const flames = [];
  for (let i = 0; i < 3; i++) { const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, color: i ? '#ff7a1a' : '#ffd36b', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); f.position.set(3.6 + rand(-.08, .08), .35, 1.6 + rand(-.08, .08)); g.add(f); flames.push(f); }
  g.userData.flames = flames;
  const fl = new THREE.PointLight('#ff8a35', 10, 10, 1.6); fl.position.set(3.6, .9, 1.6); g.add(fl); g.userData.fire = fl;
  g.position.set(-6.6, 0, 3.2);
  scene.add(g);
  hut = g;
}

/* ================= home (finish) ================= */
const flagTex = canvasTex(256, 170, (g, w, h) => {
  g.fillStyle = '#4189dd'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff'; g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 22 : 56; g[i ? 'lineTo' : 'moveTo'](w / 2 + Math.cos(a) * r, h / 2 + 4 + Math.sin(a) * r); }
  g.fill();
});
const plasterTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#eee0c8'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${rand(150, 200)},${rand(120, 160)},${rand(90, 120)},${rand(.03, .12)})`; g.fillRect(Math.random() * w, Math.random() * h, rand(1, 6), rand(1, 6)); }
}, 2, 1);
let flag, homeG;
let homeZ = -(FINISH + 14);
function pbr(id, rx, ry, o = {}) {
  const b = 'assets/env/tex/' + id;
  const m = new THREE.MeshStandardMaterial({ map: tex(b + '_diff.jpg'), normalMap: tex(b + '_nor.jpg', false), roughnessMap: tex(b + '_rough.jpg', false), ...o });
  for (const k of ['map', 'normalMap', 'roughnessMap']) m[k].repeat.set(rx, ry);
  return m;
}
function buildHome() {
  const g = new THREE.Group();
  const wall = pbr('white_plaster_rough_01', 3, 1.4, { color: '#f4eee4' });
  const wallS = pbr('white_plaster_rough_01', 2, 1.4, { color: '#f4eee4' });
  const blueW = pbr('white_plaster_rough_01', 3, .3, { color: '#3a78c9' });
  const roof = pbr('rusty_corrugated_iron', 3, 2, { metalness: .6, side: THREE.DoubleSide });
  const door = pbr('blue_painted_planks', 1, 1.6);
  const shut = pbr('blue_painted_planks', .5, .8);
  const yard = pbr('plastered_stone_wall', 2.5, .4, { color: '#efe4d2' });
  const W = 7, H = 3.1, D = 4.6;
  add(g, new THREE.BoxGeometry(W, H, D), [wallS, wallS, wall, wall, wall, wall], 0, H / 2, 0);
  add(g, new THREE.BoxGeometry(W + .04, .55, D + .04), blueW, 0, .275, 0, false);
  // gable ends
  const tri = new THREE.Shape(); tri.moveTo(-D / 2 - .05, 0); tri.lineTo(D / 2 + .05, 0); tri.lineTo(0, 1.05); tri.closePath();
  for (const sx of [-1, 1]) { const gm = add(g, new THREE.ShapeGeometry(tri), wallS, sx * W / 2, H, 0); gm.rotation.y = sx * Math.PI / 2; gm.material = wallS; }
  // corrugated tin roof (two slopes, overhang)
  const slope = Math.atan2(1.05, D / 2), len = Math.hypot(1.05, D / 2) + .55;
  for (const sz of [-1, 1]) {
    const r = add(g, new THREE.BoxGeometry(W + .8, .035, len), roof, 0, H + .52 + .02, sz * (len / 2 - .55 / 2 - .02) * Math.cos(slope));
    r.rotation.x = sz * slope; r.position.y = H + 1.05 / 2 - .02 + .03; r.position.z = sz * (len / 2 - .3) * Math.cos(slope) * .98;
  }
  add(g, new THREE.CylinderGeometry(.06, .06, W + .8, 10), M('#6b4a32'), 0, H + 1.08, 0).rotation.z = Math.PI / 2;
  // door + frame + step
  add(g, new THREE.BoxGeometry(1.3, 2.3, .1), M('#2a2018', { roughness: .8 }), 0, 1.15, D / 2 + .02);
  add(g, new THREE.BoxGeometry(1.1, 2.15, .12), door, 0, 1.1, D / 2 + .05);
  add(g, new THREE.SphereGeometry(.04, 12, 8), M('#c9a227', { metalness: .9, roughness: .3 }), .4, 1.1, D / 2 + .13);
  add(g, new THREE.BoxGeometry(2.2, .18, .9), pbr('plastered_stone_wall', 1, .3, { color: '#d8cdbb' }), 0, .09, D / 2 + .45);
  // windows: warm glow + open blue shutters
  for (const x of [-2.2, 2.2]) {
    add(g, new THREE.BoxGeometry(1.05, 1.1, .1), M('#2a2018'), x, 1.85, D / 2 + .01);
    add(g, new THREE.BoxGeometry(.9, .95, .06), new THREE.MeshBasicMaterial({ color: '#ffc46b' }), x, 1.85, D / 2 + .04, false);
    for (const sx of [-1, 1]) { const sh = add(g, new THREE.BoxGeometry(.48, 1.0, .05), shut, x + sx * .75, 1.85, D / 2 + .2); sh.rotation.y = sx * -.6; }
    add(g, new THREE.BoxGeometry(1.2, .08, .22), wall, x, 1.27, D / 2 + .1);
    for (let b = -1; b <= 1; b++) add(g, new THREE.CylinderGeometry(.015, .015, .95, 6), M('#222', { metalness: .7 }), x + b * .25, 1.85, D / 2 + .08, false);
  }
  const lamp = new THREE.PointLight('#ffb35c', 14, 12, 1.6); lamp.position.set(0, 2.7, D / 2 + 1.2); g.add(lamp);
  add(g, new THREE.SphereGeometry(.09, 12, 8), new THREE.MeshBasicMaterial({ color: '#fff1c4' }), 0, 2.6, D / 2 + .12, false);
  // yard walls with gate gap
  for (const sx of [-1, 1]) add(g, new THREE.BoxGeometry(.35, .9, 6), yard, sx * 4.8, .45, 4.4);
  for (const sx of [-1, 1]) add(g, new THREE.BoxGeometry(3.4, .9, .35), yard, sx * 3.25, .45, 7.4);
  for (const sx of [-1, 1]) add(g, new THREE.BoxGeometry(.5, 1.3, .5), yard, sx * 1.4, .65, 7.4);
  add(g, new THREE.CylinderGeometry(.05, .06, 5.5, 12), M('#ddd', { metalness: .6, roughness: .3 }), 3.4, 2.75, 3);
  flag = add(g, new THREE.PlaneGeometry(1.8, 1.2, 16, 6), new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: .8 }), 4.32, 4.85, 3, false);
  flag.userData.base = flag.geometry.attributes.position.array.slice();
  const put = (src, x, z, s = 1, ry = rand(0, 6.3)) => { const o = clone(src); o.scale.setScalar(s); o.position.set(x, 0, z); o.rotation.y = ry; g.add(o); return o; };
  put(MD.searsia_burchellii, -8.5, -2, 1.5); put(MD.searsia_lucida, 9, -1.5, 1.7); put(MD.quiver_tree_01, 6.6, 5, 1.2);
  put(MD.metal_jerrycan, -2.3, D / 2 + .5, 1, .2); put(MD.metal_jerrycan_green, -1.85, D / 2 + .45, 1, -.3); put(MD.ceramic_pot, 1.9, D / 2 + .6, 1.1);
  put(MD.wicker_basket_01, 2.6, D / 2 + .5, 1.5); put(MD.wild_rooibos_bush, -6, 5.5, 1.1);
  g.position.set(0, 0, homeZ);
  scene.add(g);
  homeG = g;
}

/* ================= characters ================= */
const CLIPS = {};
const ARM_BONES = /clavicle|upperarm|lowerarm|hand|index|middle|pinky|ring|thumb/;
function cleanClip(c) {
  c = c.clone();
  c.tracks = c.tracks.filter(tk => tk.name.endsWith('.quaternion') || /^(pelvis|root)\.position$/.test(tk.name));
  return c;
}
function subClip(c, name, keepArms) {
  const s = c.clone(); s.name = name;
  s.tracks = s.tracks.filter(tk => ARM_BONES.test(tk.name.split('.')[0]) === keepArms);
  return s;
}
class Anim {
  constructor(root) { this.mixer = new THREE.AnimationMixer(root); this.cur = null; this.extra = []; this.name = ''; }
  play(name, { fade = .18, loop = true, ts = 1 } = {}) {
    const a = this.mixer.clipAction(CLIPS[name]);
    if (this.cur === a) { a.timeScale = ts; return a; }
    a.reset(); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !loop; a.timeScale = ts; a.setEffectiveWeight(1); a.enabled = true;
    a.play();
    if (this.cur) this.cur.crossFadeTo(a, fade, false);
    this.cur = a; this.name = name;
    return a;
  }
  layer(names, { fade = .25, ts = 1 } = {}) {
    const acts = names.map(n => this.mixer.clipAction(CLIPS[n]));
    if (this.extra.length && this.extra.every((a, i) => a === acts[i])) { acts.forEach(a => a.timeScale = ts); return; }
    [this.cur, ...this.extra].filter(Boolean).forEach(a => a.fadeOut(fade));
    acts.forEach(a => { a.reset(); a.setLoop(THREE.LoopRepeat, Infinity); a.timeScale = ts; a.setEffectiveWeight(1); a.fadeIn(fade); a.play(); });
    this.cur = null; this.extra = acts; this.name = names.join('+');
  }
  single(name, o) {
    if (this.extra.length) { this.extra.forEach(a => a.fadeOut(o?.fade ?? .2)); this.extra = []; this.cur = null; }
    return this.play(name, o);
  }
}
function setupChar(gltf, opt) {
  const root = gltf.scene;
  const bones = {}; let body = null;
  root.traverse(o => {
    if (o.isBone) bones[o.name] = o;
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      if (o.isSkinnedMesh && (!body || o.geometry.attributes.position.count > body.geometry.attributes.position.count)) body = o;
    }
  });
  root.updateMatrixWorld(true);
  const W = (name) => root.worldToLocal(bones[name].getWorldPosition(new THREE.Vector3()));
  root.traverse(o => { if (o.isMesh && o.material && /Hair/.test(o.material.name)) { o.material = o.material.clone(); o.material.color.set(opt.brow || '#1a120e'); } });
  const ch = { root, bones, body, W, anim: new Anim(root) };
  for (const extra of opt.attach || []) attachSkinned(ch, extra.gltf, extra.mat);
  const wrap = new THREE.Group(); wrap.add(root); root.scale.setScalar(opt.scale);
  ch.wrap = wrap;
  scene.add(wrap);
  return ch;
}
function attachSkinned(ch, gltf, mat) {
  const src = gltf.scene.clone(true);
  src.updateMatrixWorld(true);
  const list = []; src.traverse(o => { if (o.isSkinnedMesh) list.push(o); });
  for (const m of list) {
    const bones = m.skeleton.bones.map(b => ch.bones[b.name]);
    if (bones.some(b => !b)) { console.warn('bone missing for', m.name); continue; }
    const sk = new THREE.Skeleton(bones, m.skeleton.boneInverses);
    ch.body.parent.add(m);
    m.position.copy(ch.body.position); m.quaternion.copy(ch.body.quaternion); m.scale.copy(ch.body.scale);
    m.updateMatrixWorld(true);
    m.bind(sk, ch.body.bindMatrix.clone());
    m.castShadow = true; m.frustumCulled = false;
    if (mat) m.material = mat(m.material);
  }
}
function attachRigid(ch, boneName, obj) { // obj placed in root-local (model) space
  ch.root.updateMatrixWorld(true);
  ch.root.add(obj); ch.root.updateMatrixWorld(true);
  ch.bones[boneName].attach(obj);
}
const kufiTex = canvasTex(256, 64, (g, w, h) => {
  g.fillStyle = '#f7f4ee'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#2b8a52'; g.lineWidth = 3;
  for (let x = 0; x < w; x += 22) { g.beginPath(); g.moveTo(x, h * .62); g.lineTo(x + 11, h * .3); g.lineTo(x + 22, h * .62); g.stroke(); }
  g.fillStyle = '#c99d27'; for (let x = 11; x < w; x += 22) { g.beginPath(); g.arc(x, h * .8, 3, 0, 7); g.fill(); }
  g.fillStyle = '#e6e0d4'; g.fillRect(0, 0, w, 6);
}, 3, 1);
function dressTex(base, stripe, dots) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.fillStyle = stripe; for (let y = 18; y < h; y += 46) g.fillRect(0, y, w, 4);
    if (dots) { g.fillStyle = dots; for (let y = 8; y < h; y += 16) for (let x = (y / 16 % 2) * 8; x < w; x += 16) { g.beginPath(); g.arc(x, y, 2.2, 0, 7); g.fill(); } }
  }, 4, 2);
}
function skirt(ch, top, bottom, rTop, rBot, mat) {
  const pts = [];
  for (let i = 0; i <= 12; i++) { const tt = i / 12; pts.push(new THREE.Vector2(rTop + (rBot - rTop) * Math.pow(tt, .8), top - (top - bottom) * tt)); }
  pts.reverse();
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 36), mat); m.castShadow = true;
  const pel = ch.W('pelvis'); m.position.set(pel.x, 0, pel.z);
  attachRigid(ch, 'pelvis', m);
  return m;
}
function dressUp(ch, o) { // Somali dirac + garbasaar + headscarf, rigid to bones
  const scarfM = new THREE.MeshStandardMaterial({ color: o.scarf, roughness: .85, side: THREE.DoubleSide });
  const shawlM = new THREE.MeshStandardMaterial({ color: o.shawl, roughness: .85, side: THREE.DoubleSide });
  const h = ch.W('Head'), n = ch.W('neck_01'), pel = ch.W('pelvis');
  const hood = new THREE.Mesh(new THREE.SphereGeometry(.125, 32, 24, 0, Math.PI * 2, 0, Math.PI * .6), scarfM);
  hood.position.set(h.x, h.y + .1, h.z - .03); hood.rotation.x = -.75; hood.scale.set(1.02, 1.12, 1.08); hood.castShadow = true;
  attachRigid(ch, 'Head', hood);
  const top = n.y + .02, waist = pel.y + .14;
  const prof = [[.07, top + .02], [.1, top - .03], [.19, top - .1], [.2, top - .2], [.18, (top + waist) / 2 - .05], [.17, waist], [.19, waist - .08]];
  const shawl = new THREE.Mesh(new THREE.LatheGeometry(prof.reverse().map(([r, y]) => new THREE.Vector2(r, y)), 40), shawlM);
  shawl.scale.z = 1.22; shawl.position.set(n.x, 0, n.z + .02); shawl.castShadow = true;
  attachRigid(ch, 'spine_03', shawl);
  skirt(ch, pel.y + .1, .03, .17, o.hem, new THREE.MeshStandardMaterial({ map: o.dress, side: THREE.DoubleSide, roughness: .85 }));
}
let boy, hag, mom;
function buildCharacters(G) {
  boy = setupChar(G.boy, {
    scale: .8, attach: [
      { gltf: G.hairBuzz, mat: m => { m = m.clone(); m.color.set('#1a1412'); return m; } },
      { gltf: G.browR, mat: m => { m = m.clone(); m.color.set('#140e0c'); return m; } }]
  });
  const hp = boy.W('Head');
  const white = new THREE.MeshStandardMaterial({ color: '#f4f0e8', roughness: .85 });
  const kufi = new THREE.Mesh(new THREE.CylinderGeometry(.09, .097, .06, 32), [new THREE.MeshStandardMaterial({ map: kufiTex, roughness: .85 }), white, white]);
  kufi.position.set(hp.x, hp.y + .135, hp.z - .012); kufi.rotation.x = -.15; kufi.castShadow = true;
  attachRigid(boy, 'Head', kufi);
  boy.wrap.rotation.y = Math.PI;
  humanize(boy, SKIN.boy); // realistic skin shader (skin.js)
  dressBoy(boy);           // fitted Somali-flag shirt + shorts (outfit.js)
  for (const b of ['clavicle_l', 'clavicle_r']) boy.bones[b].scale.setScalar(.86);
  boy.bones.spine_03.scale.set(.9, 1, .9);
  { const v = new THREE.Vector3(.8, 1, .8); // slim kid limbs: shrink thickness, keep bone length
    for (const n of ['upperarm_l', 'upperarm_r', 'thigh_l', 'thigh_r']) boy.bones[n].scale.copy(v); }

  hag = setupChar(G.hag, {
    scale: 1.18, brow: '#9c968c', attach: [
      { gltf: G.hairLong, mat: m => { m = m.clone(); m.color.set('#b9b2a8'); return m; } },
      { gltf: G.browF, mat: m => { m = m.clone(); m.color.set('#9c968c'); return m; } }]
  });
  humanize(hag, SKIN.hag);
  Object.assign(hag, makeScaryHag(hag)); // long glowing ear, claws, ashen skin, hot eyes (pose.js)
  dressWoman(hag, OUTFIT.hag); // fitted dirac (outfit.js)
  hag.wrap.rotation.y = Math.PI;

  mom = setupChar(G.mom, { scale: 1.0, attach: [{ gltf: G.browF, mat: m => { m = m.clone(); m.color.set('#1a120e'); return m; } }] });
  humanize(mom, SKIN.mom);
  dressWoman(mom, OUTFIT.mom); // fitted dirac + garbasaar (outfit.js)
  mom.wrap.position.set(1.15, 0, homeZ + 3.2);
  mom.anim.play('Idle_Rail_Call');
}

/* ================= obstacles ================= */
const coinGeo = new THREE.CylinderGeometry(.3, .3, .07, 32);
const COIN_M = new THREE.MeshStandardMaterial({ color: '#ffc531', metalness: .85, roughness: .25, emissive: '#7a4a00', emissiveIntensity: .5 });
const canGeo = new THREE.BoxGeometry(.3, .42, .2);
const plankTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#7b5634'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 32) {
    g.fillStyle = `hsl(${rand(24, 30)},${rand(30, 42)}%,${rand(24, 34)}%)`; g.fillRect(0, y + 1, w, 30);
    for (let k = 0; k < 40; k++) { g.strokeStyle = `rgba(30,15,5,${rand(.05, .2)})`; g.beginPath(); const yy = y + rand(2, 30); g.moveTo(0, yy); g.bezierCurveTo(w * .3, yy + rand(-3, 3), w * .6, yy + rand(-3, 3), w, yy + rand(-2, 2)); g.stroke(); }
    g.fillStyle = 'rgba(20,10,4,.7)'; g.fillRect(0, y, w, 2);
  }
});
let woodM, barkRealM;
function mkRock(g, x) {
  if (Math.random() < .5) { const b = clone(BOULDER); b.scale.setScalar(.72); b.position.x = x; b.rotation.y = rand(0, 6.3); g.add(b); }
  else { const b = clone(MD.namaqualand_boulder_05); b.scale.setScalar(rand(1.05, 1.2)); b.position.x = x; b.rotation.y = rand(-.4, .4); g.add(b); }
  const b2 = clone(MD.namaqualand_boulder_05); b2.scale.setScalar(.45); b2.position.set(x + rand(-.7, .7), 0, rand(-.5, .5)); b2.rotation.y = rand(0, 6.3); g.add(b2);
}
function mkGoat(g, x) { // market pile: crate + clay pot + basket
  const c = clone(MD.wooden_crate_02); c.rotation.y = Math.PI / 2 + rand(-.15, .15); c.position.set(x, 0, 0); g.add(c);
  const p = clone(MD.ceramic_pot); p.scale.setScalar(.85); p.position.set(x + rand(-.2, .2), .46, rand(-.05, .05)); p.rotation.y = rand(0, 6.3); g.add(p);
  const b = clone(MD.wicker_basket_01); b.scale.setScalar(1.5); b.position.set(x + pick([-.75, .75]), 0, rand(-.2, .2)); b.rotation.y = rand(0, 6.3); g.add(b);
  if (Math.random() < .6) { const j = clone(MD.metal_jerrycan_green); j.position.set(x + rand(-.5, .5), 0, .45); j.rotation.y = rand(0, 6.3); g.add(j); }
}
function mkBranch(g, x, w) { // fallen dead trunk resting on two forked posts
  for (const s of [-1, 1]) {
    const px = x + s * (w / 2 - .05);
    add(g, tube([new THREE.Vector3(px, 0, 0), new THREE.Vector3(px + s * .04, .8, 0), new THREE.Vector3(px - s * .02, 1.32, 0)], .11, .08), barkRealM);
    add(g, tube([new THREE.Vector3(px, 1.1, 0), new THREE.Vector3(px + s * .2, 1.45, .05), new THREE.Vector3(px + s * .3, 1.62, .08)], .06, .03), barkRealM);
  }
  const t = clone(MD.dead_tree_trunk_02); const sz = MD.dead_tree_trunk_02.userData.size;
  const th = .34 / sz.y; t.scale.set((w + .7) / sz.x, th, th); t.position.set(x, 1.28, 0); t.rotation.y = pick([0, Math.PI]);
  g.add(t);
}
function mkXero(g, x) {
  for (let i = 0; i < 2; i++) {
    const b = clone(BRANCHES), sz = BRANCHES.userData.size;
    b.scale.setScalar(Math.min(1, 1.1 / Math.max(sz.x, sz.z)) * rand(.95, 1.1)); b.position.set(x + (i ? .45 : -.45), 0, rand(-.15, .15)); b.rotation.y = rand(0, 6.3);
    g.add(b);
  }
  const s = clone(MD.didelta_spinosa); s.scale.setScalar(.32); s.position.set(x, 0, .1); g.add(s);
}
function mkCart(g, x) { // gaari: wooden hand-cart loaded with jerrycans
  add(g, new THREE.BoxGeometry(1.5, .12, 2.3), woodM, x, .78, .35);
  for (const s of [-1, 1]) add(g, new THREE.BoxGeometry(.07, .3, 2.3), woodM, x + s * .72, .98, .35);
  add(g, new THREE.BoxGeometry(1.5, .3, .07), woodM, x, .98, 1.47);
  add(g, new THREE.BoxGeometry(.1, .1, 1.9), woodM, x, .67, .55);
  for (const s of [-1, 1]) { const wh = clone(MD.old_tyre); wh.scale.setScalar(1.25); wh.rotation.y = Math.PI / 2; wh.position.set(x + s * .86, 0, .55); g.add(wh); }
  add(g, new THREE.CylinderGeometry(.035, .035, 1.9, 8), M('#3a3a3a', { metalness: .7, roughness: .5 }), x, .37, .55).rotation.z = Math.PI / 2;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) {
    const c = clone(pick([MD.metal_jerrycan, MD.metal_jerrycan, MD.metal_jerrycan_green]));
    c.position.set(x + (i - 1) * .44, .84, -.55 + j * .55 + .35); c.rotation.y = Math.PI / 2 + rand(-.12, .12); g.add(c);
  }
  for (const s of [-1, 1]) { const sh = add(g, new THREE.BoxGeometry(.07, .07, 1.7), woodM, x + s * .4, .42, -1.45); sh.rotation.x = -.42; }
}
const track = { group: new THREE.Group(), obs: [], coins: [], picks: [] };
scene.add(track.group);
let lvlBoost = 0, HEAT = 0;
const SUN_C = new THREE.Color('#fff0d8'), HOT_SUN = new THREE.Color('#ffb36b'), HOT_FOG = new THREE.Color('#e0a978');
function applyHeat() { // each level the sun gets hotter: orange light, hazy air, shimmer
  scene.fog.color.copy(FOG).lerp(HOT_FOG, HEAT * .65);
  sun.color.copy(SUN_C).lerp(HOT_SUN, HEAT * .7); sun.intensity = 3.1 + HEAT * .7;
  renderer.toneMappingExposure = 1.12 + HEAT * .08;
  grade.uniforms.uHeat.value = HEAT;
}
const speedAt = d => 12 + lvlBoost + 10 * Math.min(1, d / (FINISH * .9));

/* ---- pickups: power-ups + mystery bags ---- */
const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const pupTexC = {};
const pupTex = k => pupTexC[k] || (pupTexC[k] = canvasTex(128, 128, g => {
  const u = Meta.UPG[k];
  g.fillStyle = u.color; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill();
  g.lineWidth = 7; g.strokeStyle = '#fff'; g.stroke();
  g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.ellipse(48, 40, 26, 16, -.5, 0, 7); g.fill();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (k === 'double') { g.font = '900 60px "Lilita One",sans-serif'; g.fillStyle = '#3a1a00'; g.fillText('2×', 64, 70); }
  else { g.font = `62px ${EMOJI}`; g.fillText(u.icon, 64, 70); }
}));
const glowTex = canvasTex(64, 64, g => {
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,230,150,.9)'); grd.addColorStop(.4, 'rgba(255,190,60,.35)'); grd.addColorStop(1, 'rgba(255,160,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
});
const qTex = canvasTex(64, 64, g => { g.font = '900 54px "Lilita One",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 6; g.strokeStyle = '#5a3010'; g.strokeText('?', 32, 36); g.fillStyle = '#ffe27a'; g.fillText('?', 32, 36); });
const bubbleGeo = new THREE.SphereGeometry(.5, 24, 16);
const sackGeo = new THREE.LatheGeometry([[0, 0], [.2, .02], [.3, .14], [.33, .3], [.27, .45], [.13, .54], [.08, .58], [.14, .67], [.02, .7]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
const sackMat = new THREE.MeshStandardMaterial({ color: '#b07a3e', roughness: .9, emissive: '#3a1c00', emissiveIntensity: .4 });
function mkPickup(kind) {
  const g = new THREE.Group();
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  halo.scale.setScalar(1.9); g.add(halo);
  if (kind === 'bag') {
    const sk = add(g, sackGeo, sackMat, 0, -.4, 0); sk.scale.setScalar(1.15);
    add(g, new THREE.TorusGeometry(.1, .025, 8, 20), M('#e7b52c', { metalness: .8, roughness: .3 }), 0, .23, 0).rotation.x = Math.PI / 2;
    const q = new THREE.Sprite(new THREE.SpriteMaterial({ map: qTex, depthWrite: false, transparent: true })); q.position.y = .75; q.scale.setScalar(.6); g.add(q);
  } else if (kind.startsWith('ride:')) {
    const k = kind.slice(5);
    const b = new THREE.Mesh(bubbleGeo, new THREE.MeshStandardMaterial({ color: RIDES[k].color, emissive: RIDES[k].color, emissiveIntensity: .35, transparent: true, opacity: .22, roughness: .1, depthWrite: false }));
    b.scale.setScalar(1.35); g.add(b); g.add(rideIcon(k));
  } else {
    const u = Meta.UPG[kind];
    const b = new THREE.Mesh(bubbleGeo, new THREE.MeshStandardMaterial({ color: u.color, emissive: u.color, emissiveIntensity: .35, transparent: true, opacity: .28, roughness: .1, depthWrite: false }));
    g.add(b);
    const ic = new THREE.Sprite(new THREE.SpriteMaterial({ map: pupTex(kind), depthWrite: false, transparent: true })); ic.scale.setScalar(.72); g.add(ic);
  }
  return g;
}
function buildTrack() {
  track.group.clear(); track.obs = []; track.coins = []; track.picks = [];
  let d = 48, nextPup = rand(110, 170), nextRide = rand(200, 320);
  const bagAt = [rand(.25, .8) * FINISH]; if (Math.random() < .4 + S.level * .03) bagAt.push(rand(.82, .95) * FINISH); bagAt.sort((a, b) => a - b);
  const addPick = (kind, lane, z) => { const g = mkPickup(kind); g.position.set(LANES[lane], 1.05, z); track.group.add(g); track.picks.push({ g, kind, lane, z, taken: false }); };
  const addCoins = (lane, z0, z1, arcAt) => {
    for (let z = z0; z > z1; z -= 2.3) {
      let y = 1;
      if (arcAt !== undefined && Math.abs(z - arcAt) < 3.5) y = 1 + 1.35 * Math.cos((z - arcAt) / 3.5 * Math.PI / 2);
      const c = new THREE.Mesh(coinGeo, COIN_M); c.rotation.x = Math.PI / 2; c.position.set(LANES[lane], y, z); c.castShadow = true;
      track.group.add(c); track.coins.push({ m: c, lane, z, y, taken: false });
    }
  };
  while (d < FINISH - 70) {
    const diff = d / FINISH, z = -d;
    const g = new THREE.Group(); g.position.z = z; track.group.add(g);
    const r = Math.random();
    const row = [];
    if (r < .08 + diff * .05 + HEAT * .04) { mkBranch(g, 0, 7.4); row.push({ type: 'branch', lanes: [0, 1, 2], d: .6 }); }
    else if (r < .14 + diff * .08 + HEAT * .07) { [0, 1, 2].forEach(l => mkRock(g, LANES[l])); row.push({ type: 'rock', lanes: [0, 1, 2], d: 1.1 }); }
    else {
      const n = Math.random() < .55 - diff * .25 - HEAT * .2 ? 1 : 2; // more double blocks on hot levels
      const lanes = [0, 1, 2].sort(() => Math.random() - .5).slice(0, n);
      for (const l of lanes) {
        const ty = pick(diff < .15 ? ['rock', 'rock', 'goat', 'xero', 'branch'] : ['rock', 'goat', 'branch', 'xero', 'cart', 'cart']);
        const x = LANES[l];
        if (ty === 'rock') { mkRock(g, x); row.push({ type: 'rock', lanes: [l], d: 1.1 }); }
        if (ty === 'goat') { mkGoat(g, x); row.push({ type: 'goat', lanes: [l], d: 1.0 }); }
        if (ty === 'branch') { mkBranch(g, x, 2.2); row.push({ type: 'branch', lanes: [l], d: .6 }); }
        if (ty === 'xero') { mkXero(g, x); row.push({ type: 'xero', lanes: [l], d: .9 }); }
        if (ty === 'cart') { mkCart(g, x); row.push({ type: 'cart', lanes: [l], d: 3.7, off: -.3 }); }
      }
    }
    row.forEach(o => { o.z = z + (o.off || 0); o.g = g; o.hit = false; track.obs.push(o); });
    const step = speedAt(d) * rand(1.05, 1.45) * (1 - .12 * HEAT) + (row.some(o => o.type === 'cart') ? 4 : 0);
    const blocked = new Set(row.flatMap(o => o.lanes));
    const rockLane = row.find(o => o.type === 'rock' && o.lanes.length === 1);
    let coinLane = -1;
    if (rockLane && Math.random() < .5) { coinLane = rockLane.lanes[0]; addCoins(coinLane, z + 3.4, z - 3.5, z); }
    else if (Math.random() < .75) {
      const free = [0, 1, 2].filter(l => !blocked.has(l));
      if (free.length) { coinLane = pick(free); addCoins(coinLane, z + 2, z - step + 6); }
    }
    const wantBag = bagAt.length && d > bagAt[0];
    if ((wantBag || d > nextPup || d > nextRide) && step > 9) {
      const free = [0, 1, 2].filter(l => l !== coinLane);
      const l = pick(free), mz = z - step / 2;
      if (wantBag) { bagAt.shift(); addPick('bag', l, mz); }
      else if (d > nextRide) { nextRide = d + rand(380, 560); nextPup = Math.max(nextPup, d + 60); addPick('ride:' + pick(Object.keys(RIDES)), l, mz); }
      else { nextPup = d + rand(170, 280); addPick(pick(Object.keys(Meta.UPG)), l, mz); }
    }
    d += step;
  }
  for (let z = -(FINISH - 40); z > -(FINISH + 4); z -= 2.3) addCoins(1, z, z - 1);
}

/* ================= dust / confetti ================= */
const dustTex = canvasTex(64, 64, (g) => {
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(214,160,115,.85)'); grd.addColorStop(1, 'rgba(214,160,115,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
});
const dust = [];
for (let i = 0; i < 40; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, transparent: true, depthWrite: false, opacity: 0 }));
  s.visible = false; scene.add(s); dust.push({ s, life: 0 });
}
let dustI = 0, dustT = 0;
const MOTES = HQ ? 260 : 120, moteGeo = new THREE.BufferGeometry(), moteP = new Float32Array(MOTES * 3), moteSeed = [];
for (let i = 0; i < MOTES; i++) { moteP.set([rand(-14, 14), rand(.2, 6), rand(-30, 6)], i * 3); moteSeed.push(rand(0, 100)); }
moteGeo.setAttribute('position', new THREE.BufferAttribute(moteP, 3));
const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({ map: dustTex, color: '#ffd9a0', size: .09, transparent: true, opacity: .55, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
motes.frustumCulled = false; scene.add(motes);
function puff(x, y, z, big = 1) {
  const p = dust[dustI++ % dust.length];
  p.s.position.set(x + rand(-.15, .15), y, z + rand(-.1, .1)); p.life = 1; p.big = big; p.s.visible = true;
  p.vx = rand(-.4, .4); p.vy = rand(.3, .8);
}
const sparks = [];
for (let i = 0; i < 16; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffe08a', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); sp.visible = false; scene.add(sp); sparks.push({ sp, life: 0 }); }
let sparkI = 0;
function sparkle(x, y, z, col = '#ffe08a', big = 1) { const p = sparks[sparkI++ % sparks.length]; p.sp.position.set(x, y, z); p.sp.material.color.set(col); p.life = 1; p.big = big; p.sp.visible = true; }
let camDip = 0;
const coinPill = document.querySelector('.coins');
function coinPop() { coinPill.classList.remove('pop'); void coinPill.offsetWidth; coinPill.classList.add('pop'); }
const confetti = [];
function burstConfetti(at) {
  const cols = ['#4189dd', '#ffffff', '#ffc531', '#1f8f5a', '#ff6b4a'];
  for (let i = 0; i < 110; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(.12, .2), new THREE.MeshBasicMaterial({ color: pick(cols), side: THREE.DoubleSide }));
    m.position.set(at.x + rand(-1, 1), at.y + rand(1, 2), at.z + rand(-1, 1));
    m.userData.v = new THREE.Vector3(rand(-3, 3), rand(5, 9), rand(-3, 3));
    m.userData.r = new THREE.Vector3(rand(-8, 8), rand(-8, 8), 0);
    scene.add(m); confetti.push(m);
  }
}

/* ================= audio ================= */
let AC, master, sfxG, musG, musicOn = false, nextNote = 0, step16 = 0, noiseBuf;
function applyAudio() {
  if (!AC) return;
  sfxG.gain.value = S.set.sfx ? 1 : 0;
  musG.gain.value = S.set.music ? 1 : 0;
}
function initAudio() {
  if (AC) { AC.resume(); startTrack(); return; }
  AC = new (window.AudioContext || window.webkitAudioContext)();
  master = AC.createGain(); master.gain.value = .7; master.connect(AC.destination);
  sfxG = AC.createGain(); sfxG.connect(master);
  musG = AC.createGain(); musG.connect(master);
  applyAudio();
  startTrack();
  noiseBuf = AC.createBuffer(1, AC.sampleRate * .3, AC.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  setInterval(scheduler, 25);
}
/* ---- real soundtrack: plain <audio> element (most reliable on phones, ignores iPhone silent switch) ---- */
const SONGS = ['assets/audio/song1.mp3', 'assets/audio/song2.mp3']; // playlist: rotates song to song
let songI = (Math.random() * SONGS.length) | 0;
let trackEl = null, trackBuf = null, trackVol = 0;
function startTrack() {
  if (!trackEl) {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
    trackEl = document.createElement('audio'); trackEl.src = SONGS[songI];
    trackEl.addEventListener('ended', () => { songI = (songI + 1) % SONGS.length; trackEl.src = SONGS[songI]; trackEl.play().catch(() => {}); });
    trackEl.loop = SONGS.length < 2; trackEl.preload = 'auto'; trackEl.setAttribute('playsinline', ''); trackEl.volume = .22;
    document.body.appendChild(trackEl); trackBuf = true; // stop the old synth loop
  }
  if (S.set.music && trackEl.paused) trackEl.play().catch(() => {});
}
function mixTrack() {
  if (Q.has('adbg')) document.body.dataset.aud = [AC && AC.state, trackEl && trackEl.paused, trackEl && trackEl.currentTime.toFixed(1), trackEl && trackEl.readyState, trackEl && trackEl.error && trackEl.error.code, S.set.music].join('|');
  if (!trackEl) return;
  if (!S.set.music) { if (!trackEl.paused) trackEl.pause(); return; }
  if (trackEl.paused) trackEl.play().catch(() => {});
  const want = musicOn && !paused ? .5 : .22;
  trackVol += (want - trackVol) * .08; try { trackEl.volume = Math.min(1, Math.max(0, trackVol)); } catch (e) {}
}
function tone(f, dur, type = 'sine', vol = .2, slide = 0, when = 0, bus = sfxG) {
  if (!AC) return;
  const t0 = AC.currentTime + when, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(f * slide, t0 + dur);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(.001, t0 + dur);
  o.connect(g); g.connect(bus); o.start(t0); o.stop(t0 + dur + .02);
}
function noise(dur, vol, hp = 3000, t0, bus = sfxG) {
  if (!AC) return;
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = hp;
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(.001, t0 + dur);
  s.connect(f); f.connect(g); g.connect(bus); s.start(t0); s.stop(t0 + dur);
}
const now = () => AC ? AC.currentTime : 0;
const SFX = {
  coin: () => { tone(1318, .07, 'square', .05); tone(1975, .14, 'square', .05, 0, .06); },
  jump: () => tone(260, .22, 'triangle', .16, 2.2),
  bigjump: () => { tone(220, .35, 'triangle', .18, 3.2); tone(440, .3, 'sine', .06, 2.5, .05); },
  slide: () => noise(.25, .12, 900, now()),
  hit: () => { tone(110, .35, 'sine', .5, .4); noise(.18, .25, 400, now()); },
  beat: () => { tone(62, .12, 'sine', .55, .6); tone(58, .12, 'sine', .45, .6, .18); },
  caught: () => { tone(400, .9, 'sawtooth', .12, .25); tone(196, 1, 'square', .06, .5, .1); },
  win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, .35, 'triangle', .14, 0, i * .12)),
  pup: () => [660, 880, 1175, 1568].forEach((f, i) => tone(f, .16, 'triangle', .1, 0, i * .05)),
  bag: () => { [784, 988, 1318].forEach((f, i) => tone(f, .2, 'square', .05, 0, i * .07)); noise(.3, .06, 7000, now() + .05); },
  shield: () => { tone(300, .5, 'sine', .15, 2.5); noise(.4, .05, 2000, now()); },
  shieldBreak: () => { noise(.35, .3, 2500, now()); tone(900, .3, 'triangle', .1, .3); },
  click: () => tone(900, .05, 'square', .04),
  buy: () => { tone(1046, .1, 'square', .06); tone(1568, .18, 'square', .06, 0, .08); },
  crash: () => { noise(.35, .22, 400, now()); tone(140, .3, 'sawtooth', .08, .4); for (let i = 0; i < 5; i++) tone(rand(900, 2400), .05, 'square', .03, 0, i * .04); },
  trick: () => { noise(.28, .14, 900, now()); tone(330, .25, 'triangle', .1, 2.2); },
  land: c => [0, 4, 7, 12].slice(0, Math.min(4, 1 + c)).forEach((n, i) => tone(523 * Math.pow(2, n / 12) * (1 + Math.min(c, 8) * .03), .16, 'triangle', .12, 0, i * .06)),
  shake: () => { for (let i = 0; i < 6; i++) noise(.06, .12, 1500, now() + i * .13); },
  reward: () => [523, 784, 1046, 1318].forEach((f, i) => tone(f, .25, 'triangle', .12, 0, i * .08)),
  jackpot: () => [523, 659, 784, 1046, 1318, 1568, 2093].forEach((f, i) => tone(f, .3, 'square', .06, 0, i * .07)),
  count: () => tone(660, .12, 'square', .07),
  go: () => tone(1320, .3, 'square', .08),
};
const MEL = [0, -1, 2, -1, 4, 2, -1, 1, 0, -1, 2, 4, 5, -1, 4, 2];
const SCALE = [392, 440, 523, 587, 659, 784];
function scheduler() {
  mixTrack();
  if (!AC || !musicOn || trackBuf) return;
  const spb = 60 / 118 / 4;
  if (nextNote < AC.currentTime) nextNote = AC.currentTime + .05;
  while (nextNote < AC.currentTime + .12) {
    const w = nextNote - AC.currentTime, s = step16 % 16;
    if (s % 4 === 0 || s === 10) tone(s % 8 === 0 ? 70 : 90, .18, 'sine', .32, .45, w, musG);
    if (s % 2 === 1) noise(.04, .05, 6000, nextNote, musG);
    const n = MEL[step16 % 16];
    if (n >= 0 && step16 % 2 === 0) tone(SCALE[n] * (step16 % 32 < 16 ? 1 : 1.122), .22, 'triangle', .05, 0, w, musG);
    nextNote += spb; step16++;
  }
}

/* ================= game state ================= */
const ui = {
  hud: $('hud'), title: $('title'), end: $('end'), orod: $('orod'), coins: $('coins'), left: $('left'), pk: $('pk'), pd: $('pd'), pfill: $('pfill'), vig: $('vig'),
  pause: $('pauseM'), speed: $('speed'), revive: $('revive'), count: $('count'), menu: $('menu'), flash: $('flash'),
};
let boyLean = 0;
let ready = false, state = 'title', stateT = 0, dist = 0, speed = 0, coins = 0, t = 0, gap = 3, shake = 0, beatT = 0;
let paused = false, countT = 0, lastCount = 0, revT = 0, revMax = 5, missionT = 0;
const P = { lane: 1, x: 0, y: 0, vy: 0, slide: 0, stumble: 0, air: false, hitT: 0, inv: 0 };
const PU = { magnet: 0, shield: 0, boots: 0, double: 0 }, PUmax = { ...PU };
const run = { jumps: 0, slides: 0, bags: 0, pups: 0, lastHit: 0, revives: 0 };
const HUT_DOOR = new THREE.Vector3(-3.9, 0, 3.2);
const shieldM = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.ShaderMaterial({
  uniforms: { uOp: { value: 1 }, uT: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vY; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); vY = position.y; gl_Position = projectionMatrix*mv; }',
  fragmentShader: 'uniform float uOp; uniform float uT; varying vec3 vN; varying vec3 vV; varying float vY; void main(){ float f = pow(1. - abs(dot(vN, vV)), 3.); float band = .5 + .5*sin(vY*14. - uT*5.); gl_FragColor = vec4(vec3(.35,.75,1.) * (f*1.1 + band*f*.4), 1.) * uOp; }'
}));
shieldM.visible = false; scene.add(shieldM);

function flash(v = .5) {
  const f = ui.flash; f.style.transition = 'none'; f.style.opacity = v;
  requestAnimationFrame(() => requestAnimationFrame(() => { f.style.transition = 'opacity .45s'; f.style.opacity = 0; }));
}
function renderPups() {
  $('pups').innerHTML = Object.keys(PU).filter(k => PU[k] > 0).map(k =>
    `<div class="pup" style="--c:${Meta.UPG[k].color}"><i>${k === 'double' ? '2×' : Meta.UPG[k].icon}</i><b><u id="pu_${k}"></u></b></div>`).join('')
    + (ride ? `<div class="pup" style="--c:${RIDES[ride.k].color}"><i>${RIDES[ride.k].icon}</i><b><u id="pu_ride"></u></b></div>` : '');
}
function activate(k, quiet) {
  const d = Meta.dur(k); PU[k] = d; PUmax[k] = d;
  if (!quiet) { run.pups++; Meta.mEvent('power'); }
  if (k === 'shield') SFX.shield(); else SFX.pup();
  Meta.toast(Meta.UPG[k].name + '!', Meta.UPG[k].icon);
  renderPups();
}
function setHome() {
  homeZ = -(FINISH + 14);
  homeG.position.z = homeZ; mom.wrap.position.z = homeZ + 3.2;
}

function reset() {
  endRide(true); rideBoost = 1;
  trick = null; tricked = false; combo = 0; comboT = 0; slowT = 0;
  FINISH = Meta.levelDist(S.level);
  lvlBoost = Math.min(7, (S.level - 1) * .5); // faster every level
  HEAT = Meta.heatOf(S.level); applyHeat();
  setHome();
  buildTrack();
  Object.assign(P, { lane: 1, x: 0, y: 0, vy: 0, slide: 0, stumble: 0, air: false, hitT: 0, inv: 0 });
  Object.assign(run, { jumps: 0, slides: 0, bags: 0, pups: 0, lastHit: START_D, revives: 0 });
  for (const k in PU) PU[k] = 0;
  renderPups();
  dist = START_D; coins = 0; gap = 3; shake = 0; speed = 0;
  hag.wrap.position.copy(HUT_DOOR); hag.wrap.rotation.y = Math.PI / 2; hag.wrap.visible = true;
  boy.wrap.rotation.set(0, Math.PI, 0); boy.wrap.visible = true;
  boy.anim.single('Idle_Loop'); hag.anim.single('Idle_Talking_Loop');
  ui.coins.textContent = '0';
  for (const m of confetti) scene.remove(m); confetti.length = 0;
}
function hideScreens() { for (const k of ['title', 'end', 'pause', 'revive', 'count']) ui[k].classList.add('hide'); }
function start() {
  if (!ready || Meta.panelOpen()) return;
  initAudio(); reset();
  state = 'run'; stateT = 0; musicOn = true; paused = false;
  hideScreens(); ui.hud.classList.remove('hide');
  ui.orod.classList.remove('hide'); ui.orod.style.animation = 'none'; void ui.orod.offsetWidth; ui.orod.style.animation = '';
  setTimeout(() => ui.orod.classList.add('hide'), 1600);
  SFX.caught();
  if (S.shieldStart > 0) { S.shieldStart--; save(); setTimeout(() => activate('shield', true), 900); }
}
function goTitle() {
  state = 'title'; stateT = 0; musicOn = false; paused = false;
  hideScreens(); ui.hud.classList.add('hide'); ui.title.classList.remove('hide');
  reset(); Meta.refreshTitle();
}
function endScreen(won) {
  const d = Math.min(FINISH, Math.round(dist));
  const R = [];
  S.runs++;
  if (coins) { S.bank += coins; R.push(`<span>🪙 +${coins} coins</span>`); }
  if (run.bags) R.push(`<span>💰 ${run.bags} mystery bag${run.bags > 1 ? 's' : ''} found</span>`);
  if (won) {
    S.wins++;
    const bonus = 50 * S.level; S.bank += bonus; S.bags++;
    R.push(`<span class="gold">🏠 Home bonus +${bonus}</span>`, `<span class="gold">💰 +1 mystery bag</span>`);
    S.level++;
    R.push(`<span class="gold">⭐ LEVEL ${S.level} UNLOCKED</span>`, `<span>🌡️ ${Meta.tempOf(S.level)}°C: hotter, faster, she runs harder!</span>`);
  }
  if (d > S.best) { S.best = d; if (!won) R.push('<span class="gold">🏅 New best!</span>'); }
  save();
  if (won) Meta.mEvent('wins');
  Meta.mRun({ coins_run: coins, dist_run: dist, clean_run: dist - run.lastHit });
  $('endT').innerHTML = won ? 'YOU MADE IT<br>HOME!' : 'SHE CAUGHT<br>YOU!';
  $('endT').classList.toggle('win', won);
  $('endD').textContent = d; $('endC').textContent = coins;
  $('endR').innerHTML = R.map((h, i) => h.replace('<span', `<span style="animation-delay:${.15 + i * .12}s"`)).join('');
  $('endB').textContent = won ? `Next: Level ${S.level} · ${Meta.levelDist(S.level)} m home` : `${FINISH - d} m from home · Best: ${S.best} m`;
  $('again').textContent = won ? 'NEXT LEVEL' : 'TRY AGAIN';
  hideScreens(); ui.end.classList.remove('hide'); ui.hud.classList.add('hide');
  shieldM.visible = false;
}
const reviveCost = () => 150 * Math.pow(2, run.revives);
function caught() {
  if (state !== 'run') return;
  state = 'caught'; stateT = 0; musicOn = false; shake = .6; endRide(true);
  for (const k in PU) PU[k] = 0; renderPups(); shieldM.visible = false;
  SFX.hit(); setTimeout(SFX.caught, 250);
  boy.anim.single('Hit_Chest', { loop: false, fade: .1 });
  hag.anim.single('Zombie_Scratch', { fade: .15 });
  setTimeout(offerRevive, 1300);
}
function offerRevive() {
  if (state !== 'caught') return;
  if (run.revives >= 2 || (AUTO && AUTO !== 'revive')) return endScreen(false);
  const cost = reviveCost(), have = S.bank + coins, ok = have >= cost;
  $('revCost').textContent = cost; $('revYes').disabled = !ok;
  $('revHint').textContent = ok ? 'Spend coins to break free and keep running' : `Not enough coins — you have ${have}`;
  revMax = revT = ok ? 5 : 2.2;
  state = 'revive'; ui.revive.classList.remove('hide');
}
function doRevive() {
  if (state !== 'revive') return;
  const cost = reviveCost(); if (S.bank + coins < cost) return;
  const fromRun = Math.min(coins, cost); coins -= fromRun; S.bank -= cost - fromRun; ui.coins.textContent = coins;
  run.revives++; save();
  ui.revive.classList.add('hide');
  state = 'run'; stateT = 2; gap = 11; P.inv = 2.5; P.stumble = 0; P.hitT = 0; P.slide = 0; musicOn = true; run.lastHit = dist;
  const pz = -dist; for (const o of track.obs) if (o.z > pz - 45 && o.z < pz + 5) { o.hit = true; o.cleared = true; }
  boy.wrap.rotation.y = Math.PI; boy.anim.single('Sprint_Loop', { fade: .1 });
  hag.wrap.position.z = -dist + 11; hag.wrap.visible = false;
  flash(.7); SFX.shield();
}
function declineRevive() { if (state !== 'revive') return; ui.revive.classList.add('hide'); state = 'caught'; endScreen(false); }
function win() {
  state = 'win'; stateT = 0; musicOn = false; SFX.win(); endRide(true);
  for (const k in PU) PU[k] = 0; renderPups(); shieldM.visible = false;
  setTimeout(() => burstConfetti(new THREE.Vector3(0, 1, homeZ + 4)), 900);
  setTimeout(() => endScreen(true), 3000);
}
function absorb() {
  if (PU.shield > 0) {
    PU.shield = 0; renderPups(); P.inv = 1.2; SFX.shieldBreak(); flash(.35);
    puff(P.x, .8, -dist, 2.5); puff(P.x, 1.2, -dist, 2.5);
    return true;
  }
  return false;
}
function stumble() {
  run.lastHit = dist;
  if (gap < 7.5) return caught();
  if (trick) { trick = null; } combo = 0; comboT = 0;
  P.stumble = 1; P.hitT = .38; gap = 2.6; shake = .35; SFX.hit();
  boy.anim.single('Hit_Chest', { loop: false, fade: .08, ts: 1.6 });
  puff(P.x, .3, -dist, 2); puff(P.x, .3, -dist, 2);
}
function pauseGame() {
  if (state !== 'run' || paused) return;
  paused = true; countT = 0; musicOn = false;
  ui.count.classList.add('hide'); ui.pause.classList.remove('hide');
}
function resumeGame() {
  if (!paused || countT > 0) return;
  ui.pause.classList.add('hide'); Meta.closePanel();
  countT = 3; lastCount = 4; ui.count.classList.remove('hide');
}

/* ================= homemade toy rides ================= */
const RIDES = {
  tyre: { name: 'Taayir & Stick', icon: '🛞', color: '#e0b04a', dur: 12, boost: 1.2, pre: 'TYRE' },
  wire: { name: 'Gaari Silig (Wire Car)', icon: '🚗', color: '#8fd0ff', dur: 12, boost: 1.28, pre: 'WIRE CAR' },
  kart: { name: 'Bearing Kart', icon: '🛹', color: '#ff9a3c', dur: 10, boost: 1.42, pre: 'KART' },
};
const RM = {}, YUP = new THREE.Vector3(0, 1, 0);
let ride = null, rideBoost = 1, rideSnd = null, rideT = 0;
function seg(parent, a, b, r, mat) {
  const d = b.clone().sub(a), len = d.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 6), mat);
  m.position.copy(a).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(YUP, d.normalize()); m.castShadow = true;
  parent.add(m); return m;
}
function buildRides() {
  const V = (x, y, z) => new THREE.Vector3(x, y, z), wireM = M('#d3d7da', { metalness: .85, roughness: .3 }), stickM = barkRealM || barkMat;
  // 1) old tyre pushed with a stick
  { const g = new THREE.Group(), spin = new THREE.Group(), ty = clone(MD.old_tyre);
    const bb = new THREE.Box3().setFromObject(ty), sz = bb.getSize(V(0, 0, 0)), ctr = bb.getCenter(V(0, 0, 0));
    ty.position.sub(ctr); const holder = new THREE.Group(); holder.add(ty);
    const thin = sz.x < sz.y && sz.x < sz.z ? 'x' : sz.z < sz.y ? 'z' : 'y';
    if (thin === 'z') holder.rotation.y = Math.PI / 2; if (thin === 'y') holder.rotation.z = Math.PI / 2;
    holder.scale.setScalar(.66 / Math.max(sz.x, sz.y, sz.z));
    spin.add(holder); spin.position.set(.22, .33, 1.05); g.add(spin);
    seg(g, V(.24, .98, .38), V(.24, .36, 1.0), .016, stickM);
    g.userData = { wheels: [spin], r: .33 }; RM.tyre = g; }
  // 2) wire car steered with a long rod
  { const g = new THREE.Group(), car = new THREE.Group(); car.position.set(0, 0, 1.3); g.add(car);
    const L = .34, W = .16, y0 = .12, y1 = .27, y2 = .37;
    const box = (x0, x1, ya, yb, z0, z1) => {
      const c = [V(x0, ya, z0), V(x1, ya, z0), V(x1, ya, z1), V(x0, ya, z1)], d = c.map(p => V(p.x, yb, p.z));
      for (let i = 0; i < 4; i++) { seg(car, c[i], c[(i + 1) % 4], .008, wireM); seg(car, d[i], d[(i + 1) % 4], .008, wireM); seg(car, c[i], d[i], .008, wireM); }
    };
    box(-W, W, y0, y1, -L, L); box(-W * .8, W * .8, y1, y2, -L * .35, L * .45);
    seg(car, V(-W, y1, L * .2), V(W, y0, -L * .4), .006, wireM); seg(car, V(W, y1, L * .2), V(-W, y0, -L * .4), .006, wireM);
    const tin = M('#c0392b', { metalness: .6, roughness: .4 }), rim = M('#e6e6e6', { metalness: .9, roughness: .2 }), wheels = [];
    for (const [x, z] of [[-W - .03, -L * .7], [W + .03, -L * .7], [-W - .03, L * .7], [W + .03, L * .7]]) {
      const wg = new THREE.Group(); wg.position.set(x, .075, z); car.add(wg);
      const w = add(wg, new THREE.CylinderGeometry(.075, .075, .035, 16), tin); w.rotation.z = Math.PI / 2;
      const r2 = add(wg, new THREE.TorusGeometry(.07, .008, 6, 20), rim); r2.rotation.y = Math.PI / 2;
      seg(wg, V(0, .07, 0), V(0, -.07, 0), .006, rim); wheels.push(wg);
    }
    for (const x of [-.09, .09]) add(car, new THREE.SphereGeometry(.025, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffe27a' }), x, .2, L + .01, false);
    seg(g, V(0, .3, 1.3 - L * .5), V(0, .86, .46), .009, wireM);
    const hw = add(g, new THREE.TorusGeometry(.1, .012, 6, 22), M('#2b2b2b', { roughness: .6 }), 0, .88, .44); hw.rotation.x = -.5;
    g.userData = { wheels, r: .075, car }; RM.wire = g; }
  // 3) plank kart on ball-bearing wheels
  { const g = new THREE.Group(), wood = woodM || M('#9a6b43');
    add(g, new THREE.BoxGeometry(.46, .05, 1.2), wood, 0, .17, .05);
    const front = new THREE.Group(); front.position.set(0, .12, .56); g.add(front);
    add(front, new THREE.BoxGeometry(.64, .06, .1), wood);
    add(g, new THREE.BoxGeometry(.62, .06, .1), wood, 0, .12, -.42);
    const steel = M('#c9ccd0', { metalness: .95, roughness: .25 }), wheels = [];
    for (const [par, x, z] of [[front, -.33, 0], [front, .33, 0], [g, -.33, -.42], [g, .33, -.42]]) {
      const wg = new THREE.Group(); wg.position.set(x, par === g ? .07 : -.05, z); par.add(wg);
      const t1 = add(wg, new THREE.TorusGeometry(.055, .02, 10, 20), steel); t1.rotation.y = Math.PI / 2;
      const hub = add(wg, new THREE.CylinderGeometry(.03, .03, .05, 10), M('#555', { metalness: .8 })); hub.rotation.z = Math.PI / 2;
      wheels.push(wg);
    }
    const rope = M('#c9a46a', { roughness: 1 });
    seg(g, V(-.3, .16, .58), V(-.16, .5, .3), .01, rope); seg(g, V(.3, .16, .58), V(.16, .5, .3), .01, rope);
    g.userData = { wheels, r: .055, front }; RM.kart = g; }
  for (const k in RM) { RM[k].visible = false; boy.wrap.add(RM[k]); }
}
function rideIcon(k) { // mini toy for the pickup bubble
  const m = RM[k].clone(true); m.visible = true; m.scale.setScalar(k === 'kart' ? .55 : .62);
  m.position.set(0, k === 'kart' ? -.3 : -.45, k === 'kart' ? 0 : -.75); return m;
}
function startRide(k) {
  if (ride) stopRideSound();
  for (const n in RM) RM[n].visible = n === k;
  ride = { k, t: RIDES[k].dur, max: RIDES[k].dur };
  run.rides = (run.rides || 0) + 1; Meta.mEvent('rides');
  Meta.toast(RIDES[k].name + '!', RIDES[k].icon); SFX.pup(); startRideSound(k); renderPups();
}
function endRide(quiet) {
  if (!ride) return;
  const k = ride.k; ride = null; RM[k].visible = false; boy.root.position.y = 0; stopRideSound(); renderPups();
  if (!quiet) puff(P.x, .3, -dist, 2);
}
function breakRide() {
  if (!ride) return false;
  const k = ride.k; endRide(); P.inv = 1.3; shake = .3; flash(.3); SFX.crash();
  puff(P.x, .5, -dist, 2.5); puff(P.x, .3, -dist - .5, 2.5);
  Meta.toast(RIDES[k].pre === 'KART' ? 'Your kart broke!' : RIDES[k].pre === 'TYRE' ? 'Lost your tyre!' : 'Wire car smashed!', '💥');
  return true;
}
function startRideSound(k) {
  if (!AC || k !== 'kart') return;
  const src = AC.createBufferSource(), bp = AC.createBiquadFilter(), g = AC.createGain();
  src.buffer = noiseBuf; src.loop = true; bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 1.4; g.gain.value = .07;
  src.connect(bp); bp.connect(g); g.connect(sfxG); src.start();
  rideSnd = { src, bp, g };
}
function stopRideSound() { if (rideSnd) { try { rideSnd.g.gain.setTargetAtTime(0, AC.currentTime, .05); rideSnd.src.stop(AC.currentTime + .3); } catch (e) {} rideSnd = null; } }
function updateRide(dt) {
  rideBoost = damp(rideBoost, ride ? RIDES[ride.k].boost : 1, 3, dt);
  if (!ride) return;
  ride.t -= dt;
  const el = document.getElementById('pu_ride'); if (el) el.style.width = (ride.t / ride.max * 100).toFixed(1) + '%';
  if (ride.t <= 0) { Meta.toast('Ride over', RIDES[ride.k].icon); endRide(); return; }
  const m = RM[ride.k], u = m.userData, spin = speed * dt / u.r;
  for (const w of u.wheels) w.rotation.x += spin;
  if (u.car) { u.car.rotation.z = Math.sin(t * 23) * .03; u.car.position.y = Math.abs(Math.sin(t * 17)) * .02; }
  if (u.front) u.front.rotation.y = (LANES[P.lane] - P.x) * -.25;
  if (ride.k === 'kart') { boy.root.position.y = -.2 + Math.abs(Math.sin(t * 29)) * .012; }
  // sounds
  if (!AC || paused) return;
  rideT -= dt;
  if (ride.k === 'tyre' && rideT < 0) { rideT = 2.1 / Math.max(speed, 8); tone(70, .07, 'sine', .1); noise(.04, .025, 500, now()); }
  if (ride.k === 'wire' && rideT < 0) { rideT = rand(.03, .09); tone(rand(1900, 3400), .025, 'square', .012); if (Math.random() < .25) noise(.05, .025, 4500, now()); }
  if (ride.k === 'kart') { if (rideSnd) { rideSnd.bp.frequency.value = 900 + speed * 45; rideSnd.g.gain.value = P.air ? .015 : .07; } if (rideT < 0 && !P.air) { rideT = rand(.04, .1); tone(rand(500, 1100), .02, 'square', .018); } }
}

/* ================= air tricks ================= */
const TRICKS = [
  { name: 'BACKFLIP', ax: 'x', s: 1 }, { name: 'FRONT FLIP', ax: 'x', s: -1 }, { name: '360 SPIN', ax: 'y', s: 1 },
  { name: 'CARTWHEEL', ax: 'z', s: 1 }, { name: 'SIDE FLIP', ax: 'z', s: -1 }, { name: 'CORKSCREW', ax: 'xy', s: 1 },
  { name: 'DOUBLE BACKFLIP', ax: 'x', s: 1, n: 2, big: 1 }, { name: '720 SPIN', ax: 'y', s: -1, n: 2, big: 1 }, { name: 'DHEGDHEER DODGE', ax: 'xyz', s: 1, n: 1, big: 1 },
];
let trick = null, tricked = false, combo = 0, comboT = 0, slowT = 0;
const trQ = new THREE.Quaternion(), tq2 = new THREE.Quaternion(), trV = new THREE.Vector3(), AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const trickEl = document.getElementById('trick');
function trickPop(main, sub, big) {
  trickEl.innerHTML = `<b>${main}</b>${sub ? `<i>${sub}</i>` : ''}`;
  trickEl.className = ''; void trickEl.offsetWidth; trickEl.className = big ? 'show big' : 'show';
}
function doTrick() {
  if (!P.air || trick || tricked) return;
  const big = PU.boots > 0 || P.y > 2.2, pool = TRICKS.filter(t => big || !t.big);
  const tr = pool[(Math.random() * pool.length) | 0];
  P.vy = Math.max(P.vy, big ? 9.5 : 7.5);
  trick = big ? { ...tr, p: 0, dur: tr.n === 2 ? .72 : .62 } : null; // flips only with the boots power-up; a normal jump is a clean jump
  tricked = true; SFX.trick();
  if (big) slowT = .32;
  trickPop((ride ? RIDES[ride.k].pre + ' ' : '') + tr.name, '', big);
}
function landTrick() {
  if (!trick) return;
  const tr = trick; trick = null;
  combo = comboT > 0 ? combo + 1 : 1; comboT = 3.2;
  const val = (tr.big ? 15 : 6) * combo * (PU.double > 0 ? 2 : 1) * (ride ? 2 : 1);
  coins += val; coinPop(); SFX.land(combo); run.tricks = (run.tricks || 0) + 1; Meta.mEvent('tricks');
  sparkle(P.x, P.y + 1, -dist, '#ffe08a', 2.4);
  trickPop((ride ? RIDES[ride.k].pre + ' ' : '') + tr.name, combo > 1 ? `COMBO x${combo} &nbsp;+${val}` : `+${val}`, tr.big || combo >= 3);
}
function poseTrick(B, dt) {
  if (!trick) return;
  trick.p = Math.min(1, trick.p + dt / trick.dur);
  const p = trick.p, e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2, a = e * Math.PI * 2 * (trick.n || 1) * trick.s;
  trQ.identity();
  for (const k of trick.ax) trQ.multiply(tq2.setFromAxisAngle(AX[k], k === 'y' ? a : a));
  B.wrap.quaternion.premultiply(trQ);
  trV.set(0, .95, 0).applyQuaternion(trQ);
  B.wrap.position.set(P.x - trV.x, P.y + .95 - trV.y, -dist - trV.z);
  if (p >= 1) landTrick();
}

/* ================= input ================= */
function act(a) {
  if (state !== 'run' || paused) return;
  if (a === 'left' && P.lane > 0) P.lane--;
  if (a === 'right' && P.lane < 2) P.lane++;
  if (a === 'up' && P.y >= .05) doTrick();
  if (a === 'up' && P.y < .05) {
    const big = PU.boots > 0;
    P.vy = big ? 15.5 : 10.8; P.slide = 0; P.air = true; big ? SFX.bigjump() : SFX.jump();
    boy.anim.single('Jump_Start', { loop: false, fade: .08, ts: 1.8 });
    run.jumps++; Meta.mEvent('jumps');
  }
  if (a === 'down') {
    if (P.y > .05) P.vy = -22;
    if (P.slide <= 0) { run.slides++; Meta.mEvent('slides'); }
    P.slide = .8; SFX.slide();
  }
}
addEventListener('keydown', e => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (Meta.panelOpen()) { Meta.closePanel(); return; }
    if (state === 'run') paused ? resumeGame() : pauseGame();
    return;
  }
  const k = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', Space: 'up', ArrowDown: 'down', KeyS: 'down' }[e.code];
  if ((e.code === 'Space' || e.code === 'Enter') && !Meta.panelOpen()) {
    if (state === 'title' || !ui.end.classList.contains('hide')) { e.preventDefault(); return start(); }
    if (paused) { e.preventDefault(); return resumeGame(); }
    if (state === 'revive' && e.code === 'Enter') { e.preventDefault(); return doRevive(); }
  }
  if (k) { e.preventDefault(); act(k); }
});
let tx = 0, ty = 0, swiped = false;
for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, () => initAudio(), { passive: true });
addEventListener('touchstart', e => { const p = e.touches[0]; tx = p.clientX; ty = p.clientY; swiped = false; }, { passive: true });
addEventListener('touchmove', e => {
  if (swiped || state !== 'run') return;
  const p = e.touches[0], dx = p.clientX - tx, dy = p.clientY - ty;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 28) return;
  swiped = true;
  act(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
}, { passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
addEventListener('blur', pauseGame);
playBtn.onclick = start;
$('again').onclick = start;
$('home').onclick = () => { initAudio(); SFX.click(); goTitle(); };
$('pause').onclick = e => { e.stopPropagation(); pauseGame(); };
$('resume').onclick = resumeGame;
$('pSet').onclick = () => Meta.openSettings();
$('pQuit').onclick = () => { if (coins) { S.bank += coins; save(); } goTitle(); };
$('revYes').onclick = doRevive;
$('revNo').onclick = declineRevive;

/* ---- outfit recolour (shirt + shorts on the painted body texture) ---- */
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lum = c => c[0] * .3 + c[1] * .59 + c[2] * .11;
let outfitCanvas = null;
function applyOutfit(id) {
  const o = Meta.OUTFITS.find(x => x.id === id) || Meta.OUTFITS[0];
  recolorBoy(boy, o.shirt, o.shorts); // fitted clothes (outfit.js)
  const mat = boy.body.material;
  if (!mat.userData.orig) mat.userData.orig = mat.map;
  const orig = mat.userData.orig;
  if (mat.map !== orig) mat.map.dispose();
  if (o.id === 'classic') { mat.map = orig; mat.needsUpdate = true; return; }
  const img = orig.image, w = img.width, h = img.height;
  const c = outfitCanvas || (outfitCanvas = document.createElement('canvas')); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, w, h), d = data.data;
  const S0 = hex('#3d84d6'), P0 = hex('#1c2a52'), S1 = hex(o.shirt), P1 = hex(o.shorts), lS = lum(S0), lP = lum(P0);
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gg = d[i + 1], b = d[i + 2];
    if (b > r + 25 && b > gg + 8) {
      const L = r * .3 + gg * .59 + b * .11, shirt = L > 75, T = shirt ? S1 : P1, k = L / (shirt ? lS : lP);
      d[i] = Math.min(255, T[0] * k); d[i + 1] = Math.min(255, T[1] * k); d[i + 2] = Math.min(255, T[2] * k);
    }
  }
  g.putImageData(data, 0, 0);
  const tx2 = new THREE.CanvasTexture(c);
  tx2.flipY = orig.flipY; tx2.colorSpace = orig.colorSpace; tx2.channel = orig.channel;
  tx2.wrapS = orig.wrapS; tx2.wrapT = orig.wrapT; tx2.anisotropy = 4;
  mat.map = tx2; mat.needsUpdate = true;
}

/* ================= animation ================= */
function animBoy(dt) {
  const B = boy;
  B.wrap.position.set(P.x, P.y, -dist);
  if (state === 'title') return;
  if (state === 'run') {
    P.hitT = Math.max(0, P.hitT - dt);
    if (P.hitT > 0) { /* hit reaction */ }
    else if (ride && ride.k === 'kart') B.anim.single('Driving_Loop', { fade: .15 });
    else if (P.slide > 0 && P.y < .05) B.anim.single('Slide_Loop', { fade: .1, ts: 1.2 });
    else if (P.air) { if (B.anim.name !== 'Jump_Start' || B.anim.cur.time > .25) B.anim.single('Jump_Loop', { fade: .15 }); }
    else B.anim.single('Sprint_Loop', { fade: .14, ts: clamp(speed / 10, 1.05, 1.75) }); // faster legs: less foot sliding
    P.lean = damp(P.lean || 0, (LANES[P.lane] - P.x) * .06, 10, dt); B.wrap.rotation.set(0, Math.PI, P.lean);
    poseTrick(B, dt);
    if (!P.air && P.slide <= 0) { dustT -= dt; if (dustT < 0) { dustT = .08; puff(P.x, .1, -dist + .3); } }
  } else if (state === 'caught' || state === 'revive') {
    B.wrap.rotation.y = damp(B.wrap.rotation.y, 0, 5, dt);
  } else if (state === 'win') {
    if (stateT < 1.7) B.anim.single('Jog_Fwd_Loop', { fade: .3 });
    else { B.anim.single('Dance_Loop', { fade: .4 }); B.wrap.rotation.y = damp(B.wrap.rotation.y, .4, 3, dt); }
  }
}
function animHag(dt) {
  const H = hag;
  if (state === 'title') {
    H.wrap.position.copy(HUT_DOOR); H.wrap.rotation.y = Math.PI / 2 + Math.sin(t * .5) * .35;
    H.earIn.emissiveIntensity = .15 + Math.sin(t * 3) * .1;
    return;
  }
  if (state === 'run') {
    H.anim.layer(['Hag_Legs', 'Hag_Arms'], { ts: clamp(speed / 11, 1.0, 1.6) });
    const tz = -dist + gap;
    if (stateT < 1.4) { H.wrap.position.x = damp(H.wrap.position.x, P.x, 3, dt); H.wrap.position.z = damp(Math.min(H.wrap.position.z, tz), tz, 4, dt); }
    else { H.wrap.position.x = damp(H.wrap.position.x, P.x, 2.6, dt); H.wrap.position.z = tz; }
    H.wrap.rotation.y = damp(H.wrap.rotation.y, Math.PI, 5, dt);
    H.wrap.visible = gap < 5.2;
  } else if (state === 'caught' || state === 'revive') {
    H.wrap.visible = true;
    H.wrap.position.x = damp(H.wrap.position.x, P.x, 8, dt);
    H.wrap.position.z = damp(H.wrap.position.z, -dist + 1.0, 8, dt);
  } else if (state === 'win') {
    H.wrap.visible = false;
  }
  H.earIn.emissiveIntensity = clamp((8 - gap) / 5, 0, 1) * (.5 + Math.sin(t * 10) * .3) + .05;
}

/* ================= camera ================= */
const camOff = new THREE.Vector3(2.5, 1.45, -3.4), lookOff = new THREE.Vector3(-1.6, 1.1, 1.8);
const camLook = new THREE.Vector3(), camTmp = new THREE.Vector3(), lookTmp = new THREE.Vector3();
function updateCamera(dt) {
  const portrait = camera.aspect < .85, z = -dist;
  if (state === 'title') {
    const a = Math.sin(t * .15) * .3;
    camTmp.set(2.5 + Math.sin(a) * 1.0, 1.45, z - 3.4); lookTmp.set(-1.6, 1.15, z + 1.8);
  } else if (state === 'caught' || state === 'revive') {
    camTmp.set(P.x + 2.4, 1.9, z - 4.2); lookTmp.set(P.x, 1.35, z + .6);
  } else if (state === 'win') {
    camTmp.set(-3.4, 2.5, z + 4.6); lookTmp.set(.4, 1.4, z - 1.6);
  } else {
    camTmp.set(P.x * .6, (portrait ? 3.3 : 2.75) + P.y * .35, z + (portrait ? 6.6 : 5.8));
    lookTmp.set(P.x * .45, 1.0 + P.y * .3, z - 7);
  }
  camTmp.z -= z; lookTmp.z -= z;
  const k = state === 'run' && stateT > 1.2 ? 9 : 3;
  camOff.x = damp(camOff.x, camTmp.x, k, dt); camOff.y = damp(camOff.y, camTmp.y, k, dt); camOff.z = damp(camOff.z, camTmp.z, k, dt);
  lookOff.x = damp(lookOff.x, lookTmp.x, k, dt); lookOff.y = damp(lookOff.y, lookTmp.y, k, dt); lookOff.z = damp(lookOff.z, lookTmp.z, k, dt);
  camera.position.set(camOff.x, camOff.y + camDip, camOff.z + z);
  camLook.set(lookOff.x, lookOff.y, lookOff.z + z);
  if (shake > 0) { shake = Math.max(0, shake - dt); if (S.set.shake) camera.position.x += rand(-1, 1) * shake * .3, camera.position.y += rand(-1, 1) * shake * .3; }
  if (DBGCAM) { const c = boy.wrap.position; camera.position.set(c.x + DBGCAM[0], DBGCAM[1], c.z + DBGCAM[2]); camLook.set(c.x + DBGCAM[3], DBGCAM[4], c.z + DBGCAM[5]); }
  camera.lookAt(camLook);
  const tf = (portrait ? 72 : 58) + (state === 'run' ? (speed - 12) * .55 : 0);
  if (Math.abs(camera.fov - tf) > .05) { camera.fov = damp(camera.fov, tf, 3, dt); camera.updateProjectionMatrix(); }
  sun.position.set(P.x, 0, z - 6).addScaledVector(SUN_DIR, 60); sun.target.position.set(P.x, 0, z - 6);
  const gz = Math.floor(z / GRASS_LEN) * GRASS_LEN;
  grassTiles[0].position.z = gz + GRASS_LEN; grassTiles[1].position.z = gz;
}

/* ================= update ================= */
function update(dt) {
  t += dt; stateT += dt; windU.value = t;
  if (!ready) return;
  const pz0 = -dist;
  if (state === 'run') {
    P.stumble = Math.max(0, P.stumble - dt / 1.3);
    P.inv = Math.max(0, P.inv - dt);
    speed = speedAt(dist) * (1 - .4 * P.stumble) * rideBoost;
    updateRide(dt);
    dist += speed * dt;
    gap = Math.min(14, gap + dt * (stateT < 2 ? 2.2 : 1.05 * (1 - .3 * HEAT))); // she stays closer on hot levels
    P.x = damp(P.x, LANES[P.lane], 16, dt);
    P.vy -= 34 * dt; P.y = Math.max(0, P.y + P.vy * dt);
    if (P.y === 0) { if (P.air) { P.air = false; landTrick(); tricked = false; puff(P.x, .1, -dist, 1.5); camDip = Math.min(camDip, -.12); } P.vy = 0; }
    P.slide = Math.max(0, P.slide - dt);
    if (!P.air && comboT > 0) comboT -= dt;
    const pz = -dist;
    // obstacles
    for (const o of track.obs) {
      if (o.hit || o.z < pz - 4 || o.z > pz + 4) continue;
      if (Math.abs(o.z - pz) > o.d / 2 + .32) continue;
      if (!o.lanes.some(l => Math.abs(P.x - LANES[l]) < .85)) continue;
      let hit = false, crash = false;
      if (o.type === 'rock') hit = P.y < .62;
      else if (o.type === 'goat') hit = P.y < .9;
      else if (o.type === 'branch') hit = !((P.slide > 0 || (ride && ride.k === 'kart')) && P.y < .3);
      else if (o.type === 'cart') crash = P.y < 1.45;
      else crash = P.y < 1.35;
      if (!hit && !crash) continue;
      o.hit = true;
      if (GOD || P.inv > 0 || breakRide() || absorb()) continue;
      if (crash) { caught(); break; }
      stumble(); if (state !== 'run') break;
    }
    // coins (+ magnet)
    const val = PU.double > 0 ? 2 : 1;
    for (const c of track.coins) {
      if (c.taken) continue;
      if (PU.magnet > 0 && !c.mag && c.z < pz + 1 && c.z > pz - 16) c.mag = true;
      if (c.mag) {
        const m = c.m.position, k = 1 - Math.exp(-14 * dt);
        m.x += (P.x - m.x) * k; m.y += (P.y + 1 - m.y) * k; m.z += (pz - .3 - m.z) * k;
        if (Math.abs(m.x - P.x) + Math.abs(m.z - pz) < .9) { c.taken = true; c.m.visible = false; coins += val; SFX.coin(); sparkle(m.x, m.y, m.z); coinPop(); }
        continue;
      }
      if (Math.abs(c.z - pz) > .9) continue;
      if (Math.abs(LANES[c.lane] - P.x) < .8 && Math.abs(c.y - (P.y + .9)) < 1.1) {
        c.taken = true; c.m.visible = false; coins += val; SFX.coin(); sparkle(c.m.position.x, c.m.position.y, c.m.position.z); coinPop();
      }
    }
    ui.coins.textContent = coins;
    // pickups
    for (const p of track.picks) {
      if (p.taken || Math.abs(p.z - pz) > 1) continue;
      if (Math.abs(LANES[p.lane] - P.x) < .9 && P.y < 2.6) {
        p.taken = true; p.g.visible = false; flash(.25); sparkle(p.g.position.x, p.g.position.y, p.g.position.z, p.kind === 'bag' ? '#ffcf5a' : p.kind.startsWith('ride:') ? RIDES[p.kind.slice(5)].color : Meta.UPG[p.kind].color, 2.2); camDip = -.25;
        if (p.kind === 'bag') { S.bags++; run.bags++; save(); SFX.bag(); Meta.toast('Mystery bag!', '💰'); Meta.mEvent('bags'); }
        else if (p.kind.startsWith('ride:')) startRide(p.kind.slice(5));
        else activate(p.kind);
      }
    }
    // power-up timers
    let changed = false;
    for (const k in PU) if (PU[k] > 0) {
      PU[k] -= dt;
      if (PU[k] <= 0) { PU[k] = 0; changed = true; }
      else { const el = document.getElementById('pu_' + k); if (el) el.style.width = (PU[k] / PUmax[k] * 100).toFixed(1) + '%'; }
    }
    if (changed) renderPups();
    missionT -= dt;
    if (missionT < 0) { missionT = .5; Meta.mRun({ coins_run: coins, dist_run: dist, clean_run: dist - run.lastHit }); }
    if (gap < 7.5) { beatT -= dt; if (beatT < 0) { beatT = .55; SFX.beat(); } }
    if (dist >= FINISH) win();
    const f = clamp(dist / FINISH, 0, 1);
    ui.pk.style.left = (f * 100) + '%'; ui.pfill.style.width = (f * 100) + '%';
    ui.pd.style.left = (clamp((dist - gap * 9) / FINISH, 0, 1) * 100) + '%';
    ui.left.textContent = `${Math.max(0, Math.ceil(FINISH - dist))} m to home · ${Meta.tempOf(S.level)}°C`;
    ui.vig.style.opacity = clamp((8 - gap) / 5, 0, 1).toFixed(2);
  } else if (state === 'win') {
    const doorZ = FINISH + 9.6;
    speed = damp(speed, 0, 2, dt);
    if (dist < doorZ) dist = Math.min(doorZ, dist + Math.max(speed, 3.2) * dt);
    P.x = damp(P.x, 0, 4, dt); P.y = Math.max(0, P.y - 6 * dt);
    ui.vig.style.opacity = 0;
  } else if (state === 'caught') {
    ui.vig.style.opacity = 1;
  } else if (state === 'revive') {
    revT -= dt;
    $('ringC').style.strokeDashoffset = (276.5 * (1 - Math.max(0, revT) / revMax)).toFixed(1);
    if (revT <= 0) declineRevive();
  }
  const pz = -dist;
  for (const o of scenery) if (o.position.z > pz + 16) placeScenery(o, o.position.z - SPAN);
  for (const c of track.coins) if (!c.taken) { c.m.rotation.z = t * 3; c.m.visible = c.mag || (c.z < pz + 8 && c.z > pz - 180); }
  for (const p of track.picks) if (!p.taken) {
    p.g.visible = p.z < pz + 8 && p.z > pz - 180;
    if (p.g.visible) { p.g.position.y = 1.05 + Math.sin(t * 3 + p.z) * .12; p.g.rotation.y = t * 1.5; }
  }
  for (const o of track.obs) {
    o.g.visible = !o.cleared && o.z < pz + 9 && o.z > pz - 190;
    const a = o.g.userData.anim; if (a && o.g.visible) a.userData.head.rotation.z = Math.sin(t * 3 + o.z) * .25 - .2;
  }
  shieldM.visible = PU.shield > 0 && state === 'run';
  if (shieldM.visible) { shieldM.position.set(P.x, P.y + .85, -dist); const k = 1 + Math.sin(t * 6) * .03; shieldM.scale.set(.72 * k, 1.02 * k, .72 * k); shieldM.material.uniforms.uT.value = t; shieldM.material.uniforms.uOp.value = PU.shield < 2 ? (Math.sin(t * 20) > 0 ? 1 : .2) : 1; }
  boy.wrap.visible = !(state === 'run' && P.inv > 0 && Math.sin(t * 28) < -.2);
  for (const p of dust) {
    if (p.life <= 0) continue;
    p.life -= dt * 1.6; p.s.visible = p.life > 0;
    p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt;
    const s = (1.4 - p.life) * .9 * p.big; p.s.scale.set(s, s, s);
    p.s.material.opacity = Math.max(0, p.life) * .5;
  }
  for (let i = confetti.length - 1; i >= 0; i--) {
    const m = confetti[i], v = m.userData.v; v.y -= 9 * dt;
    m.position.addScaledVector(v, dt); m.rotation.x += m.userData.r.x * dt; m.rotation.y += m.userData.r.y * dt;
    if (m.position.y < 0) { scene.remove(m); m.geometry.dispose(); confetti.splice(i, 1); }
  }
  { const z0 = -dist; for (let i = 0; i < MOTES; i++) {
      let x = moteP[i * 3], y = moteP[i * 3 + 1], z = moteP[i * 3 + 2];
      x += Math.sin(t * .4 + moteSeed[i]) * .004 + .006; y += Math.cos(t * .5 + moteSeed[i]) * .003;
      if (z > z0 + 8) z -= 38; if (z < z0 - 30) z += 38; if (x > 14) x = -14; if (y > 6) y = .2; if (y < .1) y = 6;
      moteP[i * 3] = x; moteP[i * 3 + 1] = y; moteP[i * 3 + 2] = z;
    } moteGeo.attributes.position.needsUpdate = true; grade.uniforms.uT.value = t % 10; }
  for (const p of sparks) { if (p.life <= 0) continue; p.life -= dt * 3.2; p.sp.visible = p.life > 0; const k = (1.2 - p.life) * .9 * p.big; p.sp.scale.set(k, k, k); p.sp.material.opacity = Math.max(0, p.life); }
  camDip = damp(camDip, 0, 6, dt);
  ui.speed.style.opacity = state === 'run' && !paused ? (clamp((speed - 17) / 6, 0, 1) * .55 + (PU.boots > 0 && P.air ? .35 : 0)).toFixed(2) : 0;
  hut.userData.fire.intensity = 9 + Math.sin(t * 17) * 1.5 + Math.sin(t * 7) * 1.5;
  hut.userData.flames.forEach((f, i) => { const k = 1 + Math.sin(t * (11 + i * 4) + i) * .15; f.scale.set(.45 * k / (i + 1) + .2, .75 * k / (i * .5 + 1), 1); f.position.y = .3 + i * .06; });
  const fp = flag.geometry.attributes.position, fb = flag.userData.base;
  for (let i = 0; i < fp.count; i++) { const x = fb[i * 3]; fp.array[i * 3 + 2] = Math.sin(x * 3 - t * 5) * .12 * (x + .9); }
  fp.needsUpdate = true;
  animBoy(dt); animHag(dt);
  boy.anim.mixer.update(dt); hag.anim.mixer.update(dt);
  { const running = state === 'run' && boy.anim.name === 'Sprint_Loop' ? 1 : 0; // lean into the run, eyes level
    boyLean = damp(boyLean, running, 6, dt); runPose(boy, boyLean, boy.anim.cur ? boy.anim.cur.time / boy.anim.cur.getClip().duration : 0); }
  hagPose(hag, t, state === 'run' || state === 'caught' ? 1 : .6);
  if (Math.abs(mom.wrap.position.z - pz) < 120) mom.anim.mixer.update(dt);
  boy.bones.Head.scale.setScalar(1.16);
  updateCamera(dt);
  void pz0;
}

/* ================= boot ================= */
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
let last = performance.now();
/* ---- auto quality: if the device can't keep up, step down until it can ---- */
let perfLvl = 0, perfAcc = 0, perfN = 0, perfWait = 3;
function perfWatch(dt) {
  if (state !== 'run' || paused || SIM || Q.has('noauto')) return;
  if (perfWait > 0) { perfWait -= dt; return; }
  perfAcc += dt; perfN++;
  if (perfAcc < 2.5) return;
  const fps = perfN / perfAcc; perfAcc = 0; perfN = 0;
  if (fps < 48 && perfLvl < 4) { perfLvl++; perfWait = 1.5; degrade(perfLvl); }
}
function degrade(l) {
  if (l === 1) { composer.passes.includes(bloom) && composer.removePass(bloom); grade.uniforms.uGrain.value = 0; PR = Math.min(PR, 1.25); }
  if (l === 2) { PR = 1; for (const tl of grassTiles) tl.count = Math.floor(tl.count * .55); sun.shadow.mapSize.setScalar(1024); sun.shadow.map && (sun.shadow.map.dispose(), sun.shadow.map = null); }
  if (l === 3) { PR = Math.min(PR, .85); renderer.shadowMap.type = THREE.PCFShadowMap; for (const tl of grassTiles) tl.count = Math.floor(tl.count * .6); }
  if (l === 4) { PR = .7; renderer.shadowMap.enabled = false; scene.traverse(o => { if (o.material && o.material.needsUpdate !== undefined) o.material.needsUpdate = true; }); }
  renderer.setPixelRatio(PR); resize();
  if (Q.has('debug')) console.log('perf level', l);
}
function frame(nowMs) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (nowMs - last) / 1000); last = nowMs;
  if (countT > 0) {
    countT -= dt;
    const n = Math.ceil(countT);
    if (n !== lastCount && n > 0) { lastCount = n; ui.count.textContent = n; SFX.count(); }
    if (countT <= 0) { countT = 0; paused = false; musicOn = true; ui.count.classList.add('hide'); SFX.go(); }
  }
  let sdt = dt; if (slowT > 0) { slowT -= dt; sdt = dt * .45; }
  if (!paused) { if (SIM) for (let i = 0; i < SIM; i++) update(1 / 60); else update(sdt); }
  if (ready) { if (perfLvl >= 3) renderer.render(scene, camera); else composer.render(); }
  perfWatch(dt);
  if (Q.has('debug') && ready) document.body.dataset.dbg = JSON.stringify({ state, dist: +dist.toFixed(1), coins, PU, bank: S.bank, bags: S.bags, level: S.level, picks: track.picks.length, cam: camera.position.toArray().map(v => +v.toFixed(1)), anim: boy.anim.name });
}
requestAnimationFrame(frame);

(async () => {
  try {
    new RGBELoader(manager).load('assets/env/sky.hdr', hdr => {
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      scene.environment = hdr; scene.environmentIntensity = 1.0;
    });
    const bg = texLoader.load('assets/env/sky.jpg');
    bg.mapping = THREE.EquirectangularReflectionMapping; bg.colorSpace = THREE.SRGBColorSpace;
    scene.background = bg; scene.backgroundIntensity = 1.0;
    const C = 'assets/chars/', E = 'assets/env/';
    const [boyG, hagG, momG, hairBuzz, hairLong, browR, browF, an1, an2, boulder, shrub, branches] = await Promise.all([
      load(C + 'boy.gltf'), load(C + 'hag.gltf'), load(C + 'mom.gltf'), load(C + 'Hair_Buzzed.gltf'), load(C + 'Hair_Long.gltf'),
      load(C + 'Eyebrows_Regular.gltf'), load(C + 'Eyebrows_Female.gltf'), load(C + 'anims1.glb'), load(C + 'anims2.glb'),
      load(E + 'namaqualand_boulder_02.glb'), load(E + 'shrub_02.glb'), load(E + 'dry_branches_medium_01.glb')]);
    for (const c of [...an1.animations, ...an2.animations]) CLIPS[c.name] = cleanClip(c);
    CLIPS.Hag_Legs = subClip(CLIPS.Sprint_Loop, 'Hag_Legs', false);
    CLIPS.Hag_Arms = subClip(CLIPS.Zombie_Walk_Fwd_Loop, 'Hag_Arms', true);
    BOULDER = prepModel(boulder, 1); SHRUB = prepModel(shrub, 1.1); BRANCHES = prepModel(branches, 1.3);
    const REAL = ['metal_jerrycan', 'metal_jerrycan_green', 'searsia_burchellii', 'searsia_lucida', 'quiver_tree_01', 'wild_rooibos_bush', 'didelta_spinosa',
      'namaqualand_boulder_04', 'namaqualand_boulder_05', 'namaqualand_stones_01', 'old_tyre', 'stone_fire_pit', 'wooden_crate_02', 'ceramic_pot', 'wicker_basket_01', 'dead_tree_trunk_02', 'tree_stump_01', 'jug_01'];
    const realG = await Promise.all(REAL.map(n => load(E + n + '.glb')));
    REAL.forEach((n, i) => { MD[n] = prepModel(realG[i], 0, 1); });
    MD.dead_tree_trunk_02.traverse(o => { if (o.isMesh && !barkRealM) barkRealM = o.material; });
    woodM = new THREE.MeshStandardMaterial({ map: plankTex, roughness: .85 });
    buildScenery(); buildHut(); buildHome();
    buildCharacters({ boy: boyG, hag: hagG, mom: momG, hairBuzz, hairLong, browR, browF });
    if (Q.has('test') && Q.get('give')) { S.bank += +Q.get('give'); S.bags += 3; }
    if (Q.has('test') && Q.get('lvl')) S.level = +Q.get('lvl');
    buildRides();
    if (S.outfit !== 'classic') applyOutfit(S.outfit);
    reset();
    document.body.classList.toggle('clean', !!S.set.clean);
    Meta.initMenus({ onOutfit: applyOutfit, onSettings: () => { applyAudio(); document.body.classList.toggle('clean', !!S.set.clean); }, sfx: k => { initAudio(); SFX[k] && SFX[k](); } });
    ready = true;
    $('loading').classList.add('hide'); ui.menu.classList.remove('hide');
    const pnl = Q.get('panel');
    if (pnl) setTimeout(() => $({ shop: 'bShop', bags: 'bBags', missions: 'bMiss', settings: 'bSet', daily: 'bDaily' }[pnl]).click(), 200);
    else if (!AUTO) setTimeout(() => Meta.daily(), 700);
    if (AUTO) setTimeout(() => {
      start();
      if (AUTO === 'caught' || AUTO === 'revive') setTimeout(() => { gap = 3; stumble(); }, 1500);
      if (Q.get('ride')) setTimeout(() => startRide(Q.get('ride')), 900);
      if (AUTO === 'pups') setTimeout(() => { activate('magnet'); activate('shield'); activate('double'); }, 1200);
    }, 300);
  } catch (err) {
    console.error(err);
    document.body.dataset.err = String(err && err.stack || err);
    $('loading').querySelector('span').textContent = 'Could not load: ' + err.message;
  }
})();
