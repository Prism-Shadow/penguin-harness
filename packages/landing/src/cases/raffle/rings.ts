/**
 * The picture of the draw: everybody's name on rings round a disc. The rings race against each
 * other, slow down so that a winner's name comes to rest where it can be seen, and the name flies
 * into the disc. Draws only while something moves.
 */
const TAU = Math.PI * 2;
const UP = -Math.PI / 2;
/** Where on its ring each winner comes to rest: the grand prize at the top. */
const RESTS = [UP, UP + 0.62, UP - 0.62, UP + 1.2, UP - 1.2];
const FAST = 2.6;
const SLOW_S = 2.7;
const GLOW_S = 0.55;
const FLY_S = 0.55;
const PAPER_S = 2.6;
/** The disc with a winner in it, against the disc while the rings race (app.css). */
const GROWN = 1.34;
/** A frame that takes longer than this is one of a slow machine: then the picture is made plainer. */
const SLOW_MS = 32;
/** How wide the sheet with everybody's name is, px. */
const SHEET = 2048;

interface Ring {
  radius: number;
  angle: number;
  speed: number;
  names: string[];
  /** While it slows down: from where, and how far yet. */
  from: number;
  way: number;
}

interface Paper {
  x: number;
  y: number;
  vx: number;
  vy: number;
  turn: number;
  tint: string;
}

const GOLD = "#ffd98a";
const DIM = "#a7cdb2";
const TINTS = ["#ffd98a", "#fff4d6", "#e8483c", "#4fb585"];

export type Phase = "rest" | "race" | "slow" | "glow" | "fly";

export class Rings {
  phase: Phase = "rest";
  /** Called once the names have arrived in the disc. */
  onLand: () => void = () => {};
  center = { x: 0, y: 0, disc: 0 };
  private rings: Ring[] = [];
  private people: string[] = [];
  private winners: string[] = [];
  private papers: Paper[] = [];
  /** The last frame had confetti on it. */
  private littered = false;
  /** Everybody's name, drawn once on one sheet, and where each stands on it. */
  private readonly sheet = document.createElement("canvas");
  private places = new Map<string, { x: number; y: number; wide: number }>();
  private longest = 0;
  private width = 0;
  private height = 0;
  private band = 0;
  private scale = 1;
  private size = 17;
  private since = 0;
  private last = 0;
  private request = 0;
  /** How long a frame takes here, on average, and whether that is too long. */
  private pace = 16;
  private plain = false;

  constructor(
    private readonly back: HTMLCanvasElement,
    private readonly front: HTMLCanvasElement,
    private readonly font: string,
  ) {}

  measure(width: number, height: number, band: number) {
    if (!width || !height) return;
    const narrow = width <= 640;
    this.width = width;
    this.height = height;
    this.band = band;
    this.scale = this.plain ? 1 : Math.min(2, window.devicePixelRatio || 1);
    for (const canvas of [this.back, this.front]) {
      canvas.width = Math.round(width * this.scale);
      canvas.height = Math.round(height * this.scale);
    }
    const space = height - band;
    this.size = narrow ? 13 : 17;
    this.center = {
      x: width / 2,
      y: narrow ? space * 0.51 : space * 0.52,
      disc: Math.min(narrow ? 84 : 128, space * 0.28, width * 0.3),
    };
    this.letter();
    this.seat();
    this.paint();
  }

  invite(people: string[]) {
    this.people = people;
    this.letter();
    this.seat();
    this.paint();
  }

  /** Lettering arrived: the names are drawn anew. */
  relettered() {
    this.letter();
    this.paint();
  }

  /** As it is after a draw, without having seen one. */
  settle(winners: string[]) {
    this.winners = winners;
    this.phase = "rest";
    this.papers = [];
    winners.forEach((name, n) => {
      const ring = this.rings[n % this.rings.length];
      if (ring) this.place(name, ring, RESTS[n % RESTS.length]!);
    });
    this.paint();
  }

  race() {
    this.winners = [];
    this.papers = [];
    this.phase = "race";
    this.since = 0;
    this.play();
  }

  /** Slows down onto these names. */
  stop(winners: string[]) {
    if (this.phase !== "race") return;
    this.winners = winners;
    this.phase = "slow";
    this.since = 0;
    this.rings.forEach((ring, n) => {
      ring.from = ring.angle;
      ring.way = (ring.speed * SLOW_S) / 3;
      const name = winners[n];
      if (name === undefined) return;
      const step = TAU / ring.names.length;
      const rest = RESTS[n]!;
      // The seat that will be nearest to the spot; the ring goes that little bit further.
      const seat = Math.round((rest - ring.from - ring.way) / step);
      ring.way = rest - seat * step - ring.from;
      this.sit(name, ring, ((seat % ring.names.length) + ring.names.length) % ring.names.length);
    });
  }

  play() {
    if (this.request || this.phase === "rest") return;
    this.last = performance.now();
    this.request = requestAnimationFrame(this.frame);
  }

