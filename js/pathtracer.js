// A small path tracer in a fragment shader, for the Dungeons and Martin page.
//
// It is not the game's code (the game uses Unreal's path tracer). It shows, on a toy scene, two
// ideas the game relies on: drawing light directions from the lights and from the material and
// combining both (multiple importance sampling, "Importance Sampling for Production Rendering",
// SIGGRAPH 2010 course), and averaging many noisy pictures into a clean one.

"use strict";
(() => {
const root = document.getElementById("tracer");

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1); }`;

const TRACE = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D before;
uniform vec2 size;
uniform int frame;     // how many pictures are in the average already
uniform uint seed;
uniform int mode;      // 0: sample the material, 1: sample the lights, 2: both
uniform vec2 turn;     // camera angles
out vec4 result;

const float PI = 3.14159265;
uint state;
float rnd() { // PCG
  state = state * 747796405u + 2891336453u;
  uint w = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return float((w >> 22u) ^ w) / 4294967296.0;
}

// ------------------------------------------------------------ scene

struct Hit { float t; vec3 n; vec3 color; float rough; float metal; int light; };

// Two fires (sphere: place, radius) and the moon (direction, cosine of its radius).
const vec4 FIRE[2] = vec4[2](vec4(-2.35, 1.42, -1.1, 0.2), vec4(2.5, 1.42, -0.6, 0.12));
const vec3 FIRE_LIGHT[2] = vec3[2](vec3(30.0, 10.5, 2.6), vec3(70.0, 20.0, 4.5));
const vec3 MOON = vec3(0.42, 0.62, 0.66);
const float MOON_COS = 0.9985;
const vec3 MOON_LIGHT = vec3(75.0, 88.0, 130.0);

void sphere(vec3 o, vec3 d, vec3 c, float r, vec3 color, float rough, float metal, int light, inout Hit h) {
  vec3 p = o - c; float b = dot(p, d), q = b * b - dot(p, p) + r * r;
  if (q < 0.0) return;
  q = sqrt(q);
  float t = -b - q; if (t < 1e-3) t = -b + q;
  if (t > 1e-3 && t < h.t) h = Hit(t, (o + d * t - c) / r, color, rough, metal, light);
}
void blob(vec3 o, vec3 d, vec3 c, vec3 r, vec3 color, float rough, inout Hit h) { // ellipsoid
  vec3 p = (o - c) / r, e = d / r; float a = dot(e, e), b = dot(p, e), q = b * b - a * (dot(p, p) - 1.0);
  if (q < 0.0) return;
  float t = (-b - sqrt(q)) / a;
  if (t > 1e-3 && t < h.t) h = Hit(t, normalize((p + e * t) / r), color, rough, 0.0, -1);
}
void box(vec3 o, vec3 d, vec3 c, vec3 s, vec3 color, float rough, inout Hit h) {
  vec3 m = 1.0 / d, n = m * (o - c), k = abs(m) * s, a = -n - k, b = -n + k;
  float t = max(max(a.x, a.y), a.z), f = min(min(b.x, b.y), b.z);
  if (t > f || t < 1e-3 || t > h.t) return;
  h = Hit(t, -sign(d) * step(a.yzx, a.xyz) * step(a.zxy, a.xyz), color, rough, 0.0, -1);
}

Hit trace(vec3 o, vec3 d) {
  Hit h = Hit(1e9, vec3(0), vec3(0), 1.0, 0.0, -1);
  if (d.y < 0.0) {
    float t = -o.y / d.y;
    vec3 p = o + d * t;
    if (t > 1e-3 && length(p.xz) < 7.0) {
      vec2 g = fract(p.xz), id = floor(p.xz);
      float gap = step(0.03, min(min(g.x, g.y), min(1.0 - g.x, 1.0 - g.y)));
      float v = fract(sin(dot(id, vec2(12.99, 78.23))) * 43758.5);
      h = Hit(t, vec3(0, 1, 0), vec3(0.23, 0.24, 0.3) * (0.7 + 0.5 * v) * (0.25 + 0.75 * gap), mix(0.12, 0.5, v), 0.0, -1);
    }
  }
  const vec3 stone = vec3(0.3, 0.28, 0.33);
  for (int i = 0; i < 4; i++) {
    float x = float(i) * 2.2 - 3.3;
    box(o, d, vec3(x, 2.0, -3.4), vec3(0.32, 2.0, 0.32), stone, 0.6, h);
    box(o, d, vec3(x, 0.15, -3.4), vec3(0.46, 0.15, 0.46), stone, 0.6, h);
  }
  box(o, d, vec3(0, 4.2, -3.4), vec3(4.2, 0.25, 0.5), stone, 0.6, h);
  for (int i = 0; i < 2; i++) {
    box(o, d, vec3(FIRE[i].x, 0.55, FIRE[i].z), vec3(0.09, 0.55, 0.09), vec3(0.12), 0.35, h);
    box(o, d, vec3(FIRE[i].x, 1.12, FIRE[i].z), vec3(0.24, 0.05, 0.24), vec3(0.12), 0.35, h);
    sphere(o, d, FIRE[i].xyz, FIRE[i].w, vec3(0), 1.0, 0.0, i, h);
  }
  // The heroes of this picture: a slime, its little brother, a steel ball and a golden one.
  const vec3 slime = vec3(0.13, 0.62, 0.2);
  blob(o, d, vec3(0.0, 0.5, 0.0), vec3(0.72, 0.62, 0.68), slime, 0.12, h);
  sphere(o, d, vec3(-0.24, 0.68, 0.585), 0.09, vec3(0.01), 0.1, 0.0, -1, h);
  sphere(o, d, vec3(0.24, 0.68, 0.585), 0.09, vec3(0.01), 0.1, 0.0, -1, h);
  blob(o, d, vec3(-1.15, 0.24, 0.85), vec3(0.34, 0.3, 0.33), vec3(0.18, 0.4, 0.75), 0.12, h);
  sphere(o, d, vec3(-1.25, 0.33, 1.13), 0.045, vec3(0.01), 0.1, 0.0, -1, h);
  sphere(o, d, vec3(-1.02, 0.33, 1.13), 0.045, vec3(0.01), 0.1, 0.0, -1, h);
  sphere(o, d, vec3(1.4, 0.55, 0.25), 0.55, vec3(0.9, 0.92, 0.96), 0.06, 1.0, -1, h);
  sphere(o, d, vec3(0.85, 0.26, 1.2), 0.26, vec3(1.0, 0.68, 0.28), 0.28, 1.0, -1, h);
  return h;
}

vec3 sky(vec3 d) { return mix(vec3(0.05, 0.055, 0.11), vec3(0.012, 0.018, 0.05), smoothstep(0.0, 0.6, d.y)); }

// ------------------------------------------------------------ lights: chosen one in three

mat3 basis(vec3 n) {
  float s = n.z >= 0.0 ? 1.0 : -1.0, a = -1.0 / (s + n.z), b = n.x * n.y * a;
  return mat3(vec3(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3(b, s + n.y * n.y * a, -n.y), n);
}
float cosOf(int i, vec3 p) {
  if (i == 2) return MOON_COS;
  vec3 v = FIRE[i].xyz - p; return sqrt(max(0.0, 1.0 - FIRE[i].w * FIRE[i].w / dot(v, v)));
}
vec3 aimOf(int i, vec3 p) { return i == 2 ? normalize(MOON) : normalize(FIRE[i].xyz - p); }
float lightPdf(int i, vec3 p) { return 1.0 / (3.0 * 2.0 * PI * max(1.0 - cosOf(i, p), 1e-7)); }

// ------------------------------------------------------------ material: diffuse + GGX

float D(float nh, float a) { float k = nh * nh * (a * a - 1.0) + 1.0; return a * a / (PI * k * k); }
float G1(float x, float a) { return 2.0 * x / (x + sqrt(a * a + (1.0 - a * a) * x * x)); }
vec3 F(vec3 f0, float u) { return f0 + (1.0 - f0) * pow(1.0 - u, 5.0); }
float glossy(Hit h) { return h.metal > 0.5 ? 1.0 : 0.4; } // share of the samples for the highlight

/** Material times cosine (xyz) and the chance that bounce() picks this direction (w). */
vec4 evaluate(Hit h, vec3 v, vec3 l) {
  float nl = dot(h.n, l), nv = dot(h.n, v);
  if (nl <= 0.0 || nv <= 0.0) return vec4(0);
  vec3 m = normalize(v + l);
  float a = max(h.rough * h.rough, 0.004), nh = dot(h.n, m), vh = dot(v, m), d = D(nh, a);
  vec3 f = F(mix(vec3(0.04), h.color, h.metal), vh);
  vec3 spec = f * d * G1(nl, a) * G1(nv, a) / (4.0 * nv);
  vec3 diff = (1.0 - f) * h.color * (1.0 - h.metal) * nl / PI;
  float g = glossy(h);
  return vec4(spec + diff, g * d * nh / (4.0 * vh) + (1.0 - g) * nl / PI);
}
vec3 bounce(Hit h, vec3 v) {
  float r = rnd(), phi = 2.0 * PI * rnd(); mat3 b = basis(h.n);
  if (rnd() < glossy(h)) {
    float a = max(h.rough * h.rough, 0.004), c = sqrt((1.0 - r) / (1.0 + (a * a - 1.0) * r)), s = sqrt(max(0.0, 1.0 - c * c));
    return reflect(-v, b * vec3(s * cos(phi), s * sin(phi), c));
  }
  return b * vec3(sqrt(r) * cos(phi), sqrt(r) * sin(phi), sqrt(1.0 - r));
}

float power(float a, float b) { return a * a / (a * a + b * b); }

vec3 path(vec3 o, vec3 d) {
  vec3 sum = vec3(0), carry = vec3(1);
  float pdf = 0.0;  // of the last bounce; 0 on the way out of the camera
  for (int i = 0; i <= 4; i++) {
    Hit h = trace(o, d);
    int light = h.light;
    vec3 glow = vec3(0);
    if (h.t > 1e8) {
      sum += carry * sky(d);
      if (dot(d, normalize(MOON)) > MOON_COS) { light = 2; glow = MOON_LIGHT; }
    } else if (light >= 0) glow = FIRE_LIGHT[light];
    if (light >= 0) {
      // Found a light by chance. How much does that count, given that we also look for lights on purpose?
      float w = pdf == 0.0 || mode == 0 ? 1.0 : mode == 1 ? 0.0 : power(pdf, lightPdf(light, o));
      return sum + carry * glow * w;
    }
    if (h.t > 1e8 || i == 4) return sum;

    vec3 p = o + d * h.t + h.n * 1e-3, v = -d;
    if (mode != 0) {
      int k = min(int(rnd() * 3.0), 2);
      float c = 1.0 - rnd() * (1.0 - cosOf(k, p)), s = sqrt(max(0.0, 1.0 - c * c)), phi = 2.0 * PI * rnd();
      vec3 l = basis(aimOf(k, p)) * vec3(s * cos(phi), s * sin(phi), c);
      vec4 f = evaluate(h, v, l);
      if (f.w > 0.0) {
        Hit q = trace(p, l);
        if (k == 2 ? q.t > 1e8 : q.light == k) {
          float pl = lightPdf(k, p);
          sum += carry * f.xyz * (k == 2 ? MOON_LIGHT : FIRE_LIGHT[k]) / pl * (mode == 2 ? power(pl, f.w) : 1.0);
        }
      }
    }
    d = bounce(h, v);
    vec4 f = evaluate(h, v, d);
    if (f.w <= 0.0) return sum;
    carry *= f.xyz / f.w;
    pdf = f.w;
    o = p;
  }
  return sum;
}

void main() {
  uvec2 px = uvec2(gl_FragCoord.xy);
  state = px.x * 1973u + px.y * 9277u + seed * 26699u; rnd(); state ^= px.y * 7919u; rnd();
  vec2 uv = (gl_FragCoord.xy + vec2(rnd(), rnd()) - 0.5 - size * 0.5) / size.y;
  vec3 at = vec3(0.05, 0.85, -0.2);
  vec3 back = vec3(sin(turn.x) * cos(turn.y), sin(turn.y), cos(turn.x) * cos(turn.y));
  vec3 right = normalize(cross(vec3(0, 1, 0), back)), up = cross(back, right);
  vec3 c = path(at + back * 6.2, normalize(right * uv.x * 0.78 + up * uv.y * 0.78 - back));
  if (any(isnan(c)) || any(isinf(c))) c = vec3(0);
  vec3 old = frame == 0 ? vec3(0) : texelFetch(before, ivec2(px), 0).rgb;
  result = vec4(mix(old, c, 1.0 / float(frame + 1)), 1);
}`;

