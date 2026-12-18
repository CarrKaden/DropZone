// Drop Zone 3D world renderer (Three.js). Game logic stays 2D: the map's x/y become Three's x/z, and y is height.
// The ground has gentle hills (visual only: S.buildHeights), rivers sit in carved channels, and everything
// stands on the terrain via S.groundAt.
import * as THREE from './vendor/three.module.js';

const S = window.S, ART = window.ART;
const TAU = Math.PI * 2;
const WALL_H = 92, DOOR_H = 80, SILL_H = 34, HEAD_H = 72, ROOF_RISE = 58;
const PITCH = 56 * Math.PI / 180, FOV = 38;
const GUN_Y = 36;
const MOBILE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
const CH = 1000;          // terrain chunk size
const VCH = 1600;         // prop chunk size (instanced meshes are culled per chunk)
const ITEM_R = 1700;      // loot farther than this from the camera isn't drawn

let renderer = null, scene, camera, sun, hemi, canvas;
let VW = 1, VH = 1;
let world = null;
const texCache = new WeakMap();
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3(), tmpE = new THREE.Euler();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

function init(el) {
  canvas = el;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !MOBILE, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;     // refreshed by fitShadows(), every frame or every other one (see QUAL)
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(FOV, 1, 20, 9000);
  hemi = new THREE.HemisphereLight(0xe6f0ff, 0x4a5a3a, 1.6);
  sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
  sun.castShadow = true;
  const ms = MOBILE ? 1024 : 2048;
  sun.shadow.mapSize.set(ms, ms);
  const sc = sun.shadow.camera;
  sc.left = -950; sc.right = 950; sc.top = 950; sc.bottom = -950; sc.near = 50; sc.far = 4200;
  sun.shadow.camera.layers.enable(SHADOW_LAYER);   // the shadow pass also sees the shadow-only proxies
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 1.2;
  scene.add(hemi, sun, sun.target);
}

let DPR_IN = 1;
function resize(w, h, dpr) {
  if (!renderer) return;
  VW = w; VH = h; DPR_IN = dpr;
  renderer.setPixelRatio(Math.min(dpr, QUAL.levels[QUAL.level][0]));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

// ------------------------------------------------------------------ adaptive quality
// If the device can't keep up, step down: first shadows refresh every other frame, then the render
// resolution drops a notch at a time. It steps back up when there's headroom. Nothing in the
// game changes, only how sharp it is. If going all the way down doesn't help (e.g. a phone in Low
// Power Mode, which caps the frame rate) it goes back to full quality and stops trying for a while.
const QUAL = {
  // [max pixel ratio, shadow map refreshed every N frames]
  levels: MOBILE ? [[1.5, 1], [1.5, 2], [1.25, 2], [1.1, 2], [1, 3]] : [[2, 1], [2, 2], [1.5, 2], [1.25, 2], [1, 3]],
  level: 0, n: 0, sum: 0, t0: 0, last: 0, changedAt: 0, startAvg: 0, wentUp: false, holdDownUntil: 0, holdUpUntil: 0, frameN: 0,
};
function setQuality(l) {
  QUAL.level = l;
  renderer.setPixelRatio(Math.min(DPR_IN, QUAL.levels[l][0]));
  renderer.setSize(VW, VH, false);
}
function qualityTick() {
  const now = performance.now(), Q = QUAL;
  const ft = Q.last ? now - Q.last : 0;
  Q.last = now;
  if (!ft || ft > 250) { Q.n = 0; Q.sum = 0; Q.t0 = now; return; }   // tab was hidden, or a one-off stall
  Q.n++; Q.sum += ft;
  if (now - Q.t0 < 2000) return;
  const avg = Q.sum / Q.n;
  Q.n = 0; Q.sum = 0; Q.t0 = now;
  if (now - Q.changedAt < 2500) return;                                   // let a change settle first
  const top = Q.levels.length - 1;
  if (avg > 21) {
    if (Q.wentUp) { Q.wentUp = false; setQuality(Q.level + 1); Q.changedAt = now; Q.holdUpUntil = now + 45000; return; }   // couldn't hold it
    if (Q.level === 0) { if (now < Q.holdDownUntil) return; Q.startAvg = avg; }
    if (Q.level < top) { setQuality(Q.level + 1); Q.changedAt = now; return; }
    // all the way down and no real gain: the frame rate is capped elsewhere (e.g. Low Power Mode),
    // so don't pay for it in looks; try again in a few minutes
    if (avg > Q.startAvg * 0.88) { setQuality(0); Q.changedAt = now; Q.holdDownUntil = now + 300000; }
    return;
  }
  Q.wentUp = false;
  if (avg < 17.6 && Q.level > 0 && now > Q.holdUpUntil && now - Q.changedAt > 8000) { setQuality(Q.level - 1); Q.changedAt = now; Q.wentUp = true; }
}

// Shadows only need to cover what's on screen (plus a margin for things just off it whose
// shadows fall into view). A tight box means fewer objects in the shadow pass and sharper shadows.
const shRay = new THREE.Vector3(), shPts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const shM = new THREE.Matrix4(), shUp = new THREE.Vector3(0, 1, 0), shDir = new THREE.Vector3(-520, 1400, -760);
function fitShadows(tx, ty, tz) {
  QUAL.frameN++;
  if (QUAL.frameN % QUAL.levels[QUAL.level][1] !== 0) return;
  sun.position.set(tx + shDir.x, ty + shDir.y, tz + shDir.z);
  sun.target.position.set(tx, ty, tz);
  sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
  // the screen's corners, down on the ground
  const cp = camera.position;
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y], i) => {
    shRay.set(x, y, 0.5).unproject(camera).sub(cp).normalize();
    const t = shRay.y < -0.05 ? (ty - cp.y) / shRay.y : 6000;
    shPts[i].copy(cp).addScaledVector(shRay, Math.min(t, 6000));
  });
  // into the light's view
  shM.lookAt(sun.position, sun.target.position, shUp).setPosition(sun.position).invert();
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const p of shPts) { p.applyMatrix4(shM); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  // margin for tall things just off screen; sizes snap to 50 so the box isn't resized every frame
  const M = 170, q = v => Math.ceil(v / 50) * 50, cap = 1000;   // cap: never bigger than the old fixed box
  const sc = sun.shadow.camera;
  const L = -Math.min(cap, q(-x0 + M)), R = Math.min(cap, q(x1 + M)), B = -Math.min(cap, q(-y0 + M)), T = Math.min(cap, q(y1 + M));
  if (sc.left !== L || sc.right !== R || sc.top !== T || sc.bottom !== B) { sc.left = L; sc.right = R; sc.top = T; sc.bottom = B; sc.updateProjectionMatrix(); }
  renderer.shadowMap.needsUpdate = true;
}

// Shadow-only proxies: everything in a static group that casts a shadow, merged into one mesh
// that only the shadow pass sees (layer 1). A building's dozen shadow draws become one.
// Parts that move on their own (doors: userData.dyn) keep their own shadows.
const SHADOW_LAYER = 1;
const proxyMats = new Map();
function proxyMat(side) {
  let m = proxyMats.get(side);
  if (!m) { m = new THREE.MeshBasicMaterial({ side, colorWrite: false }); m.userData.keep = true; proxyMats.set(side, m); }
  return m;
}
const pxInv = new THREE.Matrix4(), pxRel = new THREE.Matrix4();
function shadowProxy(group, old) {
  dropProxy(group, old);
  group.updateMatrixWorld(true);
  pxInv.copy(group.matrixWorld).invert();
  // gather the casters, then copy their (transformed) triangles straight into one typed array per side
  const bySide = new Map();
  group.traverse(o => {
    if (!o.isMesh || o.userData.shProxy) return;
    for (let p = o; p && p !== group; p = p.parent) if (p.userData.dyn) return;
    if (o.castShadow) { o.userData.cast = true; o.castShadow = false; }
    if (!o.userData.cast) return;
    const side = (Array.isArray(o.material) ? o.material[0] : o.material).side;
    let e = bySide.get(side);
    if (!e) bySide.set(side, (e = { list: [], n: 0 }));
    const g = o.geometry;
    e.list.push(o); e.n += g.index ? g.index.count : g.attributes.position.count;
  });
  const out = [];
  for (const [side, e] of bySide) {
    const arr = new Float32Array(e.n * 3);
    let k = 0;
    for (const o of e.list) {
      const m = pxRel.multiplyMatrices(pxInv, o.matrixWorld).elements, g = o.geometry, P = g.attributes.position.array, I = g.index ? g.index.array : null;
      const n = I ? I.length : P.length / 3;
      for (let i = 0; i < n; i++) {
        const j = (I ? I[i] : i) * 3, x = P[j], y = P[j + 1], z = P[j + 2];
        arr[k++] = m[0] * x + m[4] * y + m[8] * z + m[12];
        arr[k++] = m[1] * x + m[5] * y + m[9] * z + m[13];
        arr[k++] = m[2] * x + m[6] * y + m[10] * z + m[14];
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));   // depth-only: no normals or uvs needed
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, proxyMat(side));
    m.layers.set(SHADOW_LAYER); m.castShadow = true; m.userData.shProxy = true;
    group.add(m); out.push(m);
  }
  // one side is the norm; a group with mixed sides gets one proxy per side
  if (out.length > 1) { const holder = new THREE.Group(); holder.userData.shProxy = true; for (const m of out) holder.add(m); group.add(holder); holder.layers.set(SHADOW_LAYER); return holder; }
  return out[0] || null;
}
function setProxyShadow(px, on) { if (!px) return; if (px.isMesh) px.castShadow = on; else px.children.forEach(m => { m.castShadow = on; }); }
function dropProxy(group, px) {
  if (!px) return;
  group.remove(px);
  px.traverse(m => { if (m.geometry) m.geometry.dispose(); });
}

// ------------------------------------------------------------------ helpers
function tex(cv, rx = 1, ry = 1) {
  let base = texCache.get(cv);
  if (!base) {
    base = new THREE.CanvasTexture(cv);
    base.colorSpace = THREE.SRGBColorSpace;
    base.wrapS = base.wrapT = THREE.RepeatWrapping;
    base.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    texCache.set(cv, base);
  }
  if (rx === 1 && ry === 1) return base;
  const t = base.clone();
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}
const lam = (o) => new THREE.MeshLambertMaterial(o);
const col = c => new THREE.Color(c);

// a box whose texture repeats every pu x pv world units on each face
function box(w, h, d, pu = 64, pv = pu) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i;
    uv.setXY(k, uv.getX(k) * dims[f][0] / pu, uv.getY(k) * dims[f][1] / pv);
  }
  return g;
}

function disposeTree(obj) {
  obj.traverse(o => {
    if (o.geometry && !o.geometry.userData.keep) o.geometry.dispose();
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) if (!m.userData.keep) m.dispose();
  });
}

// ------------------------------------------------------------------ shader patches
// The zone (the safe circle, the next circle and the blue outside) is painted onto the ground itself,
// so it follows the hills. zoneU is shared by every patched material.
const zoneU = { zc: { value: new THREE.Vector3(0, 0, 1e5) }, zt: { value: new THREE.Vector3(0, 0, -1) }, uTime: { value: 0 } };
const WORLD_VS = `{ vec4 zw4 = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  zw4 = instanceMatrix * zw4;
#endif
  zw4 = modelMatrix * zw4; vZW = zw4.xyz;
#ifdef WORLD_UV
  vec3 wn = normal;
#ifdef USE_INSTANCING
  wn = mat3(instanceMatrix) * wn;
#endif
  wn = normalize(mat3(modelMatrix) * wn);
  vMapUv = (abs(wn.y) > 0.5 ? vec2(zw4.x, zw4.z) : abs(wn.x) > abs(wn.z) ? vec2(zw4.z, zw4.y) : vec2(zw4.x, zw4.y)) / uvTile;
#endif
}`;
const ZONE_FS = `{ float zd = distance(vZW.xz, zc.xy);
  if (zd > zc.z) gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.3, 0.38, 1.0), 0.32);
  if (abs(zd - zc.z) < 6.0) gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.62, 0.7, 1.0), 0.9);
  if (zt.z > 0.0) { float dd = distance(vZW.xz, zt.xy); float an = atan(vZW.z - zt.y, vZW.x - zt.x);
    if (abs(dd - zt.z) < 4.0 && fract(an * zt.z / 60.0) < 0.55) gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), 0.85); } }`;
