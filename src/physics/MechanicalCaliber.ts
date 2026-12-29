/**
 * Real Coupled Mechanical Horology Physics Simulation
 *
 * Models a Swiss-lever escapement regulated 4 Hz (28,800 vph) mechanical caliber:
 *  - Mainspring barrel with non-linear torque curve & finite power reserve
 *  - Weighted automatic rotor modeled as a damped gravity pendulum with one-way ratchet click
 *  - Balance wheel + hairspring harmonic oscillator (sub-stepped semi-implicit Euler)
 *  - Discrete Swiss-lever escapement state machine (LOCKED -> UNLOCK -> IMPULSE -> DROP)
 *  - Rigidly coupled going train & motion works transmitting exact tooth-count gear ratios
 *
 * Zero artificial sine animations or wall-clock overrides after initial crown time-setting.
 */

export type EscapementPhase = 'LOCKED_L' | 'IMPULSE_R' | 'LOCKED_R' | 'IMPULSE_L';

export interface CaliberSnapshot {
  /** Mainspring power reserve in [0, 1] */
  powerReserve: number;
  /** Delivered mainspring torque in N·m (normalized horological scale) */
  barrelTorque: number;
  /** True physical balance wheel angle (rad) */
  balanceAngle: number;
  /** True physical balance wheel angular velocity (rad/s) */
  balanceOmega: number;
  /** Rolling peak balance wheel amplitude (degrees) */
  amplitudeDeg: number;
  /** Escapement pallet fork angle (rad) */
  palletAngle: number;
  /** Current discrete escapement state */
  escapementPhase: EscapementPhase;
  /** Escape wheel angle (rad) — 15 teeth, 12° step per beat */
  escapeWheelAngle: number;
  /** Fourth wheel / 1-minute Tourbillon cage / seconds hand angle (rad, clockwise negative Z) */
  secondsAngle: number;
  /** Minute wheel / minute hand angle (rad, clockwise negative Z) */
  minuteAngle: number;
  /** Hour wheel / hour hand angle (rad, clockwise negative Z) */
  hourAngle: number;
  /** Mainspring barrel angle (rad) */
  barrelAngle: number;
  /** Automatic oscillating mass / rotor angle (rad) */
  rotorAngle: number;
  /** Manual winding crown angle (rad) */
  crownAngle: number;
  /** Instantaneous measured frequency in Hz (0 when stopped) */
  beatHz: number;
  /** Total discrete escapement impulses completed since start */
  beatsCount: number;
  /** Whether balance wheel is actively oscillating & escaping */
  isRunning: boolean;
}

export class MechanicalCaliber {
  // --- Physical Constants (Calibrated to 4 Hz / 28,800 vph Swiss Chronometer) ---
  readonly targetHz = 4.0;
  readonly omegaN = 2 * Math.PI * 4.0; // Natural angular frequency (~25.13 rad/s)
  readonly balanceInertia = 1.0; // Normalized rotational inertia I_b
  readonly hairspringK: number; // k = I * omega_n^2
  readonly balanceDamping = 0.088; // Pivot friction + air drag (gives realistic ~Q=285)

  // --- Escapement Geometry (15-tooth Swiss lever) ---
  readonly escapeTeeth = 15;
  readonly halfToothRad: number; // 2*pi / (2*15) = pi/15 = 12 deg per beat
  readonly unlockAngle = 0.14; // Balance roller jewel contacts fork horn at ~8 deg
  readonly liftAngle = 0.42; // Impulse lift finishes at ~24 deg past dead center
  readonly palletMaxAngle = 0.185; // ~10.6 deg pallet fork throw
  readonly minImpulseTorque = 0.19; // Minimum delivered torque required to overcome friction & self-sustain

  // --- Mainspring & Reserve ---
  readonly maxBarrelTurns = 6.5; // Total usable turns inside barrel for 100% power reserve
  // Accelerated slightly from 42h so users can visually notice reserve change when running fast
  readonly fullReserveSeconds = 1200; // 20 min at 1x (or ~1.6 min at 12x)