const SHOW = `#version 300 es
precision highp float;
uniform sampler2D picture; uniform vec2 screen; out vec4 color;
vec3 film(vec3 x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() { color = vec4(pow(film(texture(picture, gl_FragCoord.xy / screen).rgb * 1.5), vec3(1.0 / 2.2)), 1); }`;

function start() {
  const canvas = root.querySelector("canvas");
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
  if (!gl || !gl.getExtension("EXT_color_buffer_float")) throw new Error("needs WebGL 2 with float render targets");

  const program = (fragment) => {
    const p = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return { p, at: (name) => gl.getUniformLocation(p, name) };
  };
  const trace = program(TRACE), show = program(SHOW);
  gl.bindVertexArray(gl.createVertexArray());

  let targets = [], width = 0, height = 0;
  function resize() {
    const scale = Math.min(1, 860 / canvas.clientWidth);
    const w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale);
    if (w === width && h === height) return;
    width = canvas.width = w; height = canvas.height = h;
    for (const t of targets) { gl.deleteTexture(t.texture); gl.deleteFramebuffer(t.buffer); }
    targets = [0, 1].map(() => {
      const texture = gl.createTexture(), buffer = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h);
      for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return { texture, buffer };
    });
    count = 0;
  }

  const MOST = 2000;
  const counter = root.querySelector("[data-count]");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let mode = 2, keep = true, count = 0, seed = 1, turn = [0.12, 0.2], visible = false, running = false;

  function step() {
    resize();
    const [from, to] = targets;
    gl.viewport(0, 0, width, height);
    gl.useProgram(trace.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.buffer);
    gl.bindTexture(gl.TEXTURE_2D, from.texture);
    gl.uniform2f(trace.at("size"), width, height);
    gl.uniform1i(trace.at("frame"), keep ? count : 0);
    gl.uniform1ui(trace.at("seed"), seed++);
    gl.uniform1i(trace.at("mode"), mode);
    gl.uniform2f(trace.at("turn"), ...turn);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(show.p);
    gl.bindTexture(gl.TEXTURE_2D, to.texture);
    gl.uniform2f(show.at("screen"), width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    targets = [to, from];
    count = keep ? count + 1 : 1;
    counter.textContent = count;
  }
  function loop() {
    // Done when the average is long enough. Without memory, one still picture is enough for people who avoid motion.
    if (!visible || document.hidden || count >= MOST || (!keep && calm && count)) { running = false; return; }
    step();
    requestAnimationFrame(loop);
  }
  const wake = () => { if (!running) { running = true; requestAnimationFrame(loop); } };
  const restart = () => { count = 0; wake(); };

  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); }).observe(canvas);
  document.addEventListener("visibilitychange", wake);
  addEventListener("resize", restart);
  for (const input of root.querySelectorAll("input")) {
    input.addEventListener("change", () => {
      if (input.name === "sampling") mode = Number(input.value); else keep = input.checked;
      restart();
    });
  }
  const rotate = (x, y) => {
    turn = [Math.max(-1.1, Math.min(1.1, turn[0] + x)), Math.max(0.03, Math.min(0.9, turn[1] + y))];
    restart();
  };
  canvas.addEventListener("pointerdown", (e) => canvas.setPointerCapture(e.pointerId));
  canvas.addEventListener("pointermove", (e) => { if (canvas.hasPointerCapture(e.pointerId)) rotate(-e.movementX * 0.006, e.movementY * 0.004); });
  canvas.addEventListener("keydown", (e) => {
    const by = { ArrowLeft: [-0.08, 0], ArrowRight: [0.08, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key];
    if (by) { e.preventDefault(); rotate(...by); }
  });
}

if (root) {
  try { start(); } catch (error) {
    console.warn("The path tracer could not start:", error);
    root.classList.add("unsupported");
  }
}
})();