// o.zone: tint with the zone; o.uv: [u, v] world-space texture tiling (for instanced boxes of any size);
// o.detail: { tex, W } a whole-map overlay mixed over the texture; o.water: the river shader
function patch(mat, o) {
  const key = (o.zone ? 'z' : '') + (o.uv ? 'u' : '') + (o.detail ? 'd' : '') + (o.water ? 'w' : '');
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, zoneU);
    let vp = 'varying vec3 vZW;\n', fp = 'varying vec3 vZW;\nuniform vec3 zc;\nuniform vec3 zt;\nuniform float uTime;\n';
    if (o.uv) { sh.defines = Object.assign(sh.defines || {}, { WORLD_UV: '' }); vp += 'uniform vec2 uvTile;\n'; sh.uniforms.uvTile = { value: new THREE.Vector2(o.uv[0], o.uv[1]) }; }
    if (o.detail) { fp += 'uniform sampler2D detailMap;\nuniform float mapW;\n'; sh.uniforms.detailMap = { value: o.detail.tex }; sh.uniforms.mapW = { value: o.detail.W }; }
    if (o.water) {
      vp += 'attribute vec3 wuv;\nvarying vec3 vWuv;\n'; fp += 'varying vec3 vWuv;\nuniform vec3 deep;\nuniform vec3 shallow;\n';
      sh.uniforms.deep = { value: col(o.water[0]) }; sh.uniforms.shallow = { value: col(o.water[1]) };
    }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + vp)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + WORLD_VS + (o.water ? '\nvWuv = wuv;' : ''));
    let fs = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + fp);
    if (o.detail) fs = fs.replace('#include <map_fragment>', '#include <map_fragment>\n{ vec4 dt = texture2D(detailMap, vZW.xz / mapW); diffuseColor.rgb = mix(diffuseColor.rgb, dt.rgb, dt.a); }');
    if (o.water) fs = fs.replace('#include <color_fragment>', `#include <color_fragment>
      { float e = abs(vWuv.x * 2.0 - 1.0), f = vWuv.z, v = vWuv.y;
        vec3 c = mix(deep, shallow, max(smoothstep(0.45, 1.0, e), f * 0.8));
        float r1 = sin(v * 5.0 - uTime * 1.7 + sin(vWuv.x * 9.0 + v) * 0.9) * sin(v * 2.1 + uTime * 0.8 + vWuv.x * 5.0);
        c += smoothstep(0.7, 1.0, r1) * 0.16;
        c = mix(c, vec3(0.92, 0.96, 1.0), smoothstep(0.86, 1.0, e) * 0.45);
        diffuseColor.rgb = c; diffuseColor.a = mix(0.9, 0.62, f) * mix(1.0, 0.75, smoothstep(0.8, 1.0, e)); }`);
    if (o.zone) fs = fs.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' + ZONE_FS);
    sh.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => 'dz-' + key + (o.uv ? o.uv.join('x') : '');
  return mat;
}

// Instanced props with a "ghost" twin: props between the camera and you turn see-through.
class Inst {
  constructor(geo, mat, n, cast = true) {
    this.mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    this.mesh.count = 0;
    this.mesh.castShadow = cast; this.mesh.receiveShadow = true;
    const gm = mat.clone(); gm.transparent = true; gm.opacity = 0.28; gm.depthWrite = false;
    if (mat.onBeforeCompile) { gm.onBeforeCompile = mat.onBeforeCompile; gm.customProgramCacheKey = mat.customProgramCacheKey; }
    this.ghost = new THREE.InstancedMesh(geo, gm, Math.max(1, n));
    // an empty ghost still costs a draw call (three.js issues it with zero instances): hide it until used
    this.ghost.count = 0; this.ghost.frustumCulled = false; this.ghost.visible = false;
    this.mats = []; this.cols = []; this.owner = [];
    this.ghosted = new Set();
  }
  add(m, owner, c) {
    const i = this.mesh.count++;
    this.mesh.setMatrixAt(i, m);
    this.mats.push(m.clone()); this.owner.push(owner);
    if (c) { this.mesh.setColorAt(i, c); this.cols.push(c.clone()); }
  }
  done() {
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.computeBoundingSphere();
    this.byOwner = new Map();
    this.owner.forEach((o, i) => { if (!this.byOwner.has(o)) this.byOwner.set(o, []); this.byOwner.get(o).push(i); });
  }
  setGhosts(owners) {
    let n = 0;
    for (const o of owners) if (this.byOwner.has(o)) n++;
    let changed = n !== this.ghosted.size;
    if (!changed) for (const o of this.ghosted) if (!owners.has(o)) { changed = true; break; }
    if (!changed) return;
    for (const o of this.ghosted) for (const i of this.byOwner.get(o) || []) this.mesh.setMatrixAt(i, this.mats[i]);
    let j = 0;
    const now = new Set();
    for (const o of owners) {
      const list = this.byOwner.get(o);
      if (!list) continue;
      now.add(o);
      for (const i of list) {
        this.mesh.setMatrixAt(i, ZERO);
        this.ghost.setMatrixAt(j, this.mats[i]);
        if (this.cols.length) this.ghost.setColorAt(j, this.cols[i]);
        j++;
      }
    }
    this.ghost.count = j;
    this.ghost.visible = j > 0;
    this.ghost.instanceMatrix.needsUpdate = true;
    if (this.ghost.instanceColor) this.ghost.instanceColor.needsUpdate = true;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.ghosted = now;
  }
}
// the same, split into map chunks so the GPU only draws the props near the camera
class Chunked {
  constructor(geo, mat, cast = true) { this.geo = geo; this.mat = mat; this.cast = cast; this.parts = new Map(); this.list = []; }
  add(m, owner, c) {
    const k = Math.floor(m.elements[12] / VCH) + ',' + Math.floor(m.elements[14] / VCH);
    let a = this.parts.get(k);
    if (!a) this.parts.set(k, (a = []));
    a.push([m, owner, c]);
  }
  done(root) {
    for (const items of this.parts.values()) {
      const it = new Inst(this.geo, this.mat, items.length, this.cast);
      for (const [m, o, c] of items) it.add(m, o, c);
      it.done();
      root.add(it.mesh, it.ghost);
      this.list.push(it);
    }
    this.parts = null;
  }
  setGhosts(owners) { for (const it of this.list) it.setGhosts(owners); }
}
const M4 = (x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(tmpV.set(x, y, z), tmpQ.setFromEuler(tmpE.set(rx, ry, rz)), tmpS.set(sx, sy, sz));

// ------------------------------------------------------------------ per-biome 3D props
const PROPS = {
  forest: { canopy: [0x2f7a2a, 0x3a8a33, 0x2a6e28, 0x468f38], trunk: 0x5a3d26, rock: 0x9a9ea6, bush: [0x3a8a33, 0x2f7a2a], kind: 'leafy',
    sky: 0xe6f0ff, groundLight: 0x4a5a3a, sunCol: 0xfff1dc, bank: [1.12, 0.98, 0.72], steep: [1.05, 1.0, 0.85] },
  autumn: { canopy: [0xc0541c, 0xd08a1e, 0xa83c16, 0xd9a52a, 0x4f8a34], trunk: 0x4e3420, rock: 0x9a9690, bush: [0xb5602a, 0xb8962e], kind: 'leafy',
    sky: 0xfff0dc, groundLight: 0x5a4a2a, sunCol: 0xffe2b8, bank: [1.0, 0.9, 0.7], steep: [0.95, 0.92, 0.85] },
  desert: { canopy: [0x4f7d2e, 0x5a8a34], trunk: 0x8a6a42, rock: 0xc8946a, bush: [0x8f8550, 0x7d8a4c], kind: 'palm',
    sky: 0xfff4e0, groundLight: 0x8a6a40, sunCol: 0xfff0cc, bank: [0.82, 0.78, 0.66], steep: [1.05, 0.92, 0.8] },
  snow: { canopy: [0x24503a, 0x2a5a42], trunk: 0x4a3626, rock: 0xb3bdc8, bush: [0xe8eef4, 0xd8e2ea], kind: 'pine',
    sky: 0xeaf2ff, groundLight: 0x8494a8, sunCol: 0xf4f8ff, bank: [0.72, 0.7, 0.66], steep: [0.86, 0.88, 0.92] },
};
const CAR_COLS = [0xc0392b, 0x2e86de, 0xf1c40f, 0xecf0f1, 0x27ae60, 0x34495e];
const CONT_COLS = [0xb0402e, 0x2e6db0, 0x3d8a4c, 0xd08a2a];

const geoCache = {};
function keepGeo(name, make) {
  if (!geoCache[name]) { geoCache[name] = make(); geoCache[name].userData.keep = true; }
  return geoCache[name];
}
function frondGeo() {
  return keepGeo('frond', () => {
    // a drooping leaf from the crown outward along +x
    const segs = 6, g = new THREE.BufferGeometry(), pos = [], idx = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, x = t * 1, y = -t * t * 0.55, w = Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.05)) * 0.16;
      pos.push(x, y, -w, x, y + 0.04, 0, x, y, w);
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 3, b = a + 3;
      idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  });
}
const unitBox = () => keepGeo('ubox', () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));   // base at y = 0
const unitCyl = () => keepGeo('ucyl', () => new THREE.CylinderGeometry(1, 1, 1, 12));

// ------------------------------------------------------------------ heights
const groundY = (x, y) => (world ? S.groundAt(world.map, x, y) : 0);
// where feet go: bridge decks, else the ground
function standY(x, y) {
  if (!world) return 0;
  if (world.map.bridges.length && S.onBridge(world.map, x, y)) return S.BRIDGE_Y;
  return S.groundAt(world.map, x, y);
}

