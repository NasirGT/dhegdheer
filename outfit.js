// Fitted clothing for the Dhegdheer characters.
// Each garment is cut from the character's own body mesh, smoothed (muscles and abs vanish),
// pushed out along the normals, and skinned to the same skeleton, so it fits and moves with the body.
// Body triangles fully under a garment are removed, so skin never pokes through.
import * as THREE from 'three';

const V3 = THREE.Vector3;
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ---------------- textures ---------------- */
function canvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function star(g, cx, cy, r) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .382 : r;
    g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath(); g.fill();
}
function grain(g, w, h, n, a) { // soft fabric mottling
  for (let i = 0; i < n; i++) {
    const v = Math.random() < .5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${Math.random() * a})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
}
let _weave;
function weaveNormal() { // tileable cotton weave normal map, used on uv1
  if (_weave) return _weave;
  const S = 128, hgt = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const wx = Math.sin(x * Math.PI / 2) * .5 + .5, wy = Math.sin(y * Math.PI / 2) * .5 + .5;
    hgt[y * S + x] = ((x >> 1) + (y >> 1)) % 2 ? wx : wy;
  }
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const h = (xx, yy) => hgt[((yy + S) % S) * S + ((xx + S) % S)];
    let nx = (h(x - 1, y) - h(x + 1, y)) * .9, ny = (h(x, y - 1) - h(x, y + 1)) * .9, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * S + x) * 4;
    img.data[i] = (nx * .5 + .5) * 255; img.data[i + 1] = (ny * .5 + .5) * 255; img.data[i + 2] = (nz * .5 + .5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.channel = 1; t.anisotropy = 8;
  return (_weave = t);
}
let _edgeTex;
function edgeTex() { // 2x1 black|white ramp: alphaTest .5 cuts exactly where the edge value crosses 0
  if (_edgeTex) return _edgeTex;
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255]), 2, 1);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.channel = 2; t.needsUpdate = true;
  return (_edgeTex = t);
}
function fabric(color, o = {}) {
  return new THREE.MeshPhysicalMaterial({
    color, map: o.map || null, roughness: o.roughness ?? .82, metalness: 0,
    sheen: o.sheen ?? .6, sheenRoughness: .7, sheenColor: new THREE.Color(o.sheenColor ?? '#ffffff').multiplyScalar(.5),
    normalMap: o.weave ? weaveNormal() : null, normalScale: new THREE.Vector2(.25, .25), side: THREE.DoubleSide,
    alphaMap: edgeTex(), alphaTest: .5, shadowSide: THREE.BackSide,
  });
}

// Somali flag shirt: atlas, left half = front of torso (planar, 1 px = 1 mm at 1024 px per metre), right half = plain cloth
const FLAG_BLUE = '#4189dd';
function flagShirtTex(starY, base = FLAG_BLUE, starCol = '#ffffff') {
  return canvas(1024, 1024, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    grain(g, w, h, 9000, .05);
    g.fillStyle = starCol;
    star(g, 256, (1 - starY) * h, 82);           // ~16 cm star, centred on the chest
    g.fillStyle = 'rgba(0,0,0,.05)'; g.fillRect(0, 0, w, h); // tame the white under tone mapping
  });
}
function diracTex(base, stripe, dots) {
  const t = canvas(512, 512, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    grain(g, w, h, 4000, .05);
    g.fillStyle = stripe;
    g.fillRect(0, h - 40, w, 14); g.fillRect(0, h - 18, w, 5);           // hem border (v = 0 is the hem)
    for (let x = 0; x < w; x += 32) { g.beginPath(); g.moveTo(x, h - 52); g.lineTo(x + 16, h - 70); g.lineTo(x + 32, h - 52); g.fill(); }
    if (dots) {
      g.fillStyle = dots;
      for (let y = 10; y < h - 80; y += 26) for (let x = (y / 26 % 2) * 13; x < w; x += 26) { g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fill(); }
    }
  });
  t.wrapS = THREE.RepeatWrapping; t.repeat.set(4, 1);
  return t;
}

