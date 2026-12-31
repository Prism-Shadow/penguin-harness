/**
 * The race as numbers: the visitor's car, the traffic, the rival and the turbo, moved on by `step`.
 * Nothing here draws or listens; the car drives itself for as long as nobody steers.
 */
import { course, LANES, LAP, WALL } from "./course";

/** What the sentences have added to the game so far. */
export interface Features {
  rain: boolean;
  rival: boolean;
  turbo: boolean;
}

export interface Hands {
  /** -1 left to 1 right, from keys. */
  steer: number;
  /** Where on the road the finger or the pointer wants the car, or null. */
  aim: number | null;
  turbo: boolean;
}

export interface Car {
  s: number;
  x: number;
  v: number;
  /** Sideways speed, which the body follows with its yaw and roll. */
  vx: number;
}

export interface Traffic extends Car {
  tone: number;
  passed: boolean;
}

export interface Race {
  car: Car;
  traffic: Traffic[];
  rival: Car;
  /** Seconds driven. */
  time: number;
  /** Cars overtaken. */
  passed: number;
  /** Charge of the turbo, 0 to 1, and how strongly it is burning. */
  charge: number;
  boost: number;
  /** How hard the last touch was; dies away. */
  shock: number;
  /** Side of the last touch, -1 or 1. */
  side: number;
  /** How far the rain and the rival are here: a change comes in while the race goes on. */
  rain: number;
  seed: number;
}

/** Metres per second: some 290 km/h, and 400 with the turbo. */
const CRUISE = 80;
const TURBO = 112;
const HALF = { width: 1.02, length: 2.4 };

const mix = (from: number, to: number, t: number) => from + (to - from) * Math.min(1, t);
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

/** A small generator of its own, so that a race can be driven twice. */
function chance(race: Race) {
  race.seed = (race.seed * 1664525 + 1013904223) >>> 0;
  return race.seed / 2 ** 32;
}

function send(race: Race, car: Traffic, s: number) {
  car.s = s;
  car.x = LANES[Math.floor(chance(race) * 3)]!;
  car.v = 46 + chance(race) * 9;
  car.tone = chance(race);
  car.passed = false;
}

export function newRace(s = 300): Race {
  const race: Race = {
    car: { s, x: 0, v: CRUISE, vx: 0 },
    traffic: [],
    rival: { s: s - 40, x: -LANES[2], v: CRUISE, vx: 0 },
    time: 0,
    passed: 0,
    charge: 1,
    boost: 0,
    shock: 0,
    side: 1,
    rain: 0,
    seed: 7,
  };
  for (let i = 0; i < 8; i += 1) {
    const car: Traffic = { s: 0, x: 0, v: 0, vx: 0, tone: 0, passed: false };
    send(race, car, s + 55 + i * 62);
    race.traffic.push(car);
  }
  return race;
}

/** The lane with the most room ahead; a lane further off must be worth the way. */
function bestLane(car: Car, others: readonly Car[]) {
  let best = 0;
  let most = -Infinity;
  for (const lane of LANES) {
    let room = 190;
    for (const other of others) {
      const gap = other.s - car.s;
      if (gap < -8 || gap > 190) continue;
      const beside = gap < 10;
      // A car beside this one closes its own lane and every lane behind it.
      const crossed = (other.x - car.x) * (lane - car.x) > 0 && Math.abs(lane - car.x) > 1.2;
      if (Math.abs(other.x - lane) > 2.4 && !(beside && crossed)) continue;
      room = Math.min(room, beside ? -120 : gap);
    }
    const value = room - Math.abs(lane - car.x) * 7;
    if (value > most) [best, most] = [lane, value];
  }
  return best;
}

/** How fast one may go behind what is ahead in the way. */
function clear(car: Car, others: readonly Car[], pace: number) {
  let free = pace;
  for (const other of others) {
    const gap = other.s - car.s - HALF.length * 2;
    if (gap < -1 || gap > 16 || Math.abs(other.x - car.x) > 2.15) continue;
    free = Math.min(free, other.v + gap * 1.2 - 2);
  }
  return free;
}

function move(car: Car, want: number, dt: number, grip: number) {
  car.vx = mix(car.vx, want, dt * grip);
  car.x += car.vx * dt;
  car.s += car.v * dt;
}