// a strip along a polyline: returns positions/uvs for a ribbon of half-width hw (per point via fn)
function ribbon(pts, hwOf, yOf, vScale, extra) {
  const pos = [], uv = [], idx = [], ex = [];
  let v = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const l = Math.sqrt(dx * dx + dy * dy) || 1; dx /= l; dy /= l;
    if (i > 0) v += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) / vScale;
    const hw = hwOf(p, i), nx = -dy * hw, ny = dx * hw;
    const lx = p[0] + nx, ly = p[1] + ny, rx = p[0] - nx, ry = p[1] - ny;
    pos.push(lx, yOf(lx, ly, p), ly, rx, yOf(rx, ry, p), ry);
    uv.push(0, v, 1, v);
    if (extra) ex.push(...extra(p, 0, v), ...extra(p, 1, v));
    if (i > 0) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
  }
  return { pos, uv, idx, ex };
}
function mergeRibbons(list, withEx) {
  const pos = [], uv = [], idx = [], ex = [];
  for (const r of list) {
    const base = pos.length / 3;
    pos.push(...r.pos); uv.push(...r.uv); if (withEx) ex.push(...r.ex);
    for (const i of r.idx) idx.push(i + base);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (withEx) g.setAttribute('wuv', new THREE.Float32BufferAttribute(ex, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// split a polyline so no step is longer than step (ribbons then hug the terrain)
function resample(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(d / step));
    for (let k = 1; k <= n; k++) { const t = k / n; out.push(b.length > 2 ? [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, t < 0.5 ? a[3] : b[3]] : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}

// ------------------------------------------------------------------ map building
function setMap(map, deco) {
  clearMap();
  S.buildHeights(map);
  const B = deco.B, X = deco.X, P = PROPS[deco.biome] || PROPS.forest, R = S.mulberry32(map.seed ^ 0x2545f491);
  const root = new THREE.Group();
  world = { map, deco, root, P, chars: new Map(), vehs: new Map(), items: new Map(), smokes: [], drops: [], cut: [], roofs: [], doors: [], t: 0,
    wallMesh: [], winParts: [], doorByIdx: [], barrelMesh: [], debris: [], headers: [], camY: 0, ghostInst: [], tall: [] };
  scene.add(root);
  scene.background = col(B.edge);
  scene.fog = new THREE.Fog(col(B.edge), 2600, 5600);
  hemi.color.set(P.sky); hemi.groundColor.set(P.groundLight);
  sun.color.set(P.sunCol);
  const W = map.W;

  // ---- terrain: chunks of a height grid, tinted at the river banks and on steep slopes
  const dc = document.createElement('canvas'), DN = MOBILE ? 1024 : 2048, dk = DN / W;
  dc.width = dc.height = DN;
  const dg = dc.getContext('2d');
  dg.scale(dk, dk);
  for (const t of map.towns) {
    const gr = dg.createRadialGradient(t.x, t.y, t.r * 0.2, t.x, t.y, t.r * 1.05);
    gr.addColorStop(0, 'rgba(128,112,84,0.28)'); gr.addColorStop(1, 'rgba(128,112,84,0)');
    dg.fillStyle = gr; dg.beginPath(); dg.arc(t.x, t.y, t.r * 1.05, 0, TAU); dg.fill();
  }
  for (const d of deco.dirt) { dg.globalAlpha = 0.85; dg.drawImage(B.dirt[d.v], d.x - d.s / 2, d.y - d.s / 2, d.s, d.s); }
  dg.globalAlpha = 1;
  const detail = new THREE.CanvasTexture(dc); detail.colorSpace = THREE.SRGBColorSpace;
  const groundT = tex(B.ground);
  const terrM = patch(lam({ map: groundT, vertexColors: true }), { zone: 1, detail: { tex: detail, W } });
  const H = map.hgt, HN = map.hgN, HG = S.HG, per = CH / HG;
  const hAt = (i, j) => H[Math.min(HN - 1, Math.max(0, j)) * HN + Math.min(HN - 1, Math.max(0, i))];
  // cheap smooth noise so the grass doesn't look tiled
  const nz = S.mulberry32(map.seed ^ 0x77), NG = 24, nv = new Float32Array((NG + 1) * (NG + 1)).map(() => nz());
  const noise = (x, y) => {
    const fx = x / W * NG, fy = y / W * NG, i = Math.min(NG - 1, fx | 0), j = Math.min(NG - 1, fy | 0), u = fx - i, v = fy - j;
    const a = nv[j * (NG + 1) + i], b = nv[j * (NG + 1) + i + 1], c = nv[(j + 1) * (NG + 1) + i], d = nv[(j + 1) * (NG + 1) + i + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  for (let cj = 0; cj < W / CH; cj++) for (let ci = 0; ci < W / CH; ci++) {
    const pos = [], nor = [], uv = [], colr = [], idx = [];
    for (let j = 0; j <= per; j++) for (let i = 0; i <= per; i++) {
      const gi = ci * per + i, gj = cj * per + j, x = gi * HG, z = gj * HG, h = hAt(gi, gj);
      pos.push(x, h, z);
      const nx = hAt(gi - 1, gj) - hAt(gi + 1, gj), nzv = hAt(gi, gj - 1) - hAt(gi, gj + 1), ny = 2 * HG, l = Math.hypot(nx, ny, nzv);
      nor.push(nx / l, ny / l, nzv / l);
      uv.push(x / 256, z / 256);
      const n = 0.93 + noise(x, z) * 0.12, steep = Math.min(1, Math.max(0, (0.97 - ny / l) * 9)), lift = 1 + Math.max(0, h) / 900;
      const bank = Math.min(1, Math.max(0, -h / 4));
      let r = n * lift, g = n * lift, b = n * lift;
      r *= 1 + (P.steep[0] - 1) * steep; g *= 1 + (P.steep[1] - 1) * steep; b *= 1 + (P.steep[2] - 1) * steep;
      r += (P.bank[0] * n - r) * bank; g += (P.bank[1] * n - g) * bank; b += (P.bank[2] * n - b) * bank;
      colr.push(r, g, b);
    }
    for (let j = 0; j < per; j++) for (let i = 0; i < per; i++) {
      const a = j * (per + 1) + i, b = a + 1, c = a + per + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, terrM); m.receiveShadow = true;
    root.add(m);
  }
  // beyond the map edge
  const outerM = lam({ color: col(B.edge) });
  for (const [x, z, w, d] of [[W / 2, -W, W * 5, W * 2], [W / 2, W * 2, W * 5, W * 2], [-W, W / 2, W * 2, W], [W * 2, W / 2, W * 2, W]]) {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, d), outerM);
    o.rotation.x = -Math.PI / 2; o.position.set(x, -0.6, z); root.add(o);
  }
  const rimM = lam({ color: 0x000000, transparent: true, opacity: 0.35 });
  for (const [x, z, w, d] of [[W / 2, -8, W + 32, 16], [W / 2, W + 8, W + 32, 16], [-8, W / 2, 16, W], [W + 8, W / 2, 16, W]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 4, d), rimM); m.position.set(x, 2, z); root.add(m);
  }

  // ---- rivers: flowing water ribbons in the carved channels
  if (map.rivers.length) {
    map.rivers.forEach((rv, ri) => {
      const pts = resample(rv.pts, 40);
      const rb = ribbon(pts, p => p[2] + 12, () => S.WATER_Y - ri * 0.35, 220, (p, side) => [side, 0, p[3] ? 1 : 0]);
      const g = mergeRibbons([rb], true);
      // wuv.y = distance along (for the ripples)
      const ex = g.attributes.wuv, uvA = g.attributes.uv;
      for (let i = 0; i < ex.count; i++) ex.setY(i, uvA.getY(i));
      const wm = patch(lam({ color: 0xffffff, transparent: true, depthWrite: false }), { zone: 1, water: X.water });
      const m = new THREE.Mesh(g, wm); m.renderOrder = 1; m.receiveShadow = true;
      root.add(m);
    });
  }
  // bridges: a deck with a road on it, beams and piers into the water
  const concT = tex(ART.concreteTile);
  for (const b of map.bridges) {
    const L = b.horiz ? b.w : b.h, Wd = b.horiz ? b.h : b.w, cx = b.x + b.w / 2, cz = b.y + b.h / 2;
    const g = new THREE.Group();
    const deck = new THREE.Mesh(box(L + 30, 9, Wd, 128), [lam({ map: concT }), lam({ map: concT }), lam({ map: tex(ART.roadTile, 1, (L + 30) / 256) }), lam({ map: concT }), lam({ map: concT }), lam({ map: concT })]);
    // the road texture runs along v: lay the top face's uv across the deck
    const uvA = deck.geometry.attributes.uv;
    for (let i = 8; i < 12; i++) { const u = uvA.getX(i), v = uvA.getY(i); uvA.setXY(i, v > 0.5 ? 1 : 0, u > 0.01 ? 1 : 0); }
    deck.position.y = S.BRIDGE_Y - 4.5; deck.castShadow = deck.receiveShadow = true; g.add(deck);
    for (const s of [-1, 1]) { const beam = new THREE.Mesh(box(L + 30, 10, 8, 128), lam({ map: concT, color: 0xb8b4ac })); beam.position.set(0, S.BRIDGE_Y - 12, s * (Wd / 2 - 6)); beam.castShadow = true; g.add(beam); }
    const np = Math.max(1, Math.round(L / 170));
    for (let k = 1; k <= np; k++) {
      const u = -L / 2 + (k * L) / (np + 1);
      const pier = new THREE.Mesh(box(18, 46, Wd - 12, 64), lam({ map: concT, color: 0xa8a49c })); pier.position.set(u, -26, 0); pier.castShadow = true; g.add(pier);
    }
    g.position.set(cx, 0, cz);
    if (!b.horiz) g.rotation.y = Math.PI / 2;
    root.add(g);
    shadowProxy(g);
  }

  // ---- roads: ribbons that follow the ground
  const roadSets = { paved: [], street: [], dirt: [] };
  for (const r of map.roads) {
    const pts = resample(r.pts, 26), hw = r.w / 2;
    roadSets[r.k === 'dirt' ? 'dirt' : r.street ? 'street' : 'paved'].push(ribbon(pts, () => hw, (x, y) => standY(x, y) + 0.9, 256));
  }
  const roadTex = { paved: tex(ART.roadTile), street: tex(ART.streetTile), dirt: tex(X.dirtRoad) };
  for (const k of ['dirt', 'paved', 'street']) {
    if (!roadSets[k].length) continue;
    const m = new THREE.Mesh(mergeRibbons(roadSets[k]), patch(lam({ map: roadTex[k], transparent: k === 'dirt', depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), { zone: 1 }));
    m.receiveShadow = true; m.renderOrder = k === 'dirt' ? 1 : k === 'paved' ? 2 : 3;
    root.add(m);
  }

  // ---- fields: wheat, corn and the base's concrete pad
  const cropT = tex(X.wheat);
  const cornIn = new Chunked(unitBox(), patch(lam({ map: tex(cornCanvas(X)) }), { uv: [48, 64] }));
  const cornTop = new Chunked(unitBox(), lam({ color: col(X.cornTop) }), false);
  world.corn = [];
  for (const f of map.fields) {
    const pad = f.k === 'pad';
    const t = pad ? concT : cropT;
    const mat = patch(lam({ map: t, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), { zone: 1, uv: pad ? [128, 128] : [96, 96] });
    if (f.k === 'corn') mat.color = col(0x8a7a5a);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(f.w, f.h), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(f.x + f.w / 2, groundY(f.x + f.w / 2, f.y + f.h / 2) + 0.5, f.y + f.h / 2); m.receiveShadow = true;
    root.add(m);
    if (f.k === 'corn') {
      // rows of corn along the long side, in short pieces so the bit you're standing in can turn see-through
      const along = f.w >= f.h, L = along ? f.w : f.h, D = along ? f.h : f.w, SEG = 140;
      for (let d = 22; d < D - 10; d += 38) for (let a = 12; a < L - 12; a += SEG) {
        const len = Math.min(SEG - 10, L - 12 - a), cx = along ? f.x + a + len / 2 : f.x + d, cz = along ? f.y + d : f.y + a + len / 2;
        const owner = world.corn.length, hgt = 56 + R() * 8, y0 = groundY(cx, cz);
        world.corn.push({ x: cx, y: cz, hx: along ? len / 2 : 9, hy: along ? 9 : len / 2 });
        cornIn.add(M4(cx, y0, cz, along ? len : 18, hgt, along ? 18 : len), owner);
        cornTop.add(M4(cx, y0 + hgt, cz, along ? len - 6 : 10, 6, along ? 10 : len - 6), owner);
      }
    }
  }
  cornIn.done(root); cornTop.done(root);
  world.ghostCorn = [cornIn, cornTop];

  // ---- buildings
  const brick = tex(ART.brickTile), plank = tex(ART.woodTile);
  const faceSet = (side, top) => [side, side, top, side, side, side];
  const MATS = {
    brick: { m: faceSet(lam({ map: brick }), lam({ color: 0x4d4540 })), pu: 32, pv: 16 },
    wood: { m: faceSet(lam({ map: plank }), lam({ color: 0x5a3e26 })), pu: 128, pv: 128 },
    barn: { m: faceSet(lam({ map: tex(ART.redPlankTile) }), lam({ color: 0x4a2a20 })), pu: 64, pv: 64 },
    plaster: { m: faceSet(lam({ map: tex(ART.plasterTile) }), lam({ color: 0x8a8070 })), pu: 64, pv: 64 },
    metal: { m: faceSet(lam({ map: tex(ART.metalTile) }), lam({ color: 0x5a6066 })), pu: 64, pv: 64 },
    conc: { m: faceSet(lam({ map: concT, color: 0xcfd2c4 }), lam({ color: 0x6a6c64 })), pu: 128, pv: 128 },
    stone: { m: faceSet(lam({ map: tex(ART.stoneTile) }), lam({ color: 0x6a665e })), pu: 64, pv: 64 },
  };
  const bMat = b => !b ? MATS.brick : b.ruin ? MATS.stone : b.kind === 'barn' ? MATS.barn : b.kind === 'hangar' || b.kind === 'warehouse' ? MATS.metal : b.mil ? MATS.conc : b.kind === 'shop' ? MATS.plaster : b.wood ? MATS.wood : MATS.brick;
  const glassM = new THREE.MeshLambertMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0.35, depthWrite: false });
  const frameM = lam({ color: 0x6b6560 });
  const doorM = lam({ color: 0x9b6a40 }), knobM = lam({ color: 0xe0c068 });
  const groups = map.buildings.map(() => { const gr = new THREE.Group(); root.add(gr); return gr; });
  const loose = new THREE.Group(); root.add(loose);
  const wallBox = (x, y0, z, w, h, d, parent, ms) => {
    const m = new THREE.Mesh(mergeBoxes([{ x: 0, y0: -h / 2, z: 0, w, h, d }], ms.pu, ms.pv, true), [ms.m[0], ms.m[2]]);
    m.position.set(x, y0 + h / 2, z); m.castShadow = m.receiveShadow = true; parent.add(m);
    return m;
  };
  const owned = r => (r.b != null && r.b >= 0 ? r.b : -1);
  // Buildings that can't be blown apart (everything but wooden ones) are merged into a few meshes each:
  // far fewer draw calls on phones. Breaking a window rebuilds that building's meshes.
  world.groups = groups; world.glassM = glassM; world.frameM = frameM; world.bparts = []; world.bmerged = []; world.winOf = [];
  const solid = bi => bi >= 0 && !map.buildings[bi].wood;
  const parts = bi => world.bparts[bi] || (world.bparts[bi] = { ms: bMat(map.buildings[bi]), boxes: [], wins: new Map() });
  map.walls.forEach((w, i) => {
    if (w.gone || (w.b == null || w.b < 0)) return;
    const b = map.buildings[w.b], h = w.k === 'ruin' ? w.hv : WALL_H;
    if (solid(w.b)) { parts(w.b).boxes.push({ x: w.x + w.w / 2, y0: 0, z: w.y + w.h / 2, w: w.w, h, d: w.h }); return; }
    world.wallMesh[i] = wallBox(w.x + w.w / 2, 0, w.y + w.h / 2, w.w, h, w.h, groups[w.b], bMat(b));
  });
  map.windows.forEach((w, i) => {
    const bi = owned(w), b = map.buildings[bi], gr = groups[bi] || loose, cx = w.x + w.w / 2, cz = w.y + w.h / 2, horiz = w.w > w.h, ms = bMat(b);
    if (solid(bi)) {
      const P = parts(bi);
      P.boxes.push({ x: cx, y0: HEAD_H, z: cz, w: w.w, h: WALL_H - HEAD_H, d: w.h });
      if (!w.broken) {
        P.wins.set(i, {
          sill: { x: cx, y0: 0, z: cz, w: w.w, h: SILL_H, d: w.h },
          pane: { x: cx, y0: SILL_H, z: cz, w: horiz ? w.w : 3, h: HEAD_H - SILL_H, d: horiz ? 3 : w.h },
          frame: { x: cx, y0: SILL_H, z: cz, w: horiz ? 4 : w.w + 2, h: HEAD_H - SILL_H, d: horiz ? w.h + 2 : 4 },
        });
        world.winOf[i] = bi;
      }
      return;
    }
    world.headers.push({ r: w, m: wallBox(cx, HEAD_H, cz, w.w, WALL_H - HEAD_H, w.h, gr, ms) });
    if (w.broken) return;
    const sill = wallBox(cx, 0, cz, w.w, SILL_H, w.h, gr, ms);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(horiz ? w.w : 3, HEAD_H - SILL_H, horiz ? 3 : w.h), glassM);
    pane.position.set(cx, (SILL_H + HEAD_H) / 2, cz); gr.add(pane);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(horiz ? 4 : w.w + 2, HEAD_H - SILL_H, horiz ? w.h + 2 : 4), frameM);
    fr.position.set(cx, (SILL_H + HEAD_H) / 2, cz); gr.add(fr);
    world.winParts[i] = [sill, pane, fr];
  });
  map.doors.forEach((d, i) => {
    const bi = owned(d), b = map.buildings[bi], gr = groups[bi] || loose, len = d.horiz ? d.w : d.h;
    if (!(b && b.ruin)) {
      if (solid(bi)) parts(bi).boxes.push({ x: d.x + d.w / 2, y0: DOOR_H, z: d.y + d.h / 2, w: d.w, h: WALL_H - DOOR_H, d: d.h });
      else world.headers.push({ r: d, m: wallBox(d.x + d.w / 2, DOOR_H, d.y + d.h / 2, d.w, WALL_H - DOOR_H, d.h, gr, bMat(b)) });
    }
    if (d.broken) return;
    const pivot = new THREE.Group();
    pivot.position.set(d.x + (d.horiz ? 0 : d.w / 2), 0, d.y + (d.horiz ? d.h / 2 : 0));
    const leafM = doorM.clone();
    if (b && (b.mil || b.kind === 'warehouse' || b.kind === 'hangar')) leafM.color.setHex(0x6a7266);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(len, DOOR_H - 2, 7), leafM);
    leaf.position.set(len / 2, DOOR_H / 2, 0); leaf.castShadow = leaf.receiveShadow = true;
    if (!MOBILE) {
      const knob = new THREE.Mesh(keepGeo('knob', () => new THREE.SphereGeometry(2.6, 8, 6)), knobM);
      knob.position.set(len * 0.8, DOOR_H * 0.5, 5); leaf.add(knob);
      const knob2 = knob.clone(); knob2.position.z = -5; leaf.add(knob2);
    }
    pivot.add(leaf); gr.add(pivot);
    // a door at rest is part of its building's shadow proxy; while it swings it casts its own
    pivot.userData.dyn = bi < 0;
    const closed = d.horiz ? 0 : -Math.PI / 2, open = d.horiz ? -Math.PI / 2 : 0;
    pivot.rotation.y = d.open ? open : closed;
    const entry = { d, pivot, leaf, bi, closed, open, leafM, shake: 0, color: leafM.color.clone() };
    world.doors.push(entry);
    world.doorByIdx[i] = entry;
  });
  // joining mid-match: walls already blown out take their beams with them
  map.walls.forEach((wl, i) => { if (wl.gone && wl.b >= 0) dropBeams(i); });
  world.bparts.forEach((P, bi) => { if (P) rebuildBuilding(bi); });
  world.bsh = groups.map(g => shadowProxy(g));
  world.shDirty = new Set();

  // explosive barrels
  const barrelProto = makeBarrel();
  map.barrels.forEach((b, i) => {
    if (b.gone) return;
    const m = barrelProto.clone();
    m.position.set(b.x, groundY(b.x, b.y), b.y);
    m.rotation.y = ((b.x * 13 + b.y * 7) % 628) / 100;
    root.add(m);
    world.barrelMesh[i] = m;
  });
  const roofMs = B.roofs.map(c => tex(c));
  const floorT = { tile: [ART.tileFloor, 64], wood: [ART.woodTile, 128], conc: [ART.concreteTile, 128] };
  map.buildings.forEach((b, i) => {
    const look = deco.looks[i];
    const [fc, fs] = floorT[look.floor] || floorT.wood;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(b.w, b.h), patch(lam({ map: tex(fc, b.w / fs, b.h / fs) }), { zone: 1 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(b.x + b.w / 2, 0.8, b.y + b.h / 2); floor.receiveShadow = true;
    root.add(floor);
    world.cut.push({ b, group: groups[i], k: 1 });
    if (b.ruin) { world.roofs.push(null); return; }
    const roof = new THREE.Group(), mats = [];
    const L = Math.max(b.w, b.h), D = Math.min(b.w, b.h);
    if (b.kind === 'hangar') {
      // arched metal roof
      const rm = lam({ map: tex(ART.metalTile, L / 64, 3), color: 0xb4bcc2, transparent: true, side: THREE.DoubleSide });
      const arch = new THREE.Mesh(new THREE.CylinderGeometry(D / 2 + 6, D / 2 + 6, L + 10, 20, 1, false, 0, Math.PI), [rm, rm, rm]);
      arch.rotation.z = Math.PI / 2; arch.scale.set(0.55, 1, 1);
      if (b.h > b.w) arch.rotation.y = Math.PI / 2;
      arch.castShadow = arch.receiveShadow = true;
      roof.add(arch); mats.push(rm);
    } else if (b.mil || b.kind === 'shop' || b.kind === 'warehouse') {
      // flat roof with a low parapet
      const rm = lam({ color: b.kind === 'warehouse' ? 0x6e7276 : 0x5a5650, transparent: true });
      const pm = lam({ map: concT, color: b.mil ? 0xcfd2c4 : 0xd8ccb4, transparent: true });
      const slab = new THREE.Mesh(new THREE.BoxGeometry(b.w + 8, 6, b.h + 8), rm); slab.position.y = 3; slab.castShadow = slab.receiveShadow = true; roof.add(slab);
      for (const [x, z, w, d] of [[0, -b.h / 2 - 2, b.w + 12, 6], [0, b.h / 2 + 2, b.w + 12, 6], [-b.w / 2 - 2, 0, 6, b.h + 12], [b.w / 2 + 2, 0, 6, b.h + 12]]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(w, 14, d), pm); p.position.set(x, 9, z); p.castShadow = true; roof.add(p);
      }
      if (b.kind !== 'warehouse') {
        const ac = new THREE.Mesh(new THREE.BoxGeometry(34, 18, 26), lam({ color: 0x9aa0a4, transparent: true }));
        ac.position.set((look.roof % 2 ? 1 : -1) * b.w * 0.22, 15, b.h * 0.12); ac.castShadow = true; roof.add(ac); mats.push(ac.material);
      }
      mats.push(rm, pm);
    } else {
      const rt = roofMs[look.roof % roofMs.length];
      const roofMat = lam({ map: rt, transparent: true, opacity: 1 });
      const gableMat = lam({ map: bMat(b).m[0].map || brick, transparent: true, opacity: 1 });
      const rise = b.kind === 'barn' ? 78 : b.kind === 'hut' || b.kind === 'shed' ? 44 : ROOF_RISE;
      const rm = new THREE.Mesh(gableGeo(L + 16, D + 16, rise), [roofMat, gableMat]);
      if (b.w < b.h) rm.rotation.y = Math.PI / 2;
      rm.castShadow = true; rm.receiveShadow = true;
      roof.add(rm);
      if (look.chim) {
        const cx = 24 + look.chim[0] * (b.w - 74) - b.w / 2 + 13, cz = 24 + look.chim[1] * (b.h - 74) - b.h / 2 + 13;
        const ch = new THREE.Mesh(box(26, rise + 30, 26, 32, 16), gableMat);
        ch.position.set(cx, (rise + 30) / 2, cz); ch.castShadow = true; roof.add(ch);
      }
      mats.push(roofMat, gableMat);
    }
    roof.position.set(b.x + b.w / 2, WALL_H, b.y + b.h / 2);
    root.add(roof);
    world.roofs.push({ b, roof, mats, k: 1, sh: shadowProxy(roof) });
  });

  // ---- walls that aren't part of a building, fences, vehicles and props (instanced, chunked)
  const wallKinds = {};
  const kind = (key, geo, mat, cast = true) => wallKinds[key] || (wallKinds[key] = new Chunked(geo, mat, cast));
  const tallOwners = [];
  const concI = () => kind('conc', unitBox(), patch(lam({ map: concT, color: 0xd6d4cc }), { uv: [128, 128] }));
  const stoneI = () => kind('stone', unitBox(), patch(lam({ map: tex(ART.stoneTile) }), { uv: [64, 64] }));
  const plasterI = () => kind('plaster', unitBox(), patch(lam({ map: tex(ART.plasterTile) }), { uv: [64, 64] }));
  const sandI = () => kind('sand', unitBox(), patch(lam({ map: tex(ART.sandbagTile) }), { uv: [64, 32] }));
  const contI = () => kind('cont', unitBox(), patch(lam({ map: tex(ART.containerTile) }), { uv: [64, 64] }));
  const crateI = () => kind('crate', unitBox(), patch(lam({ map: plank, color: 0xd8aa66 }), { uv: [64, 64] }));
  const paintI = () => kind('paint', unitBox(), lam({}));
  const glassI = () => kind('glass', unitBox(), lam({ color: 0x2d3a46 }));
  const wheelI = () => kind('wheel', unitCyl(), lam({ color: 0x1e1f22 }));
  const logI = () => kind('log', unitCyl(), lam({ color: 0x7a5434 }));
  map.walls.forEach((w, i) => {
    if (w.b != null && w.b >= 0) return;
    const cx = w.x + w.w / 2, cz = w.y + w.h / 2, y0 = groundY(cx, cz), along = w.w >= w.h, L = along ? w.w : w.h, D = along ? w.h : w.w;
    const ry = along ? 0 : Math.PI / 2;
    // a box of length/depth in the wall's own frame (u along, v across), standing at height y
    const part = (inst, u, v, len, dep, y, hgt, c, rx = 0, rz = 0) => {
      const px = along ? cx + u : cx - v, pz = along ? cz + v : cz + u;
      inst.add(M4(px, y0 + y, pz, len, hgt, dep, rx, ry, rz), i, c);
    };
    switch (w.k) {
      case 'conc': part(concI(), 0, 0, L, D, -4, 114); tallOwners.push(i); break;
      case 'stone': part(stoneI(), 0, 0, L, D, -2, 40); break;
      case 'cwall': part(plasterI(), 0, 0, L, D, -2, 86); tallOwners.push(i); break;
      case 'ruin': part(stoneI(), 0, 0, L, D, -2, w.hv || 50); break;
      case 'sand': part(sandI(), 0, 0, L, D, 0, 34); break;
      case 'jersey': part(concI(), 0, 0, L, D, 0, 26); part(concI(), 0, 0, L, D * 0.55, 26, 16); break;
      case 'crate': part(crateI(), 0, 0, L, D, 0, 44); break;
      case 'cont': {
        const c = col(CONT_COLS[w.c % CONT_COLS.length]);
        part(contI(), 0, 0, L, D, 0, 72, c);
        if (w.st) part(contI(), 4, 0, L - 2, D - 2, 72, 70, col(CONT_COLS[(w.c + 1) % CONT_COLS.length]));
        tallOwners.push(i);
        break;
      }
      case 'truck': {
        const olive = col(0x4b5a3a);
        part(paintI(), L / 2 - 22, 0, 44, D - 4, 12, 50, olive);
        part(glassI(), L / 2 - 6, 0, 10, D - 12, 38, 18);
        part(paintI(), -18, 0, L - 48, D, 14, 22, olive);
        part(paintI(), -18, 0, L - 52, D - 2, 36, 38, col(0x5e6a48));
        for (const u of [L / 2 - 26, -L / 2 + 30, -L / 2 + 62]) for (const s of [-1, 1]) part(wheelI(), u, s * (D / 2 - 4), 13, 13, 13, 9, null, Math.PI / 2);
        tallOwners.push(i);
        break;
      }
      case 'car': {
        const wreck = !!w.wreck, c = wreck ? col(0x6b4a32).offsetHSL(0, 0, (R() - 0.5) * 0.08) : col(CAR_COLS[w.c % CAR_COLS.length]);
        const tilt = wreck ? (R() - 0.5) * 0.12 : 0;
        part(paintI(), 0, 0, L, D, 7, 18, c, tilt);
        if (wreck) part(paintI(), -L * 0.08, 0, L * 0.5, D * 0.84, 25, 13, c.clone().multiplyScalar(0.8), tilt);
        else { part(glassI(), -L * 0.06, 0, L * 0.52, D * 0.86, 25, 16); part(paintI(), -L * 0.06, 0, L * 0.46, D * 0.8, 40, 2, c); }
        for (const u of [L * 0.32, -L * 0.32]) for (const s of [-1, 1]) part(wheelI(), u, s * (D / 2 - 2), 8, 8, 8, 6, null, Math.PI / 2);
        break;
      }
      case 'log': {
        const r = D / 4;
        for (const [v, y] of [[-r, r], [r, r], [0, r * 2.7]]) {
          const px = along ? cx : cx - v, pz = along ? cz + v : cz;
          logI().add(M4(px, y0 + y, pz, r, L, r, 0, ry, Math.PI / 2), i, col(0x7a5434).offsetHSL(0, 0, (R() - 0.5) * 0.08));
        }
        break;
      }
      default: part(stoneI(), 0, 0, L, D, 0, 40);
    }
  });
  for (const k in wallKinds) { wallKinds[k].done(root); world.ghostInst.push(wallKinds[k]); }
  world.tall = tallOwners.map(i => map.walls[i]).map((w, j) => ({ w, i: tallOwners[j] }));

  // fences: merged panels, rebuilt when one is smashed
  world.fenceKinds = {
    picket: { t: ART.picketTile, h: 34, tu: 64, col: 0xffffff },
    chain: { t: ART.chainTile, h: 66, tu: 64, col: 0xffffff },
    rail: { t: ART.railTile, h: 24, tu: 64, col: 0xffffff },
  };
  world.fenceMesh = {};
  buildFences();

  // ---- trees, rocks, bushes, hay bales, tower legs
  const trees = map.circles.filter(c => c.k === 't'), rocks = map.circles.filter(c => c.k === 'r');
  world.trees = trees; world.bushes = map.bushes;
  world.treeInst = []; world.bushInst = [];
  const trunkM = lam({ color: P.trunk });
  if (P.kind === 'leafy') {
    const trunk = new Chunked(keepGeo('trunk', () => new THREE.CylinderGeometry(0.75, 1, 1, 7)), trunkM);
    const canopy = new Chunked(keepGeo('blob', () => new THREE.IcosahedronGeometry(1, 1)), lam({ flatShading: true }));
    trees.forEach((c, i) => {
      const r = c.r, h = 58 + R() * 18, g = groundY(c.x, c.y);
      trunk.add(M4(c.x, g + h / 2, c.y, r * 0.32, h, r * 0.32), i);
      const cc = col(P.canopy[(R() * P.canopy.length) | 0]).offsetHSL(0, 0, (R() - 0.5) * 0.06);
      canopy.add(M4(c.x, g + h + r * 0.55, c.y, r * 1.5, r * 1.15, r * 1.5, R(), R() * TAU, 0), i, cc);
      canopy.add(M4(c.x - r * 0.45, g + h + r * 1.15, c.y - r * 0.3, r * 1.0, r * 0.85, r * 1.0, R(), R() * TAU, 0), i, cc.clone().offsetHSL(0, 0, 0.05));
      canopy.add(M4(c.x + r * 0.5, g + h + r * 0.85, c.y + r * 0.35, r * 0.95, r * 0.8, r * 0.95, R(), R() * TAU, 0), i, cc.clone().offsetHSL(0, 0, -0.03));
    });
    world.treeInst.push(trunk, canopy);
  } else if (P.kind === 'pine') {
    const trunk = new Chunked(keepGeo('trunk', () => new THREE.CylinderGeometry(0.75, 1, 1, 7)), trunkM);
    const cone = new Chunked(keepGeo('cone', () => new THREE.ConeGeometry(1, 1, 9)), lam({ flatShading: true }));
    const cap = new Chunked(keepGeo('cone', () => new THREE.ConeGeometry(1, 1, 9)), lam({ color: 0xf2f6fa, flatShading: true }));
    trees.forEach((c, i) => {
      const r = c.r * 1.55, base = 22, g = groundY(c.x, c.y);
      trunk.add(M4(c.x, g + base / 2 + 4, c.y, c.r * 0.28, base + 8, c.r * 0.28), i);
      const cc = col(P.canopy[(R() * P.canopy.length) | 0]).offsetHSL(0, 0, (R() - 0.5) * 0.05);
      const rot = R() * TAU;
      for (let t = 0; t < 3; t++) {
        const rad = r * (1 - t * 0.24), hh = r * 1.25 * (1 - t * 0.12), y = g + base + t * r * 0.72 + hh / 2;
        cone.add(M4(c.x, y, c.y, rad, hh, rad, 0, rot + t, 0), i, cc);
        cap.add(M4(c.x, y + hh * 0.22, c.y, rad * 0.62, hh * 0.58, rad * 0.62, 0, rot + t + 0.3, 0), i);
      }
    });
    world.treeInst.push(trunk, cone, cap);
  } else {
    const trunk = new Chunked(keepGeo('palmTrunk', () => new THREE.CylinderGeometry(0.7, 1, 1, 7)), trunkM);
    const frond = new Chunked(frondGeo(), lam({ side: THREE.DoubleSide }));
    const nut = new Chunked(keepGeo('nut', () => new THREE.SphereGeometry(1, 7, 5)), lam({ color: 0x6b4a2a }));
    trees.forEach((c, i) => {
      const r = c.r, h = 105 + R() * 30, lean = (R() - 0.5) * 0.25, la = R() * TAU, g = groundY(c.x, c.y);
      const tx = c.x + Math.cos(la) * Math.sin(lean) * h, tz = c.y + Math.sin(la) * Math.sin(lean) * h;
      trunk.add(M4((c.x + tx) / 2, g + h / 2, (c.y + tz) / 2, r * 0.22, h, r * 0.22, Math.sin(la) * lean, 0, -Math.cos(la) * lean), i);
      const n = 8 + ((R() * 3) | 0), rot = R() * TAU;
      for (let j = 0; j < n; j++) {
        const a = rot + (j / n) * TAU + (R() - 0.5) * 0.3, len = r * (2.5 + R() * 0.6);
        const cc = col(P.canopy[j % 2]).offsetHSL(0, 0, (R() - 0.5) * 0.08);
        frond.add(M4(tx, g + h, tz, len, len, len * 1.3, 0, -a, 0.15 + R() * 0.2), i, cc);
      }
      for (let j = 0; j < 3; j++) nut.add(M4(tx + (R() - 0.5) * 8, g + h - 4, tz + (R() - 0.5) * 8, 4, 4, 4), i);
    });
    world.treeInst.push(trunk, frond, nut);
  }
  const rockI = new Chunked(keepGeo('rock', () => new THREE.DodecahedronGeometry(1, 0)), lam({ flatShading: true }));
  rocks.forEach((c, i) => {
    const g = groundY(c.x, c.y), big = c.big ? 1 : 0;
    rockI.add(M4(c.x, g + c.r * (big ? 0.45 : 0.28), c.y, c.r * 1.08, c.r * (big ? 1.25 : 0.82), c.r * 1.0, R() * 0.5, R() * TAU, R() * 0.5), 'r' + i,
      col(P.rock).offsetHSL(0, (R() - 0.5) * 0.04, (R() - 0.5) * 0.08 - big * 0.04));
  });
  const hayI = new Chunked(unitCyl(), lam({ map: tex(ART.hayTile) }));
  const postI = new Chunked(unitCyl(), lam({ color: 0x6a5a48 }));
  for (const c of map.circles) {
    if (c.k === 'h') hayI.add(M4(c.x, groundY(c.x, c.y) + c.r * 0.92, c.y, c.r * 0.95, c.r * 1.5, c.r * 0.95, Math.PI / 2, (c.x * 7 + c.y) % 3, 0), -1);
    else if (c.k === 'p') postI.add(M4(c.x, groundY(c.x, c.y) + 75, c.y, c.r * 0.7, 150, c.r * 0.7), -1);
  }
  const bushI = new Chunked(keepGeo('blob', () => new THREE.IcosahedronGeometry(1, 1)), lam({ flatShading: true }));
  map.bushes.forEach((b, i) => {
    const cc = col(P.bush[(R() * P.bush.length) | 0]).offsetHSL(0, 0, (R() - 0.5) * 0.06), g = groundY(b.x, b.y);
    bushI.add(M4(b.x, g + 26, b.y, b.r * 0.95, 34, b.r * 0.95, R(), R() * TAU, 0), i, cc);
    bushI.add(M4(b.x + b.r * 0.4, g + 22, b.y - b.r * 0.3, b.r * 0.65, 28, b.r * 0.65, R(), R() * TAU, 0), i, cc.clone().offsetHSL(0, 0, 0.04));
    bushI.add(M4(b.x - b.r * 0.45, g + 20, b.y + b.r * 0.35, b.r * 0.6, 26, b.r * 0.6, R(), R() * TAU, 0), i, cc.clone().offsetHSL(0, 0, -0.03));
  });
  world.bushInst.push(bushI);
  for (const it of [...world.treeInst, rockI, bushI, hayI, postI]) it.done(root);

  // watchtowers: a lookout on four legs
  const towerM = lam({ map: plank, color: 0xb08860 }), roofTM = lam({ color: 0x4b5a3a });
  for (const pr of map.props || []) {
    if (pr.k !== 'tower') continue;
    const g = new THREE.Group(), y = 150;
    const deck = new THREE.Mesh(box(84, 8, 84, 64), towerM); deck.position.y = y; deck.castShadow = true; g.add(deck);
    for (const [x, z, w, d] of [[0, -40, 84, 4], [0, 40, 84, 4], [-40, 0, 4, 84], [40, 0, 4, 84]]) { const r = new THREE.Mesh(box(w, 24, d, 64), towerM); r.position.set(x, y + 16, z); r.castShadow = true; g.add(r); }
    const rf = new THREE.Mesh(new THREE.ConeGeometry(66, 30, 4, 1), roofTM); rf.rotation.y = Math.PI / 4; rf.position.y = y + 72; rf.castShadow = true; g.add(rf);
    for (const [x, z] of [[-38, -38], [38, -38], [-38, 38], [38, 38]]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 56, 6), towerM); p.position.set(x, y + 30, z); g.add(p); }
    g.position.set(pr.x, groundY(pr.x, pr.y), pr.y);
    root.add(g);
    shadowProxy(g);
  }

  // the zone wall
  const wallMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying float vy; void main(){ vy = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying float vy; void main(){ gl_FragColor = vec4(0.45, 0.55, 1.0, 0.42 * (1.0 - vy)); }',
  });
  const zw = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 128, 1, true), wallMat);
  zw.renderOrder = 3;
  root.add(zw);
  world.zone = { zw };
}

