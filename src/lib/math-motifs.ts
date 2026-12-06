export interface MotifCurve {
  d: string;
  opacity: number;
  width: number;
  accent?: boolean;
}

export interface MotifDot {
  cx: number;
  cy: number;
  r: number;
  accent?: boolean;
}

export interface MathMotifSpec {
  kind: 'prelude' | 'coda';
  family: string;
  seed: string;
  label: string;
  formula: string;
  signature: string;
  viewBox: string;
  axisY: number;
  axisStart: number;
  axisEnd: number;
  curves: MotifCurve[];
  dots: MotifDot[];
}

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = (hash >>> 0) % 2147483646;
  return positive + 1;
}

function createPrng(seed: string): () => number {
  let state = hashSeed(seed);
  return () => {
    state = (state * 48271) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

function fmt(n: number): string {
  return n.toFixed(1);
}

function buildPolyline(points: Array<[number, number]>, closed = false): string {
  if (points.length === 0) return '';
  let d = `M${fmt(points[0][0])},${fmt(points[0][1])}`;
  for (let i = 1; i < points.length; i += 1) {
    d += `L${fmt(points[i][0])},${fmt(points[i][1])}`;
  }
  return closed ? `${d}Z` : d;
}

function makeSignature(seed: string, ratio: string): string {
  const hex = hashSeed(seed).toString(16).toUpperCase().slice(-4).padStart(4, '0');
  return `${ratio} · #${hex}`;
}

function generateChebyshevFan(seed: string, rand: () => number): MathMotifSpec {
  const w = 720;
  const cy = 48;
  const x0 = 24;
  const x1 = w - 24;
  const span = x1 - x0;
  const amp = 28 + rand() * 7;
  const count = 7;
  const curves: MotifCurve[] = [];

  for (let k = 0; k < count; k += 1) {
    const n = 2 + k;
    const pts: Array<[number, number]> = [];
    const steps = 110;
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const theta = u * Math.PI;
      const env = Math.pow(Math.sin(theta), 1.65);
      const y = cy - Math.cos(n * theta) * env * amp * (0.64 + (k / count) * 0.36);
      pts.push([x0 + u * span, y]);
    }
    curves.push({
      d: buildPolyline(pts),
      opacity: k === count - 2 ? 0.68 : 0.16 + (k / count) * 0.24,
      width: k === count - 2 ? 1.15 : 0.72,
      accent: k === count - 2
    });
  }

  const focusU = 0.28 + rand() * 0.44;
  const focusX = x0 + focusU * span;
  const focusTheta = focusU * Math.PI;
  const focusY = cy - Math.cos(7 * focusTheta) * Math.pow(Math.sin(focusTheta), 1.65) * amp * 0.94;

  return {
    kind: 'prelude',
    family: 'chebyshev-fan',
    seed,
    label: 'PRELUDE · CHEBYSHEV FAN',
    formula: 'Tₙ(cos θ) = cos(nθ), n ∈ {2, …, 8} · sin¹·⁶⁵θ',
    signature: makeSignature(seed, '5:4'),
    viewBox: '0 0 720 96',
    axisY: cy,
    axisStart: x0,
    axisEnd: x1,
    curves,
    dots: [
      { cx: focusX, cy: focusY, r: 2.6, accent: true },
      { cx: x0 + span * 0.5, cy, r: 1.8 }
    ]
  };
}

function generatePhaseBraid(seed: string, rand: () => number): MathMotifSpec {
  const w = 720;
  const cy = 48;
  const x0 = 24;
  const x1 = w - 24;
  const span = x1 - x0;
  const basePhase = rand() * Math.PI * 2;
  const amp = 22 + rand() * 6;
  const count = 8;
  const curves: MotifCurve[] = [];

  for (let k = 0; k < count; k += 1) {
    const alpha = basePhase + (k / count) * Math.PI * 1.45;
    const pts: Array<[number, number]> = [];
    const steps = 110;
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const theta = u * Math.PI * 2;
      const env = Math.pow(Math.sin(Math.PI * u), 1.35);
      const val = Math.sin(3.5 * theta + alpha) + 0.56 * Math.sin(2.5 * theta - alpha * 0.5);
      pts.push([x0 + u * span, cy - env * val * (amp * 0.85)]);
    }
    curves.push({
      d: buildPolyline(pts),
      opacity: k === 3 ? 0.62 : 0.15 + (k / count) * 0.22,
      width: k === 3 ? 1.1 : 0.7,
      accent: k === 3
    });
  }

  return {
    kind: 'prelude',
    family: 'phase-braid',
    seed,
    label: 'PRELUDE · HARMONIC BRAID',
    formula: 'yₖ(u) = sin¹·³⁵(πu) · [sin(3.5θ + αₖ) + 0.56 sin(2.5θ − ½αₖ)]',
    signature: makeSignature(seed, '4:3'),
    viewBox: '0 0 720 96',
    axisY: cy,
    axisStart: x0,
    axisEnd: x1,
    curves,
    dots: [
      { cx: x0 + span * (0.35 + rand() * 0.3), cy: cy - 8 + rand() * 16, r: 2.5, accent: true }
    ]
  };
}