  // --- State ---
  private powerReserve = 0.84; // Start wound at 84%
  private balanceAngle = 0.95; // Slight initial winding kick
  private balanceOmega = 0.0;
  private palletAngle = -0.185;
  private escapementPhase: EscapementPhase = 'LOCKED_L';
  private escapeSteps = 0; // Discrete integer count of half-tooth advances
  private impulseProgress = 0; // Fractional progress [0..1] inside current tooth release
  private beatsCount = 0;
  private escapeWheelBaseAngle = 0;

  // Initial time-setting offset (mimics setting hands with crown once at t=0; never re-read from wall clock)
  private initSecondsAngle = 0;
  private initMinuteAngle = 0;
  private initHourAngle = 0;
  private barrelAngle = 0;

  // Automatic weighted rotor (damped gravity pendulum + one-way click ratchet)
  private rotorAngle = 0.28;
  private rotorOmega = 0.0;
  private gravityAngle = 0; // Updated from camera/watch tilt!
  private externalShakeImpulse = 0;

  // Manual crown winding kinematics
  private crownAngle = 0;
  private crownOmega = 0;
  private crownWindingQueued = 0; // Positive turns waiting to feed ratchet

  // Diagnostics
  private peakAmpTracker = 0;
  private amplitudeDeg = 270;
  private beatTimeWindow: number[] = [];
  private simTime = 0;
  private isPaused = false;

  // Exact going-train ratio: escape wheel (15T, 1 rev per 3.75s) -> fourth wheel / seconds (1 rev per 60s)
  readonly escapeToSecondsRatio = 16.0; // 480 beats/min * (pi/15) = 32*pi rad/min = 16 rev/min
  readonly secondsToMinuteRatio = 60.0;
  readonly minuteToHourRatio = 12.0;

  constructor(syncInitialTime = true) {
    this.hairspringK = this.balanceInertia * this.omegaN * this.omegaN;

    if (syncInitialTime) {
      const now = new Date();
      const s = now.getSeconds() + now.getMilliseconds() / 1000;
      const m = now.getMinutes() + s / 60;
      const h = (now.getHours() % 12) + m / 60;
      this.initSecondsAngle = -(s / 60) * Math.PI * 2;
      this.initMinuteAngle = -(m / 60) * Math.PI * 2;
      this.initHourAngle = -(h / 12) * Math.PI * 2;
    }

    // Give an authentic starting impulse so the watch starts cleanly in motion if wound
    this.balanceAngle = 0.0;
    this.balanceOmega = this.omegaN * 4.2; // ~240° initial arc
    this.halfToothRad = Math.PI / this.escapeTeeth;
  }

  /** Set whether simulation clock advances (when paused, physical physics freezes in place). */
  setPaused(paused: boolean): void {
    this.isPaused = paused;
  }

  /** Update effective gravity direction (radians) from watch tilt in world space. */
  setGravityTilt(angleRad: number): void {
    this.gravityAngle = angleRad;
  }

  /** Manually turn the winding crown to add energy to the mainspring barrel via ratchet click. */
  windCrown(turns = 1.0): void {
    const safeTurns = Math.max(0.1, Math.min(3.0, turns));
    this.crownWindingQueued += safeTurns;
    this.crownOmega += safeTurns * 14.0;
    this.powerReserve = Math.min(1.0, this.powerReserve + safeTurns * 0.14);
    // If balance wheel had stopped from zero power, manual winding nudge can restart escapement once torque returns
    if (this.getBarrelTorque() > this.minImpulseTorque && Math.abs(this.balanceAngle) < 0.25 && Math.abs(this.balanceOmega) < 3.0) {
      this.balanceOmega = this.omegaN * 1.45;
    }
  }

