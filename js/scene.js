// The 3D background: the demon tower and the heroes of Dungeons and Martin, drawn with WebGL.
//
// The models are the game's own. models/tower-parts.glb holds the 53 building pieces and
// models/tower-layout.json says where the 690 placed parts go, both exported from the game's
// Blender scripts. models/party.glb holds the four heroes, the Reaper and their animations.
//
// <canvas id="scene"> covers the window behind the page. Every element with data-shot="name"
// asks for a camera position from SHOTS; scrolling blends from one to the next.

import * as T from "../vendor/three.bundle.min.js";

const canvas = document.getElementById("scene");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const small = matchMedia("(max-width: 800px)");

// Metres, y up, the gate looks towards +z. `side` moves the subject right (+) or up (phones) to
// leave room for text; `tall` widens the view on phones. `dawn` goes from 0 (night) to 1 (first light).
const SHOTS = {
  tower: { eye: [-62, 26, 168], at: [0, 52, 0], fov: 42, side: 0.25, dawn: 0, tall: 1.28 },
  hall: { eye: [0.5, 27.35, 8.2], at: [0, 26.75, 0], fov: 40, side: 0.255, dawn: 0.1, tall: 1.62 },
  dawn: { eye: [96, 8, 150], at: [0, 50, 0], fov: 44, side: 0.22, dawn: 1, tall: 1.28 },
};

const NIGHT = { top: new T.Color(0x060a1f), low: new T.Color(0x2b3468), fog: new T.Color(0x1b2247), cloud: new T.Color(0x5a6aa8), moon: new T.Color(0xa9bcff) };
const DAWN = { top: new T.Color(0x1c2458), low: new T.Color(0xe08a6a), fog: new T.Color(0x6b5078), cloud: new T.Color(0xd99a92), moon: new T.Color(0xffb48c) };

const NOISE = /* glsl */ `
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return s; }
`;

function makeSky() {
  const material = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: { top: { value: new T.Color() }, low: { value: new T.Color() }, dawn: { value: 0 }, time: { value: 0 }, moonDir: { value: new T.Vector3(0.36, 0.3, -1).normalize() } },
    vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 top, low, moonDir; uniform float dawn, time; varying vec3 vDir;
      ${NOISE}
      void main() {
        vec3 d = normalize(vDir);
        float up = max(d.y, 0.0);
        vec3 c = mix(low, top, pow(smoothstep(-0.05, 0.75, d.y), 0.55));
        // Stars, on a grid over the sphere's angles.
        vec2 g = vec2(atan(d.z, d.x) * 90.0, asin(clamp(d.y, -1.0, 1.0)) * 90.0);
        vec2 cell = floor(g);
        float h = hash(cell);
        vec2 at = vec2(hash(cell + 7.1), hash(cell + 3.7)) * 0.7 + 0.15;
        float star = step(0.86, h) * smoothstep(0.11, 0.0, length(fract(g) - at)) * (0.4 + 0.6 * sin(time * 1.3 + h * 90.0) * 0.5 + 0.3);
        c += star * vec3(0.8, 0.88, 1.0) * smoothstep(0.03, 0.35, up) * (1.0 - dawn) * (h - 0.8) * 6.0;
        // The moon, about as oversized as it is in the game.
        float m = dot(d, moonDir), r = acos(clamp(m, -1.0, 1.0));
        vec2 onMoon = vec2(dot(d, normalize(cross(moonDir, vec3(0, 1, 0)))), d.y - moonDir.y) * 26.0;
        float disc = smoothstep(0.079, 0.0765, r);
        float seas = 0.72 + 0.4 * fbm(onMoon + 4.0);
        c = mix(c, vec3(0.86, 0.9, 1.0) * seas, disc * (1.0 - 0.75 * dawn));
        c += vec3(0.32, 0.4, 0.75) * (exp(-r * 7.0) * 0.5 + exp(-r * 26.0) * 0.5) * (1.0 - dawn) * (1.0 - disc);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new T.Mesh(new T.SphereGeometry(900, 48, 24), material);
  sky.renderOrder = -2;
  sky.frustumCulled = false;
  return sky;
}

/** A few flat layers of noise, one above the other, look like a sea of clouds from every height. */
function makeClouds(layers) {
  const group = new T.Group();
  const uniforms = { time: { value: 0 }, light: { value: new T.Color() }, dark: { value: new T.Color() } };
  for (let i = 0; i < layers; i++) {
    const k = i / (layers - 1);
    const material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      uniforms: { ...uniforms, k: { value: k } },
      vertexShader: `varying vec2 vAt; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vAt = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform float time, k; uniform vec3 light, dark; varying vec2 vAt;
        ${NOISE}
        void main() {
          float far = length(vAt);
          vec2 p = vAt * 0.011 + vec2(time * 0.006, time * 0.002);
          float n = fbm(p + 0.7 * fbm(p * 1.7 - time * 0.004));
          float a = smoothstep(0.30 + 0.26 * k, 0.52 + 0.26 * k, n) * smoothstep(720.0, 260.0, far);
          vec3 c = mix(dark, light, clamp(k * 0.75 + (n - 0.45) * 1.3, 0.0, 1.0));
          gl_FragColor = vec4(c, a * mix(0.95, 0.5, k));
          #include <colorspace_fragment>
        }`,
    });
    const layer = new T.Mesh(new T.PlaneGeometry(1500, 1500), material);
    layer.rotation.x = -Math.PI / 2;
    layer.position.y = -17 + k * 15;
    layer.renderOrder = i + 1;
    group.add(layer);
  }
  return { group, uniforms };
}