function generateWavePacket(seed: string, rand: () => number): MathMotifSpec {
  const w = 720;
  const cy = 48;
  const x0 = 24;
  const x1 = w - 24;
  const span = x1 - x0;
  const amp = 32;
  const freqA = 4.6 + rand() * 1.2;
  const freqB = freqA - 0.55;
  const curves: MotifCurve[] = [];

  for (let k = 0; k < 6; k += 1) {
    const phase = (k - 2.5) * 0.34;
    const pts: Array<[number, number]> = [];
    const steps = 120;
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const x = (u - 0.5) * 6.4;
      const env = Math.exp(-0.28 * x * x);
      const val = Math.cos(freqA * x + phase) + 0.45 * Math.cos(freqB * x - phase * 0.6);
      pts.push([x0 + u * span, cy - env * val * amp * 0.72]);
    }
    curves.push({
      d: buildPolyline(pts),
      opacity: k === 2 ? 0.72 : 0.16 + Math.abs(2.5 - k) * 0.08,
      width: k === 2 ? 1.15 : 0.72,
      accent: k === 2
    });
  }

  return {
    kind: 'prelude',
    family: 'wave-packet',
    seed,
    label: 'PRELUDE · WAVE PACKET',
    formula: 'ψ(x) = e⁻⁰·²⁸ˣ² [cos(5.1x) + 0.45 cos(4.6x)]',
    signature: makeSignature(seed, '6:5'),
    viewBox: '0 0 720 96',
    axisY: cy,
    axisStart: x0,
    axisEnd: x1,
    curves,
    dots: [
      { cx: x0 + span * 0.5, cy: cy - amp * 0.72 * 1.45 * 0.55, r: 2.6, accent: true }
    ]
  };
}

function generateOvertoneString(seed: string, rand: () => number): MathMotifSpec {
  const w = 720;
  const cy = 48;
  const x0 = 24;
  const x1 = w - 24;
  const span = x1 - x0;
  const amp = 29;
  const curves: MotifCurve[] = [];
  const harmonics = 6;
  const phase = rand() * Math.PI;

  for (let k = 1; k <= harmonics; k += 1) {
    const pts: Array<[number, number]> = [];
    const steps = 100;
    const sign = k % 2 === 0 ? 1 : -1;
    const scale = Math.pow(k, -0.42);
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const y = cy + sign * Math.sin(k * Math.PI * u) * Math.sin(Math.PI * u) * amp * scale * Math.cos(phase * 0.15 * k);
      pts.push([x0 + u * span, y]);
    }
    curves.push({
      d: buildPolyline(pts),
      opacity: k === 2 ? 0.66 : 0.18 + (1 / k) * 0.25,
      width: k === 2 ? 1.1 : 0.72,
      accent: k === 2
    });
  }

  return {
    kind: 'prelude',
    family: 'overtone-string',
    seed,
    label: 'PRELUDE · OVERTONE SERIES',
    formula: 'y(u) = Σ n⁻⁰·⁴² sin(nπu) · sin(πu)',
    signature: makeSignature(seed, '3:2'),
    viewBox: '0 0 720 96',
    axisY: cy,
    axisStart: x0,
    axisEnd: x1,
    curves,
    dots: [
      { cx: x0 + span * 0.25, cy: cy - 12, r: 2.3, accent: true },
      { cx: x0 + span * 0.75, cy: cy + 12, r: 1.9 }
    ]
  };
}

