// Compares the gradients with measured ones, and lets the closer look learn alone for a while.
import { Steps } from "../../src/cases/plates/learn";
import { Net } from "../../src/cases/plates/net";
import { HEIGHT, numbers, sceneOf, shoot } from "../../src/cases/plates/picture";
import { beside, closeUp, greyOf, Reader } from "../../src/cases/plates/read";
const r = numbers(3);
const net = new Net(
  [1, 8, 12],
  [
    { kind: "conv", out: 3, size: 3, step: 2 },
    { kind: "conv", out: 4, size: 5, step: 1 },
    { kind: "pool" },
    { kind: "dense", out: 5 },
    { kind: "dense", out: 2 },
  ],
);
net.init(r);
const x = Float32Array.from({ length: 96 }, () => r() * 2 - 1);
const loss = () => {
  const o = net.forward(x);
  return o[0]! * 0.7 - o[1]! * 1.3;
};
loss();
net.grads.fill(0);
net.backward(Float32Array.from([0.7, -1.3]));
let worst = 0;
for (let i = 0; i < net.params.length; i += 3) {
  const p = net.params[i]!;
  net.params[i] = p + 1e-2;
  const a = loss();
  net.params[i] = p - 1e-2;
  const b = loss();
  net.params[i] = p;
  worst = Math.max(worst, Math.abs((a - b) / 2e-2 - net.grads[i]!));
}
console.log("worst gradient error", worst.toFixed(4));
const shots = Array.from({ length: 60 }, (_, i) => {
  const s = shoot(sceneOf("day", i + 1));
  s.draw(HEIGHT);
  return { grey: greyOf(s.rgb), c: s.corners };
});
for (const pace of [0.001, 0.004]) {
  const reader = new Reader();
  reader.closer.init(numbers(5));
  const steps = new Steps(reader.closer);
  let sum = 0,
    base = 0;
  for (let n = 1; n <= 240; n++) {
    reader.closer.grads.fill(0);
    for (let k = 0; k < 32; k++) {
      const { grey, c } = shots[(r() * 60) | 0]!;
      const wide = c[2]! - c[0]!;
      const g = c.map((v) => v + (r() + r() - 1) * wide * 0.06);
      const goal = beside(g, c);
      for (let q = 0; q < 4; q++) {
        const o = reader.closer.forward(closeUp(grey, g, q));
        const e = new Float32Array(2);
        for (let i = 0; i < 2; i++) {
          const d = o[i]! - goal[q * 2 + i]!;
          e[i] = Math.max(-1, Math.min(1, d));
          sum += Math.abs(d) / 256;
          base += Math.abs(goal[q * 2 + i]!) / 256;
        }
        reader.closer.backward(e);
      }
    }
    steps.take(reader.closer.grads, 32, pace);
    if (n % 60 === 0) {
      console.log(pace, n, "error", (sum / 60).toFixed(3), "doing nothing", (base / 60).toFixed(3));
      sum = base = 0;
    }
  }
}
