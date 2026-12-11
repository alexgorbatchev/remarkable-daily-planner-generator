import { TAU } from "./constants.ts";

export class SeededRng {
  private state: number;
  private spareGauss: number | null = null;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  public next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }

  public uniform(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  public randint(min: number, maxInclusive: number): number {
    return min + Math.floor(this.next() * (maxInclusive - min + 1));
  }

  public choice<T>(items: readonly T[]): T {
    const picked = items[Math.floor(this.next() * items.length)];
    if (picked === undefined) {
      throw new RangeError("Cannot pick from an empty array");
    }
    return picked;
  }

  public gauss(mean = 0, std = 1): number {
    if (this.spareGauss !== null) {
      const value = this.spareGauss;
      this.spareGauss = null;
      return mean + std * value;
    }
    let u = 0;
    let v = 0;
    while (u === 0) u = this.next();
    while (v === 0) v = this.next();
    const magnitude = Math.sqrt(-2.0 * Math.log(u));
    const z0 = magnitude * Math.cos(TAU * v);
    const z1 = magnitude * Math.sin(TAU * v);
    this.spareGauss = z1;
    return mean + std * z0;
  }
}