function generateLemniscateBraid(seed: string, rand: () => number): MathMotifSpec {
  const w = 720;
  const cy = 48;
  const x0 = 24;
  const x1 = w - 24;
  const span = x1 - x0;
  const curves: MotifCurve[] = [];
  const centers = [x0 + span * 0.26, x0 + span * 0.5, x0 + span * 0.74];
  const rx = span * 0.23;
  const ry = 28 + rand() * 5;

  centers.forEach((cx, idx) => {
    for (let layer = 0; layer < 3; layer += 1) {
      const scale = 0.74 + layer * 0.14;
      const pts: Array<[number, number]> = [];
      const steps = 96;
      for (let i = 0; i <= steps; i += 1) {
        const t = (i / steps) * Math.PI * 2;
        const denom = 1 + Math.sin(t) * Math.sin(t);
        const x = cx + (rx * scale * Math.cos(t)) / denom;
        const y = cy + (ry * scale * Math.sin(t) * Math.cos(t) * 1.45) / denom;
        pts.push([x, y]);
      }
      curves.push({
        d: buildPolyline(pts, true),
        opacity: idx === 1 && layer === 2 ? 0.66 : 0.16 + layer * 0.09,
        width: idx === 1 && layer === 2 ? 1.1 : 0.72,
        accent: idx === 1 && layer === 2
      });
    }
  });

  return {
    kind: 'prelude',
    family: 'lemniscate-braid',
    seed,
    label: 'PRELUDE · BERNOULLI CADENCE',
    formula: 'r² = a² cos(2θ) · 3 coupled loops',
    signature: makeSignature(seed, '7:4'),
    viewBox: '0 0 720 96',
    axisY: cy,
    axisStart: x0,
    axisEnd: x1,
    curves,
    dots: [
      { cx: centers[1], cy, r: 2.6, accent: true },
      { cx: centers[0], cy, r: 1.7 },
      { cx: centers[2], cy, r: 1.7 }
    ]
  };
}

function generateSakuraRoseCoda(seed: string, rand: () => number): MathMotifSpec {
  const cx = 160;
  const cy = 38;
  const rBase = 24 + rand() * 4;
  const petals = 5;
  const curves: MotifCurve[] = [];

  for (let layer = 0; layer < 3; layer += 1) {
    const scale = 0.62 + layer * 0.2;
    const rot = -Math.PI / 2 + layer * 0.12;
    const pts: Array<[number, number]> = [];
    const steps = 140;
    for (let i = 0; i <= steps; i += 1) {
      const t = (i / steps) * Math.PI * 2;
      const r = rBase * scale * Math.cos(petals * t);
      pts.push([cx + r * Math.cos(t + rot), cy + r * Math.sin(t + rot)]);
    }
    curves.push({
      d: buildPolyline(pts, true),
      opacity: layer === 2 ? 0.72 : 0.2 + layer * 0.14,
      width: layer === 2 ? 1.15 : 0.75,
      accent: layer === 2
    });
  }

  return {
    kind: 'coda',
    family: 'sakura-rose',
    seed,
    label: 'FINE · SAKURA ROSE',
    formula: 'r = cos(5θ)',
    signature: makeSignature(seed, '5:1'),
    viewBox: '0 0 320 76',
    axisY: cy,
    axisStart: 24,
    axisEnd: 296,
    curves,
    dots: [{ cx, cy, r: 2.4, accent: true }]
  };
}

function generateLissajousKnotCoda(seed: string, rand: () => number): MathMotifSpec {
  const cx = 160;
  const cy = 38;
  const rx = 38;
  const ry = 24;
  const delta = 0.45 + rand() * 0.7;
  const pts: Array<[number, number]> = [];
  const steps = 180;

  for (let i = 0; i <= steps; i += 1) {
    const t = (i / steps) * Math.PI * 4;
    const decay = Math.exp(-0.06 * t);
    pts.push([cx + rx * decay * Math.sin(3 * t + delta), cy + ry * decay * Math.sin(4 * t)]);
  }

  return {
    kind: 'coda',
    family: 'lissajous-knot',
    seed,
    label: 'FINE · CODA KNOT',
    formula: 'e⁻λᵗ (sin 3t, sin 4t) · 4:3',
    signature: makeSignature(seed, '4:3'),
    viewBox: '0 0 320 76',
    axisY: cy,
    axisStart: 24,
    axisEnd: 296,
    curves: [{ d: buildPolyline(pts), opacity: 0.7, width: 1.05, accent: true }],
    dots: [{ cx, cy, r: 2.3, accent: true }]
  };
}