/* ---------------- rest-pose analysis of the body ---------------- */
function rest(ch) {
  if (ch._rest) return ch._rest;
  const b = ch.body, g = b.geometry, P = g.attributes.position, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
  const n = P.count, names = b.skeleton.bones.map(x => x.name);
  const pos = new Float32Array(n * 3), dom = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = P.getX(i); pos[i * 3 + 1] = P.getY(i); pos[i * 3 + 2] = P.getZ(i);
    let bw = -1; for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (w > bw) { bw = w; dom[i] = SI.getComponent(i, k); } }
  }
  // weld UV-seam duplicates so smoothing never tears the cloth
  const map = new Map(), wid = new Int32Array(n), rep = [];
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos[i * 3] * 1e4)},${Math.round(pos[i * 3 + 1] * 1e4)},${Math.round(pos[i * 3 + 2] * 1e4)}`;
    let w = map.get(k); if (w === undefined) { w = rep.length; map.set(k, w); rep.push(i); }
    wid[i] = w;
  }
  const idx = g.index ? Array.from(g.index.array) : [...Array(n).keys()];
  // bone positions in mesh space at bind time
  const L = {};
  b.skeleton.bones.forEach((bn, i) => {
    L[bn.name] = new V3().setFromMatrixPosition(b.skeleton.boneInverses[i].clone().invert()).applyMatrix4(b.bindMatrixInverse);
  });
  let nose = null;
  for (let i = 0; i < n; i++) if (names[dom[i]] === 'Head' && (!nose || pos[i * 3 + 2] > nose.z)) nose = new V3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  L.nose = nose;
  return (ch._rest = { n, pos, dom, names, wid, rep, idx, L, hidden: new Set() });
}

/* ---------------- min-heap for boundary distances ---------------- */
function dijkstra(nv, nbr, pts, sources) {
  const d = new Float32Array(nv).fill(1e9), heap = [];
  const push = (v, k) => { heap.push([k, v]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  for (const s of sources) { d[s] = 0; push(s, 0); }
  while (heap.length) {
    const [k, v] = pop(); if (k > d[v]) continue;
    for (const u of nbr[v]) {
      const e = Math.hypot(pts[u * 3] - pts[v * 3], pts[u * 3 + 1] - pts[v * 3 + 1], pts[u * 3 + 2] - pts[v * 3 + 2]);
      if (k + e < d[u]) { d[u] = k + e; push(u, k + e); }
    }
  }
  return d;
}

function bindLike(ch, mesh) {
  const b = ch.body;
  b.parent.add(mesh);
  mesh.position.copy(b.position); mesh.quaternion.copy(b.quaternion); mesh.scale.copy(b.scale);
  mesh.updateMatrixWorld(true);
  mesh.bind(b.skeleton, b.bindMatrix.clone());
  mesh.castShadow = true; mesh.receiveShadow = !!window.__clothShadow; mesh.frustumCulled = false;
  return mesh;
}

/**
 * Cut a garment from the body.
 * o.select(p, boneName, L) -> bool   which body vertices the garment covers
 * o.thick  metres off the skin;  o.flare  extra looseness at the hems;  o.smooth  Taubin passes
 * o.uv(cls, p) -> [u, v] for the map;  o.cls(centroid, faceNormal) -> 0/1 (front print / plain)
 */
function garment(ch, o) {
  const R = rest(ch), { pos, dom, names, wid, rep, idx, L } = R;
  const W = rep.length, sel = new Uint8Array(W), p = new V3();
  const EM = o.em ?? .015, edgeV = new Float32Array(W).fill(1);
  for (let w = 0; w < W; w++) {
    const i = rep[w]; p.fromArray(pos, i * 3);
    if (o.edge) edgeV[w] = o.edge(p, names[dom[i]], L);
    sel[w] = o.select(p, names[dom[i]], L) && edgeV[w] > -EM ? 1 : 0;
  }
  // triangles (in weld ids) fully inside the selection
  const tris = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = wid[idx[t]], b = wid[idx[t + 1]], c = wid[idx[t + 2]];
    if (a !== b && b !== c && a !== c && sel[a] && sel[b] && sel[c]) tris.push(a, b, c);
  }
  // keep the largest connected pieces only (drop specks)
  const loc = new Map(), glob = [];
  for (const w of tris) if (!loc.has(w)) { loc.set(w, glob.length); glob.push(w); }
  const nv = glob.length, T = tris.map(w => loc.get(w));
  const nbr = Array.from({ length: nv }, () => new Set()), edge = new Map();
  for (let t = 0; t < T.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = T[t + k], b = T[t + (k + 1) % 3];
    nbr[a].add(b); nbr[b].add(a);
    const key = a < b ? a * nv + b : b * nv + a; edge.set(key, (edge.get(key) || 0) + 1);
  }
  const bnd = new Set();
  for (const [key, c] of edge) if (c === 1) { bnd.add(Math.floor(key / nv)); bnd.add(key % nv); }
  const nb = nbr.map(s => [...s]);
  const P0 = new Float32Array(nv * 3);
  glob.forEach((w, i) => { P0[i * 3] = pos[rep[w] * 3]; P0[i * 3 + 1] = pos[rep[w] * 3 + 1]; P0[i * 3 + 2] = pos[rep[w] * 3 + 2]; });

  // Taubin smoothing: removes muscle detail without shrinking the cloth
  let S = P0.slice(), tmp = new Float32Array(nv * 3);
  const pass = f => {
    for (let i = 0; i < nv; i++) {
      const N = nb[i]; let x = 0, y = 0, z = 0;
      for (const j of N) { x += S[j * 3]; y += S[j * 3 + 1]; z += S[j * 3 + 2]; }
      const k = N.length || 1;
      tmp[i * 3] = S[i * 3] + f * (x / k - S[i * 3]); tmp[i * 3 + 1] = S[i * 3 + 1] + f * (y / k - S[i * 3 + 1]); tmp[i * 3 + 2] = S[i * 3 + 2] + f * (z / k - S[i * 3 + 2]);
    }
    [S, tmp] = [tmp, S];
  };
  for (let it = 0; it < (o.smooth ?? 30); it++) { pass(.55); pass(-.58); }

  // smooth normals of the cloth surface
  const N = new Float32Array(nv * 3), a = new V3(), b = new V3(), c = new V3(), fn = new V3();
  for (let t = 0; t < T.length; t += 3) {
    a.fromArray(S, T[t] * 3); b.fromArray(S, T[t + 1] * 3); c.fromArray(S, T[t + 2] * 3);
    fn.subVectors(c, b).cross(a.clone().sub(b));
    for (let k = 0; k < 3; k++) { N[T[t + k] * 3] += fn.x; N[T[t + k] * 3 + 1] += fn.y; N[T[t + k] * 3 + 2] += fn.z; }
  }
  for (let i = 0; i < nv; i++) { a.fromArray(N, i * 3).normalize(); a.toArray(N, i * 3); }

  const dist = dijkstra(nv, nb, P0, bnd);
  const out = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    a.fromArray(S, i * 3); b.fromArray(N, i * 3);
    const t = (o.thick ?? .012) + (o.flare ?? 0) * Math.exp(-dist[i] / .025) + (o.extra ? o.extra(a, b, L, dist[i]) : 0);
    a.addScaledVector(b, t).toArray(out, i * 3);
  }

  // final vertices: split by print class and weave projection axis
  const vkey = new Map(), Pp = [], Nn = [], UV = [], UV1 = [], UV2 = [], SIa = [], SWa = [], I = [];
  const SI = ch.body.geometry.attributes.skinIndex, SW = ch.body.geometry.attributes.skinWeight;
  const cen = new V3();
  for (let t = 0; t < T.length; t += 3) {
    a.fromArray(out, T[t] * 3); b.fromArray(out, T[t + 1] * 3); c.fromArray(out, T[t + 2] * 3);
    fn.subVectors(c, b).cross(a.clone().sub(b)).normalize();
    cen.fromArray(P0, T[t] * 3).add(b.fromArray(P0, T[t + 1] * 3)).add(c.fromArray(P0, T[t + 2] * 3)).multiplyScalar(1 / 3);
    const cls = o.cls ? o.cls(cen, fn, L) : 0;
    const ax = Math.abs(fn.x) > Math.abs(fn.y) ? (Math.abs(fn.x) > Math.abs(fn.z) ? 0 : 2) : (Math.abs(fn.y) > Math.abs(fn.z) ? 1 : 2);
    for (let k = 0; k < 3; k++) {
      const v = T[t + k], key = (v * 2 + cls) * 3 + ax;
      let id = vkey.get(key);
      if (id === undefined) {
        id = Pp.length / 3; vkey.set(key, id);
        Pp.push(out[v * 3], out[v * 3 + 1], out[v * 3 + 2]); Nn.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]);
        const x = P0[v * 3], y = P0[v * 3 + 1], z = P0[v * 3 + 2];
        const uv = o.uv ? o.uv(cls, x, y, z, L) : [.75, .5]; UV.push(uv[0], uv[1]);
        const s = 140; UV1.push(...(ax === 0 ? [z * s, y * s] : ax === 1 ? [x * s, z * s] : [x * s, y * s]));
        UV2.push(Math.min(1, Math.max(0, .5 + edgeV[glob[v]] * 40)), .5);
        const oi = rep[glob[v]];
        for (let q = 0; q < 4; q++) { SIa.push(SI.getComponent(oi, q)); SWa.push(SW.getComponent(oi, q)); }
      }
      I.push(id);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(Pp, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(UV1, 2));
  geo.setAttribute('uv2', new THREE.Float32BufferAttribute(UV2, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SIa, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SWa, 4));
  geo.setIndex(I);
  geo.computeBoundingSphere();
  const mesh = bindLike(ch, new THREE.SkinnedMesh(geo, o.mat));
  mesh.name = o.name || 'garment';
  if (o.hide !== false) for (let i = 0; i < nv; i++) if (dist[i] > (o.hideIn ?? .04) && edgeV[glob[i]] > .012) R.hidden.add(glob[i]); // only skin under visible cloth
  return mesh;
}

/* A long Somali dirac skirt: elliptical rings fitted to the hips, flaring to the hem, skinned to pelvis + thighs. */
function skirt(ch, o) {
  const R = rest(ch), { pos, dom, names, L } = R;
  const top = L.pelvis.y + (o.waist ?? .06), hem = o.hem ?? .06, rings = 44, seg = 72;
  const legBones = new Set(['pelvis', 'spine_01', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r']);
  const prof = [];
  let rx0 = 0, rz0 = 0;
  for (let r = 0; r <= rings; r++) {
    const t = r / rings, y = top - (top - hem) * t;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < R.n; i++) {
      if (!legBones.has(names[dom[i]]) || Math.abs(pos[i * 3 + 1] - y) > .02) continue;
      x0 = Math.min(x0, pos[i * 3]); x1 = Math.max(x1, pos[i * 3]); z0 = Math.min(z0, pos[i * 3 + 2]); z1 = Math.max(z1, pos[i * 3 + 2]);
    }
    let cx = 0, cz, rx, rz;
    if (x0 > x1) { cz = prof.at(-1).cz; rx = rx0; rz = rz0; }
    else { const g = smoothstep(0, .18, t); cz = (z0 + z1) / 2; rx = (x1 - x0) / 2 * (1.03 + .08 * g) + .017 + .01 * g; rz = (z1 - z0) / 2 * (1.04 + .08 * g) + .017 + .01 * g; }
    rx0 = Math.max(rx0, rx); rz0 = Math.max(rz0, rz);   // hangs straight down from the widest point of the hips
    const fl = (o.flare ?? .08) * Math.pow(t, 1.6);
    prof.push({ y, cx, cz: r ? Math.min(cz, prof[0].cz + .01) : cz, rx: rx0 + fl, rz: rz0 + fl * .8, t });
  }
  const P = [], UV = [], SIa = [], SWa = [], I = [];
  const bi = n => names.indexOf(n);
  const ip = bi('pelvis'), il = bi('thigh_l'), ir = bi('thigh_r'), is1 = bi('spine_01');
  for (let r = 0; r <= rings; r++) {
    const q = prof[r], fold = (o.folds ?? .05) * smoothstep(.05, 1, q.t);
    for (let s = 0; s <= seg; s++) {
      const th = s / seg * Math.PI * 2;
      const k = 1 + fold * (.6 * Math.sin(th * 11 + 1.3) + .4 * Math.sin(th * 6 + .4));
      const sx = Math.sin(th), cz = Math.cos(th);           // th = 0 at the front (+z)
      P.push(q.cx + sx * q.rx * k, q.y, q.cz + cz * q.rz * k);
      UV.push(s / seg, 1 - q.t);
      const a = smoothstep(.04, .8, q.t) * .7, wl = a * Math.min(1, Math.max(0, .5 + .7 * sx)), wr = a * Math.min(1, Math.max(0, .5 - .7 * sx));
      const sp = .45 * (1 - smoothstep(0, .12, q.t));
      SIa.push(ip, il, ir, is1); SWa.push(1 - wl - wr - sp, wl, wr, sp);
    }
  }
  for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) {
    const a = r * (seg + 1) + s, b = a + seg + 1;
    I.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(UV.map((v, i) => v * (i % 2 ? 160 : 260)), 2));
  geo.setAttribute('uv2', new THREE.Float32BufferAttribute(UV.map(() => 1), 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SIa, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SWa, 4));
  geo.setIndex(I); geo.computeVertexNormals();
  const m = bindLike(ch, new THREE.SkinnedMesh(geo, o.mat)); m.name = 'dirac';
  for (let w = 0; w < R.rep.length; w++) { // legs under the dress are removed so they never poke through it
    const i = R.rep[w], n = names[dom[i]], y = pos[i * 3 + 1];
    if ((/^(pelvis|spine_01)/.test(n) && y < top - .02) || (/^thigh/.test(n) && y > (o.legsFrom ?? hem + .1))) R.hidden.add(w);
    else if (/^calf/.test(n) && y > (o.legsFrom ?? hem + .1)) R.hidden.add(w);
  }
  if (o.sash) { // waist sash
    const sp = [], si = [], ssi = [], ssw = [], q = prof[1];
    for (let r = 0; r < 2; r++) for (let s = 0; s <= seg; s++) {
      const th = s / seg * Math.PI * 2;
      sp.push(q.cx + Math.sin(th) * (q.rx + .016), top - .04 + r * .055, q.cz + Math.cos(th) * (q.rz + .016));
      ssi.push(ip, is1, 0, 0); ssw.push(.55, .45, 0, 0);
    }
    for (let s = 0; s < seg; s++) si.push(s, s + seg + 1, s + 1, s + 1, s + seg + 1, s + seg + 2);
    const g2 = new THREE.BufferGeometry();
    g2.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    g2.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(ssi, 4));
    g2.setAttribute('skinWeight', new THREE.Float32BufferAttribute(ssw, 4));
    g2.setIndex(si); g2.computeVertexNormals();
    bindLike(ch, new THREE.SkinnedMesh(g2, new THREE.MeshPhysicalMaterial({ color: o.sash, roughness: .45, sheen: .8, sheenColor: '#fff3c0', side: THREE.DoubleSide }))).name = 'sash';
  }
  return m;
}

function hideCovered(ch) {
  const R = rest(ch), g = ch.body.geometry;
  if (!R.hidden.size || !g.index || g.groups.length > 1) return;
  const keep = [];
  for (let t = 0; t < R.idx.length; t += 3) {
    const a = R.idx[t], b = R.idx[t + 1], c = R.idx[t + 2];
    if (R.hidden.has(R.wid[a]) && R.hidden.has(R.wid[b]) && R.hidden.has(R.wid[c])) continue;
    keep.push(a, b, c);
  }
  const ng = g.clone(); ng.setIndex(keep); ch.body.geometry = ng;
}

/* ---------------- region helpers ----------------
   edge(p) > 0 inside the garment; the cloth is cut exactly where it crosses 0 (see edgeTex). */
const isArm = n => /^(clavicle|upperarm|lowerarm)/.test(n);
const isTorso = n => /^(pelvis|spine_0)/.test(n);
const isTop = n => isTorso(n) || isArm(n);
function neckEdge(p, L, rN, drop) { // round neckline, scooped lower at the front
  const nk = L.neck_01, r = Math.hypot(p.x, (p.z - nk.z) * .9);
  const cutY = L.clavicle_l.y - .03 - drop * smoothstep(nk.z, nk.z + .07, p.z);
  return Math.max(r - rN, cutY - p.y);
}
const topEdge = (p, L, sleeveX, hemY, rN, drop) => Math.min(p.y - hemY, sleeveX - Math.abs(p.x), neckEdge(p, L, rN, drop));

/* ---------------- outfits ---------------- */
/** Shop outfits: recolour the boy's shirt (star stays on the chest) and shorts. */
export function recolorBoy(ch, shirt, shorts) {
  const c = ch.cloth; if (!c) return;
  const l = new THREE.Color(shirt).getHSL({}).l;
  if (c.shirtM.map) c.shirtM.map.dispose();
  c.shirtM.map = flagShirtTex(c.starY, shirt, l > .8 ? FLAG_BLUE : '#ffffff'); c.shirtM.needsUpdate = true;
  c.shortsM.color.set(shorts).offsetHSL(0, 0, .06);
}
export const OUTFIT = {
  mom: { dress: '#17845a', trim: '#e7b52c', dots: '#2aa874', scarf: '#e7b52c', sash: '#e7b52c', hem: .05, flare: .1 },
  hag: { dress: '#5a1417', trim: '#b07a22', dots: '#6e2024', sash: '#2a1410', neck: .058, neckDrop: .005, hem: .2, flare: .14, sheen: '#ffb89a', legsFrom: .42 },
};
export function dressBoy(ch) {
  const L = rest(ch).L;
  const starY = (L.spine_03.y + .04 - .6) / 1.0;          // star sits on the upper chest
  const shirtM = fabric('#ffffff', { map: flagShirtTex(starY), sheenColor: '#cfe4ff' });
  const sleeve = L.upperarm_l.x + .5 * (L.lowerarm_l.x - L.upperarm_l.x);
  garment(ch, {
    name: 'flag_shirt', mat: shirtM, thick: .014, flare: .008, smooth: 40,
    select: (p, n) => isTop(n),
    edge: p => topEdge(p, L, sleeve, L.pelvis.y + .045 * smoothstep(L.pelvis.z + .02, L.pelvis.z - .06, p.z), .068, .025),
    cls: (c, fn) => (fn.z > .25 && Math.abs(c.x) < .2 && c.y > L.pelvis.y) ? 0 : 1,
    uv: (cls, x, y) => cls === 0 ? [.5 * (x / .5 + .5), (y - .6) / 1.0] : [.75, .5],
  });
  const shortsM = fabric('#2a3a66', { map: canvas(64, 64, (g, w, h) => { g.fillStyle = '#f2efe8'; g.fillRect(0, 0, w, h); grain(g, w, h, 300, .06); }), sheenColor: '#9fb4e8' });
  ch.cloth = { shirtM, shortsM, starY };
  garment(ch, {
    name: 'shorts', mat: shortsM,
    thick: .008, smooth: 30,
    extra: p => .014 * smoothstep(L.calf_l.y + .16, L.calf_l.y + .04, p.y),
    select: (p, n) => /^(pelvis|spine_01|spine_02|thigh)/.test(n),
    edge: p => Math.min(L.pelvis.y + .12 - p.y, p.y - (L.calf_l.y + .04)),
  });
  hideCovered(ch);
}

const drapeEdge = (p, L) => p.y - (L.clavicle_l.y - .075 + 2.0 * Math.max(0, Math.abs(p.x) - .05) ** 2);
function faceEdge(p, ns) { // > 0 outside an ellipsoid around the face
  const x = p.x / .07, y = (p.y - ns.y - .008) / .092;
  return Math.max((x * x + y * y - 1) * .02, ns.z - .075 - p.z);
}
function headscarf(ch, color, sheen) {
  const L = rest(ch).L, ns = L.nose;
  garment(ch, {
    name: 'garbasaar', mat: fabric(color, { sheen: .9, sheenColor: sheen, roughness: .7 }), thick: .02, flare: .006, smooth: 70, hideIn: .05, em: .02,
    select: (p, n) => n === 'Head' || n === 'neck_01' || isTorso(n) || /^(clavicle|upperarm)/.test(n),
    edge: (p, n) => Math.min(drapeEdge(p, L), n === 'Head' || n === 'neck_01' ? faceEdge(p, ns) : 1),
    extra: (p, nrm) => .022 * smoothstep(ns.y + .02, ns.y + .16, p.y) * (nrm.z < .3 ? 1 : .4)
      + .02 * smoothstep(0, -.6, nrm.z) * smoothstep(L.neck_01.y - .05, ns.y + .05, p.y)
      + .012 * smoothstep(.05, .085, Math.abs(p.x)) * smoothstep(ns.y - .08, ns.y, p.y),
  });
}

export function dressWoman(ch, o) {
  const L = rest(ch).L;
  const dressM = fabric('#ffffff', { map: diracTex(o.dress, o.trim, o.dots), sheenColor: o.sheen || '#fff2c4', weave: true });
  garment(ch, {
    name: 'bodice', mat: fabric(o.dress, { sheenColor: o.sheen || '#fff2c4' }), thick: .009, smooth: 40,
    extra: p => .008 * smoothstep(L.hand_l.x - .12, L.hand_l.x - .035, Math.abs(p.x)),
    select: (p, n) => isTop(n),
    edge: p => Math.min(topEdge(p, L, L.hand_l.x - .035, L.pelvis.y + .045, o.neck ?? .07, o.neckDrop ?? .03), o.scarf ? .045 - drapeEdge(p, L) : 1),
  });
  skirt(ch, { mat: dressM, hem: o.hem, flare: o.flare, folds: .05, sash: o.sash, legsFrom: o.legsFrom });
  if (o.scarf) headscarf(ch, o.scarf, o.sheen || '#fff2c4');
  hideCovered(ch);
}