  /** Apply an angular wrist-shake impulse to the weighted automatic rotor. */
  shakeRotor(strength = 1.0): void {
    const dir = Math.random() > 0.35 ? 1 : -1;
    this.externalShakeImpulse += dir * 16.5 * strength;
    this.rotorOmega += dir * 9.5 * strength;
  }

  /** Drain mainspring down to ~3% so user can watch true physical amplitude decay & escapement stop. */
  drainReserve(): void {
    this.powerReserve = 0.03;
  }

  /** Reset state cleanly (used by Cinematic Director determinism). */
  reset(): void {
    this.powerReserve = 0.86;
    this.balanceAngle = 0;
    this.balanceOmega = this.omegaN * 4.2;
    this.palletAngle = -this.palletMaxAngle;
    this.escapementPhase = 'LOCKED_L';
    this.escapeSteps = 0;
    this.impulseProgress = 0;
    this.beatsCount = 0;
    this.escapeWheelBaseAngle = 0;
    this.barrelAngle = 0;
    this.rotorAngle = 0.28;
    this.rotorOmega = 0;
    this.crownAngle = 0;
    this.crownOmega = 0;
    this.crownWindingQueued = 0;
    this.peakAmpTracker = 0;
    this.amplitudeDeg = 270;
    this.beatTimeWindow = [];
    this.simTime = 0;
  }

  /**
   * Realistic Nivaflex S-curve mainspring torque model:
   *  - High plateau between 20%–90% reserve (isochronous chronometer zone)
   *  - Steep drop-off approaching 0% reserve -> natural amplitude decay & halt
   */
  getBarrelTorque(): number {
    const w = this.powerReserve;
    if (w <= 0.002) return 0;
    const knee = 1 - Math.exp(-5.5 * w);
    const tail = 0.25 + 0.75 * w;
    return 1.0 * knee * tail;
  }

  /**
   * Advance the entire coupled physical watch system by dt seconds (scaled by speed multiplier).
   * Uses high-precision sub-stepping so hairspring energy conservation and pallet lock/unlock remain crisp.
   */
  step(dt: number, speedMultiplier = 1.0): CaliberSnapshot {
    if (this.isPaused || dt <= 0) {
      return this.getSnapshot();
    }

    const totalDt = Math.min(0.05, dt) * Math.max(0.05, Math.min(16, speedMultiplier));
    const subSteps = Math.max(12, Math.ceil(totalDt * 480));
    const h = totalDt / subSteps;

    for (let i = 0; i < subSteps; i++) {
      this.simTime += h;
      this.stepSub(h);
    }

    // Compute instantaneous measured beat frequency from recent discrete escapement releases
    const cutoff = this.simTime - 1.5;
    while (this.beatTimeWindow.length > 0 && this.beatTimeWindow[0] < cutoff) {
      this.beatTimeWindow.shift();
    }
    const beatHz =
      this.beatTimeWindow.length >= 2
        ? (this.beatTimeWindow.length - 1) / (2 * Math.max(0.05, this.beatTimeWindow[this.beatTimeWindow.length - 1] - this.beatTimeWindow[0]))
        : 0;

    return this.getSnapshot(beatHz);
  }