// many boxes -> one geometry; with two materials, tops (the +y face) use material 1
function mergeBoxes(specs, pu, pv, twoMat) {
  const pos = [], nor = [], uv = [], ia = [], ib = [];
  for (const sp of specs) {
    const g = box(sp.w, sp.h, sp.d, pu, pv), P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, base = pos.length / 3;
    for (let i = 0; i < P.count; i++) { pos.push(P.getX(i) + sp.x, P.getY(i) + sp.y0 + sp.h / 2, P.getZ(i) + sp.z); nor.push(N.getX(i), N.getY(i), N.getZ(i)); uv.push(U.getX(i), U.getY(i)); }
    for (const gr of g.groups) for (let k = gr.start; k < gr.start + gr.count; k++) (twoMat && gr.materialIndex === 2 ? ib : ia).push(g.index.getX(k) + base);
    g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ia.concat(ib));
  g.addGroup(0, ia.length, 0);
  if (twoMat) g.addGroup(ia.length, ib.length, 1);
  g.computeBoundingSphere();
  return g;
}
function rebuildBuilding(bi) {
  const w = world, P = w.bparts[bi], gr = w.groups[bi];
  for (const m of w.bmerged[bi] || []) { gr.remove(m); m.geometry.dispose(); }
  const sills = [...P.wins.values()];
  const solidG = mergeBoxes(P.boxes.concat(sills.map(s => s.sill)), P.ms.pu, P.ms.pv, true);
  const out = [new THREE.Mesh(solidG, [P.ms.m[0], P.ms.m[2]])];
  if (sills.length) {
    out.push(new THREE.Mesh(mergeBoxes(sills.map(s => s.frame), 64, 64, false), [w.frameM]));
    const glass = new THREE.Mesh(mergeBoxes(sills.map(s => s.pane), 64, 64, false), [w.glassM]);
    glass.castShadow = false; glass.userData.glass = 1;
    out.push(glass);
  }
  for (const m of out) { if (!m.userData.glass) m.castShadow = true; m.receiveShadow = true; gr.add(m); }
  w.bmerged[bi] = out;
}