  pause() {
    cancelAnimationFrame(this.request);
    this.request = 0;
  }

  private readonly frame = (now: number) => {
    const took = now - this.last;
    const dt = Math.min(0.05, took / 1000);
    this.last = now;
    this.since += dt;
    this.pace += (Math.min(took, 200) - this.pace) * 0.08;
    if (!this.plain && this.phase === "race" && this.pace > SLOW_MS) {
      this.plain = true;
      this.measure(this.width, this.height, this.band);
    }
    this.move(dt);
    this.paint();
    this.request = 0;
    if (this.phase !== "rest" || this.papers.length)
      this.request = requestAnimationFrame(this.frame);
  };

  private move(dt: number) {
    if (this.phase === "race") {
      this.rings.forEach((ring, n) => {
        const full = (n % 2 ? -1 : 1) * FAST * (1 - n * 0.07);
        ring.speed += (full - ring.speed) * Math.min(1, dt * 3.2);
        ring.angle += ring.speed * dt;
      });
    } else if (this.phase === "slow") {
      const t = Math.min(1, this.since / SLOW_S);
      for (const ring of this.rings) {
        ring.angle = ring.from + ring.way * (1 - (1 - t) ** 3);
        ring.speed = ((3 * ring.way) / SLOW_S) * (1 - t) ** 2;
      }
      if (t === 1) this.next("glow");
    } else if (this.phase === "glow" && this.since > GLOW_S) this.next("fly");
    else if (this.phase === "fly" && this.since > FLY_S) {
      this.next("rest");
      this.burst();
      this.onLand();
    }
    for (const paper of this.papers) {
      paper.vy += 620 * dt;
      paper.vx *= 1 - 1.1 * dt;
      paper.vy *= 1 - 1.1 * dt;
      paper.x += paper.vx * dt;
      paper.y += paper.vy * dt;
      paper.turn += dt * 7;
    }
    if (this.phase === "rest" && this.since > PAPER_S) this.papers = [];
  }

  private next(phase: Phase) {
    this.phase = phase;
    this.since = 0;
  }

  private burst() {
    const { x, y, disc } = this.center;
    this.papers = Array.from({ length: this.width <= 640 ? 70 : 150 }, (_, n) => {
      const a = Math.random() * TAU;
      const force = 260 + Math.random() * 620;
      return {
        x: x + Math.cos(a) * disc,
        y: y + Math.sin(a) * disc,
        vx: Math.cos(a) * force,
        vy: Math.sin(a) * force - 260,
        turn: Math.random() * TAU,
        tint: TINTS[n % TINTS.length]!,
      };
    });
  }

  /** Everybody gets a seat, as long as there are rings in sight. */
  private seat() {
    if (!this.width || !this.people.length) return;
    const { disc } = this.center;
    const room = this.longest / this.scale + this.size * 0.9;
    const gap = this.size * 2.5;
    const before = this.rings;
    this.rings = [];
    let from = 0;
    for (let n = 0; n < 12; n++) {
      const radius = disc * GROWN + this.size * 1.5 + n * gap;
      const seats = Math.floor((TAU * radius) / room);
      const names = this.people.slice(from, from + seats);
      if (names.length < seats) {
        // The last ring is filled up, or the circle would have a hole.
        if (n > 4 || !names.length) break;
        for (let i = 0; names.length < seats; i++) names.push(this.people[i % this.people.length]!);
      }
      from += seats;
      this.rings.push({
        radius,
        names,
        from: 0,
        way: 0,
        speed: 0,
        angle: before[n]?.angle ?? n * 0.7,
      });
      if (from >= this.people.length && n >= 4) break;
    }
    if (this.phase === "rest" && this.winners.length) this.settle(this.winners);
  }

  private place(name: string, ring: Ring, rest: number) {
    const step = TAU / ring.names.length;
    const seat = Math.round((rest - ring.angle) / step);
    ring.angle = rest - seat * step;
    this.sit(name, ring, ((seat % ring.names.length) + ring.names.length) % ring.names.length);
  }

  /** Changes places with whoever sits there, so that nobody appears twice. */
  private sit(name: string, ring: Ring, seat: number) {
    const other = ring.names[seat]!;
    for (const each of this.rings) {
      const at = each.names.indexOf(name);
      if (at >= 0) each.names[at] = other;
    }
    ring.names[seat] = name;
  }

  private get lettering() {
    return `600 ${this.size * this.scale}px ${this.font}`;
  }

  /** Draws all names on the sheet: in motion they are then only copied. */
  private letter() {
    const pen = this.sheet.getContext("2d")!;
    const high = Math.ceil(this.size * this.scale * 1.4);
    pen.font = this.lettering;
    this.places.clear();
    this.longest = 0;
    let x = 0;
    let y = 0;
    for (const name of this.people) {
      const wide = Math.ceil(pen.measureText(name).width) + 2;
      if (x + wide > SHEET) {
        x = 0;
        y += high;
      }
      this.places.set(name, { x, y, wide });
      this.longest = Math.max(this.longest, wide);
      x += wide;
    }
    this.sheet.width = SHEET;
    this.sheet.height = y + high;
    pen.font = this.lettering;
    pen.fillStyle = DIM;
    pen.textBaseline = "middle";
    for (const [name, place] of this.places) pen.fillText(name, place.x + 1, place.y + high / 2);
  }

