// Pose layers applied after the animation mixer each frame, plus the hag's scary extras.
// The mixer rewrites every bone each frame, so these rotations never pile up.
import * as THREE from 'three';

const _pq = new THREE.Quaternion(), _bq = new THREE.Quaternion(), _dq = new THREE.Quaternion(), _ax = new THREE.Vector3();

/** Rotate a bone about an axis given in the character's model space (x = right, y = up, z = forward). */
function turn(ch, name, axis, angle) {
  const b = ch.bones[name]; if (!b || !angle) return;
  ch.root.getWorldQuaternion(_pq);
  _ax.copy(axis).applyQuaternion(_pq).normalize();          // model axis -> world axis
  b.parent.getWorldQuaternion(_pq);
  _bq.copy(_pq).multiply(b.quaternion);                     // bone world rotation
  _dq.setFromAxisAngle(_ax, angle).multiply(_bq);
  b.quaternion.copy(_pq.invert().multiply(_dq));
  b.updateMatrixWorld(true);
}
const RIGHT = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1);

/**
 * Running posture: lean into the run, keep the eyes level, small shoulder counter-twist.
 * k = 0..1 how much (0 when standing), phase = animation time for the twist.
 */
export function runPose(ch, k, phase = 0) {
  if (k <= 0) return;
  ch.root.updateMatrixWorld(true);
  turn(ch, 'spine_01', RIGHT, .1 * k);
  turn(ch, 'spine_02', RIGHT, .06 * k);
  turn(ch, 'spine_03', UP, Math.sin(phase * Math.PI * 2) * .07 * k);
  turn(ch, 'neck_01', RIGHT, -.08 * k);
  turn(ch, 'Head', RIGHT, -.06 * k);
}

/** Hunched, predatory posture for the hag; head pushed forward, eyes on the boy. */
export function hagPose(ch, t, k = 1) {
  ch.root.updateMatrixWorld(true);
  turn(ch, 'spine_02', RIGHT, .26 * k);
  turn(ch, 'spine_03', RIGHT, .2 * k);
  turn(ch, 'neck_01', RIGHT, -.18 * k);
  turn(ch, 'Head', RIGHT, -.22 * k);
  turn(ch, 'Head', FWD, Math.sin(t * 1.7) * .1 * k);          // slow, unsettling head tilt
  for (const s of ['l', 'r']) turn(ch, 'clavicle_' + s, FWD, (s === 'l' ? -1 : 1) * .12 * k); // shoulders hiked up
}

/**
 * Make the hag scary: one long ear with a glowing red inner side, claws, ashen skin, brighter eyes.
 * Returns { ear, earIn } for the game's glow effects.
 */
export function makeScaryHag(ch, o = {}) {
  const root = ch.root; root.updateMatrixWorld(true);
  const W = n => root.worldToLocal(ch.bones[n].getWorldPosition(new THREE.Vector3()));
  const attach = (bone, obj) => { root.add(obj); root.updateMatrixWorld(true); ch.bones[bone].attach(obj); };

  // ear: a long leaf shape, tip curling back
  const skinM = new THREE.MeshStandardMaterial({ color: o.skin || '#4a3029', roughness: .6 });
  const innerM = new THREE.MeshStandardMaterial({ color: '#3a1410', roughness: .5, emissive: '#d01800', emissiveIntensity: .2 });
  const leaf = (w, h, d) => {
    const pts = [];
    for (let i = 0; i <= 24; i++) { const s = i / 24; pts.push(new THREE.Vector2(Math.sin(Math.PI * Math.pow(s, .7)) * w * (1 - .25 * s) + (s > .97 ? 0 : .004), s * h)); }
    const g = new THREE.LatheGeometry(pts, 28); g.scale(1, 1, d / w);
    const p = g.attributes.position;                             // curl the top backwards
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) / h; p.setZ(i, p.getZ(i) - y * y * h * .28); }
    g.computeVertexNormals(); return g;
  };
  const ear = new THREE.Group();
  const outer = new THREE.Mesh(leaf(.115, .5, .04), skinM); outer.castShadow = true; ear.add(outer);
  const inner = new THREE.Mesh(leaf(.08, .43, .014), innerM); inner.position.set(.018, .035, 0); ear.add(inner);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(.03, .007, 10, 24), new THREE.MeshStandardMaterial({ color: '#d4a017', metalness: .9, roughness: .25 }));
  ring.position.set(0, .02, 0); ring.rotation.y = Math.PI / 2; ear.add(ring);
  const h = W('Head');
  ear.position.set(h.x + .095, h.y + .09, h.z - .02); ear.rotation.set(-.4, .3, -.95);
  attach('Head', ear);

  // claws on every fingertip
  const clawM = new THREE.MeshStandardMaterial({ color: '#2b241c', roughness: .35, metalness: .1 });
  const clawG = new THREE.ConeGeometry(.007, .05, 8); clawG.translate(0, .025, 0);
  for (const s of ['l', 'r']) for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
    const a = ch.bones[`${f}_03_${s}`], b = ch.bones[`${f}_04_leaf_${s}`]; if (!a || !b) continue;
    const pa = W(`${f}_03_${s}`), pb = W(`${f}_04_leaf_${s}`);
    const dir = pb.clone().sub(pa).normalize();
    const c = new THREE.Mesh(clawG, clawM); c.position.copy(pb);
    c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.add(new THREE.Vector3(0, -.35, 0)).normalize());
    attach(`${f}_04_leaf_${s}`, c);
  }
  for (const s of ['l', 'r']) for (const f of ['index', 'middle', 'ring', 'pinky']) { // longer, bonier fingers
    const b = ch.bones[`${f}_01_${s}`]; if (b) b.scale.setScalar(1.15);
  }

  // ashen skin, hotter eyes
  if (ch.body?.material?.color) ch.body.material.color.set(o.ash || '#b4a69f');
  root.traverse(m => {
    if (m.isMesh && m.material && !Array.isArray(m.material) && /Eye/i.test(m.material.name)) {
      m.material = m.material.clone(); m.material.color.set('#ffe14a'); m.material.emissive = new THREE.Color('#ff6a00'); m.material.emissiveIntensity = 3.5;
    }
  });
  return { ear, earIn: innerM };
}
