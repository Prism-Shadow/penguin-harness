/**
 * A small neural network in plain arithmetic: it learns and it reads, in Node and in a browser.
 * Every layer but the last is followed by "nothing below zero" (ReLU). Pictures lie in memory
 * channel by channel, row by row.
 */
export type Layer =
  | { kind: "conv"; out: number; size: number; step: number }
  | { kind: "pool" }
  | { kind: "dense"; out: number };

interface Stage {
  layer: Layer;
  /** What comes in and goes out: channels, height, width. */
  from: [number, number, number];
  to: [number, number, number];
  /** Where its weights and its offsets start. */
  weights: number;
  offsets: number;
  /** Weights for one output. */
  each: number;
  input: Float32Array;
  output: Float32Array;
  back: Float32Array;
  picks?: Int32Array;
}

export class Net {
  readonly params: Float32Array;
  readonly grads: Float32Array;
  readonly stages: Stage[] = [];

  constructor(input: [number, number, number], layers: Layer[], params?: Float32Array) {
    let from = input;
    let at = 0;
    for (const layer of layers) {
      let to: [number, number, number];
      let each = 0;
      let outs = 0;
      if (layer.kind === "conv") {
        to = [layer.out, Math.ceil(from[1] / layer.step), Math.ceil(from[2] / layer.step)];
        each = from[0] * layer.size * layer.size;
        outs = layer.out;
      } else if (layer.kind === "pool") to = [from[0], from[1] >> 1, from[2] >> 1];
      else {
        to = [layer.out, 1, 1];
        each = from[0] * from[1] * from[2];
        outs = layer.out;
      }
      const size = to[0] * to[1] * to[2];
      const weights = at;
      at += each * outs;
      const offsets = at;
      at += outs;
      this.stages.push({
        layer,
        from,
        to,
        weights,
        offsets,
        each,
        input: new Float32Array(0),
        output: new Float32Array(size),
        back: new Float32Array(from[0] * from[1] * from[2]),
        ...(layer.kind === "pool" ? { picks: new Int32Array(size) } : {}),
      });
      from = to;
    }
    this.params = params ?? new Float32Array(at);
    this.grads = new Float32Array(at);
    if (this.params.length !== at) throw new Error(`${this.params.length} weights for ${at}`);
  }

  /** Small random weights to begin with. */
  init(random: () => number) {
    for (const { weights, offsets, each } of this.stages)
      for (let i = weights; i < offsets; i++) {
        const normal = Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(6.2831853 * random());
        this.params[i] = normal * Math.sqrt(2 / each);
      }
  }

  forward(input: Float32Array): Float32Array {
    const P = this.params;
    let now = input;
    this.stages.forEach((stage, n) => {
      const { layer, from, to, output } = stage;
      stage.input = now;
      const [ci, hi, wi] = from;
      const [co, ho, wo] = to;
      if (layer.kind === "pool") {
        for (let c = 0, o = 0; c < co; c++)
          for (let y = 0; y < ho; y++)
            for (let x = 0; x < wo; x++, o++) {
              let best = (c * hi + y * 2) * wi + x * 2;
              for (const i of [best + 1, best + wi, best + wi + 1])
                if (now[i]! > now[best]!) best = i;
              output[o] = now[best]!;
              stage.picks![o] = best;
            }
      } else if (layer.kind === "dense") {
        for (let o = 0; o < co; o++) {
          let sum = P[stage.offsets + o]!;
          const w = stage.weights + o * stage.each;
          for (let i = 0; i < stage.each; i++) sum += P[w + i]! * now[i]!;
          output[o] = sum;
        }
      } else {
        const { size, step } = layer;
        const half = size >> 1;
        for (let o = 0; o < co; o++) {
          const plane = o * ho * wo;
          output.fill(P[stage.offsets + o]!, plane, plane + ho * wo);
          for (let c = 0; c < ci; c++)
            for (let ky = 0; ky < size; ky++)
              for (let kx = 0; kx < size; kx++) {
                const w = P[stage.weights + ((o * ci + c) * size + ky) * size + kx]!;
                for (let y = 0; y < ho; y++) {
                  const sy = y * step + ky - half;
                  if (sy < 0 || sy >= hi) continue;
                  const line = (c * hi + sy) * wi + kx - half;
                  const first = kx < half ? Math.ceil((half - kx) / step) : 0;
                  const last = Math.min(wo - 1, Math.floor((wi - 1 - kx + half) / step));
                  const at = plane + y * wo;
                  for (let x = first; x <= last; x++) output[at + x]! += w * now[line + x * step]!;
                }
              }
        }
      }
      if (layer.kind !== "pool" && n < this.stages.length - 1)
        for (let i = 0; i < output.length; i++) if (output[i]! < 0) output[i] = 0;
      now = output;
    });
    return now;
  }