function generateSincDecayCoda(seed: string, rand: () => number): MathMotifSpec {
  const cx = 160;
  const cy = 44;
  const curves: MotifCurve[] = [];
  const freq = 4.6 + rand() * 0.8;

  for (let layer = 0; layer < 3; layer += 1) {
    const scale = 0.55 + layer * 0.24;
    const pts: Array<[number, number]> = [];
    const steps = 110;
    for (let i = 0; i <= steps; i += 1) {
      const u = (i / steps - 0.5) * 2;
      const x = u * freq * Math.PI;
      const sinc = Math.abs(x) < 1e-4 ? 1 : Math.sin(x) / x;
      const y = cy - sinc * Math.exp(-1.1 * u * u) * 28 * scale;
      pts.push([28 + (i / steps) * 264, y]);
    }
    curves.push({
      d: buildPolyline(pts),
      opacity: layer === 2 ? 0.72 : 0.2 + layer * 0.12,
      width: layer === 2 ? 1.15 : 0.72,
      accent: layer === 2
    });
  }

  return {
    kind: 'coda',
    family: 'sinc-decay',
    seed,
    label: 'FINE · SINC DECAY',
    formula: 'sinc(4.8u) · e⁻ᵘ²',
    signature: makeSignature(seed, '2:1'),
    viewBox: '0 0 320 76',
    axisY: cy,
    axisStart: 24,
    axisEnd: 296,
    curves,
    dots: [{ cx, cy: cy - 28 * 1.03, r: 2.4, accent: true }]
  };
}

function generateMirrorAstroidCoda(seed: string, rand: () => number): MathMotifSpec {
  const cx = 160;
  const cy = 38;
  const curves: MotifCurve[] = [];
  const maxR = 25 + rand() * 4;

  for (let layer = 0; layer < 4; layer += 1) {
    const r = maxR * (0.45 + layer * 0.2);
    const pts: Array<[number, number]> = [];
    const steps = 96;
    for (let i = 0; i <= steps; i += 1) {
      const t = (i / steps) * Math.PI * 2;
      const c = Math.cos(t);
      const s = Math.sin(t);
      pts.push([cx + r * c * c * c, cy + r * s * s * s]);
    }
    curves.push({
      d: buildPolyline(pts, true),
      opacity: layer === 3 ? 0.72 : 0.18 + layer * 0.1,
      width: layer === 3 ? 1.15 : 0.72,
      accent: layer === 3
    });
  }

  return {
    kind: 'coda',
    family: 'mirror-astroid',
    seed,
    label: 'FINE · ASTROID SEAL',
    formula: '|x|²⁄³ + |y|²⁄³ = r²⁄³',
    signature: makeSignature(seed, '3:2'),
    viewBox: '0 0 320 76',
    axisY: cy,
    axisStart: 24,
    axisEnd: 296,
    curves,
    dots: [{ cx, cy, r: 2.2, accent: true }]
  };
}

const PRELUDE_GENERATORS = [
  generateChebyshevFan,
  generatePhaseBraid,
  generateWavePacket,
  generateOvertoneString,
  generateLemniscateBraid
] as const;

const CODA_GENERATORS = [
  generateSakuraRoseCoda,
  generateLissajousKnotCoda,
  generateSincDecayCoda,
  generateMirrorAstroidCoda
] as const;

export function generateArticlePrelude(seed: string): MathMotifSpec {
  const rand = createPrng(`prelude:${seed}`);
  const index = Math.floor(rand() * PRELUDE_GENERATORS.length);
  return PRELUDE_GENERATORS[index](seed, rand);
}

export function generateArticleCoda(seed: string): MathMotifSpec {
  const rand = createPrng(`coda:${seed}`);
  const index = Math.floor(rand() * CODA_GENERATORS.length);
  return CODA_GENERATORS[index](seed, rand);
}

export function generateHomeMotif(issueKey: string): MathMotifSpec {
  const rand = createPrng(`home:${issueKey}`);
  const spec = generateChebyshevFan(`home:${issueKey}`, rand);
  return {
    ...spec,
    label: `SPECIMEN · ${issueKey}`,
    formula: 'Tₙ(cos θ) = cos(nθ) · r = cos(5θ)'
  };
}
