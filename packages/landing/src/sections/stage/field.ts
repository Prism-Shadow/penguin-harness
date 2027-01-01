/**
 * The field: some fifty thousand points on concentric orbits, drawn with WebGL, as light in the
 * dark or as ink on paper. Seen from above
 * and to the side it is the orbit of the logo, two crescents of light round whatever stands in
 * the middle; seen from the front it is the ring of the RSI Loop.
 *
 * One buffer that never changes and one draw call a frame: a point knows only its orbit, its
 * place on it and a seed, and the shader works out the rest from the uniforms below. Nothing here
 * knows the page; pose.ts says where the ring stands and what runs along it.
 */
import type { Pose } from "./pose";

/** Lights that can run at the same time. */
export const MAX_RUNS = 6;

export interface FieldFrame {
  /** The light theme: points are ink, and where much would shine they are darker and bluer. */
  paper: boolean;
  /** How many of the points are drawn, 0 to 1; fewer ones are brighter, the ring looks the same. */
  share: number;
  /** Seconds; the orbits turn with it. */
  time: number;
  pose: Pose;
  /** How much is going on, 0 to 1: at rest the field is dim and still. */
  energy: number;
  /** 0 to 1: a failure takes the light out of the ring and its points out of their orbits. */
  disorder: number;
  /** Lights on the ring: the angle of each head, how bright, and how long its tail is. */
  runs: readonly { angle: number; light: number; tail: number }[];
  /** How far a finished loop's wave has spread, 0 to 1; 0 and 1 show nothing. */
  wave: number;
  /** Boxes in CSS px with words in them, where the field keeps its distance. */
  quiet: readonly { x: number; y: number; w: number; h: number }[];
}

const MAX_QUIET = 4;
const ORBITS = 96;
const ORBITS_SMALL = 56;