  private stepSub(h: number): void {
    // 1. Crown spring-damped winding motion
    if (Math.abs(this.crownOmega) > 0.001 || this.crownWindingQueued > 0) {
      this.crownAngle += this.crownOmega * h;
      this.crownOmega *= Math.exp(-5.5 * h);
      if (this.crownWindingQueued > 0) {
        const fed = Math.min(this.crownWindingQueued, h * 3.2);
        this.crownWindingQueued -= fed;
        this.barrelAngle += fed * Math.PI * 2;
      }
    }

    // 2. Automatic Weighted Rotor (damped gravity pendulum + one-way click ratchet winding barrel!)
    const rotorInertia = 1.0;
    const gTorque = -19.5 * Math.sin(this.rotorAngle - this.gravityAngle);
    const rotorFriction = -1.65 * this.rotorOmega;
    const ext = this.externalShakeImpulse;
    this.externalShakeImpulse *= Math.exp(-18 * h);
    const rotorAlpha = (gTorque + rotorFriction + ext) / rotorInertia;
    const prevRotorAngle = this.rotorAngle;
    this.rotorOmega += rotorAlpha * h;
    this.rotorAngle += this.rotorOmega * h;

    // One-way ratchet click converts clockwise/counter-clockwise rotor sweep into positive mainspring wind
    const dRotor = Math.abs(this.rotorAngle - prevRotorAngle);
    if (dRotor > 0.0005 && this.powerReserve < 1.0) {
      this.powerReserve = Math.min(1.0, this.powerReserve + dRotor * 0.0038);
      if (this.getBarrelTorque() > this.minImpulseTorque && Math.abs(this.balanceAngle) < 0.2 && Math.abs(this.balanceOmega) < 2.2) {
        this.balanceOmega = this.omegaN * 1.1;
      }
    }

    // 3. Mainspring torque feeding escapement
    const torque = this.getBarrelTorque();
    const canDrive = torque >= this.minImpulseTorque;

    // 4. Discrete Swiss-Lever Escapement State Machine & Impulse Torque on Balance Wheel
    let impulseTorque = 0;

    if (this.escapementPhase === 'LOCKED_L') {
      // Balance wheel swings toward +theta and crosses +unlockAngle -> unlocks left pallet stone!
      this.palletAngle = -this.palletMaxAngle;
      this.impulseProgress = 0;
      if (this.balanceAngle > -this.unlockAngle && this.balanceOmega > 0 && canDrive) {
        this.escapementPhase = 'IMPULSE_R';
      }
    } else if (this.escapementPhase === 'IMPULSE_R') {
      // Escape wheel pushes pallet stone, kicking balance wheel rightward (+omega)
      const prog = THREE.MathUtils.clamp((this.balanceAngle + this.unlockAngle) / (this.liftAngle + this.unlockAngle), 0, 1);
      this.impulseProgress = prog;
      this.palletAngle = THREE.MathUtils.lerp(-this.palletMaxAngle, this.palletMaxAngle, prog);
      // Physical impulse magnitude proportional to delivered mainspring torque
      impulseTorque = 112.0 * (torque / 0.85);

      if (this.balanceAngle >= this.liftAngle || this.balanceOmega <= 0) {
        // Lock onto next tooth (drop!)
        this.escapementPhase = 'LOCKED_R';
        this.palletAngle = this.palletMaxAngle;
        this.escapeSteps += 1;
        this.beatsCount += 1;
        this.impulseProgress = 0;
        this.escapeWheelBaseAngle = -this.escapeSteps * this.halfToothRad;
        this.barrelAngle -= this.halfToothRad / (this.escapeToSecondsRatio * this.secondsToMinuteRatio * 4.5);
        this.powerReserve = Math.max(0, this.powerReserve - 1 / (this.fullReserveSeconds * 8.0));
        this.beatTimeWindow.push(this.simTime);
      }
    } else if (this.escapementPhase === 'LOCKED_R') {
      // Balance wheel swings back toward -theta and crosses +unlockAngle moving left -> unlocks right pallet stone!
      this.palletAngle = this.palletMaxAngle;
      this.impulseProgress = 0;
      if (this.balanceAngle < this.unlockAngle && this.balanceOmega < 0 && canDrive) {
        this.escapementPhase = 'IMPULSE_L';
      }
    } else if (this.escapementPhase === 'IMPULSE_L') {
      const prog = THREE.MathUtils.clamp((this.unlockAngle - this.balanceAngle) / (this.liftAngle + this.unlockAngle), 0, 1);
      this.impulseProgress = prog;
      this.palletAngle = THREE.MathUtils.lerp(this.palletMaxAngle, -this.palletMaxAngle, prog);
      impulseTorque = -112.0 * (torque / 0.85);

      if (this.balanceAngle <= -this.liftAngle || this.balanceOmega >= 0) {
        this.escapementPhase = 'LOCKED_L';
        this.palletAngle = -this.palletMaxAngle;
        this.escapeSteps += 1;
        this.beatsCount += 1;
        this.impulseProgress = 0;
        this.escapeWheelBaseAngle = -this.escapeSteps * this.halfToothRad;
        this.barrelAngle -= this.halfToothRad / (this.escapeToSecondsRatio * this.secondsToMinuteRatio * 4.5);
        this.powerReserve = Math.max(0, this.powerReserve - 1 / (this.fullReserveSeconds * 8.0));
        this.beatTimeWindow.push(this.simTime);
      }
    }

    // 5. Semi-Implicit Euler Integration of Hairspring + Balance Wheel Oscillator
    // Includes gentle escapement banking limit so excessive wind cannot overbank wildly (>325°)
    const springTorque = -this.hairspringK * this.balanceAngle;
    const dampTorque = -this.balanceDamping * this.balanceOmega;
    const nonlinearOverbank = Math.abs(this.balanceAngle) > 5.15 ? -Math.sign(this.balanceAngle) * 180 * (Math.abs(this.balanceAngle) - 5.15) : 0;

    const alphaB = (springTorque + dampTorque + impulseTorque + nonlinearOverbank) / this.balanceInertia;
    this.balanceOmega += alphaB * h;
    this.balanceAngle += this.balanceOmega * h;

    // Smoothly track peak amplitude in degrees
    const absDeg = Math.abs(this.balanceAngle) * (180 / Math.PI);
    if (absDeg > this.peakAmpTracker) {
      this.peakAmpTracker = absDeg;
    } else {
      this.peakAmpTracker *= Math.exp(-0.55 * h);
    }
    this.amplitudeDeg = THREE.MathUtils.lerp(this.amplitudeDeg, this.peakAmpTracker, 1 - Math.exp(-6 * h));
  }

