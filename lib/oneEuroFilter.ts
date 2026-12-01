/**
 * One Euro filter (Casiez, Roussel & Vogel, CHI 2012).
 *
 * A fixed low-pass filter forces a trade-off: heavy smoothing removes the
 * landmark jitter that makes a hand cursor rattle between squares, but it also
 * adds lag to deliberate movements. The One Euro filter adapts its cutoff to
 * the signal's speed — strong smoothing while the hand is still, wide open
 * while it is moving — so it can be both steadier and snappier than an EMA.
 *
 * Values are 1-D; use one instance per axis. `timestampMs` should be
 * monotonic and come from the same clock for every sample.
 */
export type OneEuroFilterOptions = {
  /** Cutoff in Hz at rest. Lower = smoother, but more lag. */
  minCutoff?: number;
  /** How aggressively the cutoff opens with speed (signal units / second). */
  beta?: number;
  /** Cutoff of the derivative estimate in Hz. */
  dCutoff?: number;
};

const TWO_PI = Math.PI * 2;

/** Alpha for a first-order low-pass with the given cutoff and timestep. */
function smoothingFactor(cutoffHz: number, dtSeconds: number): number {
  const tau = 1 / (TWO_PI * cutoffHz);
  return 1 / (1 + tau / dtSeconds);
}

export class OneEuroFilter {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;

  private lastRaw: number | null = null;
  private lastFiltered = 0;
  private lastDerivative = 0;
  private lastTime = 0;

  constructor({
    minCutoff = 1,
    beta = 0.007,
    dCutoff = 1,
  }: OneEuroFilterOptions = {}) {
    this.minCutoff = Math.max(minCutoff, 1e-3);
    this.beta = Math.max(beta, 0);
    this.dCutoff = Math.max(dCutoff, 1e-3);
  }

  /** Smoothed first derivative of the input, in signal units per second. */
  get velocity(): number {
    return this.lastDerivative;
  }

  reset(): void {
    this.lastRaw = null;
    this.lastFiltered = 0;
    this.lastDerivative = 0;
    this.lastTime = 0;
  }

  filter(value: number, timestampMs: number): number {
    if (this.lastRaw === null) {
      this.lastRaw = value;
      this.lastFiltered = value;
      this.lastDerivative = 0;
      this.lastTime = timestampMs;
      return value;
    }

    // Guard against duplicate timestamps (which would divide by zero) and
    // against clock jumps. Detection timestamps are monotonic in practice.
    const dt = Math.max((timestampMs - this.lastTime) / 1000, 1e-3);
    const rawDerivative = (value - this.lastRaw) / dt;

    // Smooth the derivative first: the adaptive cutoff must not react to
    // single-frame landmark noise.
    this.lastDerivative +=
      (rawDerivative - this.lastDerivative) * smoothingFactor(this.dCutoff, dt);

    const cutoff = this.minCutoff + this.beta * Math.abs(this.lastDerivative);
    const alpha = smoothingFactor(cutoff, dt);

    this.lastFiltered += (value - this.lastFiltered) * alpha;
    this.lastRaw = value;
    this.lastTime = timestampMs;
    return this.lastFiltered;
  }
}