// corn stalks, tiled up the side of each row
let cornCache = null;
function cornCanvas(X) {
  if (cornCache && cornCache.X === X) return cornCache.c;
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d'), R = S.mulberry32(9);
  g.fillStyle = '#3e5a22'; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 26; i++) {
    const x = R() * 64, cc = new THREE.Color(X.corn).offsetHSL(0, 0, (R() - 0.5) * 0.12);
    g.strokeStyle = '#' + cc.getHexString(); g.lineWidth = 2 + R() * 2;
    g.beginPath(); g.moveTo(x, 64); g.lineTo(x + (R() - 0.5) * 6, 0); g.stroke();
    g.beginPath(); g.moveTo(x, 20 + R() * 30); g.quadraticCurveTo(x + 10, 10 + R() * 20, x + 16 * (R() < 0.5 ? -1 : 1), 26 + R() * 20); g.stroke();
  }
  cornCache = { X, c };
  return c;
}

function buildFences() {
  const w = world, map = w.map;
  for (const k in w.fenceMesh) { const m = w.fenceMesh[k]; w.root.remove(m); m.geometry.dispose(); }
  w.fenceMesh = {};
  for (const k in w.fenceKinds) {
    const fk = w.fenceKinds[k], pos = [], uv = [], idx = [];
    map.fences.forEach(f => {
      if (f.gone || (f.k || 'picket') !== k) return;
      const along = f.w >= f.h, L = along ? f.w : f.h, cx = f.x + f.w / 2, cz = f.y + f.h / 2;
      const y0 = k === 'rail' && S.onBridge(map, cx, cz) ? S.BRIDGE_Y : groundY(cx, cz) - 1;
      const x0 = along ? f.x : cx, z0 = along ? cz : f.y, x1 = along ? f.x + f.w : cx, z1 = along ? cz : f.y + f.h;
      const b = pos.length / 3, u = L / fk.tu;
      pos.push(x0, y0, z0, x1, y0, z1, x1, y0 + fk.h, z1, x0, y0 + fk.h, z0);
      uv.push(0, 0, u, 0, u, 1, 0, 1);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, w.fenceMat && w.fenceMat[k] || (w.fenceMat = w.fenceMat || {}, w.fenceMat[k] = lam({ map: tex(fk.t), alphaTest: 0.5, side: THREE.DoubleSide })));
    m.castShadow = true; m.receiveShadow = true;
    w.root.add(m);
    w.fenceMesh[k] = m;
  }
}

// a gabled roof, ridge along x: L long, D deep, R high; slopes use material 0, gable ends material 1
function gableGeo(L, D, R) {
  const x = L / 2, z = D / 2, sl = Math.hypot(z, R), p = 64;
  const pos = [], uv = [];
  const tri = (a, b, c, ua, ub, uc) => { pos.push(...a, ...b, ...c); uv.push(...ua, ...ub, ...uc); };
  tri([-x, 0, -z], [-x, R, 0], [x, R, 0], [-x / p, 0], [-x / p, sl / p], [x / p, sl / p]);
  tri([-x, 0, -z], [x, R, 0], [x, 0, -z], [-x / p, 0], [x / p, sl / p], [x / p, 0]);
  tri([-x, 0, z], [x, 0, z], [x, R, 0], [-x / p, 0], [x / p, 0], [x / p, sl / p]);
  tri([-x, 0, z], [x, R, 0], [-x, R, 0], [-x / p, 0], [x / p, sl / p], [-x / p, sl / p]);
  tri([x, 0, -z], [x, R, 0], [x, 0, z], [-z / 32, 0], [0, R / 16], [z / 32, 0]);
  tri([-x, 0, -z], [-x, 0, z], [-x, R, 0], [-z / 32, 0], [z / 32, 0], [0, R / 16]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  g.addGroup(0, 12, 0); g.addGroup(12, 6, 1);
  return g;
}

function clearMap() {
  if (!world) return;
  for (const c of world.chars.values()) c.dispose();
  scene.remove(world.root);
  disposeTree(world.root);
  for (const v of world.vehs.values()) { scene.remove(v); disposeTree(v); }
  for (const s of world.items.values()) { scene.remove(s); }
  for (const s of world.smokes) { scene.remove(s); disposeTree(s); }
  for (const s of world.drops) { scene.remove(s); disposeTree(s); }
  if (world.plane) { scene.remove(world.plane); disposeTree(world.plane); }
  world = null;
}

// ------------------------------------------------------------------ characters
// ------------------------------------------------------------------ characters
const SKINS = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#d9a066'];
const HAIR = ['#2b1d14', '#4a3020', '#1a1a1a', '#8a5a2b', '#c9a15a', '#5a2d1a'];
const VEST = [0x3c4c5e, 0x3c4c5e, 0x2f4a3a, 0x2b2b33];
const HELM = [0x4d5a3a, 0x4d5a3a, 0x3f4a52, 0x22252b];
const GUNLEN = { pistol: 14, smg: 22, shotgun: 28, rifle: 32, sniper: 42 };

// Several coloured parts that never move relative to each other -> one vertex-coloured mesh (one draw call).
let partsMat = null;
function colorParts(parts) {
  const pos = [], nor = [], colr = [];
  const m4 = new THREE.Matrix4();
  for (const [geo, c, x, y, z] of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m4.makeTranslation(x, y, z));
    const P = g.attributes.position, N = g.attributes.normal, cc = col(c);
    for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); colr.push(cc.r, cc.g, cc.b); }
    g.dispose(); geo.dispose();
  }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  bg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  bg.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  bg.computeBoundingSphere();
  if (!partsMat) { partsMat = lam({ vertexColors: true }); partsMat.userData.keep = true; }
  return new THREE.Mesh(bg, partsMat);
}