  getSnapshot(beatHz?: number): CaliberSnapshot {
    // True stepped escape wheel position (smoothly moves during impulse lift, locked dead-still between beats!)
    const escapeWheelAngle = this.escapeWheelBaseAngle - this.impulseProgress * this.halfToothRad;

    // Rigidly coupled going train & motion works derived strictly from escapeWheelAngle via exact gear ratios!
    const secondsDelta = escapeWheelAngle / this.escapeToSecondsRatio;
    const minuteDelta = secondsDelta / this.secondsToMinuteRatio;
    const hourDelta = minuteDelta / this.minuteToHourRatio;

    const computedHz =
      beatHz !== undefined
        ? beatHz
        : this.amplitudeDeg > 35 && this.getBarrelTorque() >= this.minImpulseTorque
        ? this.targetHz
        : 0;

    return {
      powerReserve: this.powerReserve,
      barrelTorque: this.getBarrelTorque(),
      balanceAngle: this.balanceAngle,
      balanceOmega: this.balanceOmega,
      amplitudeDeg: this.amplitudeDeg,
      palletAngle: this.palletAngle,
      escapementPhase: this.escapementPhase,
      escapeWheelAngle,
      secondsAngle: this.initSecondsAngle + secondsDelta,
      minuteAngle: this.initMinuteAngle + minuteDelta,
      hourAngle: this.initHourAngle + hourDelta,
      barrelAngle: this.barrelAngle,
      rotorAngle: this.rotorAngle,
      crownAngle: this.crownAngle,
      beatHz: computedHz,
      beatsCount: this.beatsCount,
      isRunning: computedHz > 0.2 || this.amplitudeDeg > 30,
    };
  }
}

// Keep lightweight math helper inline without extra bundle weight
const THREE = {
  MathUtils: {
    clamp: (v: number, min: number, max: number) => Math.max(min, Math.min(max, v)),
    lerp: (a: number, b: number, t: number) => a + (b - a) * t,
  },
};