/** Carved stone: courses of blocks and stains, worked out from the place in the world. */
function stoneMaterial(roughness, bricks) {
  const material = new T.MeshStandardMaterial({ roughness, metalness: 0.05, flatShading: true, side: T.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPlace;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlace = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vPlace;\n${NOISE}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        {
          float around = abs(vPlace.x) > abs(vPlace.z) ? vPlace.z : vPlace.x;
          diffuseColor.rgb *= 0.65 + 0.7 * fbm(vec2(around, vPlace.y) * 0.45);
          ${bricks ? `
          float row = floor(vPlace.y / 0.85);
          vec2 b = vec2(around / 1.9 + mod(row, 2.0) * 0.5, vPlace.y / 0.85);
          vec2 e = min(fract(b), 1.0 - fract(b)) * vec2(1.9, 0.85);
          float fade = 1.0 - smoothstep(0.03, 0.22, fwidth(vPlace.y));
          diffuseColor.rgb *= mix(1.0, (0.45 + 0.55 * smoothstep(0.01, 0.055, min(e.x, e.y))) * (0.8 + 0.4 * hash(floor(b))), fade);` : ""}
        }`);
  };
  material.customProgramCacheKey = () => (bricks ? "bricks" : "rock");
  return material;
}

/** White hot at the bottom, deep orange at the tip, and never still. */
function flameMaterial(geometry) {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { time: { value: 0 }, range: { value: [min.y, max.y] } },
    vertexShader: `
      uniform float time; uniform vec2 range; varying float vUp;
      void main() {
        vUp = (position.y - range.x) / (range.y - range.x);
        float who = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z;
        vec3 p = position;
        p.xz *= 1.0 + 0.12 * sin(time * 9.0 + vUp * 7.0 + who);
        vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
        float lean = vUp * vUp * length(instanceMatrix[1].xyz) * (range.y - range.x);
        w.xz += lean * vec2(sin(time * 5.0 + who), cos(time * 6.3 + who)) * 0.1;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      varying float vUp;
      void main() {
        vec3 c = mix(vec3(1.0, 0.82, 0.42), vec3(1.0, 0.42, 0.08), smoothstep(0.05, 0.55, vUp));
        gl_FragColor = vec4(mix(c, vec3(0.75, 0.12, 0.02), smoothstep(0.5, 1.0, vUp)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

const BRICKS = /^(Wall|Drum|Curtain|Hall(Arch|Kerb)|Gate(Arch)|Buttress$|Merlon|Slab|Step|Bridge)/;

function buildTower(kit, layout) {
  const tower = new T.Group();
  const lamps = [];
  const m = new T.Matrix4();
  const color = new T.Color();
  const units = new T.Matrix4().makeScale(0.01, 0.01, 0.01); // the game counts in centimetres

  for (const [name, rows] of Object.entries(layout.parts)) {
    const source = kit.getObjectByName(name);
    source.updateMatrixWorld();
    const glows = rows[0][19] > 0;
    const material = name === "Flame" ? flameMaterial(source.geometry)
      : glows ? new T.MeshBasicMaterial({ side: T.DoubleSide, fog: false })
      : stoneMaterial(rows[0][15], BRICKS.test(name));
    const mesh = new T.InstancedMesh(source.geometry, material, rows.length);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = !glows;
    mesh.frustumCulled = false;
    rows.forEach((r, i) => {
      m.set(r[0], r[3], r[6], r[9], r[1], r[4], r[7], r[10], r[2], r[5], r[8], r[11], 0, 0, 0, 1);
      m.premultiply(units).multiply(source.matrixWorld);
      mesh.setMatrixAt(i, m);
      if (glows) {
        color.setRGB(r[16], r[17], r[18]).multiplyScalar(name === "WindowGlow" ? 0.9 : 1.6);
        // The rune cracks are thin; the rest gets a soft halo.
        if (!/Rune/.test(name)) {
          const lift = name === "Flame" ? 0.45 * r[4] : name === "WindowGlow" ? 2.5 * r[4] : 0;
          const size = name === "WindowGlow" ? 7 : name === "Flame" ? 5.5 * r[4] : name === "DemonEye" ? 6 : 5;
          lamps.push({ at: [r[9] / 100, r[10] / 100 + lift, r[11] / 100], color: color.clone(), size, flicker: name === "Flame" ? 1 : 0.15 });
        }
      } else {
        // The game's stone is nearly black, because its camera is opened very wide at night.
        color.setRGB(r[12], r[13], r[14]).multiplyScalar(5.5);
      }
      mesh.setColorAt(i, color);
    });
    tower.add(mesh);
  }
  return { tower, lamps };
}

/** Soft round lights (halos around flames and windows, and rising embers) in one draw call. */
function makeGlow(lamps, embers) {
  const n = lamps.length + embers;
  const at = new Float32Array(n * 3), tint = new Float32Array(n * 3), info = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const lamp = lamps[i];
    if (lamp) {
      at.set(lamp.at, i * 3);
      tint.set([lamp.color.r * 0.34, lamp.color.g * 0.34, lamp.color.b * 0.34], i * 3);
      info.set([lamp.size, lamp.flicker, 0], i * 3);
    } else {
      const inHall = i % 3 === 0;
      const angle = Math.random() * 6.283, r = Math.sqrt(Math.random()) * (inHall ? 8 : 46);
      at.set([Math.cos(angle) * r, inHall ? 25.6 : Math.random() * 40 - 6, Math.sin(angle) * r + (inHall ? 0 : 14)], i * 3);
      tint.set([1.5, 0.5, 0.14], i * 3);
      info.set([inHall ? 0.07 : 0.42, Math.random(), inHall ? 5 : 42], i * 3); // third: how high it rises
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(at, 3));
  geometry.setAttribute("tint", new T.BufferAttribute(tint, 3));
  geometry.setAttribute("info", new T.BufferAttribute(info, 3));
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { time: { value: 0 }, lines: { value: 1 } },
    vertexShader: `
      attribute vec3 tint, info; uniform float time, lines; varying vec3 vTint;
      void main() {
        vec3 p = position; float light = 1.0;
        if (info.z > 0.0) {
          float life = fract(time * (0.03 + 0.04 * info.y) + info.y * 17.0);
          p.y += life * info.z;
          p.xz += vec2(sin(time * 0.6 + info.y * 40.0), cos(time * 0.47 + info.y * 70.0)) * (0.3 + life * info.z * 0.05);
          light = sin(life * 3.1416);
        } else {
          light = 1.0 - info.y * 0.22 * (0.5 + 0.5 * sin(time * 9.0 + position.x * 5.0) * sin(time * 5.3 + position.z * 3.0));
        }
        vec4 v = viewMatrix * vec4(p, 1.0);
        gl_PointSize = min(info.x * lines * projectionMatrix[1][1] / -v.z, 500.0);
        v.xyz *= 1.0 - min(0.9 / -v.z, 0.1); // a little towards the eye, so the wall behind does not cut it
        vTint = tint * light;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `
      varying vec3 vTint;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = max(0.0, 1.0 - d);
        gl_FragColor = vec4(vTint * (a * a * 0.55 + pow(a, 8.0)), 1.0);
      }`,
  });
  const points = new T.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 20;
  return points;
}

// Who stands where in the hall (metres, on its floor at y = 25.5).
const CAST = [
  { model: "SK_Martin", clip: "Idle", at: [0.45, 1.9], turn: 0.05 },
  { model: "SK_Rin", clip: "Idle", at: [-0.65, 1.2], turn: 0.22 },
  { model: "SK_Sora", clip: "Idle", at: [1.65, 1.0], turn: -0.2 },
  { model: "SK_Pip", clip: "Idle", at: [-1.7, 2.1], turn: 0.3 },
  { model: "SK_Reaper", clip: "Reaper_Idle", at: [0.35, -3.6], turn: 0, scale: 1.7 },
];

function buildParty(gltf) {
  const party = new T.Group();
  const mixers = [];
  const bones = gltf.scene.children[0];
  for (const role of CAST) {
    // One skeleton is shared by all in the file; each actor gets a copy of its own.
    const actor = T.cloneSkinned(bones);
    const meshes = [];
    actor.traverse((o) => { if (o.isMesh) meshes.push(o); });
    for (const o of meshes) {
      if (o.name !== role.model) { o.removeFromParent(); continue; }
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
      o.material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
    }
    const place = new T.Group();
    place.add(actor);
    place.position.set(role.at[0], 25.5, role.at[1]);
    place.rotation.y = role.turn;
    place.scale.setScalar(0.01 * (role.scale || 1));
    party.add(place);
    const mixer = new T.AnimationMixer(actor);
    const clip = gltf.animations.find((a) => a.name === role.clip);
    if (clip) {
      mixer.clipAction(clip).play();
      mixer.setTime(role.at[0] * 0.37 + 1); // not all in step
    }
    mixers.push(mixer);
  }
  return { party, mixers };
}

async function start() {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;

  const loader = new T.GLTFLoader().setMeshoptDecoder(T.MeshoptDecoder);
  const base = new URL("../models/", import.meta.url);
  const [kit, layout, people] = await Promise.all([
    loader.loadAsync(new URL("tower-parts.glb", base).href),
    fetch(new URL("tower-layout.json", base)).then((r) => r.json()),
    loader.loadAsync(new URL("party.glb", base).href),
  ]);

  const scene = new T.Scene();
  scene.fog = new T.FogExp2(0, 0.0021);
  const camera = new T.PerspectiveCamera(42, 1, 0.3, 2000);

  const sky = makeSky();
  const clouds = makeClouds(small.matches ? 4 : 6);
  const { tower, lamps } = buildTower(kit.scene, layout);
  const glow = makeGlow(lamps, small.matches ? 120 : 240);
  const flames = tower.getObjectByName("Flame").material;
  const { party, mixers } = buildParty(people);
  scene.add(sky, clouds.group, tower, glow, party);

  const fill = new T.HemisphereLight(0x6f80c8, 0x2a1c30, 1.5);
  const moon = new T.DirectionalLight(0xffffff, 4.2);
  moon.position.set(120, 110, 30);
  moon.target.position.set(0, 40, 0);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -75, right: 75, top: 85, bottom: -65, near: 20, far: 320 });
  moon.shadow.bias = -0.0008;
  moon.shadow.normalBias = 0.15;
  scene.add(fill, moon, moon.target);

  const fires = layout.lights.filter((l) => l.candela < 100).map((l) => {
    const light = new T.PointLight(new T.Color(...l.color), 130, 26, 1.8);
    light.position.set(l.loc[0] / 100, l.loc[1] / 100, l.loc[2] / 100);
    scene.add(light);
    return light;
  });
  const gateFire = new T.PointLight(0xff6a24, 1500, 40, 1.9);
  gateFire.position.set(0, 7, 24);
  const chandelier = new T.SpotLight(0xb9c4ff, 480, 30, 0.62, 0.7, 1.9);
  chandelier.position.set(3, 37, 6.5);
  chandelier.target.position.set(0, 25.5, 0.6);
  chandelier.castShadow = true;
  chandelier.shadow.mapSize.set(1024, 1024);
  Object.assign(chandelier.shadow.camera, { near: 6, far: 22 });
  chandelier.shadow.bias = -0.0005;
  chandelier.shadow.normalBias = 0.02;
  scene.add(gateFire, chandelier, chandelier.target);

  // ---------------------------------------------------------------- camera

  const stops = [...document.querySelectorAll("[data-shot]")];
  const covers = [...document.querySelectorAll("[data-covers-scene]")];
  const view = { eye: new T.Vector3(), at: new T.Vector3(), fov: 42, side: 0, dawn: 0, tall: 1 };
  const other = new T.Vector3();
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    mouse.x = e.clientX / innerWidth - 0.5;
    mouse.y = e.clientY / innerHeight - 0.5;
  }, { passive: true });

  /** Reads the scroll position: which two shots are we between, and how far? */
  function aim() {
    const middle = innerHeight * 0.5;
    let from = SHOTS[stops[0].dataset.shot], to = from, t = 0;
    for (let i = 0; i < stops.length; i++) {
      const box = stops[i].getBoundingClientRect();
      // A stop holds its shot while the middle of the window is inside it.
      if (box.top <= middle) { from = to = SHOTS[stops[i].dataset.shot]; t = 0; }
      const next = stops[i + 1];
      if (next && box.bottom < middle) {
        const start = box.bottom, end = next.getBoundingClientRect().top;
        if (end > middle) { to = SHOTS[next.dataset.shot]; t = (middle - start) / Math.max(1, end - start); }
      }
    }
    t = t * t * (3 - 2 * t);
    view.eye.fromArray(from.eye).lerp(other.fromArray(to.eye), t);
    view.at.fromArray(from.at).lerp(other.fromArray(to.at), t);
    for (const key of ["fov", "side", "dawn", "tall"]) view[key] = from[key] + (to[key] - from[key]) * t;
  }

  let width = 0, height = 0, quality = 1;
  function resize() {
    // Phones change innerHeight whenever the address bar moves; the canvas (100lvh) does not.
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w === width && h === height) return;
    width = w; height = h;
    renderer.setPixelRatio(Math.min(devicePixelRatio, small.matches ? 1.5 : 1.75) * quality);
    renderer.setSize(w, h, false);
    glow.material.uniforms.lines.value = canvas.height * 0.5;
  }

  const lit = {};
  function draw(time) {
    resize();
    aim();
    const tall = width / height < 0.9;
    const reach = view.eye.distanceTo(view.at);
    camera.fov = tall ? view.fov * view.tall : view.fov;
    camera.aspect = width / height;
    camera.position.copy(view.eye);
    mouse.sx += (mouse.x - mouse.sx) * 0.05;
    mouse.sy += (mouse.y - mouse.sy) * 0.05;
    camera.position.x += mouse.sx * reach * 0.09 + (calm.matches ? 0 : Math.sin(time * 0.17) * reach * 0.012);
    camera.position.y -= mouse.sy * reach * 0.045;
    camera.lookAt(view.at);
    // Off-centre picture, so the text has a quiet side (left on wide screens, bottom on phones).
    camera.setViewOffset(width, height, tall ? 0 : -view.side * width, tall ? height * 0.16 : 0, width, height);
    camera.updateProjectionMatrix();

    for (const key in NIGHT) (lit[key] ||= new T.Color()).copy(NIGHT[key]).lerp(DAWN[key], view.dawn);
    sky.position.copy(camera.position);
    sky.material.uniforms.dawn.value = view.dawn;
    sky.material.uniforms.top.value.copy(lit.top);
    sky.material.uniforms.low.value.copy(lit.low);
    scene.fog.color.copy(lit.fog);
    clouds.uniforms.light.value.copy(lit.cloud).multiplyScalar(0.8);
    clouds.uniforms.dark.value.copy(lit.fog).multiplyScalar(0.55);
    moon.color.copy(lit.moon);
    sky.material.uniforms.time.value = clouds.uniforms.time.value = flames.uniforms.time.value = glow.material.uniforms.time.value = time;
    fires.forEach((f, i) => { f.intensity = 85 * (0.88 + 0.12 * Math.sin(time * 8 + i * 2.4) * Math.sin(time * 4.7 + i)); });
    // The heroes are only worth drawing from close by.
    party.visible = chandelier.castShadow = reach < 60;
    fill.intensity = 0.55 + 0.95 * Math.min(1, Math.max(0, (reach - 10) / 60)); // under the roof it is darker
    renderer.render(scene, camera);
  }

  // The moon's shadows never change: draw them once, then leave only the heroes to cast new ones.
  draw(0);
  moon.shadow.autoUpdate = false;
  for (const part of tower.children) part.castShadow = false;
  canvas.classList.add("ready");

  // ---------------------------------------------------------------- loop

  const hidden = () => document.hidden || covers.some((c) => { const b = c.getBoundingClientRect(); return b.top <= 0 && b.bottom >= innerHeight; });
  let last = 0, time = 0, slow = 0, counted = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const step = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (hidden()) return;
    time += step;
    if (party.visible) for (const mixer of mixers) mixer.update(step);
    draw(time);
    // Too slow for this computer? Draw fewer pixels.
    counted++;
    slow += step > 1 / 40 ? 1 : 0;
    if (counted === 60) {
      if (slow > 30 && quality > 0.5) { quality *= 0.75; width = 0; }
      counted = slow = 0;
    }
  }

  const still = () => { if (calm.matches && !hidden()) draw(8); };
  if (calm.matches) {
    // No motion of its own: the picture only follows the scrolling.
    still();
    addEventListener("scroll", still, { passive: true });
    addEventListener("resize", still);
  } else {
    requestAnimationFrame(frame);
  }
}

if (canvas) {
  // Without WebGL the still picture behind the canvas stays (see style.css).
  start().catch((error) => { console.warn("The 3D scene could not start:", error); canvas.remove(); });
}