  private paint() {
    const pen = this.back.getContext("2d");
    if (!pen || !this.width) return;
    const { x, y, disc } = this.center;
    const k = this.scale;
    pen.setTransform(k, 0, 0, k, 0, 0);
    pen.clearRect(0, 0, this.width, this.height);

    pen.lineWidth = 1;
    const high = Math.ceil(this.size * k * 1.4);
    for (const ring of this.rings) {
      const fade = this.fade(ring.radius);
      pen.strokeStyle = `rgb(170 230 190 / ${0.16 * fade})`;
      pen.setTransform(k, 0, 0, k, 0, 0);
      pen.beginPath();
      pen.arc(x, y, ring.radius + this.size * 1.25, 0, TAU);
      pen.stroke();
      const quick = Math.min(1, Math.abs(ring.speed) / 1.6);
      const copies = quick > 0.25 && !this.plain ? 3 : 1;
      for (let n = 0; n < ring.names.length; n++) {
        const name = ring.names[n]!;
        const angle = ring.angle + (n / ring.names.length) * TAU;
        const wins = this.winners.includes(name) && this.phase !== "race" && this.phase !== "slow";
        if (wins) continue;
        const place = this.places.get(name);
        if (!place) continue;
        for (let c = 0; c < copies; c++) {
          const a = angle - ring.speed * 0.014 * c;
          const px = x + Math.cos(a) * ring.radius;
          const py = y + Math.sin(a) * ring.radius;
          if (px < -60 || px > this.width + 60 || py < -30 || py > this.height + 30) continue;
          // No name runs behind the title and the film's picture, on a wide screen.
          const clear =
            this.width > 640
              ? Math.max(
                  0,
                  Math.min(
                    1,
                    Math.max(px - 230, py - 125) / 30,
                    Math.max(this.width - 290 - px, py - 215) / 30,
                  ),
                )
              : 1;
          pen.globalAlpha = (0.9 * fade * clear) / copies ** 0.8;
          this.lay(pen, px, py, a - UP, 1);
          const { x: sx, y: sy, wide } = place;
          pen.drawImage(this.sheet, sx, sy, wide, high, -wide / 2, -high / 2, wide, high);
        }
      }
    }
    pen.globalAlpha = 1;
    this.winners.forEach((name, n) => {
      const ring = this.rings[n % this.rings.length];
      if (!ring || this.phase === "race" || this.phase === "slow") return;
      const a = RESTS[n % RESTS.length]!;
      const glow = this.phase === "glow" ? Math.min(1, this.since / 0.3) : 1;
      const go = this.phase === "fly" ? Math.min(1, this.since / FLY_S) ** 2 : 0;
      const r = ring.radius * (1 - go);
      pen.globalAlpha = 1 - go * 0.5;
      const seated = this.phase === "rest";
      this.lay(
        pen,
        x + Math.cos(a) * r,
        y + Math.sin(a) * r,
        (a - UP) * (1 - go),
        seated ? 1.12 : 1 + 0.75 * glow + go * 1.4,
      );
      pen.font = this.lettering;
      pen.fillStyle = GOLD;
      pen.textAlign = "center";
      pen.textBaseline = "middle";
      pen.fillText(name, 0, 0);
    });
    pen.globalAlpha = 1;
    if (!this.papers.length && !this.littered) return;
    this.littered = this.papers.length > 0;

    const top = this.front.getContext("2d")!;
    top.setTransform(k, 0, 0, k, 0, 0);
    top.clearRect(0, 0, this.width, this.height);
    top.globalAlpha = Math.max(0, Math.min(1, (PAPER_S - this.since) * 1.6));
    for (const paper of this.papers) {
      top.fillStyle = paper.tint;
      top.setTransform(k, 0, 0, k, paper.x * k, paper.y * k);
      top.rotate(paper.turn);
      top.fillRect(
        -4,
        -7 * Math.abs(Math.cos(paper.turn * 1.3)),
        8,
        14 * Math.abs(Math.cos(paper.turn * 1.3)),
      );
    }
    top.globalAlpha = 1;
  }

  /** Names far out lie in the dark of the hall. */
  private fade(radius: number): number {
    const far = Math.max(this.width / 2, 220) * 1.05;
    return Math.max(0.1, 1 - (radius / far) ** 2 * 0.72);
  }

  /** Turns the pen to a place on the picture; what follows is in the screen's own points. */
  private lay(pen: CanvasRenderingContext2D, x: number, y: number, angle: number, size: number) {
    const c = Math.cos(angle) * size;
    const s = Math.sin(angle) * size;
    pen.setTransform(c, s, -s, c, x * this.scale, y * this.scale);
  }
}