class Character {
  constructor(id, look) {
    this.id = id;
    const cloth = look.c || '#cccccc';
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    const clothM = lam({ color: cloth });
    this.clothM = clothM;
    // shadow: only the big parts cast one (the small ones' shadows fall inside theirs anyway)
    const mesh = (geo, m, x, y, z, parent = this.body, shadow = true) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = shadow; parent.add(o); return o; };
    const put = (o, parent, shadow) => { o.castShadow = shadow; parent.add(o); return o; };
    // legs swing from the hip (trouser + boot as one mesh)
    this.legs = [-1, 1].map(s => {
      const hip = new THREE.Group(); hip.position.set(0, 22, s * 5.5); this.body.add(hip);
      put(colorParts([[new THREE.BoxGeometry(8, 18, 8), 0x3a3f4a, 0, -8, 0], [new THREE.BoxGeometry(11, 5, 9), 0x2a2522, 1.5, -19.5, 0]]), hip, true);
      return hip;
    });
    this.torso = mesh(new THREE.BoxGeometry(13, 20, 22), clothM, -1, 32, 0);   // its own material: it flashes red when hit
    this.vest = mesh(new THREE.BoxGeometry(15, 15, 23.5), lam({ color: VEST[1] }), -1, 33, 0, this.body, false);
    // head, hair and backpack as one mesh
    const bag = look.bag == null ? 1 : look.bag;
    const headParts = [[new THREE.SphereGeometry(8.5, 12, 10), SKINS[id % SKINS.length], 0, 50, 0],
      [new THREE.SphereGeometry(8.9, 12, 8, Math.PI * 0.5, Math.PI, 0, Math.PI * 0.55), HAIR[(id * 7) % HAIR.length], -0.5, 50.5, 0]];
    if (bag > 0) headParts.push([new THREE.BoxGeometry(bag === 2 ? 10 : 7, bag === 2 ? 22 : 16, bag === 2 ? 18 : 15), bag === 2 ? 0x6b5a3a : 0x5b4f3a, -11, 34, 0]);
    this.head = put(colorParts(headParts), this.body, true);
    this.helmet = mesh(new THREE.SphereGeometry(10, 12, 8, 0, TAU, 0, Math.PI / 2), lam({ color: HELM[1] }), 0, 50, 0, this.body, false);
    this.hat = this.makeHat(look.hat | 0, cloth);
    // arms reach forward to the gun (sleeve + hand as one mesh)
    const sleeve = col(cloth).multiplyScalar(0.62);
    this.arms = [-1, 1].map(s => {
      const sh = new THREE.Group(); sh.position.set(0, 39, s * 12); this.body.add(sh);
      put(colorParts([[new THREE.BoxGeometry(16, 6, 6), sleeve, 8, 0, 0], [new THREE.SphereGeometry(3.4, 8, 6), SKINS[id % SKINS.length], 16, 0, 0]]), sh, false);
      return sh;
    });
    this.gun = new THREE.Group(); this.gun.position.set(12, GUN_Y, 2); this.body.add(this.gun);
    this.gunMesh = mesh(new THREE.BoxGeometry(1, 5, 5), lam({ color: 0x2a2c30 }), 0, 0, 0, this.gun);
    this.gunKey = null;
    this.chute = null;
    scene.add(this.root);
    this.seen = 0;
  }
  makeHat(hat, cloth) {
    if (!hat) return null;
    const g = new THREE.Group(); g.position.set(0, 50, 0); this.body.add(g);
    const parts = [], add = (geo, c, x, y, z) => parts.push([geo, c, x, y, z]);
    const dark = col(cloth).multiplyScalar(0.7);
    if (hat === 1) { add(new THREE.SphereGeometry(9.3, 12, 8, 0, TAU, 0, Math.PI / 2), dark, 0, 0.5, 0); add(new THREE.BoxGeometry(10, 1.5, 12), dark.clone().multiplyScalar(0.8), 9, 1.5, 0); }
    if (hat === 2) { add(new THREE.SphereGeometry(9.5, 12, 8, 0, TAU, 0, Math.PI / 2), cloth, 0, 1, 0); add(new THREE.SphereGeometry(3, 8, 6), 0xffffff, 0, 10.5, 0); }
    if (hat === 3) { add(new THREE.CylinderGeometry(15, 15, 1.5, 16), 0x7a4b2a, 0, 4, 0); add(new THREE.CylinderGeometry(7, 8.5, 9, 12), 0x8a5a32, 0, 9, 0); }
    if (hat === 4) {
      // an open-topped cylinder seen from inside too: double-sided, so it keeps its own material
      const c = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 7, 7, 10, 1, true), lam({ color: 0xf2c12e, side: THREE.DoubleSide }));
      c.position.set(0, 9.5, 0); g.add(c);
    }
    if (hat === 5) add(new THREE.SphereGeometry(9.3, 12, 8, 0, TAU, 0, Math.PI * 0.45), 0xc0392b, 0, 0.5, 0);
    if (parts.length) g.add(colorParts(parts));
    return g;
  }
  setGun(key) {
    if (key === this.gunKey) return;
    this.gunKey = key;
    this.gun.visible = !!key;
    if (!key) return;
    const len = GUNLEN[key] || 16;
    this.gunMesh.scale.set(len, key === 'pistol' ? 1 : 1.1, 1);
    this.gunMesh.position.x = len / 2 - 2;
  }
  update(o, dt) {
    const r = this.root;
    r.visible = true;
    r.position.set(o.x, o.h || 0, o.y);
    this.body.rotation.set(0, -(o.a || 0), 0);
    const walk = o.walk || 0, mv = o.move || 0;
    const sw = Math.sin(walk) * 0.75 * mv;
    this.legs[0].rotation.z = sw; this.legs[1].rotation.z = -sw;
    this.body.position.y = Math.abs(Math.sin(walk)) * 1.6 * mv;
    this.vest.visible = (o.armor || 0) > 0 && !!(o.vest || 1);
    if (this.vest.visible) this.vest.material.color.setHex(VEST[o.vest || 1] || VEST[1]);
    this.helmet.visible = (o.helmet || 0) > 0;
    if (this.helmet.visible) this.helmet.material.color.setHex(HELM[o.helmet] || HELM[1]);
    if (this.hat) this.hat.visible = !this.helmet.visible;
    const showGun = o.gun && !o.downed;
    this.setGun(showGun ? o.gun : null);
    this.gun.position.x = 12 - (o.recoil || 0) * 5;
    this.arms[0].rotation.y = showGun ? -0.55 : -0.1;
    this.arms[1].rotation.y = showGun ? 0.45 : 0.1;
    this.arms[0].rotation.z = this.arms[1].rotation.z = showGun ? 0 : -0.9;
    this.clothM.emissive.setRGB((o.hit || 0) * 0.9, 0, 0);
    if (o.downed) { this.body.rotation.z = Math.PI / 2 - 0.15; this.body.position.y = 9; this.body.rotation.y += Math.sin(walk * 0.6) * 0.15; }
    else this.body.rotation.z = 0;
    if (o.sitting) { this.legs[0].rotation.z = this.legs[1].rotation.z = 1.4; this.body.position.y = -6; }
    if (o.chute) {
      if (!this.chute) this.chute = makeChute(o.color);
      if (!this.chute.parent) r.add(this.chute);
      this.chute.rotation.z = Math.sin(performance.now() / 600 + this.id) * 0.08;
    } else if (this.chute && this.chute.parent) r.remove(this.chute);
  }
  dispose() { scene.remove(this.root); disposeTree(this.root); if (this.chute) disposeTree(this.chute); }
}