const POINT = /* glsl */ `
precision highp float;
attribute vec4 a;            // angle, orbit 0..1, seed, size
uniform vec2 uView;          // css px
uniform float uDpr, uTime, uEnergy, uDisorder, uWave, uRadius, uSpread, uFocal, uOpen, uTurn, uSize, uAway, uGain, uPaper;
uniform vec2 uCentre;
uniform mat3 uTilt;
uniform vec3 uRun[${MAX_RUNS}];
uniform vec4 uQuiet[${MAX_QUIET}];
varying vec4 vColour;
varying float vSoft;
const float TAU = 6.2831853;

float lobe(float angle, float at, float wide) {
  float d = abs(mod(angle - at + 3.14159265, TAU) - 3.14159265) / wide;
  return exp(-d * d);
}

void main() {
  float orbit = a.y, seed = a.z;
  float off = orbit * 2.0 - 1.0;
  float angle = a.x + uTime * (0.034 - 0.012 * off);

  // The logo's orbit: two crescents, one at the back left, a long one in front to the right.
  // Each is a brush stroke, broad in the middle and drawn together to a line at its ends.
  float crescent = max(lobe(angle - uTurn, 3.25, 0.62), lobe(angle - uTurn, 0.45, 0.8));
  float body = mix(0.16 + 0.84 * smoothstep(0.02, 0.5, crescent), 1.0, uOpen);
  // Open, the band lies inside the ring: its sharp edge is outside, where words may stand.
  float width = uSpread * mix(0.035 + 0.965 * crescent, -0.5, uOpen);
  // The orbits lie close at the inner edge, which is sharp, and thin out from there.
  float out_ = pow(orbit, 1.7);

  // Lights running along the ring, with what they stir up behind them.
  float head = 0.0, tail = 0.0;
  for (int i = 0; i < ${MAX_RUNS}; i++) {
    float behind = mod(uRun[i].x - angle, TAU);
    float ahead = TAU - behind;
    float near = min(behind, ahead);
    float light = uRun[i].y;
    head += light * exp(-near * near * 900.0);
    tail += light * exp(-behind / max(uRun[i].z, 0.001)) * (1.0 - exp(-ahead * 60.0));
  }

  float swell = sin(angle * 3.0 - uTime * 0.5 + off * 1.7) * 0.012
              + sin(angle * 7.0 + uTime * 0.33 + off * 4.0) * 0.005;
  float wake = tail * sin(off * 9.0 - uTime * 3.0 + angle * 24.0) * 0.022;
  float loose = uDisorder * (seed - 0.5);
  float rise = swell * (0.6 + uEnergy) + wake + loose * 0.15 * sin(uTime * 0.9 + seed * 60.0);
  float r = 1.0 + out_ * width * (1.0 - 0.5 * head) + loose * 0.1;

  vec3 p = uTilt * vec3(cos(angle) * r, sin(angle) * r, rise) * uRadius;
  float near = uFocal / (uFocal + p.z);
  vec2 at = uCentre + p.xy * near;

  // Lines of the ring: some orbits carry more light than others.
  float line = 0.3 + 0.9 * pow(0.5 + 0.5 * sin(orbit * 61.0) * sin(orbit * 23.0 + 1.3), 2.0);
  float edge = 1.0 - 0.94 * smoothstep(0.0, 1.0, orbit);
  float light = body * line * edge * (1.25 + 0.9 * uEnergy);
  light *= 0.72 + 0.28 * sin(seed * 90.0 + uTime * (0.6 + 2.2 * uEnergy));
  light *= 1.0 - 0.6 * uDisorder;
  float hush = 1.0;
  float core = exp(-orbit * orbit * 9.0);
  light += (0.2 + 0.8 * core) * (tail * 0.75 + head * 1.5);
  float spread = uWave * 1.9;
  float ripple = exp(-pow((r - 0.55 - spread) * 9.0, 2.0)) * (1.0 - uWave) * step(0.0001, uWave);
  light += ripple * 1.3 * edge + core * step(0.0001, uWave) * (1.0 - uWave) * 0.7;

  // Away from words.
  for (int i = 0; i < ${MAX_QUIET}; i++) {
    vec4 q = uQuiet[i];
    vec2 d = max(abs(at - q.xy) - q.zw, 0.0);
    hush *= mix(0.06, 1.0, smoothstep(6.0, uAway, length(d)));
  }
  // A faint ink is seen on white where a faint light is not in the dark.
  light *= mix(hush, hush * hush * hush, uPaper);

  // Out of focus a point is larger and as much fainter: near ones soften, the rest stay sharp.
  float blur = smoothstep(1.12, 1.9, near) * 7.0;
  float size = uSize * (0.7 + 0.75 * a.w) * near * (1.0 + 0.7 * head + 0.35 * tail) + blur;
  light *= mix(1.0, 0.16, smoothstep(0.0, 6.0, blur));
  light *= smoothstep(0.35, 0.8, near) * uGain;

  vec3 steel = vec3(0.60, 0.69, 0.84), blue = vec3(0.16, 0.44, 1.0), white = vec3(0.86, 0.93, 1.0);
  float heat = clamp(tail * 1.1 + ripple + crescent * 0.42 * (1.0 - uOpen) + 0.12, 0.0, 1.0);
  float peak = clamp(head * 1.3 + ripple * 0.3, 0.0, 1.0);
  vec3 shine = mix(mix(steel, blue, heat), white, peak) * light;
  // On paper nothing adds up to white: the same light is the strength of an ink, from slate over
  // the blue of the logo to its darkest.
  vec3 slate = vec3(0.36, 0.46, 0.64), ink = vec3(0.06, 0.37, 0.98), deep = vec3(0.01, 0.16, 0.62);
  vec3 tint = mix(mix(slate, ink, clamp(heat * 1.35, 0.0, 1.0)), deep, peak);
  float cover = 1.0 - exp(-light * 2.6);
  vColour = mix(vec4(shine, 0.0), vec4(tint * cover, cover), uPaper);
  vSoft = blur;
  gl_Position = vec4(at / uView * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
  gl_PointSize = light < 0.004 ? 0.0 : max(size * uDpr, 1.0);
}`;

const POINT_INK = /* glsl */ `
precision mediump float;
varying vec4 vColour;
varying float vSoft;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - smoothstep(vSoft > 0.5 ? 0.0 : 0.55, 1.0, d);
  gl_FragColor = vColour * a;
}`;

/** The dark the ring stands in, and what little light its middle throws on it; or the page's white,
    with the pale blue of a lit room inside the ring. */
