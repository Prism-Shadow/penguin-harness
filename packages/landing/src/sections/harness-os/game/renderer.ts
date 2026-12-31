/** Draws a race with WebGL 2: the scene in one buffer, then its glow, then the lens. */
import { BRIDGE, course, LAP, place, TUNNEL, WALL, within } from "./course";
import type { Race } from "./drive";
import { QUALITIES } from "./pace";
import type { Quality } from "./pace";
import { carMesh, house, lineMesh, strip } from "./meshes";
import * as shaders from "./shaders";

type Program = { use: WebGLProgram; at: (name: string) => WebGLUniformLocation | null };
type Target = { frame: WebGLFramebuffer; map: WebGLTexture; width: number; height: number };
type RGB = readonly [number, number, number];

const LINE_ROOM = 2200;
const LINE_NUMBERS = 12;
const LINE_PARTS = 7;
const HOUSE_CELL = 24;
const HOUSE_NUMBERS = 6;
const SIGHT = 900;

const BLUE: RGB = [0.2, 0.5, 1.5];
const WHITE: RGB = [1.15, 1.4, 1.8];
const RED: RGB = [1.7, 0.07, 0.045];

const wrap = (s: number) => ((s % LAP) + LAP) % LAP;
/** A fixed chance for the n-th thing beside the road. */
const chance = (n: number, salt: number) => {
  const v = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export class Renderer {
  private gl: WebGL2RenderingContext;
  private format: number;
  private compiled: { COMPLETION_STATUS_KHR: number } | null;
  private quality: Quality = QUALITIES[0]!;
  private programs: Record<
    "sky" | "road" | "tube" | "houses" | "car" | "lines" | "bright" | "blur" | "lens",
    Program
  >;
  private car = carMesh();
  private shapes: Record<"road" | "walls" | "tube", { vao: WebGLVertexArrayObject; count: number }>;
  private carVao: WebGLVertexArrayObject;
  private lineVao: WebGLVertexArrayObject;
  private houseVao: WebGLVertexArrayObject;
  private empty: WebGLVertexArrayObject;
  private lineBuffer: WebGLBuffer;
  private houseBuffer: WebGLBuffer;
  private lines = new Float32Array(LINE_ROOM * LINE_NUMBERS);
  private lineCount = 0;
  private houses = new Float32Array(400 * HOUSE_NUMBERS);
  private scene: { frame: WebGLFramebuffer; buffers: WebGLRenderbuffer[]; flat: Target } | null =
    null;
  private glow: Target[] = [];
  private width = 0;
  private height = 0;
  /** The own car's way so far: s and x, newest last. */
  private trail: [number, number][] = [];
  private base = 0;
  private eyeS = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      // See-through while it holds no picture: the still under it shows, never black.
      alpha: true,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    // Light brighter than white where the machine can keep it, in no more room than plain colour.
    this.format = gl.getExtension("EXT_color_buffer_float") ? gl.R11F_G11F_B10F : gl.RGBA8;
    this.compiled = gl.getExtension("KHR_parallel_shader_compile");
    this.programs = {
      sky: this.program(shaders.SKY),
      road: this.program(shaders.ROAD),
      tube: this.program(shaders.TUBE),
      houses: this.program(shaders.HOUSES),
      car: this.program(shaders.CAR),
      lines: this.program(shaders.LINES),
      bright: this.program(shaders.BRIGHT),
      blur: this.program(shaders.BLUR),
      lens: this.program(shaders.LENS),
    };
    const right = WALL + 0.3;
    const cross = Array.from({ length: 9 }, (_, i) => [-7 + (i * 14) / 8, 0] as const);
    this.shapes = {
      road: this.strip([[-20.5, 0], [-14, 0], [-7.9, 0], [-7.9, 0], ...cross]),
      walls: this.strip([
        [-7.9, 0],
        [-7.9, 0.98],
        [-7, 0.98],
        [-7, 0],
        [right, 0],
        [right, 0.98],
        [right + 0.3, 0.98],
        [right + 0.3, -3],
      ]),
      tube: this.strip([
        [-7.05, 0.9],
        [-7.05, 4.4],
        [-5.4, 6.1],
        [-3.4, 6.6],
        [0, 6.8],
        [3.4, 6.6],
        [5.4, 6.1],
        [7.05, 4.4],
        [7.05, 0.9],
      ]),
    };

    this.empty = gl.createVertexArray();
    this.carVao = gl.createVertexArray();
    gl.bindVertexArray(this.carVao);
    this.buffer(this.car.data);
    this.attributes(28, [
      [0, 3],
      [1, 3],
      [2, 1],
    ]);

    this.lineVao = gl.createVertexArray();
    gl.bindVertexArray(this.lineVao);
    this.buffer(lineMesh(LINE_PARTS));
    this.attributes(12, [[0, 3]]);
    this.lineBuffer = this.buffer(this.lines);
    this.attributes(
      LINE_NUMBERS * 4,
      [
        [3, 4],
        [4, 4],
        [5, 4],
      ],
      1,
    );

    this.houseVao = gl.createVertexArray();
    gl.bindVertexArray(this.houseVao);
    this.buffer(house());
    this.attributes(28, [
      [0, 3],
      [1, 3],
    ]);
    this.houseBuffer = this.buffer(this.houses);
    this.attributes(
      HOUSE_NUMBERS * 4,
      [
        [3, 4],
        [4, 2],
      ],
      1,
    );
    gl.bindVertexArray(null);
  }

  private program({ vertex, fragment }: { vertex: string; fragment: string }): Program {
    const gl = this.gl;
    const use = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(use, shader);
    }
    gl.linkProgram(use);
    const places = new Map<string, WebGLUniformLocation | null>();
    return {
      use,
      at: (name) => {
        if (!places.has(name)) places.set(name, gl.getUniformLocation(use, name));
        return places.get(name)!;
      },
    };
  }

  /** Whether drawing would no longer wait for the shaders. */
  ready(): boolean {
    const { gl, compiled } = this;
    if (!compiled) return true;
    return Object.values(this.programs).every(({ use }) =>
      gl.getProgramParameter(use, compiled.COMPLETION_STATUS_KHR),
    );
  }

  /** What the shaders have to complain about; null when they are fine. */
  problem(): string | null {
    const gl = this.gl;
    for (const { use } of Object.values(this.programs)) {
      if (gl.getProgramParameter(use, gl.LINK_STATUS)) continue;
      const logs = gl.getAttachedShaders(use)?.map((shader) => gl.getShaderInfoLog(shader));
      return [gl.getProgramInfoLog(use), ...(logs ?? [])].join("\n");
    }
    return null;
  }

  private buffer(data: AllowSharedBufferSource) {
    const gl = this.gl;
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return buffer;
  }

  private attributes(stride: number, parts: [at: number, size: number][], divisor = 0) {
    const gl = this.gl;
    let offset = 0;
    for (const [at, size] of parts) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(at, divisor);
      offset += size * 4;
    }
  }

  private strip(profile: readonly (readonly [number, number])[]) {
    const gl = this.gl;
    const { data, index } = strip(profile);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    this.buffer(data);
    this.attributes(12, [[0, 3]]);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: index.length };
  }

  private target(width: number, height: number): Target {
    const gl = this.gl;
    const map = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.texStorage2D(gl.TEXTURE_2D, 1, this.format, width, height);
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const) {
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    }
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map, 0);
    return { frame, map, width, height };
  }

  private drop() {
    const gl = this.gl;
    for (const { frame, map } of [...this.glow, ...(this.scene ? [this.scene.flat] : [])]) {
      gl.deleteFramebuffer(frame);
      gl.deleteTexture(map);
    }
    if (this.scene) {
      gl.deleteFramebuffer(this.scene.frame);
      for (const buffer of this.scene.buffers) gl.deleteRenderbuffer(buffer);
    }
    this.scene = null;
    this.glow = [];
  }

  /** The picture's size in device pixels, and how much is made of it. */
  resize(width: number, height: number, quality: Quality) {
    if (width === this.width && height === this.height && quality === this.quality) return;
    this.quality = quality;
    const gl = this.gl;
    [this.width, this.height] = [width, height];
    this.canvas.width = width;
    this.canvas.height = height;
    this.drop();
    const flat = this.target(width, height);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    const buffers = (
      [
        [this.format, gl.COLOR_ATTACHMENT0],
        [gl.DEPTH24_STENCIL8, gl.DEPTH_STENCIL_ATTACHMENT],
      ] as const
    ).map(([format, attachment]) => {
      const buffer = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, quality.samples, format, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, buffer);
      return buffer;
    });
    this.scene = { frame, buffers, flat };
    for (const part of [3, 3, 10, 10]) {
      this.glow.push(this.target(Math.ceil(width / part), Math.ceil(height / part)));
    }
  }

  /** One line of light. `fade` lets it die away towards its first end, `soft` takes its core. */
  private line(
    a: readonly [s: number, x: number, h: number],
    b: readonly [s: number, x: number, h: number],
    width: number,
    [r, g, blue]: RGB,
    light = 1,
    fade = 0,
    soft = 0,
  ) {
    if (this.lineCount === LINE_ROOM || b[0] < this.eyeS + 0.5) return;
    const { lines } = this;
    let at = this.lineCount * LINE_NUMBERS;
    lines[at++] = a[0];
    lines[at++] = a[1];
    lines[at++] = a[2];
    lines[at++] = b[0];
    lines[at++] = b[1];
    lines[at++] = b[2];
    lines[at++] = width;
    lines[at++] = fade;
    lines[at++] = r * light;
    lines[at++] = g * light;
    lines[at++] = blue * light;
    lines[at] = soft;
    this.lineCount += 1;
  }

  /** The lights that stand beside the road, from the eye to as far as one sees. */
  private standing(race: Race, blur: number) {
    const eye = this.eyeS;
    for (let s = Math.floor(eye / 16) * 16; s < eye + 560; s += 16) {
      const dark = within(s, TUNNEL, 4);
      this.line([s, 6.95, 1.03], [s + 13.6, 6.95, 1.03], 0.026, BLUE, dark ? 0.4 : 1);
      this.line([s, -7.05, 1.03], [s + 13.6, -7.05, 1.03], 0.022, BLUE, dark ? 0.3 : 0.7);
    }
    for (let n = Math.floor(eye / 40) + 1; n * 40 - 20 < eye + SIGHT; n += 1) {
      const s = n * 40 - 20;
      if (within(s, TUNNEL, 6) || within(s, BRIDGE)) continue;
      const side = Math.floor(wrap(s) / 40) % 2 === 0 ? 1 : -1;
      this.line([s - blur, side * 4.6, 8.2], [s + blur, side * 4.6, 8.2], 0.09, WHITE, 1.5);
      this.line([s, side * 4.2, 8.35], [s + 0.01, side * 7.2, 7.6], 0.03, [0.03, 0.05, 0.1], 1);
      this.line([s, side * 7.2, 0.9], [s + 0.01, side * 7.2, 7.6], 0.035, [0.03, 0.05, 0.1], 1);
    }
    // Portals of light, three close together, every quarter of a kilometre.
    for (let n = Math.floor(eye / 300); n * 300 < eye + SIGHT; n += 1) {
      for (let k = 0; k < 3; k += 1) {
        const s = n * 300 + 150 + k * 9;
        if (within(s, TUNNEL, 30) || within(s, BRIDGE, 10)) continue;
        this.frame(s, 7.5, 7.4 + k * 0.5, 0.05, BLUE, 1.5 - k * 0.3);
      }
    }
    if (within(eye, TUNNEL, SIGHT)) {
      for (let s = Math.floor(eye / 10) * 10; s < eye + 420; s += 10) {
        if (!within(s + 5, TUNNEL)) continue;
        for (const x of [-3.4, 3.4]) {
          this.line([s + 2.2, x, 6.45], [s + 7.8, x, 6.45], 0.07, WHITE, 0.9);
        }
        for (const x of [-6.9, 6.9]) this.line([s, x, 1.9], [s + 9.2, x, 1.9], 0.02, BLUE, 0.7);
      }
      for (const end of [TUNNEL.from, TUNNEL.to]) {
        const s = Math.floor(eye / LAP) * LAP + end;
        this.frame(s, 7.2, 7.1, 0.09, WHITE, 1);
        this.frame(s, 7.9, 7.9, 0.04, BLUE, 1.4);
      }
    }
    if (within(eye, BRIDGE, SIGHT)) this.cables(blur);
    // Points of light in the air beside the road, which show how fast it goes.
    for (let n = Math.floor(eye / 3); n * 3 < eye + 230; n += 1) {
      const s = n * 3;
      if (within(s, TUNNEL, 4)) continue;
      const side = chance(n, 1) > 0.5 ? 1 : -1;
      const x = side > 0 ? 8.5 + chance(n, 2) * 16 : -21 - chance(n, 2) * 14;
      const h = chance(n, 3) ** 2 * 11 - 1;
      this.line([s - blur, x, h], [s + blur, x, h], 0.018, BLUE, 0.3 + 0.8 * chance(n, 4));
    }
    // The other carriageway: cars that come and are gone.
    const run = race.time * 46;
    for (let lane = 0; lane < 3; lane += 1) {
      const gap = [74, 58, 91][lane]!;
      const from = Math.floor((eye + run) / gap);
      for (let n = from; n * gap - run < eye + SIGHT; n += 1) {
        const s = n * gap - run + chance(n, lane + 5) * gap * 0.6;
        if (s < eye) continue;
        const x = -10.7 - lane * 3.6;
        const long = 9 + blur * 3;
        for (const off of [-0.65, 0.65]) {
          this.line([s, x + off, 0.66], [s + long, x + off, 0.66], 0.055, WHITE, 1.1);
        }
      }
    }
  }

  private frame(s: number, x: number, h: number, width: number, colour: RGB, light: number) {
    this.line([s, -x, 0.9], [s + 0.01, -x, h], width, colour, light);
    this.line([s, x, 0.9], [s + 0.01, x, h], width, colour, light);
    this.line([s, -x, h], [s + 0.01, x, h], width, colour, light);
  }

  /** The bridge: two pylons to a span, and its ropes as fine as they are. */
  private cables(blur: number) {
    const eye = this.eyeS;
    const lap = Math.floor(eye / LAP) * LAP;
    for (let s = lap + BRIDGE.from + 160; s < lap + BRIDGE.to; s += 320) {
      if (s < eye - 170 || s > eye + SIGHT + 160) continue;
      for (const x of [-21.5, 8.2]) {
        this.line([s, x, 0], [s + 0.01, x, 62], 0.16, [0.12, 0.26, 0.7], 1.3);
        this.line([s, x, 61.5], [s + 0.02, x, 63], 0.24, WHITE, 1.2);
        for (let k = 1; k <= 13; k += 1) {
          const top = 60 - k * 1.5;
          for (const way of [-1, 1]) {
            const foot: [number, number, number] = [s + way * k * 11.6, x, 1];
            const head: [number, number, number] = [s, x, top];
            this.line(way < 0 ? foot : head, way < 0 ? head : foot, 0.03, [0.13, 0.3, 0.85], 0.95);
          }
        }
      }
      this.line([s, -21.5, 26], [s + 0.01, 8.2, 26], 0.1, [0.12, 0.26, 0.7], 1.1);
    }
    for (let n = Math.floor(eye / 20); n * 20 < eye + 500; n += 1) {
      if (!within(n * 20, BRIDGE)) continue;
      for (const x of [7.15, -7.45]) {
        this.line([n * 20 - blur, x, 1.35], [n * 20 + blur, x, 1.35], 0.05, WHITE, 0.8);
      }
    }
  }

  /** Lights of the cars, the traces they leave, sparks, spray and the rain itself. */
  private moving(race: Race, blur: number) {
    const base = this.base;
    const { car, rain, boost } = race;
    for (const [other, own] of [
      ...race.traffic.map((each) => [each, false] as const),
      [race.rival, true] as const,
    ]) {
      const s = other.s - base - 2.3;
      if (s < this.eyeS - 4 || s > this.eyeS + SIGHT) continue;
      if (own && race.rival.s < car.s - 30) continue;
      const h = own ? 0.71 : 0.853;
      const colour: RGB = own ? [1.9, 0.5, 0.05] : RED;
      this.line([s + 0.06, other.x - 0.8, h], [s + 0.07, other.x + 0.8, h], 0.022, colour, 0.9);
      const long = own ? 34 : 13;
      for (const side of [-0.78, 0.78]) {
        this.line([s - long, other.x + side, h], [s, other.x + side, h], 0.028, colour, 0.75, 1);
      }
      if (rain > 0.05) {
        for (const [back, wide] of [
          [4, 0.5],
          [9, 0.8],
        ] as const) {
          this.line(
            [s - back, other.x, 0.5],
            [s, other.x, 0.3],
            wide,
            [0.05, 0.075, 0.13],
            rain,
            0.4,
            1,
          );
        }
      }
    }
    // The own trace: where the tail lamps have been.
    const trail = this.trail;
    const s = car.s - 2.28;
    if (trail.length === 0 || s - trail.at(-1)![0] > 0.8) trail.push([s, car.x]);
    if (trail.length > 24 || (trail[0] && Math.abs(trail[0][0] - s) > 60)) trail.shift();
    const trace: RGB = [
      RED[0] * (1 - boost) + 0.35 * boost,
      RED[1] * (1 - boost) + 0.8 * boost,
      RED[2] * (1 - boost) + 2.4 * boost,
    ];
    const points = [...trail, [s + 0.02, car.x] as [number, number]];
    for (let i = 1; i < points.length; i += 1) {
      const [from, to] = [points[i - 1]!, points[i]!];
      const age = Math.max(0, 1 - (s - to[0]) / 11);
      for (const side of [-0.8, 0.8]) {
        this.line(
          [from[0] - base, from[1] + side, 0.71],
          [to[0] - base, to[1] + side, 0.71],
          0.011 + boost * 0.012,
          trace,
          age * age * (0.5 + boost * 0.8),
        );
      }
    }
    const tail = s - base;
    if (boost > 0.03) {
      for (const side of [-0.33, 0.33]) {
        const flick = 0.75 + 0.25 * Math.sin(race.time * 90 + side * 9);
        const long = 1.9 * boost * flick;
        this.line(
          [tail - long, car.x + side, 0.46],
          [tail, car.x + side, 0.46],
          0.085,
          [0.3, 0.75, 2.6],
          1.7 * boost,
          0.9,
        );
        this.line(
          [tail - long * 0.45, car.x + side, 0.46],
          [tail, car.x + side, 0.46],
          0.05,
          [2, 2.3, 2.8],
          1.5 * boost,
          0.5,
        );
      }
    }
    if (race.shock > 0.25) {
      for (let i = 0; i < 26; i += 1) {
        const go = (race.time * (2.4 + chance(i, 11)) + chance(i, 12)) % 1;
        const at = car.s - base + 1.6 - go * 7 - chance(i, 13) * 2;
        const x = car.x + race.side * (1 + chance(i, 14) * 0.5 - go * chance(i, 15) * 1.6);
        const h = 0.35 + go * chance(i, 16) * 2.4 - go * go * 1.4;
        this.line(
          [at - 0.5, x, h],
          [at, x, h - 0.05],
          0.009,
          [2.6, 1.3, 0.5],
          race.shock * (1 - go),
        );
      }
    }
    if (rain < 0.03) return;
    for (const side of [-0.85, 0.85]) {
      this.line(
        [tail - 3.4, car.x + side * 1.35, 0.55],
        [tail + 0.6, car.x + side, 0.2],
        0.3,
        [0.06, 0.085, 0.14],
        rain,
        0.6,
        1,
      );
    }
    const streak = blur * 1.25;
    for (let i = 0; i < 700 * rain * this.quality.rain; i += 1) {
      const depth = 1.2 + chance(i, 21) ** 1.5 * 46;
      const wide = 3 + depth * 0.85;
      const fall =
        1 -
        ((race.time * (0.9 + chance(i, 22) * 0.5) * (14 / (5 + depth * 0.3)) + chance(i, 23)) % 1);
      const at = this.eyeS + depth;
      const h = -0.2 + fall * (4 + depth * 0.5);
      const x =
        car.x * 0.8 + (chance(i + Math.floor(race.time * 3 + chance(i, 24)), 25) * 2 - 1) * wide;
      // No drop falls between the eye and the car.
      if (depth < 10 && h < 2 && Math.abs(x - car.x) < 1.7) continue;
      this.line([at, x, h], [at + streak, x + 0.05, h + 0.35], 0.003, [0.42, 0.55, 0.85], 0.34);
    }
    for (let i = 0; i < 90 * rain; i += 1) {
      const n = i + Math.floor(race.time * 14 + chance(i, 31)) * 97;
      const at = this.eyeS + 3 + chance(n, 32) * 32;
      const x = chance(n, 33) * 13 - 6.5;
      this.line([at, x, 0.02], [at + 0.02, x, 0.12], 0.012, [0.3, 0.42, 0.7], 0.6);
    }
  }

  private fillHouses() {
    let count = 0;
    const eye = this.eyeS;
    for (let n = Math.floor(eye / HOUSE_CELL) + 1; n * HOUSE_CELL < eye + 1000; n += 1) {
      const s = n * HOUSE_CELL;
      if (within(s, BRIDGE, 20)) continue;
      const cell = Math.floor(wrap(s) / HOUSE_CELL);
      for (const side of [-1, 1]) {
        for (let row = 0; row < 2; row += 1) {
          const salt = side * 3 + row * 10;
          if (count === 400 || chance(cell, salt + 1) < 0.2) continue;
          const wide = 13 + chance(cell, salt + 2) * 14 + row * 10;
          const off =
            (row ? 74 + chance(cell, salt + 3) * 70 : 15 + chance(cell, salt + 3) * 15) + wide / 2;
          const tall = 20 + chance(cell, salt + 4) ** 2 * (row ? 135 : 78);
          const middle = side > 0 ? off : -off - 12;
          this.houses.set(
            [
              s,
              middle,
              wide,
              HOUSE_CELL * (0.55 + 0.35 * chance(cell, salt + 5)),
              tall,
              chance(cell, salt + 6),
            ],
            count * HOUSE_NUMBERS,
          );
          count += 1;
        }
      }
    }
    return count;
  }

  draw(race: Race) {
    const { gl, scene, programs, width, height } = this;
    if (!scene) return;
    const { car, boost, rain, shock } = race;
    this.base = Math.floor(car.s / LAP) * LAP;
    const base = this.base;
    const rush = (car.v - 40) / 70;

    // The camera hangs behind the car, low, and falls back when the turbo pushes.
    const back = 6.4 + boost * 0.7;
    const eyeS = car.s - base - back;
    this.eyeS = eyeS;
    const shake = shock * 0.05 + boost * 0.012 + 0.003;
    const eye = place(
      eyeS,
      car.x * 0.8 + Math.sin(race.time * 47) * shake,
      1.86 - boost * 0.2 + Math.cos(race.time * 39) * shake,
    );
    const tall = height > width * 1.15;
    const far = place(car.s - base + 24, car.x * 0.52, tall ? 1.9 : 1.1);
    const ahead = [far[0] - eye[0], far[1] - eye[1], far[2] - eye[2]];
    const long = Math.hypot(...(ahead as [number, number, number]));
    const fw = ahead.map((v) => v / long) as [number, number, number];
    const roll = -car.vx * 0.006 - course(car.s).bend * 9;
    const flat = Math.hypot(fw[0], fw[2]);
    const r0 = [fw[2] / flat, 0, -fw[0] / flat] as const;
    const u0 = [
      fw[1] * r0[2] - fw[2] * r0[1],
      fw[2] * r0[0] - fw[0] * r0[2],
      fw[0] * r0[1] - fw[1] * r0[0],
    ] as [number, number, number];
    const [cr, sr] = [Math.cos(roll), Math.sin(roll)];
    const right = r0.map((v, i) => v * cr + u0[i]! * sr);
    const up = u0.map((v, i) => v * cr - r0[i]! * sr);
    // Rows are right, up and ahead; the shader wants columns.
    const view = [0, 1, 2].flatMap((i) => [right[i]!, up[i]!, fw[i]!]);
    const open = Math.tan(((tall ? 72 : 60) + boost * 10 + rush * 5) * (Math.PI / 360));
    const wide = width / height;
    const lens = tall
      ? [1 / open / wide, 1 / open]
      : [1 / open / Math.max(1, wide * 0.86), 1 / open];
    if (!tall) lens[1] = lens[0]! * wide;

    this.lineCount = 0;
    const blur = Math.max(0.25, car.v / 68);
    this.standing(race, blur);
    this.moving(race, blur);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.lines.subarray(0, this.lineCount * LINE_NUMBERS),
      gl.DYNAMIC_DRAW,
    );
    const houses = this.fillHouses();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.houseBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.houses.subarray(0, houses * HOUSE_NUMBERS),
      gl.DYNAMIC_DRAW,
    );

    const begin = ({ use, at }: Program) => {
      gl.useProgram(use);
      gl.uniform3f(at("uEye"), eye[0], eye[1], eye[2]);
      gl.uniformMatrix3fv(at("uView"), false, view);
      gl.uniform2f(at("uLens"), lens[0]!, lens[1]!);
      gl.uniform1f(at("uTime"), race.time % 600);
      gl.uniform1f(at("uRain"), rain);
      gl.uniform1f(at("uBoost"), boost);
      gl.uniform1f(at("uS"), eyeS);
      return at;
    };

    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.frame);
    gl.viewport(0, 0, width, height);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    // From near to far, so that nothing is painted twice; the sky fills what is left.
    begin(programs.tube);
    gl.bindVertexArray(this.shapes.tube.vao);
    if (within(eyeS, TUNNEL, 1000)) {
      gl.drawElements(gl.TRIANGLES, this.shapes.tube.count, gl.UNSIGNED_SHORT, 0);
    }
    const road = begin(programs.road);
    gl.uniform4f(road("uCar"), car.s - base, car.x, car.vx * 0.006, 0);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.ALWAYS, 1, 255);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.bindVertexArray(this.shapes.road.vao);
    gl.drawElements(gl.TRIANGLES, this.shapes.road.count, gl.UNSIGNED_SHORT, 0);
    gl.stencilFunc(gl.ALWAYS, 0, 255);
    gl.bindVertexArray(this.shapes.walls.vao);
    gl.drawElements(gl.TRIANGLES, this.shapes.walls.count, gl.UNSIGNED_SHORT, 0);

    gl.disable(gl.STENCIL_TEST);
    gl.bindVertexArray(this.houseVao);
    begin(programs.houses);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, houses);
    gl.bindVertexArray(this.empty);
    begin(programs.sky);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const lines = (mirror: number) => {
      const at = begin(programs.lines);
      gl.uniform1f(at("uMirror"), mirror);
      gl.uniform2f(at("uPixel"), 2 / width, 2 / height);
      gl.uniform1f(at("uNear"), eyeS + 0.6);
      gl.bindVertexArray(this.lineVao);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (LINE_PARTS + 3) * 2, this.lineCount);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    };
    // What shines, upside down in the road: more of it when the road is wet.
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.EQUAL, 1, 255);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    gl.disable(gl.DEPTH_TEST);
    lines(1);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);

    const at = begin(programs.car);
    gl.bindVertexArray(this.carVao);
    const paint = (
      s: number,
      x: number,
      vx: number,
      colour: RGB,
      { racing, own = false }: { racing: boolean; own?: boolean },
    ) => {
      const ds = s - base;
      if (ds < eyeS - 4 || ds > eyeS + SIGHT) return;
      gl.uniform4f(at("uAt"), ds, x, 0, 0);
      const bounce = own ? Math.sin(race.time * 31) * 0.0025 * (1 + shock * 8) : 0;
      gl.uniform4f(
        at("uPose"),
        vx * 0.0065 + course(s).bend * 4,
        vx * 0.014,
        bounce - (own ? boost * 0.012 : 0),
        racing ? 1 : 1.2,
      );
      gl.uniform3f(at("uPaint"), ...colour);
      gl.uniform2f(at("uGlow"), own ? 0.85 : 0.6, own ? boost : 0);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.depthMask(false);
      gl.drawArrays(gl.TRIANGLES, 0, this.car.shade);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.drawArrays(
        gl.TRIANGLES,
        this.car.shade,
        (racing ? this.car.all : this.car.body) - this.car.shade,
      );
    };
    for (const { s, x, vx, tone } of race.traffic) {
      const c = 0.02 + tone * 0.16;
      paint(s, x, vx, [c, c * 1.05, c * 1.2], { racing: false });
    }
    if (race.rival.s > car.s - 33.5) {
      paint(race.rival.s, race.rival.x, race.rival.vx, [0.9, 0.16, 0.02], { racing: true });
    }
    paint(car.s, car.x, car.vx, [0.82, 0.86, 0.92], { racing: true, own: true });
    lines(0);

    // From here on pictures only.
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene.frame);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, scene.flat.frame);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindVertexArray(this.empty);
    const [a, b, c, d] = this.glow as [Target, Target, Target, Target];
    this.pass(programs.bright, scene.flat, a, [1 / width, 1 / height], 0.16);
    this.pass(programs.blur, a, b, [1.3 / a.width, 0]);
    this.pass(programs.blur, b, a, [0, 1.3 / a.height]);
    this.pass(programs.bright, a, c, [1 / a.width, 1 / a.height], 0);
    this.pass(programs.blur, c, d, [1.7 / c.width, 0]);
    this.pass(programs.blur, d, c, [0, 1.7 / c.height]);
    this.pass(programs.blur, c, d, [2.8 / c.width, 0]);
    this.pass(programs.blur, d, c, [0, 2.8 / c.height]);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    const last = begin(programs.lens);
    for (const [i, map] of [scene.flat.map, a.map, c.map].entries()) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, map);
      gl.uniform1i(last(["uMap", "uGlowA", "uGlowB"][i]!), i);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(last("uSize"), width, height);
    // Where the road goes, on the picture: what lies there stands still.
    const onPicture = (point: readonly [number, number, number]) => {
      const [x, y, z] = [right, up, fw].map(
        (axis) =>
          axis[0]! * (point[0] - eye[0]) +
          axis[1]! * (point[1] - eye[1]) +
          axis[2]! * (point[2] - eye[2]),
      ) as [number, number, number];
      return [0.5 + ((x / z) * lens[0]!) / 2, 0.5 + ((y / z) * lens[1]!) / 2, z] as const;
    };
    const goal = onPicture(place(eyeS + 130, 0, 1));
    gl.uniform2f(last("uFar"), goal[0], goal[1]);
    gl.uniform1f(last("uRush"), Math.max(0, 0.05 + rush * 0.05 + boost * 0.12));
    gl.uniform1f(last("uShock"), shock);
    gl.uniform1i(last("uTaps"), this.quality.taps);
    // The own car stays sharp: where it is on the picture, and half its size.
    const [cx, cy, half] = onPicture(place(car.s - base - 1.6, car.x, 0.68));
    gl.uniform3f(last("uKeep"), cx, cy, (1.12 / half) * lens[0]! * 0.5);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  private pass(program: Program, from: Target, to: Target, step: [number, number], floor = 0) {
    const gl = this.gl;
    gl.useProgram(program.use);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.frame);
    gl.viewport(0, 0, to.width, to.height);
    gl.bindTexture(gl.TEXTURE_2D, from.map);
    gl.uniform1i(program.at("uMap"), 0);
    gl.uniform2f(program.at("uStep"), step[0], step[1]);
    gl.uniform1f(program.at("uFloor"), floor);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.drop();
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