/** Moves the race on by `dt` seconds. Without `hands` the car drives itself. */
export function step(race: Race, dt: number, features: Features, hands: Hands | null) {
  const { car, rival, traffic } = race;
  race.time += dt;
  race.shock *= Math.exp(-dt * 3.2);
  race.rain = mix(race.rain, features.rain ? 1 : 0, dt * 0.9);

  const straight = Math.abs(course(car.s + 40).bend) < 0.0036;
  const wants = hands ? hands.turbo : straight && (race.boost > 0.2 || race.charge > 0.98);
  const burning = features.turbo && wants && race.charge > 0.02;
  race.charge = Math.max(0, Math.min(1, race.charge + dt * (burning ? -0.36 : 0.13)));
  race.boost = mix(race.boost, burning ? 1 : 0, dt * (burning ? 6 : 2.4));
  const push = -course(car.s).bend * car.v * car.v * 0.07;
  const rivals = features.rival ? [...traffic, rival] : traffic;
  // A bend costs speed.
  const pace = (burning ? TURBO : CRUISE) * (1 - Math.min(0.14, Math.abs(course(car.s).bend) * 26));
  const free = hands ? pace : clear(car, rivals, pace);
  car.v = mix(car.v, free, dt * (free < car.v - 6 ? 6 : burning ? 1.7 : 1.1));
  if (hands) {
    const steer = hands.aim === null ? hands.steer : clamp((hands.aim - car.x) * 0.55, 1);
    move(car, steer * 13 + push, dt, race.rain > 0.5 ? 5.5 : 7.5);
  } else {
    move(car, clamp((bestLane(car, rivals) - car.x) * 2.1, 9.5), dt, 5);
  }
  const edge = WALL - HALF.width;
  if (Math.abs(car.x) > edge) {
    race.side = Math.sign(car.x);
    race.shock = Math.max(race.shock, 0.35 + Math.min(0.5, Math.abs(car.vx) * 0.05));
    car.x = race.side * edge;
    car.vx *= -0.35;
    car.v = mix(car.v, 58, dt * 1.4);
  }

  for (const other of traffic) {
    move(other, 0, dt, 6);
    if (!other.passed && other.s < car.s - HALF.length) {
      other.passed = true;
      race.passed += 1;
      race.charge = Math.min(1, race.charge + 0.08);
    }
    if (other.s < car.s - 40) {
      const last = Math.max(...traffic.map((each) => each.s));
      send(race, other, Math.max(last + 38 + chance(race) * 46, car.s + 330));
    }
    if (hit(car, other)) {
      race.side = Math.sign(other.x - car.x) || 1;
      race.shock = 1;
      car.v = Math.max(38, other.v * 0.92);
      car.vx = -race.side * 7;
      other.vx = race.side * 5;
      other.v += 9;
    }
    other.x = clamp(other.x, edge);
  }

  if (!features.rival) {
    rival.s = car.s - 34;
    rival.x = car.x > 0 ? -LANES[2] : LANES[2];
    rival.v = car.v;
  } else {
    // The rival holds on: in front for a while, then beside, then within reach.
    const lead = 9 + 13 * Math.sin(race.time * 0.33 + 0.6);
    const gap = (lead - (rival.s - car.s)) * 0.9;
    const others = [...traffic, car];
    const reach = clear(rival, others, Math.min(TURBO + 8, car.v + clamp(gap, 26)));
    rival.v = mix(rival.v, reach, dt * (reach < rival.v - 6 ? 7 : 2));
    const lane = bestLane(rival, others);
    move(rival, clamp((lane - rival.x) * 2, 9), dt, 5);
    if (hit(car, rival)) {
      race.side = Math.sign(rival.x - car.x) || 1;
      race.shock = Math.max(race.shock, 0.6);
      car.vx = -race.side * 5;
      rival.vx = race.side * 6;
      rival.x += race.side * 0.12;
    }
    rival.x = clamp(rival.x, edge);
  }

  // The lap closes: everything goes back together.
  if (car.s > LAP * 2) {
    for (const each of [car, rival, ...traffic]) each.s -= LAP;
  }
}

const hit = (a: Car, b: Car) =>
  Math.abs(a.s - b.s) < HALF.length * 1.9 && Math.abs(a.x - b.x) < HALF.width * 1.9;

/** First or second against the rival. */
export const rank = (race: Race) => (race.rival.s > race.car.s ? 2 : 1);
