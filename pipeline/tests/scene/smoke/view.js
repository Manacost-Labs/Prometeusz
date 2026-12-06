// Smoke render of the pack's `scene` section (manual check, see shot.mjs): loads scene.json, layout.json and fsm.json
// from /pack/scene, puts the tavern or combat board, Bob or the opposing hero, our hero, tavern buttons, the hero power
// and a few minions with keyword spells into the zones of layout.json, and draws them with the game camera.
// Shaders: the families of research-3d/render/view.js (R3D section 6), unchanged. Not the player: no animation, no
// numbers; spells stand in the pose their FSM's birth state ends in.
import * as THREE from 'three';

const qs = new URLSearchParams(location.search);
const BOARD = qs.get('board') || 'tavern';
const W = +(qs.get('w') || 1600), H = +(qs.get('h') || 900);
const PACK = '/pack';
const stats = { meshes: 0, nodes: 0, textures: 0, errors: [] };
window.__stats = stats;

const manifest = await (await fetch(`${PACK}/manifest.json`)).json();
const section = manifest.scene;
const scene = await (await fetch(`${PACK}/${section.file}`)).json();
const layout = await (await fetch(`${PACK}/${section.layout.file}`)).json();
const fsmDoc = await (await fetch(`${PACK}/${section.fsm.file}`)).json();

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // Unity's gamma pipeline: no conversions
renderer.setClearColor(0x000000, 1);
document.body.appendChild(renderer.domElement);
const world = new THREE.Scene();
const root = new THREE.Group();
root.scale.set(1, 1, -1); // Unity is left-handed: mirror Z at the root
world.add(root);

// --- textures, materials, meshes (shared pools of scene.json) ---
const loader = new THREE.TextureLoader();
const textures = Object.fromEntries(scene.textures.map((t) => [t.id, t]));
const texCache = new Map();
const pending = [];
function texture(id, file) {
  const key = file || id;
  if (!texCache.has(key)) {
    const t = textures[id];
    const tx = loader.load(`${PACK}/${file || t.file}`, undefined, undefined, () => stats.errors.push(`texture ${key}`));
    tx.colorSpace = THREE.NoColorSpace;
    tx.flipY = true; // images are top-left; UVs are Unity's (bottom-left)
    const wrap = t ? t.wrap : [1, 1];
    tx.wrapS = wrap[0] === 1 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tx.wrapT = wrap[1] === 1 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tx.anisotropy = 4;
    texCache.set(key, tx);
    stats.textures += 1;
    pending.push(new Promise((resolve) => { const done = () => resolve(); tx.onUpdate = done; setTimeout(done, 8000); }));
  }
  return texCache.get(key);
}

const light = layout.light;
const LIGHT = {
  // light travels along `direction` (Unity space); shaders want the direction towards the light, mirrored into three
  toLight: new THREE.Vector3(-light.direction[0], -light.direction[1], light.direction[2]),
  color: new THREE.Vector3(light.color[0], light.color[1], light.color[2]).multiplyScalar(light.intensity),
  ambient: new THREE.Vector3(light.ambient.r, light.ambient.g, light.ambient.b),
};

