import * as THREE from 'three';

/* ================= config ================= */
const FINISH = 2000;
const LANES = [-2.3, 0, 2.3];
const Q = new URLSearchParams(location.search);
const AUTO = Q.get('auto');            // run | win | caught  (preview/testing)
const GOD = Q.has('god') || AUTO === 'run' || AUTO === 'win';
const START_D = +Q.get('d') || 0;
const SIM = +Q.get('sim') || 0;        // testing: fixed steps per frame
const MOBILE = matchMedia('(pointer:coarse)').matches;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

/* ================= renderer / scene ================= */
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, MOBILE ? 1.75 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
const HORIZON = new THREE.Color('#f0a066');
scene.fog = new THREE.Fog(HORIZON, 45, 200);
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 520);

// sky dome
const SUN_DIR = new THREE.Vector3(-0.25, 0.1, -1).normalize();
const sky = new THREE.Mesh(new THREE.SphereGeometry(480, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: {
    top: { value: new THREE.Color('#2c2f74') }, mid: { value: new THREE.Color('#e3705a') },
    bot: { value: new THREE.Color('#f7b072') }, sunDir: { value: SUN_DIR }
  },
  vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform vec3 top, mid, bot, sunDir; varying vec3 vP;
    void main(){
      float h = vP.y;
      vec3 c = mix(bot, mid, smoothstep(0.0, 0.2, h));
      c = mix(c, top, smoothstep(0.16, 0.7, h));
      c = mix(c, bot * 0.9, smoothstep(0.0, -0.1, h));
      float s = max(dot(vP, sunDir), 0.0);
      c += vec3(1.0, 0.62, 0.32) * pow(s, 12.0) * 0.35 + vec3(1.0, 0.8, 0.5) * pow(s, 90.0) * 0.6;
      c = mix(c, vec3(1.0, 0.96, 0.85), smoothstep(0.9987, 0.9992, s));
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`
}));
sky.renderOrder = -1;
scene.add(sky);

// lights
scene.add(new THREE.HemisphereLight('#ffd7b5', '#6b3c26', 1.35));
const sun = new THREE.DirectionalLight('#ffc38a', 2.7);
sun.castShadow = true;
sun.shadow.mapSize.set(MOBILE ? 1024 : 2048, MOBILE ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 140 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const rim = new THREE.DirectionalLight('#8fa6ff', 0.55); // cool fill from behind camera
scene.add(rim, rim.target);

/* ================= helpers ================= */
const MATS = {};
function M(color, o = {}) {
  const k = color + JSON.stringify(o);
  return MATS[k] || (MATS[k] = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, flatShading: true, ...o }));
}
function add(parent, geo, mat, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  parent.add(m);
  return m;
}
function canvasTex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  t.repeat.set(rx, ry);
  return t;
}
function speckle(g, w, h, n, cols, smin, smax) {
  for (let i = 0; i < n; i++) { g.fillStyle = pick(cols); const s = rand(smin, smax); g.fillRect(Math.random() * w, Math.random() * h, s, s); }
}
function starShape(R, r) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r : R;
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    i ? s.lineTo(x, y) : s.moveTo(x, y);
  }
  return s;
}

/* ================= ground + road ================= */
const groundTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#c98552'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 9000, ['#bb7444', '#d6955e', '#c07a48', '#dca06a'], 1, 3);
  speckle(g, w, h, 500, ['#8d5634', '#7c4a2c'], 1, 2);
  for (let i = 0; i < 160; i++) { // dry grass tufts
    const x = Math.random() * w, y = Math.random() * h;
    g.strokeStyle = pick(['#d8b46a', '#c9a457', '#a99047', '#b9a05a']); g.lineWidth = 1.2;
    for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + rand(-5, 5), y - rand(4, 10)); g.stroke(); }
  }
}, 60, 300);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(480, FINISH + 900), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.position.set(0, 0, -FINISH / 2 - 100);
ground.receiveShadow = true;
scene.add(ground);

const roadTex = canvasTex(256, 512, (g, w, h) => {
  g.fillStyle = '#a5532f'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 6000, ['#97482a', '#b25e36', '#8c4226', '#b9663b'], 1, 3);
  for (const lx of [0.26, 0.5, 0.74]) { // worn footpaths
    const x = lx * w; const gr = g.createLinearGradient(x - 22, 0, x + 22, 0);
    gr.addColorStop(0, 'rgba(200,120,75,0)'); gr.addColorStop(.5, 'rgba(200,120,75,.32)'); gr.addColorStop(1, 'rgba(200,120,75,0)');
    g.fillStyle = gr; g.fillRect(x - 22, 0, 44, h);
  }
  speckle(g, w, h, 140, ['#d9a07a', '#6e3a22', '#e2b08a'], 2, 4);
  const e = g.createLinearGradient(0, 0, w, 0);
  e.addColorStop(0, '#c98552'); e.addColorStop(.09, 'rgba(201,133,82,0)'); e.addColorStop(.91, 'rgba(201,133,82,0)'); e.addColorStop(1, '#c98552');
  g.fillStyle = e; g.fillRect(0, 0, w, h);
}, 1, (FINISH + 60) / 8);
const road = new THREE.Mesh(new THREE.PlaneGeometry(8.6, FINISH + 60), new THREE.MeshStandardMaterial({ map: roadTex, roughness: 1 }));
road.rotation.x = -Math.PI / 2;
road.position.set(0, 0.01, -(FINISH + 60) / 2 + 20);
road.receiveShadow = true;
scene.add(road);

// distant hills (follow camera)
const hills = new THREE.Group();
for (let i = 0; i < 46; i++) {
  const a = (i / 46) * Math.PI * 2 + rand(-.05, .05), r = rand(235, 300);
  const hgt = rand(5, 17), rad = rand(28, 60);
  const m = new THREE.Mesh(new THREE.ConeGeometry(rad, hgt, 7, 1), new THREE.MeshBasicMaterial({ color: pick(['#b8655a', '#a95a58', '#c27462']), fog: false }));
  m.position.set(Math.sin(a) * r, hgt / 2 - 1, Math.cos(a) * r);
  m.scale.z = rand(.4, .8);
  hills.add(m);
}
scene.add(hills);

/* ================= scenery ================= */
const leafCols = ['#5d6c2c', '#6c7b33', '#53622a', '#788437'];
function acacia() {
  const g = new THREE.Group(), bark = M('#4a3526');
  const h = rand(2.4, 3.8), lean = rand(-.15, .15);
  const tr = add(g, new THREE.CylinderGeometry(.11, .19, h, 6), bark, 0, h / 2, 0); tr.rotation.z = lean;
  const top = new THREE.Vector3(-Math.sin(lean) * h, h, 0);
  for (let i = 0; i < 2; i++) {
    const b = add(g, new THREE.CylinderGeometry(.05, .09, 1.6, 5), bark, top.x + (i ? .5 : -.5), h - .1, 0);
    b.rotation.z = i ? -0.8 : 0.8;
  }
  const leaf = M(pick(leafCols));
  const n = 3 + (Math.random() * 3 | 0), w = rand(1.4, 2.2);
  for (let i = 0; i < n; i++) {
    const c = add(g, new THREE.SphereGeometry(rand(.9, 1.4) * w / 1.6, 8, 5), leaf, top.x + rand(-w, w) * .7, h + .45 + rand(-.15, .25), rand(-w, w) * .6);
    c.scale.y = .26;
  }
  return g;
}
function bush() {
  const g = new THREE.Group(), m = M(pick(['#7d7a3a', '#6a6a30', '#8a7f45', '#9a8a52']));
  for (let i = 0; i < 3; i++) add(g, new THREE.IcosahedronGeometry(rand(.35, .7), 0), m, rand(-.5, .5), rand(.2, .4), rand(-.5, .5)).scale.y = .7;
  return g;
}
function mound() {
  const g = new THREE.Group(), m = M(pick(['#b5643a', '#a85a34', '#bf7044']));
  const h = rand(1.4, 3.2);
  add(g, new THREE.ConeGeometry(rand(.45, .8), h, 7), m, 0, h / 2, 0);
  add(g, new THREE.ConeGeometry(.3, h * .55, 6), m, rand(.3, .5), h * .27, rand(-.2, .2));
  return g;
}
function camel() {
  const g = new THREE.Group(), m = M(pick(['#c49560', '#b88a55', '#d2a56e']));
  const b = add(g, new THREE.SphereGeometry(.75, 10, 8), m, 0, 1.9, 0); b.scale.set(1.5, .75, .75);
  add(g, new THREE.SphereGeometry(.45, 8, 6), m, 0, 2.35, 0).scale.set(1.2, .9, .9);
  const n = add(g, new THREE.CylinderGeometry(.13, .2, 1.2, 6), m, 1.25, 2.3, 0); n.rotation.z = -0.75;
  add(g, new THREE.BoxGeometry(.55, .25, .25), m, 1.75, 2.75, 0);
  for (const [x, z] of [[.75, .3], [.75, -.3], [-.75, .3], [-.75, -.3]]) add(g, new THREE.CylinderGeometry(.07, .06, 1.6, 5), m, x, .8, z);
  g.scale.setScalar(rand(.9, 1.1));
  return g;
}
const SPAN = 260;
const scenery = [];
function placeScenery(o, z) {
  const side = Math.random() < .5 ? -1 : 1;
  o.position.set(side * (o.userData.far ? rand(28, 70) : rand(6, 40)), 0, z);
  o.rotation.y = o.userData.camel ? (side < 0 ? 0 : Math.PI) + rand(-.4, .4) : rand(0, Math.PI * 2);
  o.visible = !(z < -FINISH - 5 && Math.abs(o.position.x) < 12);
}
function buildScenery() {
  const kinds = [];
  for (let i = 0; i < 34; i++) kinds.push(acacia);
  for (let i = 0; i < 30; i++) kinds.push(bush);
  for (let i = 0; i < 14; i++) kinds.push(mound);
  for (let i = 0; i < 8; i++) kinds.push('camel');
  kinds.forEach((k, i) => {
    let o;
    if (k === 'camel') { o = camel(); o.userData.far = true; o.userData.camel = true; }
    else o = k();
    scene.add(o); scenery.push(o);
    placeScenery(o, 20 - (i / kinds.length) * SPAN - rand(0, 3));
  });
}
buildScenery();

/* ================= Dhegdheer's hut (start) ================= */
const matTex = canvasTex(256, 128, (g, w, h) => {
  const cols = ['#b08453', '#8a6238', '#c9a46f', '#6e4b2a', '#d8bd8c', '#a5352a'];
  let y = 0;
  while (y < h) { const bh = rand(5, 14); g.fillStyle = pick(cols); g.fillRect(0, y, w, bh); y += bh; }
  g.strokeStyle = 'rgba(40,20,10,.35)';
  for (let x = 0; x < w; x += 6) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 3, h); g.stroke(); }
}, 3, 2);
function buildHut() {
  const g = new THREE.Group();
  const dome = add(g, new THREE.SphereGeometry(2.5, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ map: matTex, roughness: 1, flatShading: true }));
  dome.scale.y = .85; dome.receiveShadow = true;
  const door = add(g, new THREE.CircleGeometry(.75, 16, 0, Math.PI), new THREE.MeshBasicMaterial({ color: '#120806' }), 2.42, 0, 0, false);
  door.rotation.y = Math.PI / 2; door.scale.set(1, 2.1, 1);
  // ropes
  for (let i = 0; i < 4; i++) { const r = add(g, new THREE.TorusGeometry(2.45 - i * .55, .03, 4, 30, Math.PI), M('#3a2516'), 0, 0, 0, false); r.rotation.y = i * .8; }
  // fire pit + glow
  for (let i = 0; i < 7; i++) add(g, new THREE.DodecahedronGeometry(.18, 0), M('#5a4a40'), 3.6 + Math.cos(i) * .5, .1, 1.6 + Math.sin(i) * .5);
  add(g, new THREE.ConeGeometry(.28, .6, 6), new THREE.MeshBasicMaterial({ color: '#ff7a1a' }), 3.6, .3, 1.6, false);
  const fl = new THREE.PointLight('#ff7a2a', 9, 9, 1.6); fl.position.set(3.6, .8, 1.6); g.add(fl); g.userData.fire = fl;
  // pot + dead tree
  add(g, new THREE.SphereGeometry(.38, 10, 8), M('#6b3b22'), 2.6, .32, -1.6);
  const t = add(g, new THREE.CylinderGeometry(.06, .14, 3, 5), M('#3a2a20'), -1.5, 1.5, -2.9); t.rotation.z = .2;
  const tb = add(g, new THREE.CylinderGeometry(.03, .06, 1.4, 4), M('#3a2a20'), -1.1, 2.6, -2.9); tb.rotation.z = -.9;
  g.position.set(-6.6, 0, 3.2);
  scene.add(g);
  return g;
}
const hut = buildHut();

/* ================= home (finish) ================= */
const flagTex = canvasTex(256, 170, (g, w, h) => {
  g.fillStyle = '#4189dd'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff'; g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 22 : 56; g[i ? 'lineTo' : 'moveTo'](w / 2 + Math.cos(a) * r, h / 2 + 4 + Math.sin(a) * r); }
  g.fill();
});
let flag, mom;
function buildHome() {
  const g = new THREE.Group(), wall = M('#efe2cc'), trim = M('#2f6fc4'), stone = M('#cdbb9c');
  const zf = -(FINISH + 14);
  const body = add(g, new THREE.BoxGeometry(6, 3.2, 4), wall, 0, 1.6, 0); body.receiveShadow = true;
  add(g, new THREE.BoxGeometry(6.3, .25, 4.3), M('#d9c8ab'), 0, 3.3, 0);
  add(g, new THREE.BoxGeometry(6.3, .12, 4.3), trim, 0, .06, 0, false);
  add(g, new THREE.BoxGeometry(1.15, 2.1, .12), trim, 0, 1.05, 2.02);                // door
  for (const x of [-1.9, 1.9]) {
    add(g, new THREE.BoxGeometry(.95, .95, .1), new THREE.MeshBasicMaterial({ color: '#ffc46b' }), x, 1.9, 2.01, false);
    add(g, new THREE.BoxGeometry(.5, 1.05, .08), trim, x - .72, 1.9, 2.05); add(g, new THREE.BoxGeometry(.5, 1.05, .08), trim, x + .72, 1.9, 2.05);
  }
  const lamp = new THREE.PointLight('#ffb35c', 14, 14, 1.6); lamp.position.set(0, 2.6, 3.2); g.add(lamp);
  // yard wall
  for (const s of [-1, 1]) add(g, new THREE.BoxGeometry(.4, .8, 5), stone, s * 4.5, .4, 3.6);
  for (const s of [-1, 1]) add(g, new THREE.BoxGeometry(2.6, .8, .4), stone, s * 3.4, .4, 6);
  // flag
  add(g, new THREE.CylinderGeometry(.05, .06, 5.5, 6), M('#ddd', { metalness: .5 }), 3.4, 2.75, 3);
  flag = add(g, new THREE.PlaneGeometry(1.8, 1.2, 10, 4), new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: .8 }), 4.32, 4.85, 3, false);
  flag.userData.base = flag.geometry.attributes.position.array.slice();
  // mom (hooyo) by the door
  mom = new THREE.Group();
  add(mom, new THREE.CylinderGeometry(.2, .5, 1.3, 12), M('#1f8f5a'), 0, .65, 0);
  add(mom, new THREE.CylinderGeometry(.18, .24, .5, 10), M('#f2c230'), 0, 1.5, 0);
  add(mom, new THREE.SphereGeometry(.2, 12, 10), M('#6a3f24'), 0, 1.95, -.02);
  const sc = add(mom, new THREE.SphereGeometry(.25, 12, 10), M('#f2c230'), 0, 1.98, .05); sc.scale.set(1, 1.05, 1);
  const arm = new THREE.Group(); arm.position.set(.25, 1.65, 0); mom.add(arm);
  add(arm, new THREE.CylinderGeometry(.05, .05, .6, 6), M('#6a3f24'), 0, .3, 0);
  mom.userData.arm = arm;
  mom.position.set(1.1, 0, 2.3); mom.rotation.y = Math.PI;
  g.add(mom);
  g.position.set(0, 0, zf);
  scene.add(g);
}
buildHome();

/* ================= the boy ================= */
const capTex = canvasTex(128, 32, (g, w, h) => {
  g.fillStyle = '#f6f3ec'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#2f8a4e'; g.lineWidth = 2;
  for (let x = 0; x < w; x += 16) { g.beginPath(); g.moveTo(x, h * .65); g.lineTo(x + 8, h * .35); g.lineTo(x + 16, h * .65); g.stroke(); }
  g.fillStyle = '#c9a227'; for (let x = 8; x < w; x += 16) g.fillRect(x - 1.5, h * .78, 3, 3);
}, 3, 1);
function makeBoy() {
  const root = new THREE.Group();
  const skin = M('#6a3f24'), shirt = M('#4b8fe2'), shorts = M('#1d2b55'), white = M('#f4f1ea'), sandal = M('#3a2a1e'), dark = M('#141010');
  const hips = new THREE.Group(); hips.position.y = .78; root.add(hips);
  const torso = new THREE.Group(); hips.add(torso);
  add(torso, new THREE.CapsuleGeometry(.21, .3, 4, 10), shirt, 0, .3, 0);
  const col = add(torso, new THREE.TorusGeometry(.1, .035, 6, 12), white, 0, .56, 0); col.rotation.x = Math.PI / 2;
  add(torso, new THREE.ShapeGeometry(starShape(.12, .048)), new THREE.MeshStandardMaterial({ color: '#fff', side: THREE.DoubleSide }), 0, .33, .214, false);
  add(hips, new THREE.CylinderGeometry(.22, .25, .22, 10), shorts, 0, .02, 0);
  const head = new THREE.Group(); head.position.y = .78; torso.add(head);
  add(head, new THREE.SphereGeometry(.19, 14, 12), skin);
  add(head, new THREE.SphereGeometry(.183, 12, 10), dark, 0, .035, .035).scale.y = .85;
  for (const s of [-1, 1]) {
    add(head, new THREE.SphereGeometry(.05, 8, 6), skin, .19 * s, 0, 0);
    add(head, new THREE.SphereGeometry(.026, 6, 6), dark, .068 * s, .025, -.172, false);
  }
  add(head, new THREE.BoxGeometry(.07, .018, .02), M('#3a1a12'), 0, -.075, -.18, false);
  add(head, new THREE.CylinderGeometry(.176, .186, .13, 18), new THREE.MeshStandardMaterial({ map: capTex, roughness: .9 }), 0, .125, 0);
  const arms = [-1, 1].map(s => {
    const sh = new THREE.Group(); sh.position.set(.27 * s, .5, 0); torso.add(sh);
    add(sh, new THREE.CylinderGeometry(.075, .07, .18, 8), shirt, 0, -.07, 0);
    const el = new THREE.Group(); el.position.y = -.2; sh.add(el);
    add(el, new THREE.CapsuleGeometry(.052, .14, 4, 8), skin, 0, -.06, 0);
    const fa = new THREE.Group(); fa.position.y = -.17; el.add(fa);
    add(fa, new THREE.CapsuleGeometry(.05, .14, 4, 8), skin, 0, -.08, 0);
    return { sh, fa };
  });
  const legs = [-1, 1].map(s => {
    const h = new THREE.Group(); h.position.set(.11 * s, -.02, 0); hips.add(h);
    add(h, new THREE.CylinderGeometry(.1, .09, .17, 8), shorts, 0, -.06, 0);
    add(h, new THREE.CapsuleGeometry(.064, .2, 4, 8), skin, 0, -.24, 0);
    const kn = new THREE.Group(); kn.position.y = -.36; h.add(kn);
    add(kn, new THREE.CapsuleGeometry(.058, .24, 4, 8), skin, 0, -.17, 0);
    add(kn, new THREE.BoxGeometry(.12, .05, .25), sandal, 0, -.355, -.04);
    return { h, kn };
  });
  scene.add(root);
  return { root, hips, torso, head, arms, legs };
}
const boy = makeBoy();

/* ================= Dhegdheer ================= */
function makeHag() {
  const root = new THREE.Group();
  const skin = M('#3e2a20'), dress = M('#5e1418'), shawl = M('#9c4524'), hairM = M('#d6d0c4'), gold = M('#d4a017', { metalness: .8, roughness: .3 });
  const eyeM = new THREE.MeshStandardMaterial({ color: '#ffd24a', emissive: '#ffb000', emissiveIntensity: 3 });
  const earIn = new THREE.MeshStandardMaterial({ color: '#6e3229', emissive: '#ff2a00', emissiveIntensity: 0, flatShading: true });
  const body = new THREE.Group(); root.add(body);
  add(body, new THREE.CylinderGeometry(.3, .8, 1.45, 14), dress, 0, .74, 0);
  const hem = add(body, new THREE.TorusGeometry(.77, .035, 6, 28), gold, 0, .07, 0); hem.rotation.x = Math.PI / 2;
  const chest = new THREE.Group(); chest.position.y = 1.42; body.add(chest);
  add(chest, new THREE.CylinderGeometry(.24, .33, .78, 12), shawl, 0, .36, 0);
  const sh = add(chest, new THREE.SphereGeometry(.42, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), shawl, 0, .6, .04); sh.scale.set(1, .5, .8);
  const head = new THREE.Group(); head.position.y = .98; chest.add(head);
  add(head, new THREE.SphereGeometry(.25, 14, 12), skin).scale.set(.9, 1.15, .95);
  for (const s of [-1, 1]) {
    add(head, new THREE.SphereGeometry(.045, 8, 6), eyeM, .088 * s, .06, -.205, false);
    const br = add(head, new THREE.BoxGeometry(.11, .025, .03), M('#1a0d08'), .09 * s, .13, -.21, false); br.rotation.z = -.45 * s;
  }
  const nose = add(head, new THREE.ConeGeometry(.04, .14, 5), skin, 0, -.02, -.25); nose.rotation.x = -Math.PI / 2;
  add(head, new THREE.BoxGeometry(.2, .07, .04), M('#1a0606'), 0, -.13, -.215, false);
  for (let i = -2; i <= 2; i++) { const t = add(head, new THREE.ConeGeometry(.016, .06, 4), M('#efe8d0'), i * .038, -.11, -.235, false); t.rotation.x = Math.PI; }
  for (let i = 0; i < 14; i++) {
    const a = rand(0, Math.PI * 2), up = rand(.05, .3);
    const hm = add(head, new THREE.IcosahedronGeometry(rand(.1, .17), 0), hairM, Math.sin(a) * .2, .16 + up * .5, Math.cos(a) * .17 + .06);
    if (hm.position.z < -.12) hm.position.z = -.12;
  }
  for (let i = 0; i < 6; i++) { const st = add(chest, new THREE.ConeGeometry(.06, .7, 4), hairM, rand(-.18, .18), .85, .2 + rand(0, .06)); st.rotation.x = Math.PI + .25; }
  // THE ear
  const ear = new THREE.Group(); ear.position.set(.22, .02, 0); head.add(ear);
  add(ear, new THREE.SphereGeometry(.5, 16, 12), skin, .1, -.24, 0).scale.set(.16, 1.25, .62);
  add(ear, new THREE.SphereGeometry(.42, 14, 10), earIn, .13, -.21, 0).scale.set(.1, 1.08, .5);
  const ring = add(ear, new THREE.TorusGeometry(.08, .018, 6, 14), gold, .14, -.86, 0); ring.rotation.y = Math.PI / 2;
  ear.rotation.z = -.55;
  add(head, new THREE.SphereGeometry(.06, 8, 6), skin, -.22, 0, 0).scale.set(.6, 1, .8);
  const arms = [-1, 1].map(s => {
    const a = new THREE.Group(); a.position.set(.3 * s, .64, 0); chest.add(a);
    add(a, new THREE.CylinderGeometry(.075, .06, .7, 8), shawl, 0, -.35, 0);
    const el = new THREE.Group(); el.position.y = -.7; a.add(el);
    add(el, new THREE.CylinderGeometry(.05, .04, .62, 7), skin, 0, -.31, 0);
    for (let k = -1; k <= 1; k++) { const c = add(el, new THREE.ConeGeometry(.022, .2, 5), M('#e6dcc0'), k * .035, -.7, 0); c.rotation.x = Math.PI; }
    return { a, el };
  });
  const feet = [-1, 1].map(s => add(root, new THREE.SphereGeometry(.13, 8, 6), M('#1a100c'), .2 * s, .07, 0));
  feet.forEach(f => f.scale.set(1, .6, 1.6));
  scene.add(root);
  return { root, body, chest, head, ear, earIn, arms, feet };
}
const hag = makeHag();

/* ================= obstacles ================= */
const G = {
  rock: [new THREE.DodecahedronGeometry(.48, 0), new THREE.DodecahedronGeometry(.36, 0), new THREE.DodecahedronGeometry(.3, 0)],
  coin: new THREE.CylinderGeometry(.3, .3, .07, 22),
  can: new THREE.BoxGeometry(.3, .42, .2),
};
const COIN_M = new THREE.MeshStandardMaterial({ color: '#ffc531', metalness: .7, roughness: .28, emissive: '#7a4a00', emissiveIntensity: .6 });
function mkRock(g, x) {
  const m = M(pick(['#8a5a44', '#7a5040', '#93654c']));
  add(g, G.rock[0], m, x - .15, .34, 0).scale.y = .78;
  add(g, G.rock[1], m, x + .45, .26, .1).scale.y = .8;
  add(g, G.rock[2], m, x - .55, .2, -.15);
}
function mkGoat(g, x) {
  const w = M('#efe9df'), br = M('#6b4a32'), dk = M('#2a2220');
  const goat = new THREE.Group(); goat.position.x = x; goat.rotation.y = pick([0, Math.PI]); g.add(goat);
  const b = add(goat, new THREE.CapsuleGeometry(.26, .55, 4, 10), w, 0, .7, 0); b.rotation.z = Math.PI / 2;
  add(goat, new THREE.SphereGeometry(.2, 8, 6), br, .15, .78, .12).scale.set(1.4, .8, .6);
  for (const [lx, lz] of [[.3, .14], [.3, -.14], [-.3, .14], [-.3, -.14]]) add(goat, new THREE.CylinderGeometry(.045, .04, .5, 5), w, lx, .25, lz);
  const hd = new THREE.Group(); hd.position.set(.58, .95, 0); goat.add(hd);
  add(hd, new THREE.BoxGeometry(.3, .2, .18), w, .08, 0, 0);
  for (const s of [-1, 1]) {
    const h = add(hd, new THREE.ConeGeometry(.03, .22, 4), dk, -.02, .17, .06 * s); h.rotation.z = .5;
    const e = add(hd, new THREE.BoxGeometry(.05, .12, .2), br, -.02, -.02, .13 * s); e.rotation.x = s * .6;
  }
  goat.userData.head = hd;
  g.userData.anim = goat;
}
function mkBranch(g, x, w) {
  const bark = M('#4a3526'), leaf = M(pick(leafCols));
  for (const s of [-1, 1]) add(g, new THREE.CylinderGeometry(.08, .11, 1.55, 5), bark, x + s * (w / 2 - .1), .77, 0);
  const log = add(g, new THREE.CylinderGeometry(.13, .15, w + .3, 7), bark, x, 1.38, 0); log.rotation.z = Math.PI / 2;
  for (let i = 0; i < w * 1.6; i++) add(g, new THREE.SphereGeometry(rand(.35, .5), 7, 5), leaf, x + rand(-w / 2, w / 2), 1.6 + rand(-.05, .12), rand(-.25, .25)).scale.y = .45;
  for (let i = 0; i < w * 2; i++) add(g, new THREE.ConeGeometry(.08, .35, 4), leaf, x + rand(-w / 2, w / 2), 1.15, rand(-.15, .15)).rotation.x = Math.PI;
}
function mkXero(g, x) {
  const ms = [M('#4b3423'), M('#5d4a30'), M('#3a2a1c')];
  for (let i = 0; i < 14; i++) add(g, new THREE.IcosahedronGeometry(rand(.28, .5), 0), pick(ms), x + rand(-.85, .85), rand(.25, 1.55), rand(-.3, .3)).scale.set(1, rand(.7, 1.1), .8);
  for (let i = 0; i < 16; i++) {
    const s = add(g, new THREE.CylinderGeometry(.015, .03, rand(.6, 1.1), 3), ms[2], x + rand(-.9, .9), rand(.4, 1.7), rand(-.3, .3));
    s.rotation.set(rand(-1, 1), 0, rand(-1.3, 1.3));
  }
}
function mkCart(g, x) {
  const wood = M('#7a5432'), dk = M('#2a1d14'), yel = M('#f2c230'), grey = M('#8d877e');
  add(g, new THREE.BoxGeometry(1.5, .14, 2.3), wood, x, .72, .35);
  for (const s of [-1, 1]) add(g, new THREE.BoxGeometry(.08, .3, 2.3), wood, x + s * .72, .9, .35);
  for (const s of [-1, 1]) { const wh = add(g, new THREE.CylinderGeometry(.48, .48, .1, 14), dk, x + s * .82, .48, .55); wh.rotation.z = Math.PI / 2; }
  for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) {
    add(g, G.can, yel, x + (i - .5) * .55, 1.0, -.55 + j * .5 + .35);
    add(g, new THREE.CylinderGeometry(.04, .04, .06, 6), dk, x + (i - .5) * .55 + .08, 1.24, -.55 + j * .5 + .35, false);
  }
  for (const s of [-1, 1]) { const sh = add(g, new THREE.BoxGeometry(.06, .06, 1.6), wood, x + s * .35, .75, -1.4); sh.rotation.x = -.12; }
  // donkey
  const d = new THREE.Group(); d.position.set(x, 0, -1.9); g.add(d);
  add(d, new THREE.CapsuleGeometry(.24, .6, 4, 10), grey, 0, .85, 0).rotation.x = Math.PI / 2;
  for (const [lx, lz] of [[.13, .32], [-.13, .32], [.13, -.32], [-.13, -.32]]) add(d, new THREE.CylinderGeometry(.05, .045, .62, 5), grey, lx, .32, lz);
  const n = add(d, new THREE.CylinderGeometry(.1, .14, .45, 6), grey, 0, 1.1, -.5); n.rotation.x = -.6;
  add(d, new THREE.BoxGeometry(.18, .2, .42), grey, 0, 1.25, -.78);
  for (const s of [-1, 1]) { const e = add(d, new THREE.ConeGeometry(.04, .3, 4), grey, .07 * s, 1.48, -.66); e.rotation.z = -.25 * s; }
}
const track = { group: new THREE.Group(), obs: [], coins: [] };
scene.add(track.group);
const speedAt = d => 12 + 10 * Math.min(1, d / 1800);
function buildTrack() {
  track.group.traverse(o => { if (o.isMesh && o.geometry !== G.coin && o.geometry !== G.can && !G.rock.includes(o.geometry)) o.geometry.dispose(); });
  track.group.clear(); track.obs = []; track.coins = [];
  let d = 48;
  const addCoins = (lane, z0, z1, arcAt) => {
    for (let z = z0; z > z1; z -= 2.3) {
      let y = 1;
      if (arcAt !== undefined && Math.abs(z - arcAt) < 3.5) y = 1 + 1.35 * Math.cos((z - arcAt) / 3.5 * Math.PI / 2);
      const c = new THREE.Mesh(G.coin, COIN_M); c.rotation.x = Math.PI / 2; c.position.set(LANES[lane], y, z); c.castShadow = true;
      track.group.add(c); track.coins.push({ m: c, lane, z, y, taken: false });
    }
  };
  while (d < FINISH - 70) {
    const diff = d / FINISH, z = -d;
    const g = new THREE.Group(); g.position.z = z; track.group.add(g);
    const r = Math.random();
    let row = [];
    if (r < .08 + diff * .05) { mkBranch(g, 0, 7.4); row.push({ type: 'branch', lanes: [0, 1, 2], d: .6 }); }
    else if (r < .14 + diff * .08) { [0, 1, 2].forEach(l => mkRock(g, LANES[l])); row.push({ type: 'rock', lanes: [0, 1, 2], d: 1.1 }); }
    else {
      const n = Math.random() < .55 - diff * .25 ? 1 : 2;
      const lanes = [0, 1, 2].sort(() => Math.random() - .5).slice(0, n);
      for (const l of lanes) {
        const t = pick(diff < .15 ? ['rock', 'rock', 'goat', 'xero', 'branch'] : ['rock', 'goat', 'branch', 'xero', 'cart', 'cart']);
        const x = LANES[l];
        if (t === 'rock') { mkRock(g, x); row.push({ type: 'rock', lanes: [l], d: 1.1 }); }
        if (t === 'goat') { mkGoat(g, x); row.push({ type: 'goat', lanes: [l], d: 1.0 }); }
        if (t === 'branch') { mkBranch(g, x, 2.2); row.push({ type: 'branch', lanes: [l], d: .6 }); }
        if (t === 'xero') { mkXero(g, x); row.push({ type: 'xero', lanes: [l], d: .9 }); }
        if (t === 'cart') { mkCart(g, x); row.push({ type: 'cart', lanes: [l], d: 4.6, off: -.6 }); }
      }
    }
    row.forEach(o => { o.z = z + (o.off || 0); o.g = g; o.hit = false; track.obs.push(o); });
    const step = speedAt(d) * rand(1.05, 1.45) + (row.some(o => o.type === 'cart') ? 4 : 0);
    // coins
    const blocked = new Set(row.flatMap(o => o.lanes));
    const rockLane = row.find(o => o.type === 'rock' && o.lanes.length === 1);
    if (rockLane && Math.random() < .5) addCoins(rockLane.lanes[0], z + 3.4, z - 3.5, z);
    else if (Math.random() < .75) {
      const free = [0, 1, 2].filter(l => !blocked.has(l));
      if (free.length) addCoins(pick(free), z + 2, z - step + 6);
    }
    d += step;
  }
  for (let z = -(FINISH - 40); z > -(FINISH + 4); z -= 2.3) addCoins(1, z, z - 1); // coin road home
}

/* ================= dust ================= */
const dustTex = canvasTex(64, 64, (g) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(225,170,120,.9)'); gr.addColorStop(1, 'rgba(225,170,120,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
});
const dust = [];
for (let i = 0; i < 40; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, transparent: true, depthWrite: false, opacity: 0 }));
  s.visible = false; scene.add(s); dust.push({ s, life: 0 });
}
let dustI = 0, dustT = 0;
function puff(x, y, z, big = 1) {
  const p = dust[dustI++ % dust.length];
  p.s.position.set(x + rand(-.15, .15), y, z + rand(-.1, .1)); p.life = 1; p.big = big; p.s.visible = true;
  p.vx = rand(-.4, .4); p.vy = rand(.3, .8);
}

/* ================= confetti ================= */
const confetti = [];
function burstConfetti(at) {
  const cols = ['#4189dd', '#ffffff', '#ffc531', '#1f8f5a', '#ff6b4a'];
  for (let i = 0; i < 90; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(.12, .2), new THREE.MeshBasicMaterial({ color: pick(cols), side: THREE.DoubleSide }));
    m.position.set(at.x + rand(-1, 1), at.y + rand(1, 2), at.z + rand(-1, 1));
    m.userData.v = new THREE.Vector3(rand(-3, 3), rand(5, 9), rand(-3, 3));
    m.userData.r = new THREE.Vector3(rand(-8, 8), rand(-8, 8), 0);
    scene.add(m); confetti.push(m);
  }
}

/* ================= audio ================= */
let AC, master, muted = localStorage.getItem('dd_mute') === '1', musicOn = false, nextNote = 0, step16 = 0, noiseBuf;
function initAudio() {
  if (AC) { AC.resume(); return; }
  AC = new (window.AudioContext || window.webkitAudioContext)();
  master = AC.createGain(); master.gain.value = muted ? 0 : .7; master.connect(AC.destination);
  noiseBuf = AC.createBuffer(1, AC.sampleRate * .3, AC.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  setInterval(scheduler, 25);
}
function tone(f, dur, type = 'sine', vol = .2, slide = 0, when = 0) {
  if (!AC) return;
  const t0 = AC.currentTime + when, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(f * slide, t0 + dur);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(.001, t0 + dur);
  o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + .02);
}
function noise(dur, vol, hp = 3000, t0) {
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = hp;
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(.001, t0 + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t0); s.stop(t0 + dur);
}
const SFX = {
  coin: () => { tone(1318, .07, 'square', .05); tone(1975, .14, 'square', .05, 0, .06); },
  jump: () => tone(260, .22, 'triangle', .16, 2.2),
  slide: () => AC && noise(.25, .12, 900, AC.currentTime),
  hit: () => { tone(110, .35, 'sine', .5, .4); AC && noise(.18, .25, 400, AC.currentTime); },
  beat: () => { tone(62, .12, 'sine', .55, .6); tone(58, .12, 'sine', .45, .6, .18); },
  caught: () => { tone(400, .9, 'sawtooth', .12, .25); tone(196, 1, 'square', .06, .5, .1); },
  win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, .35, 'triangle', .14, 0, i * .12)),
};
// pentatonic loop (Somali music is pentatonic)
const MEL = [0, -1, 2, -1, 4, 2, -1, 1, 0, -1, 2, 4, 5, -1, 4, 2];
const SCALE = [392, 440, 523, 587, 659, 784];
function scheduler() {
  if (!AC || !musicOn) return;
  const spb = 60 / 118 / 4;
  if (nextNote < AC.currentTime) nextNote = AC.currentTime + .05;
  while (nextNote < AC.currentTime + .12) {
    const w = nextNote - AC.currentTime, s = step16 % 16;
    if (s % 4 === 0 || s === 10) tone(s % 8 === 0 ? 70 : 90, .18, 'sine', .32, .45, w);   // drum
    if (s % 2 === 1) noise(.04, .05, 6000, nextNote);                                       // shaker
    const n = MEL[(step16 >> 0) % 16];
    if (n >= 0 && step16 % 2 === 0) tone(SCALE[n] * (step16 % 32 < 16 ? 1 : 1.122), .22, 'triangle', .05, 0, w);
    nextNote += spb; step16++;
  }
}
const muteBtn = document.getElementById('mute');
muteBtn.classList.toggle('off', muted);
muteBtn.onclick = e => {
  e.stopPropagation(); muted = !muted; localStorage.setItem('dd_mute', muted ? '1' : '0');
  muteBtn.classList.toggle('off', muted); if (master) master.gain.value = muted ? 0 : .7;
};

/* ================= game state ================= */
const $ = id => document.getElementById(id);
const ui = { hud: $('hud'), title: $('title'), end: $('end'), orod: $('orod'), coins: $('coins'), left: $('left'), pk: $('pk'), pd: $('pd'), pfill: $('pfill'), vig: $('vig') };
let state = 'title', stateT = 0, dist = 0, speed = 0, coins = 0, t = 0, gap = 3, shake = 0, beatT = 0;
const P = { lane: 1, x: 0, y: 0, vy: 0, slide: 0, stumble: 0, phase: 0 };
let best = +localStorage.getItem('dd_best') || 0, wins = +localStorage.getItem('dd_wins') || 0;
const HUT_DOOR = new THREE.Vector3(-4.1, 0, 3.2);
function showBest() { $('bestT').textContent = wins ? `Made it home ${wins}x` : best ? `Best: ${best} m` : ''; }
showBest();

function reset() {
  buildTrack();
  Object.assign(P, { lane: 1, x: 0, y: 0, vy: 0, slide: 0, stumble: 0, phase: 0 });
  dist = START_D; coins = 0; gap = 3; shake = 0;
  hag.root.position.copy(HUT_DOOR); hag.root.rotation.y = -Math.PI / 2; hag.root.visible = true;
  boy.root.rotation.set(0, 0, 0);
  ui.coins.textContent = '0';
}
function start() {
  initAudio(); reset();
  state = 'run'; stateT = 0; musicOn = true;
  ui.title.classList.add('hide'); ui.end.classList.add('hide'); ui.hud.classList.remove('hide');
  ui.orod.classList.remove('hide'); ui.orod.style.animation = 'none'; void ui.orod.offsetWidth; ui.orod.style.animation = '';
  setTimeout(() => ui.orod.classList.add('hide'), 1600);
  SFX.caught();
}
function endScreen(won) {
  const d = Math.min(FINISH, Math.round(dist));
  if (won) { wins++; localStorage.setItem('dd_wins', wins); }
  if (d > best) { best = d; localStorage.setItem('dd_best', best); }
  $('endT').innerHTML = won ? 'YOU MADE IT<br>HOME!' : 'SHE CAUGHT<br>YOU!';
  $('endT').classList.toggle('win', won);
  $('endD').textContent = d; $('endC').textContent = coins;
  $('endB').textContent = won ? `Escaped Dhegdheer ${wins}x` : `${FINISH - d} m from home · Best: ${best} m`;
  $('again').textContent = won ? 'PLAY AGAIN' : 'TRY AGAIN';
  ui.end.classList.remove('hide'); ui.hud.classList.add('hide');
  showBest();
}
function caught() {
  if (state !== 'run') return;
  state = 'caught'; stateT = 0; musicOn = false; shake = .6;
  SFX.hit(); setTimeout(SFX.caught, 250);
  setTimeout(() => endScreen(false), 1700);
}
function win() {
  state = 'win'; stateT = 0; musicOn = false; SFX.win();
  setTimeout(() => burstConfetti(new THREE.Vector3(0, 1, -(FINISH + 10))), 900);
  setTimeout(() => endScreen(true), 2600);
}
function stumble() {
  if (GOD) return;
  if (gap < 7.5) return caught();
  P.stumble = 1; gap = 2.6; shake = .35; SFX.hit();
  puff(P.x, .3, -dist, 2); puff(P.x, .3, -dist, 2);
}

/* ================= input ================= */
function act(a) {
  if (state !== 'run') return;
  if (a === 'left' && P.lane > 0) P.lane--;
  if (a === 'right' && P.lane < 2) P.lane++;
  if (a === 'up' && P.y < .05) { P.vy = 10.8; P.slide = 0; SFX.jump(); }
  if (a === 'down') { if (P.y > .05) P.vy = -20; P.slide = .75; SFX.slide(); }
}
addEventListener('keydown', e => {
  const k = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', Space: 'up', ArrowDown: 'down', KeyS: 'down' }[e.code];
  if ((state === 'title' || (state !== 'run' && !ui.end.classList.contains('hide'))) && (e.code === 'Space' || e.code === 'Enter')) { e.preventDefault(); return start(); }
  if (k) { e.preventDefault(); act(k); }
});
let tx = 0, ty = 0, swiped = false;
addEventListener('touchstart', e => { const p = e.touches[0]; tx = p.clientX; ty = p.clientY; swiped = false; }, { passive: true });
addEventListener('touchmove', e => {
  if (swiped) return;
  const p = e.touches[0], dx = p.clientX - tx, dy = p.clientY - ty;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 28) return;
  swiped = true;
  act(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
}, { passive: true });
$('play').onclick = start;
$('again').onclick = start;

/* ================= animation ================= */
function animBoy(dt) {
  const B = boy, run = state === 'run' || (state === 'win' && stateT < 1.6);
  B.root.position.set(P.x, P.y, -dist);
  const L = B.legs, A = B.arms;
  if (state === 'title') {
    const b = Math.sin(t * 2) * .015;
    B.hips.position.y = .78 + b; B.torso.rotation.x = 0;
    L.forEach(l => { l.h.rotation.x = 0; l.kn.rotation.x = 0; });
    A.forEach((a, i) => { a.sh.rotation.x = .05; a.sh.rotation.z = (i ? -1 : 1) * .12; a.fa.rotation.x = .2; });
    B.head.rotation.y = Math.sin(t * .7) * .25;
    return;
  }
  B.head.rotation.y = damp(B.head.rotation.y, 0, 8, dt);
  if (state === 'caught') {
    B.hips.rotation.x = damp(B.hips.rotation.x, -.25, 6, dt);
    A.forEach((a, i) => { a.sh.rotation.x = damp(a.sh.rotation.x, 2.7, 10, dt); a.sh.rotation.z = (i ? -1 : 1) * .5; a.fa.rotation.x = .3; });
    L.forEach(l => { l.h.rotation.x = damp(l.h.rotation.x, 0, 8, dt); l.kn.rotation.x = damp(l.kn.rotation.x, 0, 8, dt); });
    B.root.rotation.y = damp(B.root.rotation.y, Math.PI, 5, dt);
    return;
  }
  if (state === 'win' && !run) {
    B.hips.rotation.x = 0; B.hips.position.y = .78;
    L.forEach(l => { l.h.rotation.x = damp(l.h.rotation.x, 0, 8, dt); l.kn.rotation.x = damp(l.kn.rotation.x, 0, 8, dt); });
    A[1].sh.rotation.x = 0; A[1].sh.rotation.z = -2.6 + Math.sin(t * 9) * .3; A[1].fa.rotation.x = 0;
    A[0].sh.rotation.x = 0; A[0].sh.rotation.z = .1;
    B.root.rotation.y = damp(B.root.rotation.y, Math.PI * .85, 4, dt);
    return;
  }
  P.phase += dt * (speed || 10) * .72;
  const p = P.phase, air = P.y > .05, sl = P.slide > 0 && !air;
  if (sl) {
    B.hips.position.y = damp(B.hips.position.y, .36, 20, dt); B.hips.rotation.x = damp(B.hips.rotation.x, 1.05, 20, dt);
    L.forEach(l => { l.h.rotation.x = damp(l.h.rotation.x, 1.1, 20, dt); l.kn.rotation.x = damp(l.kn.rotation.x, -.2, 20, dt); });
    A.forEach(a => { a.sh.rotation.x = damp(a.sh.rotation.x, -.6, 20, dt); a.sh.rotation.z = 0; });
  } else if (air) {
    B.hips.position.y = .78; B.hips.rotation.x = damp(B.hips.rotation.x, 0, 12, dt);
    L.forEach((l, i) => { l.h.rotation.x = damp(l.h.rotation.x, i ? .9 : .3, 14, dt); l.kn.rotation.x = damp(l.kn.rotation.x, i ? -1.4 : -.6, 14, dt); });
    A.forEach((a, i) => { a.sh.rotation.x = damp(a.sh.rotation.x, i ? 2.4 : -.6, 14, dt); a.sh.rotation.z = (i ? -1 : 1) * .3; });
  } else {
    B.hips.rotation.x = damp(B.hips.rotation.x, 0, 14, dt);
    B.hips.position.y = .78 + Math.abs(Math.sin(p)) * .07;
    L.forEach((l, i) => { const ph = p + i * Math.PI; l.h.rotation.x = Math.sin(ph) * .85; l.kn.rotation.x = -Math.max(0, Math.sin(ph + 1.6)) * 1.35; });
    A.forEach((a, i) => { const ph = p + i * Math.PI; a.sh.rotation.x = -Math.sin(ph) * .95; a.sh.rotation.z = (i ? -1 : 1) * .08; a.fa.rotation.x = 1.1; });
    dustT -= dt; if (dustT < 0 && state === 'run') { dustT = .07; puff(P.x, .1, -dist + .2); }
  }
  B.torso.rotation.x = -.16 - P.stumble * .4;
  B.root.rotation.z = damp(B.root.rotation.z, (LANES[P.lane] - P.x) * -.08, 10, dt);
  B.root.rotation.y = state === 'win' ? damp(B.root.rotation.y, 0, 5, dt) : 0;
}
function animHag(dt) {
  const H = hag;
  if (state === 'title') {
    H.root.position.copy(HUT_DOOR); H.root.rotation.y = -Math.PI / 2 + Math.sin(t * .6) * .3;
    H.body.position.y = Math.sin(t * 1.4) * .03; H.chest.rotation.x = .15;
    H.arms.forEach((a, i) => { a.a.rotation.x = .3 + Math.sin(t * 1.3 + i) * .1; a.a.rotation.z = (i ? -1 : 1) * .15; a.el.rotation.x = .5; });
    H.ear.rotation.x = Math.sin(t * 1.1) * .25;
    H.earIn.emissiveIntensity = .6 + Math.sin(t * 3) * .6;
    return;
  }
  const p = t * 9;
  if (state === 'run') {
    const tz = -dist + gap;
    if (stateT < 1.4) { H.root.position.x = damp(H.root.position.x, P.x, 3, dt); H.root.position.z = Math.min(H.root.position.z, tz); H.root.position.z = damp(H.root.position.z, tz, 4, dt); }
    else { H.root.position.x = damp(H.root.position.x, P.x, 2.6, dt); H.root.position.z = tz; }
    H.root.rotation.y = damp(H.root.rotation.y, 0, 5, dt);
    H.root.visible = gap < 5.4;
  } else if (state === 'caught') {
    H.root.visible = true;
    H.root.position.x = damp(H.root.position.x, P.x, 8, dt);
    H.root.position.z = damp(H.root.position.z, -dist + .95, 8, dt);
  } else if (state === 'win') {
    H.root.position.z = Math.max(H.root.position.z, -FINISH + 30);
    H.root.visible = false;
  }
  const grab = state === 'caught';
  H.body.position.y = grab ? 0 : Math.abs(Math.sin(p)) * .12;
  H.chest.rotation.x = grab ? .25 : -.3;
  H.arms.forEach((a, i) => {
    a.a.rotation.x = grab ? 1.9 : 1.35 + Math.sin(p + i * Math.PI) * .35;
    a.a.rotation.z = (i ? -1 : 1) * (grab ? -.2 : .1); a.el.rotation.x = grab ? .2 : .35;
  });
  H.feet.forEach((f, i) => { f.position.z = Math.sin(p + i * Math.PI) * .25; f.position.y = .07 + Math.max(0, Math.cos(p + i * Math.PI)) * .1; });
  H.ear.rotation.x = Math.sin(p * .5) * .25;
  H.earIn.emissiveIntensity = clamp((8 - gap) / 5, 0, 1) * (1.5 + Math.sin(t * 10)) + .2;
}

/* ================= camera ================= */
const camOff = new THREE.Vector3(2.9, 1.7, -4.4), lookOff = new THREE.Vector3(-1.9, 1.25, 1.8);
const camLook = new THREE.Vector3(0, 1, 0), camTmp = new THREE.Vector3(), lookTmp = new THREE.Vector3();
function updateCamera(dt) {
  const portrait = camera.aspect < .85, z = -dist;
  if (state === 'title') {
    const a = Math.sin(t * .15) * .35;
    camTmp.set(2.9 + Math.sin(a) * 1.2, 1.7, z - 4.4); lookTmp.set(-1.9, 1.25, z + 1.8);
  } else if (state === 'caught') {
    camTmp.set(P.x + 2.6, 2.1, z - 4.6); lookTmp.set(P.x, 1.35, z + .6);
  } else if (state === 'win') {
    camTmp.set(5.5, 3.4, z + 7.5); lookTmp.set(0, 2, -(FINISH + 12));
  } else {
    camTmp.set(P.x * .6, (portrait ? 3.7 : 3.15) + P.y * .35, z + (portrait ? 7.6 : 6.8));
    lookTmp.set(P.x * .45, 1.05 + P.y * .3, z - 7);
  }
  // damp offsets relative to the boy, so the camera never lags behind a moving track
  camTmp.z -= z; lookTmp.z -= z;
  const k = state === 'run' && stateT > 1.2 ? 9 : 3;
  camOff.x = damp(camOff.x, camTmp.x, k, dt); camOff.y = damp(camOff.y, camTmp.y, k, dt); camOff.z = damp(camOff.z, camTmp.z, k, dt);
  lookOff.x = damp(lookOff.x, lookTmp.x, k, dt); lookOff.y = damp(lookOff.y, lookTmp.y, k, dt); lookOff.z = damp(lookOff.z, lookTmp.z, k, dt);
  camera.position.set(camOff.x, camOff.y, camOff.z + z);
  camLook.set(lookOff.x, lookOff.y, lookOff.z + z);
  if (shake > 0) { shake = Math.max(0, shake - dt); camera.position.x += rand(-1, 1) * shake * .3; camera.position.y += rand(-1, 1) * shake * .3; }
  camera.lookAt(camLook);
  const tf = (portrait ? 74 : 62) + (state === 'run' ? (speed - 12) * .55 : 0);
  if (Math.abs(camera.fov - tf) > .05) { camera.fov = damp(camera.fov, tf, 3, dt); camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position);
  hills.position.set(camera.position.x, 0, camera.position.z);
  sun.position.set(P.x - 22, 26, z - 36); sun.target.position.set(P.x, 0, z - 6);
  rim.position.set(P.x + 8, 10, z + 20); rim.target.position.set(P.x, 1, z);
}

/* ================= update ================= */
function update(dt) {
  t += dt; stateT += dt;
  if (state === 'run') {
    P.stumble = Math.max(0, P.stumble - dt / 1.3);
    speed = speedAt(dist) * (1 - .4 * P.stumble);
    dist += speed * dt;
    gap = Math.min(14, gap + dt * (stateT < 2 ? 2.2 : 1.05));
    P.x = damp(P.x, LANES[P.lane], 16, dt);
    P.vy -= 34 * dt; P.y = Math.max(0, P.y + P.vy * dt);
    if (P.y === 0) { if (P.vy < -2) puff(P.x, .1, -dist, 1.5); P.vy = 0; }
    P.slide = Math.max(0, P.slide - dt);
    const pz = -dist;
    // collisions
    for (const o of track.obs) {
      if (o.hit || o.z < pz - 4) continue;
      if (o.z > pz + 4) continue;
      if (Math.abs(o.z - pz) > o.d / 2 + .32) continue;
      if (!o.lanes.some(l => Math.abs(P.x - LANES[l]) < .85)) continue;
      let hit = false, crash = false;
      if (o.type === 'rock') hit = P.y < .62;
      else if (o.type === 'goat') hit = P.y < .9;
      else if (o.type === 'branch') hit = !(P.slide > 0 && P.y < .3);
      else crash = true;
      if (crash && !GOD) { o.hit = true; caught(); break; }
      if (hit) { o.hit = true; stumble(); if (state !== 'run') break; }
    }
    for (const c of track.coins) {
      if (c.taken || Math.abs(c.z - pz) > .9) continue;
      if (Math.abs(LANES[c.lane] - P.x) < .8 && Math.abs(c.y - (P.y + .9)) < 1.1) {
        c.taken = true; c.m.visible = false; coins++; ui.coins.textContent = coins; SFX.coin();
      }
    }
    if (gap < 7.5) { beatT -= dt; if (beatT < 0) { beatT = .55; SFX.beat(); } }
    if (dist >= FINISH) win();
    // HUD
    const f = clamp(dist / FINISH, 0, 1);
    ui.pk.style.left = (f * 100) + '%'; ui.pfill.style.width = (f * 100) + '%';
    ui.pd.style.left = (clamp((dist - gap * 9) / FINISH, 0, 1) * 100) + '%';
    ui.left.textContent = `${Math.max(0, Math.ceil(FINISH - dist))} m to home`;
    ui.vig.style.opacity = clamp((8 - gap) / 5, 0, 1).toFixed(2);
  } else if (state === 'win') {
    const doorZ = FINISH + 10.6;
    speed = damp(speed, 0, 2.2, dt);
    if (dist < doorZ) dist = Math.min(doorZ, dist + Math.max(speed, 3) * dt);
    P.x = damp(P.x, 0, 4, dt); P.y = Math.max(0, P.y - 6 * dt);
    ui.vig.style.opacity = 0;
  } else if (state === 'caught') {
    ui.vig.style.opacity = 1;
  }
  // world bits
  const pz = -dist;
  for (const o of scenery) if (o.position.z > pz + 16) placeScenery(o, o.position.z - SPAN);
  for (const c of track.coins) if (!c.taken) { c.m.rotation.z = t * 3; c.m.visible = c.z < pz + 8 && c.z > pz - 190; }
  for (const o of track.obs) {
    o.g.visible = o.z < pz + 9 && o.z > pz - 200;
    const a = o.g.userData.anim; if (a && o.g.visible) a.userData.head.rotation.z = Math.sin(t * 3 + o.z) * .25 - .2;
  }
  for (const p of dust) {
    if (p.life <= 0) continue;
    p.life -= dt * 1.6; p.s.visible = p.life > 0;
    p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt;
    const s = (1.4 - p.life) * .9 * p.big; p.s.scale.set(s, s, s);
    p.s.material.opacity = Math.max(0, p.life) * .55;
  }
  for (let i = confetti.length - 1; i >= 0; i--) {
    const m = confetti[i], v = m.userData.v; v.y -= 9 * dt;
    m.position.addScaledVector(v, dt); m.rotation.x += m.userData.r.x * dt; m.rotation.y += m.userData.r.y * dt;
    if (m.position.y < 0) { scene.remove(m); m.geometry.dispose(); confetti.splice(i, 1); }
  }
  hut.userData.fire.intensity = 8 + Math.sin(t * 17) * 1.5 + Math.sin(t * 7) * 1.5;
  if (flag) {
    const pos = flag.geometry.attributes.position, b = flag.userData.base;
    for (let i = 0; i < pos.count; i++) { const x = b[i * 3]; pos.array[i * 3 + 2] = Math.sin(x * 3 - t * 5) * .12 * (x + .9); }
    pos.needsUpdate = true;
  }
  if (mom) mom.userData.arm.rotation.z = state === 'win' ? 2.6 + Math.sin(t * 8) * .35 : .2;
  animBoy(dt); animHag(dt); updateCamera(dt);
}

/* ================= loop ================= */
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
reset();
camera.position.set(2.9, 1.7, -4.4);
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (SIM) for (let i = 0; i < SIM; i++) update(1 / 60); else update(dt);
  renderer.render(scene, camera);
  if (Q.has('debug')) document.body.dataset.dbg = JSON.stringify({ state, stateT: +stateT.toFixed(2), dist: +dist.toFixed(1), cam: camera.position.toArray().map(v => +v.toFixed(1)), look: camLook.toArray().map(v => +v.toFixed(1)), boy: boy.root.position.toArray().map(v => +v.toFixed(1)), fov: +camera.fov.toFixed(1) });
}
requestAnimationFrame(frame);

if (AUTO) {
  setTimeout(() => {
    start();
    if (AUTO === 'caught') setTimeout(() => { gap = 3; stumble(); }, 1500);
  }, 300);
}