const GROUND = /* glsl */ `
attribute vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;
const GROUND_INK = /* glsl */ `
precision highp float;
uniform vec2 uView, uCentre;
uniform float uDpr, uRadius, uEnergy, uPaper;
void main() {
  vec2 at = vec2(gl_FragCoord.x, uView.y * uDpr - gl_FragCoord.y) / uDpr;
  vec2 d = (at - uCentre) / uRadius * vec2(0.8, 1.25);
  float pool = exp(-dot(d, d) * 1.6) * (0.55 + 0.45 * uEnergy);
  // Without a sine: of a large number some renderers have none, and the pixel turns black.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) / 255.0;
  vec3 dark = vec3(0.024, 0.029, 0.038) + pool * vec3(0.012, 0.026, 0.062) + grain;
  vec3 white = vec3(1.0) - pool * vec3(0.125, 0.07, 0.014) - grain * smoothstep(0.0, 0.1, pool);
  gl_FragColor = vec4(mix(dark, white, uPaper), 1.0);
}`;

function program(gl: WebGLRenderingContext, vertex: string, fragment: string) {
  const made = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
  }
  gl.bindAttribLocation(made, 0, "a");
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) return null;
  const names = new Map<string, WebGLUniformLocation | null>();
  return {
    use: () => gl.useProgram(made),
    at: (name: string) => {
      if (!names.has(name)) names.set(name, gl.getUniformLocation(made, name));
      return names.get(name)!;
    },
  };
}

/**
 * The points: evenly spaced on every orbit, and each orbit begun somewhere else. They are stored
 * in an order that jumps about, so that any first part of them is the whole ring, only thinner.
 */
export function points(orbits: number): Float32Array {
  const each = Math.round(orbits * 6.2);
  const count = orbits * each;
  const data = new Float32Array(count * 4);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const starts = Array.from({ length: orbits }, () => random() * Math.PI * 2);
  // A prime larger than any count of points here shares no factor with it: every place once.
  const stride = 100_003 % count;
  for (let i = 0, at = 0; i < count; i++, at = (at + stride) % count) {
    const orbit = Math.floor(at / each);
    data[i * 4] = starts[orbit]! + ((at % each) / each) * Math.PI * 2;
    data[i * 4 + 1] = (orbit + 0.5) / orbits;
    data[i * 4 + 2] = random();
    data[i * 4 + 3] = random() ** 2;
  }
  return data;
}

export interface Field {
  resize(width: number, height: number, dpr: number): void;
  draw(frame: FieldFrame): void;
  dispose(): void;
}

/** Null where the browser has no WebGL: the stage is then simply dark. */
export function createField(canvas: HTMLCanvasElement, small: boolean): Field | null {
  const gl = canvas.getContext("webgl", {
    // All that is drawn is opaque. But whenever a browser shows the canvas empty, it then shows the
    // page's ground there, and not black.
    alpha: true,
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  const point = program(gl, POINT, POINT_INK);
  const ground = program(gl, GROUND, GROUND_INK);
  if (!point || !ground) return null;
  const data = points(small ? ORBITS_SMALL : ORBITS);
  const [dots, screen] = [gl.createBuffer(), gl.createBuffer()];
  gl.bindBuffer(gl.ARRAY_BUFFER, dots);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, screen);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  // A light has no alpha and only adds; an ink covers what lies under it.
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  let [width, height, dpr] = [1, 1, 1];
  const runs = new Float32Array(MAX_RUNS * 3);
  const quiet = new Float32Array(MAX_QUIET * 4);
  return {
    resize(w, h, ratio) {
      [width, height, dpr] = [w, h, ratio];
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    draw({ paper, share, time, pose, energy, disorder, runs: lights, wave, quiet: words }) {
      gl.disable(gl.BLEND);
      ground.use();
      gl.bindBuffer(gl.ARRAY_BUFFER, screen);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(ground.at("uView"), width, height);
      gl.uniform2f(ground.at("uCentre"), pose.x, pose.y);
      gl.uniform1f(ground.at("uDpr"), dpr);
      gl.uniform1f(ground.at("uRadius"), pose.radius);
      gl.uniform1f(ground.at("uEnergy"), energy);
      gl.uniform1f(ground.at("uPaper"), paper ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.enable(gl.BLEND);
      point.use();
      gl.bindBuffer(gl.ARRAY_BUFFER, dots);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      const set = (name: string, value: number) => gl.uniform1f(point.at(name), value);
      gl.uniform2f(point.at("uView"), width, height);
      gl.uniform2f(point.at("uCentre"), pose.x, pose.y);
      set("uDpr", dpr);
      set("uTime", time);
      set("uEnergy", energy);
      set("uDisorder", disorder);
      set("uWave", wave < 1 ? wave : 0);
      set("uRadius", pose.radius);
      set("uSpread", pose.spread);
      set("uFocal", pose.radius * 2.6);
      set("uOpen", pose.open);
      set("uTurn", pose.turn);
      set("uSize", (small ? 1.25 : 1.35) * (paper ? 1.15 : 1));
      set("uGain", share ** -0.6);
      set("uPaper", paper ? 1 : 0);
      set("uAway", small ? 48 : 110);
      gl.uniformMatrix3fv(point.at("uTilt"), false, pose.tilt);
      runs.fill(0);
      lights
        .slice(0, MAX_RUNS)
        .forEach((run, i) => runs.set([run.angle, run.light, run.tail], i * 3));
      gl.uniform3fv(point.at("uRun"), runs);
      quiet.fill(-1e5);
      words
        .slice(0, MAX_QUIET)
        .forEach(({ x, y, w, h }, i) => quiet.set([x + w / 2, y + h / 2, w / 2, h / 2], i * 4));
      gl.uniform4fv(point.at("uQuiet"), quiet);
      gl.drawArrays(gl.POINTS, 0, Math.round((data.length / 4) * share));
    },
    dispose() {
      gl.deleteBuffer(dots);
      gl.deleteBuffer(screen);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