const VERT = `
attribute vec2 uv1x; attribute vec4 color4; varying vec2 vUv; varying vec2 vUv1; varying vec3 vN; varying vec4 vCol;
varying vec3 vW; uniform vec4 st0; uniform vec4 st1;
void main(){ vUv = uv * st0.xy + st0.zw; vUv1 = uv1x * st1.xy + st1.zw; vCol = color4;
  vN = normalize(mat3(modelMatrix) * normal); vW = (modelMatrix * vec4(position,1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;

function makeMaterial(m, portrait) {
  const T = (slot) => (slot === '_MainTex' && portrait) ? texture(null, portrait)
    : (m.tex[slot] ? texture(m.tex[slot].tex) : null);
  const st = (slot) => m.tex[slot] ? new THREE.Vector4(m.tex[slot].scale[0], m.tex[slot].scale[1], m.tex[slot].offset[0],
    m.tex[slot].offset[1]) : new THREE.Vector4(1, 1, 0, 0);
  const col = (k, d = [1, 1, 1, 1]) => new THREE.Vector4(...(m.colors[k] || d));
  const f = (k, d = 0) => (k in m.floats ? m.floats[k] : d);
  const uniforms = {
    map: { value: null }, map2: { value: null }, map3: { value: null },
    st0: { value: new THREE.Vector4(1, 1, 0, 0) }, st1: { value: new THREE.Vector4(1, 1, 0, 0) },
    tint: { value: col('_Color') }, lightDir: { value: LIGHT.toLight }, lightCol: { value: LIGHT.color },
    ambient: { value: LIGHT.ambient }, lightBlend: { value: f('_LightingBlend', 0) },
    mid: { value: f('_MiddleValue', 0) }, bw: { value: f('_BlendWidthValue', 1) },
  };
  const sh = m.shader || '';
  let frag; let blending = {}; let transparent = false; let depthWrite = true;
  const lit = 'vec3 lit(vec3 n){ return lightCol * clamp(dot(normalize(n), lightDir), 0.0, 1.0) + ambient; }';
  const Lc = 'vec3 Lterm(){ return mix(vCol.rgb, ambient + lightCol, lightBlend); }';
  const card = ['Custom/Card/UnlitTexture', 'Hero/Unlit/Unlit_Texture', 'Custom/Card/UnlitTextureReflection',
    'Custom/Card/Unlit_Desaturate_2Texture2uv', 'Custom/Card/Unlit_Portrait', 'Hero/Diffuse/DiffuseAlphaMaskScroller'];
  if (sh.startsWith('Hero/Multiply')) {
    uniforms.map.value = T('_MainTex'); uniforms.st0.value = st('_MainTex');
    frag = `uniform sampler2D map; uniform vec4 tint; uniform vec3 ambient; uniform vec3 lightCol; uniform float lightBlend;
      varying vec2 vUv; varying vec4 vCol;
      void main(){ vec3 l = vec3(1.0) + lightBlend * (ambient + lightCol - vec3(1.0)); vec3 add = vCol.rgb * tint.rgb * l;
        gl_FragColor = vec4(texture2D(map, vUv).rgb + add, 0.0); }`;
    blending = { blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor };
    transparent = true; depthWrite = false;
  } else if (sh.includes('Render Late Split')) {
    uniforms.map.value = T('_TopTex') || T('_MainTex'); uniforms.st0.value = st('_TopTex');
    uniforms.map2.value = T('_BotTex') || uniforms.map.value;
    frag = `uniform sampler2D map; uniform sampler2D map2; uniform vec3 lightCol; uniform vec3 lightDir; uniform vec3 ambient;
      uniform float mid; uniform float bw; varying vec2 vUv; varying vec3 vN; varying vec3 vW; ${lit}
      void main(){ float x = clamp((-vW.z + mid + bw) / (2.0 * bw), 0.0, 1.0);
        vec4 t = mix(texture2D(map, vUv), texture2D(map2, vUv), x); gl_FragColor = vec4(t.rgb * lit(vN), 1.0); }`;
  } else if (card.includes(sh)) {
    uniforms.map.value = T('_MainTex'); uniforms.st0.value = st('_MainTex');
    if (sh === 'Custom/Card/UnlitTexture' || sh === 'Hero/Unlit/Unlit_Texture') {
      frag = `uniform sampler2D map; uniform vec3 ambient; uniform vec3 lightCol; uniform float lightBlend; varying vec2 vUv;
        varying vec4 vCol; ${Lc} void main(){ vec4 t = texture2D(map, vUv); gl_FragColor = vec4(t.rgb * Lterm(), t.a); }`;
    } else if (sh === 'Custom/Card/UnlitTextureReflection') {
      uniforms.map2.value = T('_SpecTex'); uniforms.map3.value = T('_ReflTex');
      uniforms.reflI = { value: f('_ReflectionIntensity', 1) };
      frag = `uniform sampler2D map; uniform sampler2D map2; uniform sampler2D map3; uniform float reflI; uniform vec3 ambient;
        uniform vec3 lightCol; uniform float lightBlend; varying vec2 vUv; varying vec4 vCol; varying vec3 vW; varying vec3 vN;
        void main(){ vec2 wxz = vec2(vW.x, -vW.z) - vUv.x * vec2(vN.x, -vN.z) * 0.3; vec2 ruv = 2.0 * (wxz * 0.07);
          vec4 r = texture2D(map2, vUv) * texture2D(map3, ruv) * reflI; vec4 c = clamp(r * 0.5 + texture2D(map, vUv), 0.0, 1.0);
          vec3 l = vec3(1.0) + lightBlend * (ambient + lightCol - vec3(1.0)); gl_FragColor = vec4(c.rgb * l, c.a); }`;
    } else if (sh === 'Hero/Diffuse/DiffuseAlphaMaskScroller') {
      uniforms.map2.value = T('_ScrollingTex'); uniforms.st1.value = st('_ScrollingTex');
      Object.assign(uniforms, { tint2: { value: col('_TintColor') }, inten: { value: f('_Intensity', 1) },
        tintFx: { value: col('_tint') } });
      frag = `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform vec4 tint2; uniform vec4 tintFx;
        uniform float inten; uniform vec3 ambient; uniform vec3 lightCol; uniform float lightBlend; varying vec2 vUv; varying vec2 vUv1;
        void main(){ vec4 b = texture2D(map, vUv); vec3 sc = texture2D(map2, vUv1).r * tint2.rgb * b.a * 1.5;
          vec3 c = (sc * inten + b.rgb) * tintFx.rgb; vec3 l = (vec3(1.0) + lightBlend * (ambient + lightCol - vec3(1.0))) * tint.rgb;
          gl_FragColor = vec4(c * l, 1.0); }`;
    } else {
      uniforms.map2.value = T('_SecondTex'); uniforms.st1.value = st('_SecondTex');
      Object.assign(uniforms, { secondTint: { value: col('_SecondTint', [0.5, 0.5, 0.5, 0.5]) },
        blendI: { value: f('_BlendIntensity', 2) }, darkC: { value: col('_DarkColor', [0.3, 0.3, 0.3, 1]) },
        avgLum: { value: col('_AvgLum', [0.5, 0.5, 0.5, 1]) }, desat: { value: f('_Desaturate', 0) },
        contrast: { value: f('_Contrast', 0) }, inten: { value: f('_Intensity', 1) } });
      if (!uniforms.map2.value) uniforms.blendI.value = 0;
      frag = `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform vec4 secondTint; uniform float blendI;
        uniform vec4 darkC; uniform vec4 avgLum; uniform float desat; uniform float contrast; uniform float inten;
        uniform vec3 ambient; uniform vec3 lightCol; uniform float lightBlend; varying vec2 vUv; varying vec2 vUv1; varying vec4 vCol; ${Lc}
        void main(){ vec4 s2 = texture2D(map2, vUv1) * secondTint * blendI; vec4 b = texture2D(map, vUv); vec4 c = mix(b, b * s2, s2.a);
          float lum = dot(vec3(0.3, 0.59, 0.11), c.rgb); vec4 d = mix(c, lum * (tint - darkC) + darkC, desat); d = mix(d, avgLum, contrast);
          vec4 L = vec4(Lterm(), 1.0) * tint; d = min(d, (d + 0.15) * L); gl_FragColor = vec4(d.rgb * inten, 1.0); }`;
    }
  } else if (sh === 'Hero/Unlit/Unlit_TransparentColor') {
    uniforms.map.value = T('_MainTex'); uniforms.st0.value = st('_MainTex');
    frag = 'uniform sampler2D map; uniform vec4 tint; varying vec2 vUv; void main(){ gl_FragColor = texture2D(map, vUv) * tint; }';
    blending = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    transparent = true; depthWrite = false;
  } else if (sh === 'Hero/AddMultiply/AddMultiplyFXScrolling') {
    uniforms.map.value = T('_MainTex'); uniforms.st0.value = st('_MainTex'); uniforms.map2.value = T('_FxTex');
    uniforms.st1.value = st('_FxTex'); uniforms.inten = { value: f('_Intensity', 1) };
    frag = `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform float inten; varying vec2 vUv; varying vec2 vUv1;
      void main(){ vec4 b = texture2D(map, vUv); vec4 fx = texture2D(map2, vUv1);
        vec4 r = vec4(b.rgb * tint.rgb, b.a * max(tint.a - b.a, 0.0)) * fx; gl_FragColor = clamp(r * inten, 0.0, 1.0); }`;
    blending = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    transparent = true; depthWrite = false;
  } else if (sh === 'Hero/Additive/Additive') {
    uniforms.map.value = T('_MainTex'); uniforms.st0.value = st('_MainTex');
    uniforms.tint2 = { value: col('_TintColor', [0.5, 0.5, 0.5, 0.5]) };
    frag = `uniform sampler2D map; uniform vec4 tint2; varying vec2 vUv;
      void main(){ gl_FragColor = vec4(texture2D(map, vUv).rgb * tint2.rgb * 2.0 * tint2.a, 1.0); }`;
    blending = { blending: THREE.AdditiveBlending }; transparent = true; depthWrite = false;
  } else if (sh === 'Effects/FX_Transparent_ColorAsAlpha') {
    uniforms.map.value = T('_MainTex'); uniforms.st0.value = st('_MainTex');
    uniforms.inten = { value: f('_Intensity', 1) }; uniforms.alphaI = { value: f('_AlphaIntensity', 1) };
    frag = `uniform sampler2D map; uniform vec4 tint; uniform float inten; uniform float alphaI; varying vec2 vUv;
      void main(){ vec4 t = texture2D(map, vUv); gl_FragColor = vec4(t.rgb * tint.rgb, dot(vec3(0.3,0.59,0.11), t.rgb) * alphaI) * inten; }`;
    blending = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    transparent = true; depthWrite = false;
  } else { // Hero/Diffuse/Diffuse, DiffuseColor, Custom/Card/Diffuse and fallbacks
    uniforms.map.value = T('_MainTex'); uniforms.st0.value = st('_MainTex');
    const useTint = sh.includes('DiffuseColor');
    frag = `uniform sampler2D map; uniform vec4 tint; uniform vec3 lightCol; uniform vec3 lightDir; uniform vec3 ambient;
      varying vec2 vUv; varying vec3 vN; ${lit}
      void main(){ vec4 t = texture2D(map, vUv)${useTint ? ' * tint' : ''}; gl_FragColor = vec4(t.rgb * lit(vN), t.a); }`;
  }
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: frag, transparent, depthWrite,
    side: THREE.DoubleSide, ...blending });
  mat.userData.src = m;
  return mat;
}

const materials = Object.fromEntries(scene.materials.map((m) => [m.id, m]));
const matCache = new Map();
function material(id, portrait) {
  const key = `${id}|${portrait || ''}`;
  if (!matCache.has(key)) matCache.set(key, makeMaterial(materials[id], portrait));
  return matCache.get(key);
}

const geometries = new Map();
async function geometry(id) {
  if (!geometries.has(id)) {
    const g = scene.meshes.find((m) => m.id === id);
    const buf = await (await fetch(`${PACK}/${g.file}`)).arrayBuffer();
    const f32 = (o) => new Float32Array(buf, o[0], g.vcount * o[1]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(f32(g.pos), 3));
    geo.setAttribute('normal', g.nrm ? new THREE.BufferAttribute(f32(g.nrm), 3)
      : new THREE.BufferAttribute(new Float32Array(g.vcount * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('uv', g.uv0 ? new THREE.BufferAttribute(f32(g.uv0), 2) : new THREE.BufferAttribute(new Float32Array(g.vcount * 2), 2));
    geo.setAttribute('uv1x', g.uv1 ? new THREE.BufferAttribute(f32(g.uv1), 2) : geo.getAttribute('uv'));
    geo.setAttribute('color4', g.col ? new THREE.BufferAttribute(f32(g.col), 4)
      : new THREE.BufferAttribute(new Float32Array(g.vcount * 4).fill(1), 4));
    const idx = [];
    g.sub.forEach(([off, n], i) => { idx.push(...new Uint32Array(buf, off, n)); geo.addGroup(idx.length - n, n, i); });
    geo.setIndex(idx);
    geometries.set(id, geo);
    stats.meshes += 1;
  }
  return geometries.get(id);
}

// --- transforms: world matrices from the exported hierarchy, with pose overrides ---
const M = (a) => new THREE.Matrix4().fromArray(a);
function trs(p, r, s) {
  return new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion(...r), new THREE.Vector3(...s));
}
function matrices(instance, poses = {}, rootIdentity = true) {
  const out = [];
  instance.transforms.forEach((t, i) => {
    const local = trs(t.p, t.r, poses[t.path] || t.s);
    out.push(t.parent < 0 ? (rootIdentity ? new THREE.Matrix4() : local) : out[t.parent].clone().multiply(local));
  });
  return out;
}

let order = 0;
async function place(instance, base, o = {}) {
  const mats = matrices(instance, o.poses || {}, !(o.board || o.keepRoot));
  const shown = new Set(o.show || []);
  for (const n of instance.nodes) {
    const name = n.path.split('/').pop();
    if (!(n.visible || shown.has(name)) || (o.skip || []).some((s) => n.path.includes(s))) continue;
    // the hierarchy must give the exported node matrix when no pose is applied
    if (!o.poses) {
      const diff = mats[n.t].elements.reduce((d, v, k) => Math.max(d, Math.abs(v - n.m[k])), 0);
      if (diff > 1e-3) stats.errors.push(`matrix ${n.path} differs by ${diff}`);
    }
    const ids = (o.golden && n.premium) ? n.mats.map((m, i) => n.premium[i] || m) : n.mats;
    const list = ids.map((id, i) => (id ? material(id, o.portrait && n.path === o.portrait.node && i === o.portrait.index
      ? o.portrait.file : null) : new THREE.MeshBasicMaterial({ visible: false })));
    const mesh = new THREE.Mesh(await geometry(n.mesh), list.length === 1 ? list[0] : list);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(base.clone().multiply(mats[n.t]));
    const src = list[0].userData.src;
    const queue = src ? (src.queue > 0 ? src.queue : (list[0].transparent ? 3000 : 2000)) : 2000;
    mesh.renderOrder = queue * 1000 + order++;
    root.add(mesh);
    stats.nodes += 1;
  }
}

// The actor's portrait slot: Actor.m_portraitMesh / m_portraitMatIdx from the exported behaviour fields.
function portraitOf(instance, cardId) {
  const actor = (instance.behaviours || []).find((b) => b.class === 'Actor');
  if (!manifest.art || !actor || !actor.fields.m_portraitMesh) return null; // a synthetic pack has no art
  // cards with the same portrait share one file: art.alias names the card whose file it is (P2)
  const file = (manifest.art.alias || {})[cardId] || cardId;
  return { node: actor.fields.m_portraitMesh.node, index: actor.fields.m_portraitMatIdx, file: `art/${file}.webp` };
}

// Spell idle pose from its FSM: the scale its birth state tweens each node to, and the nodes it makes visible.
function spellPose(spell) {
  const fsm = fsmDoc.fsms[(spell.fsm || [])[0]] || { states: [] };
  const poses = {}; const show = [];
  const byName = (ref) => (ref && ref.node) ? ref.node : null;
  const birth = fsm.states.find((s) => s.actions.some((a) => a.action === 'iTweenScaleTo' && a.enabled));
  for (const a of (birth ? birth.actions : [])) {
    if (!a.enabled) continue;
    const node = byName(a.params.gameObject);
    if (a.action === 'iTweenScaleTo' && node && Array.isArray(a.params.vectorScale)) poses[node] = a.params.vectorScale;
    if ((a.action === 'SetVisibility' || a.action === 'ActivateGameObject') && node
      && (a.params.visible === true || a.params.activate === true)) show.push(node.split('/').pop());
  }
  return { poses, show };
}

function zoneMatrix(name, scaleOverride) {
  const z = layout.zones[name];
  const s = scaleOverride || z.world.s;
  return trs(z.world.p, z.world.r, s);
}
function slot(zoneName, i, n) {
  const z = layout.zones[zoneName];
  const c = z.collider.worldCenter; const w = z.slotWidth;
  return trs([c[0] - n * w / 2 + w / 2 + i * w, c[1], c[2]], z.world.r, z.world.s);
}

const A = scene.actors; const S = scene.spells;
// What the pack lacks (a synthetic pack has one actor and four zones) is left out.
async function minion(zone, i, n, cardId, golden = false, spells = []) {
  const actor = (golden && A['minion.premium']) || A.minion;
  if (!actor || !layout.zones[zone]) return;
  const base = slot(zone, i, n);
  await place(actor, base, { portrait: portraitOf(actor, cardId), golden });
  for (const key of spells.filter((k) => S[k])) {
    const spell = S[key];
    const pose = spellPose(spell);
    // Toreth's shield, the death shards and the scrolling gleam need effects this viewer does not draw
    await place(spell, base, { poses: pose.poses, show: pose.show, keepRoot: true,
      skip: ['Toreth', 'Death', 'Cracks', 'Gleam'] });
  }
}
async function hero(zone, actorKey, frameKey, cardId) {
  const actor = A[actorKey];
  if (!actor || !layout.zones[zone]) return;
  const base = zoneMatrix(zone);
  // the attack gem shows only while the hero has attack (code)
  await place(actor, base, { portrait: portraitOf(actor, cardId), skip: ['AttackObject'] });
  const frame = A[frameKey];
  if (!frame) return;
  const mats = matrices(actor);
  const att = frame.attach;
  const pattern = new RegExp('^' + att.node.replace('*', '.*') + '$');
  const index = actor.transforms.findIndex((t) => pattern.test(t.path.split('/').slice(1).join('/')));
  const offset = new THREE.Matrix4().makeTranslation(...att.offset);
  await place(frame, base.clone().multiply(mats[index]).multiply(offset));
}

await place(scene.boards[BOARD], new THREE.Matrix4(), { board: true });
if (BOARD === 'tavern') {
  await hero('Zone_Opposing_Hero', 'bob', 'bob.frame', 'TB_BaconShopBob');
  await minion('Zone_Opposing_Play', 0, 3, 'BG30_101', false, ['taunt']);
  await minion('Zone_Opposing_Play', 1, 3, 'BGS_004');
  await minion('Zone_Opposing_Play', 2, 3, 'BG34_110', false, ['divine.shield']);
  await minion('Zone_Friendly_Play', 0, 2, 'BGS_004');
  await minion('Zone_Friendly_Play', 1, 2, 'TB_BaconUps_079', true);
  const buttons = [['Zone_Friendly_GameModeButton3', 'TB_BaconShopTechUp02_Button'],
    ['Zone_Friendly_GameModeButton2', 'TB_BaconShop_8p_Reroll_Button'], ['Zone_Friendly_GameModeButton1', 'TB_BaconShopLockAll_Button']];
  for (const [zone, card] of buttons.filter(([zone]) => A.button && layout.zones[zone])) {
    await place(A.button, zoneMatrix(zone), { portrait: portraitOf(A.button, card) });
  }
} else {
  await hero('Zone_Opposing_Hero', 'hero', 'hero.frame', 'TB_BaconShop_HERO_01');
  await minion('Zone_Opposing_Play', 0, 2, 'BG30_101', false, ['taunt']);
  await minion('Zone_Opposing_Play', 1, 2, 'BG34_110');
  await minion('Zone_Friendly_Play', 0, 3, 'BGS_004', false, ['divine.shield']);
  await minion('Zone_Friendly_Play', 1, 3, 'TB_BaconUps_079', true);
  await minion('Zone_Friendly_Play', 2, 3, 'BG34_110');
}
await hero('Zone_Friendly_Hero', 'hero', 'hero.frame', 'TB_BaconShop_HERO_02');
if (A['hero.power'] && layout.zones.Zone_Friendly_HeroPower) {
  await place(A['hero.power'], zoneMatrix('Zone_Friendly_HeroPower'),
    { portrait: portraitOf(A['hero.power'], 'TB_BaconShop_HP_001') });
}

// --- camera of layout.json (Unity space, mirrored like the root) ---
const cam = layout.camera;
const camera = new THREE.PerspectiveCamera(cam.fov, W / H, cam.near, cam.far);
const q = new THREE.Quaternion(...cam.quat);
const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q); const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
camera.position.set(cam.pos[0], cam.pos[1], -cam.pos[2]);
camera.up.set(up.x, up.y, -up.z);
camera.lookAt(cam.pos[0] + fwd.x, cam.pos[1] + fwd.y, -(cam.pos[2] + fwd.z));
await Promise.all(pending);
renderer.render(world, camera);
stats.gl = renderer.getContext().getError();
window.__done = true;
