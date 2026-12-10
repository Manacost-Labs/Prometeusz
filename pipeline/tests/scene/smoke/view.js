// Smoke render of the pack's `scene` section (manual check, see shot.mjs): loads scene.json, layout.json and fsm.json
// from /pack/scene, puts the tavern or combat board, Bob or the opposing hero, our hero, tavern buttons, the hero power
// and a few minions with keyword spells into the zones of layout.json, and draws them with the game camera.
// Also the hand, Bob's spell, leaderboard, tier badge and gold, the corners in their FlipToCombat pose, and the hero
// choice and end screen (board=herochoice|place); places only the game's code knows are smoke guesses. P2l: the
// standard game (board=standard: its table, heroes, weapon, location, secret, mana, hand by class, card backs;
// stdcards: hand cards of every kind close up; stdvictory, stddefeat: the end screens).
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
const clipsDoc = await (await fetch(`${PACK}/${section.clips.file}`)).json();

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

function makeMaterial(m, portrait, swaps = {}) {
  const T = (slot) => (slot === '_MainTex' && portrait) ? texture(null, portrait)
    : (m.tex[slot] ? texture(swaps[m.tex[slot].tex] || m.tex[slot].tex) : null);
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
  if (sh.startsWith('Hero/Multiply') || sh.endsWith('Particle Multiply')) {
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
  } else if (['Hero/Unlit/Unlit_TransparentColor', 'Hero/Unlit_Transparent', 'Unlit/Transparent',
    'Obsolete/Pegasus/UnlitTransparent'].includes(sh)) {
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
  } else if (sh.endsWith('Transparent_ColorAsAlpha')) {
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
function material(id, portrait, swaps = {}) {
  const key = `${id}|${portrait || ''}|${JSON.stringify(swaps)}`;
  if (!matCache.has(key)) matCache.set(key, makeMaterial(materials[id], portrait, swaps));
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
// A pose is a scale array (a spell's FSM pose) or {p, r, s, active} (an Animator state's pose, scene.json).
function matrices(instance, poses = {}, rootIdentity = true) {
  const out = [];
  instance.transforms.forEach((t) => {
    const pose = poses[t.path];
    const local = Array.isArray(pose) ? trs(t.p, t.r, pose)
      : trs((pose && pose.p) || t.p, (pose && pose.r) || t.r, (pose && pose.s) || t.s);
    out.push(t.parent < 0 ? (rootIdentity ? new THREE.Matrix4() : local) : out[t.parent].clone().multiply(local));
  });
  return out;
}
// Whether each transform is active once the pose's `active` flags apply, and whether a pose touched it or a parent.
function activity(instance, poses) {
  const active = []; const touched = [];
  instance.transforms.forEach((t, i) => {
    const pose = poses[t.path];
    const own = (pose && !Array.isArray(pose) && pose.active !== undefined) ? pose.active : t.active;
    const parentActive = t.parent < 0 ? true : active[t.parent];
    active.push(parentActive && own);
    touched.push((pose && !Array.isArray(pose) && pose.active !== undefined) || (t.parent >= 0 && touched[t.parent]));
  });
  return { active, touched };
}
// The pose the states whose names match `pattern` end in (every Animator of the instance).
function animatorPose(instance, pattern) {
  const poses = {};
  for (const a of instance.animators || []) {
    for (const layer of a.layers || []) {
      for (const state of layer.states) if (pattern.test(state.name) && state.pose) Object.assign(poses, state.pose);
    }
  }
  return poses;
}
// Where a legacy clip of the node's Animation component leaves its curves (the last key of each).
function clipEndPose(instance, node, clipName) {
  const poses = {};
  const animation = (instance.animations || []).find((a) => a.path === node);
  const id = animation && animation.clips.find((c) => clipsDoc.clips[c].name === clipName);
  for (const curve of id ? clipsDoc.clips[id].curves : []) {
    const key = { position: 'p', rotation: 'r', scale: 's' }[curve.prop];
    if (!key || !curve.keys.length) continue;
    const path = curve.path ? `${node}/${curve.path}` : node;
    poses[path] = { ...(poses[path] || {}), [key]: curve.keys[curve.keys.length - 1].v.map(Number) };
  }
  return poses;
}
// Switch on nodes the game's code activates (by name): {path: {active: true}}.
function enable(instance, names, into = {}) {
  for (const t of instance.transforms) {
    if (names.includes(t.path.split('/').pop())) into[t.path] = { ...(into[t.path] || {}), active: true };
  }
  return into;
}

let order = 0;
async function place(instance, base, o = {}) {
  const mats = matrices(instance, o.poses || {}, !(o.board || o.keepRoot));
  const act = activity(instance, o.poses || {});
  const shown = new Set(o.show || []);
  const swaps = { ...Object.fromEntries((instance.retexture || []).map((r) => [r.replaces, r.tex])),
    ...frameSwaps(instance, o.frameClass) };
  const back = o.cardBack && scene.cardBack && scene.cardBack.fields.m_CardBackMaterial;
  for (const n of instance.nodes) {
    const name = n.path.split('/').pop();
    const visible = act.touched[n.t] ? act.active[n.t] && n.enabled : n.visible;
    if (!(visible || shown.has(name)) || (o.skip || []).some((s) => n.path.includes(s))) continue;
    // the hierarchy must give the exported node matrix when no pose is applied
    if (!o.poses) {
      const diff = mats[n.t].elements.reduce((d, v, k) => Math.max(d, Math.abs(v - n.m[k])), 0);
      if (diff > 1e-3) stats.errors.push(`matrix ${n.path} differs by ${diff}`);
    }
    let ids = (o.golden && n.premium) ? n.mats.map((m, i) => n.premium[i] || m) : n.mats;
    if (back && back.material && n.path === o.cardBack) ids = ids.map((m) => (m ? back.material : m));
    const list = ids.map((id, i) => (id ? material(id, o.portrait && n.path === o.portrait.node && i === o.portrait.index
      ? o.portrait.file : null, swaps) : new THREE.MeshBasicMaterial({ visible: false })));
    const mesh = new THREE.Mesh(await geometry(n.mesh), list.length === 1 ? list[0] : list);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(base.clone().multiply(mats[n.t]));
    const src = list[0].userData.src;
    const queue = src ? (src.queue > 0 ? src.queue : (list[0].transparent ? 3000 : 2000)) : 2000;
    mesh.renderOrder = queue * 1000 + order++;
    root.add(mesh);
    stats.nodes += 1;
  }
  return mats;
}

// P2l: a standard hand card's frame by its class (scene.json cardFrames; cardFrame.replaces is the prefab's own).
function frameSwaps(instance, cls) {
  const frame = instance.cardFrame; const kinds = (scene.cardFrames || {}).kinds || {};
  if (!frame || !cls || !kinds[frame.kind]) return {};
  const tex = kinds[frame.kind].classes[cls];
  return tex ? { [frame.replaces]: tex } : {};
}

// The actor's portrait slot: Actor.m_portraitMesh / m_portraitMatIdx from the exported behaviour fields.
const ACTORS = ['Actor', 'PlayerLeaderboardMainCardActor', 'HeroChoiceActor', 'PlayerLeaderboardCard'];
function portraitOf(instance, cardId, index) {
  const actor = (instance.behaviours || []).find((b) => ACTORS.includes(b.class) && b.fields
    && b.fields.m_portraitMesh && b.fields.m_portraitMesh.node);
  if (!manifest.art || !actor) return null; // a synthetic pack has no art
  // cards with the same portrait share one file: art.alias names the card whose file it is (P2)
  const file = (manifest.art.alias || {})[cardId] || cardId;
  return { node: actor.fields.m_portraitMesh.node, index: index ?? actor.fields.m_portraitMatIdx ?? 0,
    file: `art/${file}.webp` };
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
async function minion(zone, i, n, cardId, golden = false, spells = [], poses = {}) {
  const actor = (golden && A['minion.premium']) || A.minion;
  if (!actor || !layout.zones[zone]) return;
  const base = slot(zone, i, n);
  await place(actor, base, { portrait: portraitOf(actor, cardId), golden, poses });
  for (const key of spells.filter((k) => S[k])) {
    const spell = S[key];
    const pose = spellPose(spell);
    // Toreth's shield, the death shards and the scrolling gleam need effects this viewer does not draw
    await place(spell, base, { poses: pose.poses, show: pose.show, keepRoot: true,
      skip: ['Toreth', 'Death', 'Cracks', 'Gleam'] });
  }
}
async function hero(zone, actorKey, frameKey, cardId, baseOverride) {
  const actor = A[actorKey];
  if (!actor || !(baseOverride || layout.zones[zone])) return;
  const base = baseOverride || zoneMatrix(zone);
  // the attack gem shows only while the hero has attack (code)
  await place(actor, base, { portrait: portraitOf(actor, cardId), skip: ['AttackObject'] });
  const frame = frameKey && A[frameKey];
  if (!frame) return;
  const mats = matrices(actor);
  const att = frame.attach;
  const pattern = new RegExp('^' + att.node.replace('*', '.*') + '$');
  const index = actor.transforms.findIndex((t) => pattern.test(t.path.split('/').slice(1).join('/')));
  const offset = new THREE.Matrix4().makeTranslation(...att.offset);
  await place(frame, base.clone().multiply(mats[index]).multiply(offset));
}

// --- camera of layout.json (Unity space, mirrored like the root) ---
const cam = layout.camera;
const camera = new THREE.PerspectiveCamera(cam.fov, W / H, cam.near, cam.far);
const q = new THREE.Quaternion(...cam.quat);
const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q); const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
camera.position.set(cam.pos[0], cam.pos[1], -cam.pos[2]);
camera.up.set(up.x, up.y, -up.z);
camera.lookAt(cam.pos[0] + fwd.x, cam.pos[1] + fwd.y, -(cam.pos[2] + fwd.z));
camera.updateMatrixWorld();
// The Unity-space point at height `y` under a point of the screen given as shares of its width and height.
function screenToPlane(fx, fy, y) {
  const ray = new THREE.Vector3(fx * 2 - 1, 1 - fy * 2, 0.5).unproject(camera).sub(camera.position).normalize();
  const point = camera.position.clone().add(ray.multiplyScalar((y - camera.position.y) / ray.y));
  return [point.x, point.y, -point.z];
}

// An actor with `attach` under the matching node of its parent actor (frames, widgets), parents first.
function attachedBase(key, rootBase) {
  const att = A[key].attach;
  if (!att) return rootBase;
  const parent = A[att.actor];
  const parentBase = attachedBase(att.actor, rootBase);
  const pattern = new RegExp('^' + att.node.replace('*', '.*') + '$');
  const index = parent.transforms.findIndex((t) => pattern.test(t.path.split('/').slice(1).join('/')));
  return parentBase.clone().multiply(matrices(parent)[index]).multiply(new THREE.Matrix4().makeTranslation(...att.offset));
}

const bone = (name) => layout.bones && layout.bones[name];
// an actor template drawn where its prefab root stands (screens, the badge): the root's own transform as the base
const ownRoot = (instance) => trs(instance.transforms[0].p, instance.transforms[0].r, instance.transforms[0].s);
const boneMatrix = (name) => trs(bone(name).world.p, bone(name).world.r, bone(name).world.s);

// Hand cards along Zone_Friendly_Hand: a smoke guess of the fan (ZoneHand code; layout.code.hand).
async function hand(cards) {
  const z = layout.zones.Zone_Friendly_Hand;
  if (!z) return;
  const n = cards.length;
  for (const [i, [key, cardId, spell, golden, cls]] of cards.entries()) {
    const actor = A[key];
    if (!actor) continue;
    const offset = i - (n - 1) / 2;
    const angle = THREE.MathUtils.degToRad(-offset * 4); // tilt about the board's up axis
    const p = [z.world.p[0] + offset * 1.35, z.world.p[1] + i * 0.02, z.world.p[2] - Math.abs(offset) * 0.12];
    const r = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle).toArray();
    const base = trs(p, r, [0.62, 0.62, 0.62]);
    await place(actor, base, { portrait: portraitOf(actor, cardId), golden, frameClass: cls });
    if (spell && S[spell]) {
      const poses = enable(S[spell], ['Lv3']); // the tier flag of a tier-3 card (code switches the level on)
      await place(S[spell], base, { keepRoot: true, poses });
    }
  }
}

async function leaderboard() {
  const tile = A['leaderboard.tile'];
  if (!tile || !bone('PlayerLeaderboardManager')) return;
  const heroes = ['TB_BaconShop_HERO_01', 'TB_BaconShop_HERO_02', 'TB_BaconShop_HERO_18', 'TB_BaconShop_HERO_22',
    'TB_BaconShop_HERO_08', 'TB_BaconShop_HERO_12', 'TB_BaconShop_HERO_16', 'TB_BaconShop_HERO_25'];
  const icons = [['Bacon_Rank1'], ['Bacon_Rank2'], ['Bacon_Rank3', 'Bacon_Swords'], ['Bacon_Rank4'], [], [],
    ['Bacon_Skull'], ['Bacon_Skull']];
  const step = 1.07; // smoke guess of the column step (PlayerLeaderboardManager code)
  for (const [i, cardId] of heroes.entries()) {
    const b = bone('PlayerLeaderboardManager').world;
    const base = trs([b.p[0], b.p[1], b.p[2] - i * step], b.r, b.s);
    const poses = enable(tile, ['XPBar', ...icons[i]]);
    await place(tile, base, { poses, portrait: portraitOf(tile, cardId, 1) });
  }
}

async function gold(count) {
  const coin = A['gold.coin'];
  if (!coin || !bone('ManaCrystalMgr')) return;
  const b = bone('ManaCrystalMgr').world;
  for (let i = 0; i < count; i += 1) {
    await place(coin, trs([b.p[0] + i * 0.33, b.p[1], b.p[2]], b.r, [0.815, 0.815, 0.815])); // step: smoke guess
  }
}

const STANDARD = ['standard', 'stdcards', 'stdvictory', 'stddefeat'].includes(BOARD);
if (BOARD === 'combat') {
  // corners: where FlipToCombat leaves them (Animator states of the combat board, scene.json)
  await place(scene.boards.combat, new THREE.Matrix4(), { board: true,
    poses: animatorPose(scene.boards.combat, /FlipToCombat$/) });
} else if (STANDARD) {
  if (scene.boards.standard) await place(scene.boards.standard, new THREE.Matrix4(), { board: true });
} else {
  await place(scene.boards.tavern, new THREE.Matrix4(), { board: true });
}
if (BOARD === 'tavern') {
  await hero('Zone_Opposing_Hero', 'bob', 'bob.frame', 'TB_BaconShopBob');
  const tierFlag = A.minion ? enable(A.minion, ['TierShield', 'Lv2']) : {};
  await minion('Zone_Opposing_Play', 0, 4, 'BG30_101', false, ['taunt'], tierFlag);
  await minion('Zone_Opposing_Play', 1, 4, 'BGS_004', false, [], tierFlag);
  await minion('Zone_Opposing_Play', 2, 4, 'BG34_110', false, ['divine.shield'], tierFlag);
  if (A['bob.spell'] && layout.zones.Zone_Opposing_Play) {
    const spell = A['bob.spell'];
    await place(spell, slot('Zone_Opposing_Play', 3, 4), { portrait: portraitOf(spell, 'BG28_503'),
      poses: enable(spell, ['TierShield', 'Lv2']) });
  }
  if (A['tier.badge'] && layout.zones.Zone_Opposing_Hero) {
    // the ribbon's own root transform, at Bob's zone: a smoke guess of where the code hangs it
    // smoke guess: the shield 1.1 units left of Bob's centre, as measured on the video (gaps.md B3)
    const badge = zoneMatrix('Zone_Opposing_Hero', [1, 1, 1]).premultiply(new THREE.Matrix4().makeTranslation(-2.0, 0, 0.2));
    await place(A['tier.badge'], badge.multiply(ownRoot(A['tier.badge'])),
      { poses: enable(A['tier.badge'], ['Lv3']) });
  }
  await minion('Zone_Friendly_Play', 0, 2, 'BGS_004');
  await minion('Zone_Friendly_Play', 1, 2, 'TB_BaconUps_079', true);
  const buttons = [['Zone_Friendly_GameModeButton3', 'TB_BaconShopTechUp02_Button'],
    ['Zone_Friendly_GameModeButton2', 'TB_BaconShop_8p_Reroll_Button'], ['Zone_Friendly_GameModeButton1', 'TB_BaconShopLockAll_Button']];
  for (const [zone, card] of buttons.filter(([zone]) => A.button && layout.zones[zone])) {
    await place(A.button, zoneMatrix(zone), { portrait: portraitOf(A.button, card) });
  }
  await hand([['hand.minion', 'BG28_300', 'hand.tier'], ['hand.minion.premium', 'TB_BaconUps_079', 'hand.tier', true],
    ['hand.spell', 'BG28_503', 'hand.coin'], ['hand.minion', 'BG34_110', 'hand.tier']]);
  await leaderboard();
  await gold(7);
} else if (BOARD === 'combat') {
  await hero('Zone_Opposing_Hero', 'hero', 'hero.frame', 'TB_BaconShop_HERO_01');
  await minion('Zone_Opposing_Play', 0, 2, 'BG30_101', false, ['taunt']);
  await minion('Zone_Opposing_Play', 1, 2, 'BG34_110');
  await minion('Zone_Friendly_Play', 0, 3, 'BGS_004', false, ['divine.shield']);
  await minion('Zone_Friendly_Play', 1, 3, 'TB_BaconUps_079', true);
  await minion('Zone_Friendly_Play', 2, 3, 'BG34_110');
  await leaderboard();
} else if (BOARD === 'herochoice') {
  // Where the code puts the four heroes and Confirm is not in the data: the smoke stands them where the video shows
  // them at 0:03 (pairs/p01: centres 460, 796, 1140, 1484 x 460 of 1920 x 1080) at the height of MulliganManager.
  const choice = A['hero.choice'];
  const height = 3.1; const scale = 1.4;
  const heroes = [[0.2396, 'TB_BaconShop_HERO_01'], [0.4146, 'TB_BaconShop_HERO_02'], [0.5938, 'TB_BaconShop_HERO_18'],
    [0.7729, 'TB_BaconShop_HERO_22']];
  for (const [fx, cardId] of heroes.filter(() => choice)) {
    const base = trs(screenToPlane(fx, 0.426, height), [0, 0, 0, 1], [scale, scale, scale]);
    const poses = enable(choice, ['mulligan hero banner']);
    await place(choice, base, { poses, portrait: portraitOf(choice, cardId), skip: ['AttackObject', 'HealthObject'] });
    if (A['hero.choice.frame']) await place(A['hero.choice.frame'], attachedBase('hero.choice.frame', base));
    if (S['hero.armor']) {
      // the FSM shows the shield and plays ArmorShield, which closes its two halves
      await place(S['hero.armor'], base, { keepRoot: true, show: ['Armor_L_mesh', 'Armor_R_mesh'],
        poses: clipEndPose(S['hero.armor'], 'Hero_Armor/Armor', 'ArmorShield') });
    }
    for (const key of ['hero.choice.reroll', 'hero.choice.reroll.token'].filter((k) => A[k])) {
      await place(A[key], attachedBase(key, base));
    }
  }
  if (A['hero.choice.banner']) await place(A['hero.choice.banner'], ownRoot(A['hero.choice.banner']));
  if (A['hero.choice.confirm']) {
    const confirm = A['hero.choice.confirm'];
    const button = confirm.transforms.findIndex((t) => t.path.endsWith('/ConfirmButton'));
    const local = matrices(confirm)[button];
    const at = trs(screenToPlane(0.5, 0.79, height), [0, 0, 0, 1], [1, 1, 1]);
    await place(confirm, at.multiply(local.invert()), {});
  }
} else if (BOARD === 'standard') {
  await hero('Zone_Opposing_Hero', 'std.hero', null, 'HERO_01');
  await hero('Zone_Friendly_Hero', 'std.hero', null, 'HERO_08');
  for (const [zone, card] of [['Zone_Friendly_HeroPower', 'HERO_08bp'], ['Zone_Opposing_HeroPower', 'HERO_01bp']]) {
    if (A['hero.power'] && layout.zones[zone]) await place(A['hero.power'], zoneMatrix(zone), { portrait: portraitOf(A['hero.power'], card) });
  }
  if (A['std.weapon']) await place(A['std.weapon'], zoneMatrix('Zone_Opposing_Weapon'), { portrait: portraitOf(A['std.weapon'], 'CS2_106') });
  await minion('Zone_Opposing_Play', 0, 2, 'CS2_124');
  await minion('Zone_Opposing_Play', 1, 2, 'EX1_116', false, ['taunt']);
  await minion('Zone_Friendly_Play', 0, 3, 'CS2_033', false, ['frozen']);
  await minion('Zone_Friendly_Play', 1, 3, 'EX1_284', true);
  if (A['std.location']) await place(A['std.location'], slot('Zone_Friendly_Play', 2, 3), { portrait: portraitOf(A['std.location'], 'BE_251') });
  if (A['std.secret.mage']) {
    // the secret's FSM shows its mesh at Birth (code places it round the portrait: a smoke guess at the zone's origin)
    await place(A['std.secret.mage'], zoneMatrix('Zone_Friendly_Secret'), { show: ['Mesh', 'Card_InPlay_Secret_Sheath'] });
  }
  const mana = A['std.mana'];
  if (mana && bone('ManaCrystalMgr')) {
    const b = bone('ManaCrystalMgr').world;
    for (let i = 0; i < 7; i += 1) await place(mana, trs([b.p[0] + i * 0.38, b.p[1], b.p[2]], b.r, [1, 1, 1])); // step: smoke guess
  }
  await hand([['std.hand.minion', 'EX1_116', null, false, 'NEUTRAL'], ['std.hand.spell', 'CORE_CS2_029', null, false, 'MAGE'],
    ['std.hand.weapon', 'CS2_106', null, false, 'WARRIOR'], ['std.hand.location', 'BE_251', null, false, 'MAGE'],
    ['std.hand.minion', 'CS2_033', null, false, 'MAGE']]);
  const hidden = A['std.card.hidden']; const opp = layout.zones.Zone_Opposing_Hand;
  if (hidden && opp) {
    const mesh = (hidden.behaviours.find((x) => x.class === 'Actor').fields.m_cardMesh || {}).node;
    for (let i = 0; i < 4; i += 1) {
      const p = [opp.world.p[0] + (i - 1.5) * 0.9, opp.world.p[1], opp.world.p[2]]; // the fan is code: a smoke guess
      await place(hidden, trs(p, [0, 0, 0, 1], [0.682, 0.682, 0.682]), { cardBack: mesh });
    }
  }
  if (A['end.turn.button'] && bone('EndTurnButton')) await place(A['end.turn.button'], boneMatrix('EndTurnButton'));
} else if (BOARD === 'stdcards') {
  // every standard hand card kind close up, on a plane under the camera (frames by class, gems, rarity)
  const cards = [['std.hand.minion', 'EX1_116', 'NEUTRAL'], ['std.hand.minion', 'CS2_033', 'MAGE'],
    ['std.hand.spell', 'CORE_CS2_029', 'MAGE'], ['std.hand.spell', 'EX1_287', 'PRIEST'], ['std.hand.weapon', 'CS2_106', 'WARRIOR'],
    ['std.hand.location', 'BE_251', 'MAGE'], ['std.hand.hero', 'AV_200', 'MAGE'], ['std.hand.minion.premium', 'EX1_284'],
    ['std.card.hidden', null], ['std.fatigue', null]];
  for (const [i, [key, cardId, cls]] of cards.entries()) {
    const actor = A[key];
    if (!actor) continue;
    const base = trs(screenToPlane(0.1 + (i % 5) * 0.2, i < 5 ? 0.3 : 0.72, 2.5), [0, 0, 0, 1], [1.05, 1.05, 1.05]);
    const mesh = key === 'std.card.hidden' ? (actor.behaviours.find((x) => x.class === 'Actor').fields.m_cardMesh || {}).node : null;
    await place(actor, base, { portrait: cardId && portraitOf(actor, cardId), frameClass: cls, golden: key.endsWith('premium'), cardBack: mesh });
  }
} else if (BOARD === 'stdvictory' || BOARD === 'stddefeat') {
  const screen = A[BOARD === 'stdvictory' ? 'std.victory' : 'std.defeat'];
  if (screen) {
    const base = ownRoot(screen);
    const mats = await place(screen, base, {});
    const heroBone = screen.transforms.findIndex((t) => /HeroBone$/.test(t.path));
    if (heroBone >= 0) await hero(null, 'std.hero', null, 'HERO_08', base.clone().multiply(mats[heroBone]));
  }
} else if (BOARD === 'place') {
  const screen = A['place.screen'];
  if (screen) {
    // first place, Singles: the code switches them on; the intro state's end pose stands the frame up
    const poses = enable(screen, ['Placement_1st', 'Singles', 'VictoryBanner']);
    Object.assign(poses, animatorPose(screen, /Victory1_Intro$/));
    const base = ownRoot(screen);
    const mats = await place(screen, base, { poses, skip: ['Duos', 'VictoryVisuals_Duos'] });
    const heroBone = screen.transforms.findIndex((t) => t.path.endsWith('/HeroBone'));
    if (heroBone >= 0) await hero(null, 'hero', 'hero.frame', 'TB_BaconShop_HERO_01', base.clone().multiply(mats[heroBone]));
  }
}
if (BOARD !== 'herochoice' && BOARD !== 'place' && !STANDARD) {
  await hero('Zone_Friendly_Hero', 'hero', 'hero.frame', 'TB_BaconShop_HERO_02');
  if (A['hero.power'] && layout.zones.Zone_Friendly_HeroPower) {
    await place(A['hero.power'], zoneMatrix('Zone_Friendly_HeroPower'),
      { portrait: portraitOf(A['hero.power'], 'TB_BaconShop_HP_001') });
  }
}

await Promise.all(pending);
renderer.render(world, camera);
stats.gl = renderer.getContext().getError();
window.__done = true;