  /** Adds what each weight did to the error, given what each output did to it. */
  backward(error: Float32Array) {
    const P = this.params;
    const G = this.grads;
    let now = error;
    for (let n = this.stages.length - 1; n >= 0; n--) {
      const stage = this.stages[n]!;
      const { layer, from, to, input, output, back } = stage;
      const [ci, hi, wi] = from;
      const [co, ho, wo] = to;
      if (layer.kind !== "pool" && n < this.stages.length - 1)
        for (let i = 0; i < now.length; i++) if (output[i] === 0) now[i] = 0;
      back.fill(0);
      if (layer.kind === "pool")
        for (let o = 0; o < now.length; o++) back[stage.picks![o]!]! += now[o]!;
      else if (layer.kind === "dense") {
        for (let o = 0; o < co; o++) {
          const e = now[o]!;
          if (e === 0) continue;
          G[stage.offsets + o]! += e;
          const w = stage.weights + o * stage.each;
          for (let i = 0; i < stage.each; i++) {
            G[w + i]! += e * input[i]!;
            back[i]! += e * P[w + i]!;
          }
        }
      } else {
        const { size, step } = layer;
        const half = size >> 1;
        for (let o = 0; o < co; o++) {
          const plane = o * ho * wo;
          for (let i = 0; i < ho * wo; i++) G[stage.offsets + o]! += now[plane + i]!;
          for (let c = 0; c < ci; c++)
            for (let ky = 0; ky < size; ky++)
              for (let kx = 0; kx < size; kx++) {
                const k = stage.weights + ((o * ci + c) * size + ky) * size + kx;
                const w = P[k]!;
                let g = 0;
                for (let y = 0; y < ho; y++) {
                  const sy = y * step + ky - half;
                  if (sy < 0 || sy >= hi) continue;
                  const line = (c * hi + sy) * wi + kx - half;
                  const first = kx < half ? Math.ceil((half - kx) / step) : 0;
                  const last = Math.min(wo - 1, Math.floor((wi - 1 - kx + half) / step));
                  const at = plane + y * wo;
                  for (let x = first; x <= last; x++) {
                    const e = now[at + x]!;
                    if (e === 0) continue;
                    g += e * input[line + x * step]!;
                    back[line + x * step]! += e * w;
                  }
                }
                G[k]! += g;
              }
        }
      }
      now = back;
    }
  }

  /** Runs of weights that share one scale when they are stored in 8 bits: those of one output. */
  private *runs(): Generator<[number, number]> {
    for (const { weights, offsets, each } of this.stages)
      for (let at = weights; at < offsets; at += each) yield [at, at + each];
  }

  /** Bytes of `pack`. */
  get packed(): number {
    let bytes = 0;
    for (const [from, to] of this.runs()) bytes += 8 + (to - from);
    return bytes;
  }

  /** The weights in 8 bits: for each output its scale and offset as floats, then its weights. */
  pack(): Uint8Array {
    const bytes = new Uint8Array(this.packed);
    const view = new DataView(bytes.buffer);
    let at = 0;
    const offsets = this.offsets();
    for (const [from, to] of this.runs()) {
      let most = 1e-9;
      for (let i = from; i < to; i++) most = Math.max(most, Math.abs(this.params[i]!));
      view.setFloat32(at, most / 127, true);
      view.setFloat32(at + 4, this.params[offsets.next().value!]!, true);
      at += 8;
      for (let i = from; i < to; i++)
        view.setInt8(at++, Math.round((this.params[i]! / most) * 127));
    }
    return bytes;
  }

  unpack(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    let at = 0;
    const offsets = this.offsets();
    for (const [from, to] of this.runs()) {
      const scale = view.getFloat32(at, true);
      this.params[offsets.next().value!] = view.getFloat32(at + 4, true);
      at += 8;
      for (let i = from; i < to; i++) this.params[i] = view.getInt8(at++) * scale;
    }
  }

  private *offsets(): Generator<number> {
    for (const { layer, offsets } of this.stages)
      if (layer.kind !== "pool") for (let o = 0; o < layer.out; o++) yield offsets + o;
  }
}