function makeChute(c) {
  const g = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(46, 16, 8, 0, TAU, 0, Math.PI / 2.6), lam({ color: c, side: THREE.DoubleSide }));
  dome.scale.set(1, 0.55, 1); dome.position.y = 112; dome.castShadow = true; g.add(dome);
  const stripe = new THREE.Mesh(new THREE.SphereGeometry(46.5, 16, 8, 0, TAU, 0.25, 0.22), lam({ color: 0xffffff, side: THREE.DoubleSide }));
  stripe.scale.set(1, 0.55, 1); stripe.position.y = 112; g.add(stripe);
  const pts = [];
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; pts.push(0, 42, 0, Math.cos(a) * 33, 118, Math.sin(a) * 33); }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x333333 })));
  return g;
}

function makeBuggy(color) {
  const g = new THREE.Group();
  const bodyM = lam({ color }), dark = lam({ color: 0x222326 }), bar = lam({ color: 0x3a3c40 }), seat = lam({ color: 0x4a3a2a });
  const add = (geo, m, x, y, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
  add(new THREE.BoxGeometry(62, 9, 32), bodyM, 0, 15, 0);
  add(new THREE.BoxGeometry(16, 8, 30), bodyM, 26, 22, 0);
  add(new THREE.BoxGeometry(6, 6, 34), dark, 34, 14, 0);
  for (const [x, z] of [[20, 19], [20, -19], [-20, 19], [-20, -19]]) add(new THREE.CylinderGeometry(10, 10, 8, 14), dark, x, 10, z, Math.PI / 2);
  add(new THREE.BoxGeometry(10, 12, 10), seat, -4, 24, -9);
  add(new THREE.BoxGeometry(10, 12, 10), seat, -4, 24, 9);
  for (const z of [-15, 15]) {
    add(new THREE.CylinderGeometry(1.6, 1.6, 30, 6), bar, 6, 34, z, 0, 0.35);
    add(new THREE.CylinderGeometry(1.6, 1.6, 30, 6), bar, -14, 34, z, 0, -0.35);
  }
  add(new THREE.CylinderGeometry(1.6, 1.6, 30, 6), bar, -4, 47, 0, Math.PI / 2);
  g.userData.bodyM = bodyM;
  return g;
}

function makePlane() {
  const g = new THREE.Group(), m = lam({ color: 0xc8ccd2 }), d = lam({ color: 0x7d858f });
  const add = (geo, mm, x, y, z, rz = 0) => { const o = new THREE.Mesh(geo, mm); o.position.set(x, y, z); o.rotation.z = rz; o.castShadow = true; g.add(o); return o; };
  add(new THREE.CylinderGeometry(20, 16, 210, 14), m, 0, 0, 0, Math.PI / 2);
  add(new THREE.SphereGeometry(20, 12, 8), m, 105, 0, 0);
  add(new THREE.BoxGeometry(56, 4, 280), m, 10, 4, 0);
  add(new THREE.BoxGeometry(34, 3, 100), m, -92, 8, 0);
  add(new THREE.BoxGeometry(34, 46, 3), m, -94, 28, 0);
  for (const z of [-70, 70, -120, 120]) add(new THREE.CylinderGeometry(7, 7, 30, 10), d, 22, -4, z, Math.PI / 2);
  return g;
}

function makeCrate() {
  const g = new THREE.Group();
  const c = new THREE.Mesh(new THREE.BoxGeometry(34, 30, 34), lam({ color: 0xd99a2b }));
  c.position.y = 15; c.castShadow = true; g.add(c);
  for (const z of [-10, 10]) { const s = new THREE.Mesh(new THREE.BoxGeometry(35, 6, 4), lam({ color: 0xc0392b })); s.position.set(0, 15, z); g.add(s); }
  const ch = makeChute('#e63946'); ch.scale.set(0.8, 0.8, 0.8); ch.position.y = -10; g.add(ch);
  g.userData.chute = ch;
  return g;
}

// one shared barrel model (geometry and materials are kept, so breaking one barrel can't affect the others)
let barrelCache = null;
function makeBarrel() {
  if (!barrelCache) {
    // all the parts baked into one vertex-coloured geometry: one draw call per barrel
    const g = buildBarrel(), pos = [], nor = [], colr = [];
    g.updateMatrixWorld(true);
    g.traverse(o => {
      if (!o.isMesh) return;
      const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      geo.applyMatrix4(o.matrixWorld);
      const P = geo.attributes.position, N = geo.attributes.normal, c = o.material.color;
      for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); colr.push(c.r, c.g, c.b); }
      geo.dispose();
    });
    disposeTree(g);
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    bg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    bg.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
    bg.userData.keep = true;
    const m = new THREE.Mesh(bg, lam({ vertexColors: true }));
    m.material.userData.keep = true;
    m.castShadow = m.receiveShadow = true;
    barrelCache = m;
  }
  return barrelCache;
}
function buildBarrel() {
  const g = new THREE.Group(), r = S.BARREL_R, h = 40;
  const red = lam({ color: 0xc0392b }), rib = lam({ color: 0x8e2a20 }), lid = lam({ color: 0xa83226 }), haz = lam({ color: 0xf2c12e });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 18), red);
  body.position.y = h / 2; body.castShadow = body.receiveShadow = true; g.add(body);
  for (const y of [9, h - 9]) {
    const rb = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.8, r + 0.8, 2.6, 18), rib);
    rb.position.y = y; rb.castShadow = true; g.add(rb);
  }
  const top = new THREE.Mesh(new THREE.CylinderGeometry(r - 1.5, r - 1.5, 1.2, 18), lid);
  top.position.y = h + 0.4; g.add(top);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.55, 1.4, 6, 18), haz);
  ring.rotation.x = Math.PI / 2; ring.position.y = h + 1.2; g.add(ring);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 2.4, 8), rib);
  cap.position.set(r * 0.45, h + 1.5, 0); g.add(cap);
  const label = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.3, r + 0.3, 9, 18, 1, true, -0.6, 1.2), haz);
  label.position.y = h / 2; g.add(label);
  return g;
}

// the beam over a door or window next to a blown-out wall comes down with it
function dropBeams(i) {
  const w = world, a = w.map.walls[i];
  const touch = r => r.x <= a.x + a.w + 2 && r.x + r.w >= a.x - 2 && r.y <= a.y + a.h + 2 && r.y + r.h >= a.y - 2;
  for (const hd of w.headers) if (hd.m && touch(hd.r)) { removeMesh(hd.m); hd.m = null; }
}
// something broke: take its meshes out of the world
function removeMesh(m) {
  if (!m || !m.parent) return;
  m.parent.remove(m);
  m.traverse(o => { if (o.geometry && !o.geometry.userData.keep) o.geometry.dispose(); });
}
function onBreak(type, i) {
  const w = world;
  if (!w) return;
  if (type === 'l') {
    removeMesh(w.wallMesh[i]); w.wallMesh[i] = null;
    dropBeams(i);
    const wb = w.map.walls[i] && w.map.walls[i].b;
    if (wb != null && wb >= 0) w.shDirty.add(wb);
  }
  else if (type === 'w') {
    const wn = w.map.windows[i];
    if (wn && wn.b != null && wn.b >= 0) w.shDirty.add(wn.b);
    const bi = w.winOf[i];
    if (bi != null && w.bparts[bi] && w.bparts[bi].wins.delete(i)) rebuildBuilding(bi);
    for (const m of w.winParts[i] || []) removeMesh(m);
    w.winParts[i] = null;
  }
  else if (type === 'b') { removeMesh(w.barrelMesh[i]); w.barrelMesh[i] = null; }
  else if (type === 'f') buildFences();
  else if (type === 'd') {
    const e = w.doorByIdx[i];
    if (e) { removeMesh(e.pivot); w.doors.splice(w.doors.indexOf(e), 1); w.doorByIdx[i] = null; e.leafM.dispose(); if (e.bi >= 0) w.shDirty.add(e.bi); }
  }
}
// a door darkens and shudders as it takes damage
const DOOR_WRECKED = new THREE.Color(0x3a2414);
function doorDamage(i, frac) {
  const e = world && world.doorByIdx[i];
  if (!e) return;
  e.leafM.color.copy(e.color).lerp(DOOR_WRECKED, 1 - frac);
  e.shake = 1;
}
function barrelHit(i) {
  const m = world && world.barrelMesh[i];
  if (m) m.userData.wob = 1;
}
// chunks that fly out and bounce (wood, glass, metal)
const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
debrisGeo.userData.keep = true;
function debris(x, y, h, colors, n, size) {
  const w = world;
  if (!w) return;
  const g = standY(x, y);
  for (let k = 0; k < n; k++) {
    let p = w.debris.find(o => !o.visible);
    if (!p) {
      if (w.debris.length >= (MOBILE ? 90 : 160)) p = w.debris.reduce((a, b) => (a.userData.life < b.userData.life ? a : b));
      else {
        p = new THREE.Mesh(debrisGeo, lam({ color: 0xffffff }));
        p.castShadow = true; p.userData.v = new THREE.Vector3();
        w.root.add(p); w.debris.push(p);
      }
    }
    const a = Math.random() * TAU, sp = 80 + Math.random() * 260, s = size * (0.5 + Math.random() * 0.8);
    p.material.color.setHex(colors[k % colors.length]);
    p.position.set(x + (Math.random() - 0.5) * 20, g + h * (0.3 + Math.random() * 0.7), y + (Math.random() - 0.5) * 20);
    p.userData.v.set(Math.cos(a) * sp, 120 + Math.random() * 280, Math.sin(a) * sp);
    p.userData.life = 1.1 + Math.random() * 0.6; p.userData.s = s; p.userData.r = s / 2; p.userData.spin = (Math.random() - 0.5) * 20; p.userData.g = g;
    p.scale.setScalar(s); p.visible = true;
  }
}

// item sprites, drawn once per look with the 2D art
const itemTex = new Map();
function itemSprite(it) {
  const key = it.kind + '|' + it.k + '|' + it.n + '|' + it.t + '|' + it.r;
  let t = itemTex.get(key);
  if (!t) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.translate(64, 64); g.scale(1.9, 1.9);
    ART.drawItem(g, { ...it, x: 0, y: 0, id: 0 }, 0);
    t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    itemTex.set(key, t);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false }));
  s.scale.set(68, 68, 1);
  s.material.userData.keepMap = true;
  return s;
}
let smokeTex = null;

// ------------------------------------------------------------------ per frame
const tiltE = new THREE.Euler(0, 0, 0, 'YZX');
function frame(o) {
  if (!world) return;
  const w = world, map = w.map, dt = o.dt;
  w.t += dt;
  zoneU.uTime.value = w.t;

  // camera: tilted, looking at the focus; it eases up and down with the ground so hills don't jolt it
  const D = (o.viewH * 0.92) / (2 * Math.tan((FOV * Math.PI / 180) / 2));
  const tx = o.focus.x + (o.shakeX || 0), tz = o.focus.y + (o.shakeY || 0);
  const gy = standY(o.focus.x, o.focus.y);
  w.camY += (gy - w.camY) * Math.min(1, dt * 6);
  if (Math.abs(gy - w.camY) > 120) w.camY = gy;
  const ty = (o.focusH || 0) + w.camY;
  camera.position.set(tx, ty + D * Math.sin(PITCH), tz + D * Math.cos(PITCH));
  camera.lookAt(tx, ty + 14, tz);
  camera.updateMatrixWorld();
  qualityTick();
  if (w.shDirty.size) { for (const bi of w.shDirty) w.bsh[bi] = shadowProxy(w.groups[bi], w.bsh[bi]); w.shDirty.clear(); renderer.shadowMap.needsUpdate = true; }
  fitShadows(tx, ty, tz);

  // see-through: buildings, trees, bushes, corn and tall props between the camera and you
  const v = o.viewer, inB = o.inB;
  // the camera sits south of you, so a building hides you when you stand just north of it
  const blocks = (x0, z0, x1, z1) => v && v.x > x0 - 20 && v.x < x1 + 20 && v.y > z0 - 115 && v.y < z0 + 10;
  w.cut.forEach((c, i) => {
    const b = c.b, inside = i === inB, near = !inside && blocks(b.x, b.y, b.x + b.w, b.y + b.h);
    if (!inside && !near && c.k > 0.999 && (!w.roofs[i] || w.roofs[i].k > 0.999)) return;
    const target = inside ? 0.32 : near ? 0.55 : 1;
    c.k += (target - c.k) * Math.min(1, dt * 8);
    if (Math.abs(c.k - target) < 0.002) c.k = target;
    c.group.scale.y = c.k;
    const rf = w.roofs[i];
    if (!rf) return;
    const rt = inside ? 0 : near ? 0.25 : 1;
    rf.k += (rt - rf.k) * Math.min(1, dt * 8);
    if (Math.abs(rf.k - rt) < 0.002) rf.k = rt;
    rf.roof.visible = rf.k > 0.02;
    rf.roof.position.y = WALL_H * c.k;
    for (const m of rf.mats) { m.opacity = rf.k; m.depthWrite = rf.k > 0.95; }
    setProxyShadow(rf.sh, rf.k > 0.95);
  });
  if (v) {
    const ghosts = new Set();
    w.trees.forEach((c, i) => { const dx = Math.abs(c.x - v.x), dz = c.y - v.y; if (dx < c.r * 2.2 && dz > -c.r * 1.8 && dz < c.r * 2 + 170) ghosts.add(i); });
    for (const it of w.treeInst) it.setGhosts(ghosts);
    const bg = new Set();
    w.bushes.forEach((b, i) => { const dx = Math.abs(b.x - v.x), dz = b.y - v.y; if (dx < b.r * 1.3 && dz > -b.r * 1.2 && dz < b.r + 70) bg.add(i); });
    for (const it of w.bushInst) it.setGhosts(bg);
    const cg = new Set();
    w.corn.forEach((c, i) => { if (Math.abs(c.x - v.x) < c.hx + 60 && v.y - c.y < c.hy + 40 && c.y - v.y < c.hy + 110) cg.add(i); });
    for (const it of w.ghostCorn) it.setGhosts(cg);
    const tg = new Set();
    for (const t of w.tall) { const a = t.w; if (blocks(a.x, a.y, a.x + a.w, a.y + a.h) || (v.x > a.x - 20 && v.x < a.x + a.w + 20 && v.y > a.y - 20 && v.y < a.y + a.h + 20)) tg.add(t.i); }
    for (const it of w.ghostInst) it.setGhosts(tg);
  }

  // doors swing open and shut
  for (const d of w.doors) {
    const target = d.d.open ? d.open : d.closed;
    const moving = d.shake > 0 || Math.abs(target - d.pivot.rotation.y) > 0.003;
    if (d.bi >= 0 && moving !== d.pivot.userData.dyn) {
      d.pivot.userData.dyn = moving;
      if (moving) d.leaf.castShadow = true; else d.pivot.rotation.y = target;
      w.shDirty.add(d.bi);
    }
    if (!moving) continue;
    d.pivot.rotation.y += (target - d.pivot.rotation.y) * Math.min(1, dt * 12);
    if (d.shake > 0) { d.shake = Math.max(0, d.shake - dt * 4); d.pivot.rotation.y += Math.sin(w.t * 70) * 0.05 * d.shake; }
  }
  for (const m of w.barrelMesh) {
    if (!m || !m.userData.wob) continue;
    m.userData.wob = Math.max(0, m.userData.wob - dt * 5);
    m.rotation.x = Math.sin(w.t * 50) * 0.06 * m.userData.wob;
  }
  // flying debris
  for (const p of w.debris) {
    if (!p.visible) continue;
    p.userData.life -= dt;
    if (p.userData.life <= 0) { p.visible = false; continue; }
    const pv = p.userData.v;
    pv.y -= 900 * dt;
    p.position.addScaledVector(pv, dt);
    const floor = p.userData.g + p.userData.r;
    if (p.position.y < floor) { p.position.y = floor; pv.y *= -0.3; pv.x *= 0.6; pv.z *= 0.6; }
    p.rotation.x += p.userData.spin * dt; p.rotation.z += p.userData.spin * 0.7 * dt;
    const k = Math.min(1, p.userData.life / 0.4);
    p.scale.setScalar(p.userData.s * k);
  }

  // players: standing on the ground, a bridge, or swimming with just their head and shoulders out
  for (const c of w.chars.values()) c.root.visible = false;
  for (const p of o.players) {
    let c = w.chars.get(p.id);
    if (!c || c.lookKey !== p.lookKey) {
      if (c) c.dispose();
      c = new Character(p.id, p.look || { c: p.color });
      c.lookKey = p.lookKey;
      w.chars.set(p.id, c);
    }
    const onB = map.bridges.length && S.onBridge(map, p.x, p.y);
    const wet = !p.h && !onB ? S.waterAt(map, p.x, p.y) : 0;
    const base = onB ? S.BRIDGE_Y : wet === 2 ? S.WATER_Y - 30 : S.groundAt(map, p.x, p.y);
    p.h = (p.h || 0) + base;
    if (wet === 2) { p.gun = null; p.move = 0; }
    p.swim = wet === 2;
    c.update(p, dt);
  }

  // vehicles, tilted to the slope
  const seenV = new Set();
  for (const vh of o.vehs) {
    seenV.add(vh.id);
    let m = w.vehs.get(vh.id);
    if (!m) { m = makeBuggy(vh.color); scene.add(m); w.vehs.set(vh.id, m); }
    const ca = Math.cos(vh.a), sa = Math.sin(vh.a);
    const hf = standY(vh.x + ca * 28, vh.y + sa * 28), hb = standY(vh.x - ca * 28, vh.y - sa * 28);
    const hl = standY(vh.x + sa * 17, vh.y - ca * 17), hr = standY(vh.x - sa * 17, vh.y + ca * 17);
    m.position.set(vh.x, (hf + hb + hl + hr) / 4, vh.y);
    m.rotation.copy(tiltE.set(Math.atan2(hl - hr, 34), -vh.a, Math.atan2(hf - hb, 56)));
    m.userData.bodyM.color.set(vh.hp < 35 ? 0x5a4a3a : vh.color);
  }
  for (const [id, m] of w.vehs) if (!seenV.has(id)) { scene.remove(m); disposeTree(m); w.vehs.delete(id); }

  // loot on the ground (only near the camera: the big map holds hundreds of items)
  const seenI = new Set(), fx = o.focus.x, fz = o.focus.y;
  for (const it of o.items) {
    if (Math.abs(it.x - fx) > ITEM_R || Math.abs(it.y - fz) > ITEM_R) continue;
    seenI.add(it.id);
    let s = w.items.get(it.id);
    if (!s) { s = itemSprite(it); s.userData.g = standY(it.x, it.y); scene.add(s); w.items.set(it.id, s); }
    s.position.set(it.x, s.userData.g + 26 + Math.sin(o.now / 320 + it.id) * 2.5, it.y);
  }
  for (const [id, s] of w.items) if (!seenI.has(id)) { scene.remove(s); s.material.dispose(); w.items.delete(id); }

  // smoke clouds
  if (!smokeTex) { smokeTex = new THREE.CanvasTexture(ART.SMOKE); smokeTex.colorSpace = THREE.SRGBColorSpace; }
  while (w.smokes.length < o.smokes.length) {
    const g = new THREE.Group();
    for (let i = 0; i < 9; i++) g.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, color: 0xdddddd })));
    scene.add(g); w.smokes.push(g);
  }
  w.smokes.forEach((g, j) => {
    const s = o.smokes[j];
    g.visible = !!s;
    if (!s) return;
    const a = Math.max(0, Math.min(1, s[3] / 2)) * (v && Math.hypot(v.x - s[0], v.y - s[1]) < s[2] * 0.7 ? 0.55 : 0.92), gy0 = standY(s[0], s[1]);
    g.children.forEach((sp, i) => {
      const ang = i * 0.9 + o.now / 4000 + s[0], rr = s[2] * (i === 0 ? 0 : 0.5), sz = s[2] * (i === 0 ? 1.6 : 1.2);
      sp.position.set(s[0] + Math.cos(ang) * rr, gy0 + 25 + (i % 3) * 28, s[1] + Math.sin(ang) * rr);
      sp.scale.set(sz, sz, 1);
      sp.material.opacity = a;
    });
  });

  // airdrops floating down
  while (w.drops.length < o.airdrops.length) { const c = makeCrate(); scene.add(c); w.drops.push(c); }
  w.drops.forEach((c, j) => {
    const d = o.airdrops[j];
    c.visible = !!d;
    if (!d) return;
    c.position.set(d[0], standY(d[0], d[1]) + d[2] * 32, d[1]);
    c.rotation.y = d[2] * 0.4;
  });

  // the plane
  if (o.plane) {
    if (!w.plane) { w.plane = makePlane(); scene.add(w.plane); }
    w.plane.visible = true;
    w.plane.position.set(o.plane.x, 420, o.plane.y);
    w.plane.rotation.y = -o.plane.a;
  } else if (w.plane) w.plane.visible = false;

  // zone: painted on the ground by the patched materials, plus a glowing wall
  const z = o.zone, zw = w.zone.zw;
  if (z) {
    zoneU.zc.value.set(z.x, z.y, Math.max(0.5, z.r));
    zoneU.zt.value.set(z.tx, z.ty, !z.d && (z.tx !== z.x || z.tr !== z.r) ? Math.max(0.5, z.tr) : -1);
    zw.visible = true;
    zw.position.set(z.x, 130, z.y);
    zw.scale.set(Math.max(1, z.r), 380, Math.max(1, z.r));
  } else {
    zoneU.zc.value.set(0, 0, 1e5);
    zoneU.zt.value.set(0, 0, -1);
    zw.visible = false;
  }

  renderer.render(scene, camera);
}

// world point (at height h above whatever is underfoot there) -> screen point (CSS pixels)
// and how many pixels one world unit covers there
const pv = new THREE.Vector3();
function project(x, y, h = 0) {
  pv.set(x, h + standY(x, y), y).applyMatrix4(camera.matrixWorldInverse);
  const zc = -pv.z;
  if (zc <= 1) return null;
  pv.applyMatrix4(camera.projectionMatrix);
  return { x: (pv.x + 1) / 2 * VW, y: (1 - pv.y) / 2 * VH, s: VH / (2 * Math.tan((FOV * Math.PI / 180) / 2) * zc) };
}
// screen point -> where it meets the ground (plus h); refined a few times so it lands on hills too
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3(), pplane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function pick(sx, sy, h = 0) {
  ndc.set((sx / VW) * 2 - 1, -(sy / VH) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  let g = world ? world.camY : 0, out = null;
  for (let k = 0; k < 3; k++) {
    pplane.constant = -(h + g);
    if (!ray.ray.intersectPlane(pplane, hit)) return out;
    out = { x: hit.x, y: hit.z };
    g = standY(hit.x, hit.z);
  }
  return out;
}

window.W3D = { init, resize, setMap, clearMap, frame, project, pick, onBreak, doorDamage, barrelHit, debris, groundY, standY, SQUASH: Math.sin(PITCH), GUN_Y, active: () => !!world,
  stats: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, texs: renderer.info.memory.textures }),
  dbg: () => ({ renderer, scene, camera, sun, world, THREE, QUAL, setQuality }) };
