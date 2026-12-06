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

function buildPolyline(points: Array<[number, number]>, closed = false): string {
  if (points.length === 0) return '';
  let d = `M${points[0][0].toFixed(1)},${points[0][1].toFixed(1)}`;
  for (let i = 1; i < points.length; i += 1) {
    d += `L${points[i][0].toFixed(1)},${points[i][1].toFixed(1)}`;
  }
  return closed ? `${d}Z` : d;
}

interface AnimatedMotif {
  element: HTMLElement;
  visible: boolean;
  update: (timeSeconds: number) => void;
}

function createPreludeAnimator(
  figure: HTMLElement,
  family: string,
  seed: string
): AnimatedMotif | null {
  const paths = Array.from(figure.querySelectorAll<SVGPathElement>('.sc-math-curve'));
  const dots = Array.from(figure.querySelectorAll<SVGCircleElement>('.sc-math-dot'));
  if (paths.length === 0) return null;

  const rand = createPrng(`prelude:${seed}`);
  const r0 = rand();
  const r1 = rand();
  const w = 720;
  const cy = 48;
  const x0 = 24;
  const x1 = w - 24;
  const span = x1 - x0;

  let pointerTarget = 0.5;
  let pointerCurrent = 0.5;
  let hoverTarget = 0;
  let hoverCurrent = 0;

  figure.addEventListener('pointermove', (event) => {
    const rect = figure.getBoundingClientRect();
    if (rect.width > 0) {
      pointerTarget = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      hoverTarget = 1;
    }
  });

  figure.addEventListener('pointerleave', () => {
    hoverTarget = 0;
  });

  const focusBaseU = 0.28 + r1 * 0.44;
  const steps = 92;

  const update = (t: number) => {
    pointerCurrent += (pointerTarget - pointerCurrent) * 0.08;
    hoverCurrent += (hoverTarget - hoverCurrent) * 0.06;
    const pointerInfluence = (pointerCurrent - 0.5) * 1.4 * hoverCurrent;

    if (family === 'chebyshev-fan') {
      const amp = (28 + r0 * 7) * (1 + 0.06 * Math.sin(t * 0.65) + 0.08 * hoverCurrent);
      const count = paths.length;
      const accentIdx = Math.max(0, count - 2);

      for (let k = 0; k < count; k += 1) {
        const n = 2 + k;
        const drift = t * (0.28 + k * 0.045) + pointerInfluence * (0.45 + k * 0.08);
        const pts: Array<[number, number]> = [];
        const layerAmp = amp * (0.64 + (k / count) * 0.36);

        for (let i = 0; i <= steps; i += 1) {
          const u = i / steps;
          const theta = u * Math.PI;
          const env = Math.pow(Math.sin(theta), 1.65);
          const y = cy - Math.cos(n * theta + drift) * env * layerAmp;
          pts.push([x0 + u * span, y]);
        }
        paths[k].setAttribute('d', buildPolyline(pts));
      }

      if (dots[0]) {
        const u = Math.min(0.84, Math.max(0.16, focusBaseU + Math.sin(t * 0.32) * 0.14 + (pointerCurrent - 0.5) * 0.22 * hoverCurrent));
        const theta = u * Math.PI;
        const n = 2 + accentIdx;
        const drift = t * (0.28 + accentIdx * 0.045) + pointerInfluence * (0.45 + accentIdx * 0.08);
        const layerAmp = amp * (0.64 + (accentIdx / count) * 0.36);
        const y = cy - Math.cos(n * theta + drift) * Math.pow(Math.sin(theta), 1.65) * layerAmp;
        dots[0].setAttribute('cx', (x0 + u * span).toFixed(1));
        dots[0].setAttribute('cy', y.toFixed(1));
      }
      return;
    }

    if (family === 'phase-braid') {
      const basePhase = r0 * Math.PI * 2;
      const amp = (22 + r1 * 6) * (1 + 0.06 * hoverCurrent);
      const count = paths.length;

      for (let k = 0; k < count; k += 1) {
        const alpha = basePhase + (k / count) * Math.PI * 1.45 + t * (0.36 + k * 0.03) + pointerInfluence * 0.6;
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= steps; i += 1) {
          const u = i / steps;
          const theta = u * Math.PI * 2;
          const env = Math.pow(Math.sin(Math.PI * u), 1.35);
          const val = Math.sin(3.5 * theta + alpha) + 0.56 * Math.sin(2.5 * theta - alpha * 0.5);
          pts.push([x0 + u * span, cy - env * val * (amp * 0.85)]);
        }
        paths[k].setAttribute('d', buildPolyline(pts));
      }

      if (dots[0]) {
        const u = 0.5 + Math.sin(t * 0.35) * 0.22 + (pointerCurrent - 0.5) * 0.2 * hoverCurrent;
        const alpha = basePhase + (3 / count) * Math.PI * 1.45 + t * (0.36 + 3 * 0.03) + pointerInfluence * 0.6;
        const theta = u * Math.PI * 2;
        const env = Math.pow(Math.sin(Math.PI * u), 1.35);
        const val = Math.sin(3.5 * theta + alpha) + 0.56 * Math.sin(2.5 * theta - alpha * 0.5);
        dots[0].setAttribute('cx', (x0 + u * span).toFixed(1));
        dots[0].setAttribute('cy', (cy - env * val * (amp * 0.85)).toFixed(1));
      }
      return;
    }

    if (family === 'wave-packet') {
      const freqA = 4.6 + r0 * 1.2;
      const freqB = freqA - 0.55;
      const amp = 32 * (1 + 0.07 * hoverCurrent);

      for (let k = 0; k < paths.length; k += 1) {
        const phase = (k - 2.5) * 0.34 + t * 0.55 + pointerInfluence * 0.7;
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= steps; i += 1) {
          const u = i / steps;
          const x = (u - 0.5) * 6.4;
          const env = Math.exp(-0.28 * x * x);
          const val = Math.cos(freqA * x + phase) + 0.45 * Math.cos(freqB * x - phase * 0.6);
          pts.push([x0 + u * span, cy - env * val * amp * 0.72]);
        }
        paths[k].setAttribute('d', buildPolyline(pts));
      }

      if (dots[0]) {
        const u = 0.5 + Math.sin(t * 0.4) * 0.08 + (pointerCurrent - 0.5) * 0.14 * hoverCurrent;
        const x = (u - 0.5) * 6.4;
        const phase = (2 - 2.5) * 0.34 + t * 0.55 + pointerInfluence * 0.7;
        const y = cy - Math.exp(-0.28 * x * x) * (Math.cos(freqA * x + phase) + 0.45 * Math.cos(freqB * x - phase * 0.6)) * amp * 0.72;
        dots[0].setAttribute('cx', (x0 + u * span).toFixed(1));
        dots[0].setAttribute('cy', y.toFixed(1));
      }
      return;
    }

    if (family === 'overtone-string') {
      const amp = 29 * (1 + 0.07 * hoverCurrent);
      const basePhase = r0 * Math.PI;

      for (let idx = 0; idx < paths.length; idx += 1) {
        const k = idx + 1;
        const sign = k % 2 === 0 ? 1 : -1;
        const scale = Math.pow(k, -0.42);
        const mod = Math.cos(basePhase * 0.15 * k + t * (0.48 + k * 0.11) + pointerInfluence * 0.4);
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= steps; i += 1) {
          const u = i / steps;
          const y = cy + sign * Math.sin(k * Math.PI * u) * Math.sin(Math.PI * u) * amp * scale * mod;
          pts.push([x0 + u * span, y]);
        }
        paths[idx].setAttribute('d', buildPolyline(pts));
      }
      return;
    }

    if (family === 'lemniscate-braid') {
      const centers = [x0 + span * 0.26, x0 + span * 0.5, x0 + span * 0.74];
      const rx = span * 0.23;
      const ry = (28 + r0 * 5) * (1 + 0.06 * Math.sin(t * 0.7) + 0.06 * hoverCurrent);
      let pathIdx = 0;

      centers.forEach((cx, idx) => {
        for (let layer = 0; layer < 3; layer += 1) {
          const path = paths[pathIdx++];
          if (!path) continue;
          const scale = 0.74 + layer * 0.14 + 0.03 * Math.sin(t * 0.8 + idx + layer);
          const tilt = Math.sin(t * 0.4 + idx * 0.9 + pointerInfluence * 0.5) * 0.09;
          const cosT = Math.cos(tilt);
          const sinT = Math.sin(tilt);
          const pts: Array<[number, number]> = [];
          for (let i = 0; i <= 72; i += 1) {
            const a = (i / 72) * Math.PI * 2;
            const denom = 1 + Math.sin(a) * Math.sin(a);
            const lx = (rx * scale * Math.cos(a)) / denom;
            const ly = (ry * scale * Math.sin(a) * Math.cos(a) * 1.45) / denom;
            pts.push([cx + lx * cosT - ly * sinT, cy + lx * sinT + ly * cosT]);
          }
          path.setAttribute('d', buildPolyline(pts, true));
        }
      });
    }
  };

  return { element: figure, visible: false, update };
}

function createCodaAnimator(figure: HTMLElement, family: string, seed: string): AnimatedMotif | null {
  const paths = Array.from(figure.querySelectorAll<SVGPathElement>('.sc-math-curve'));
  if (paths.length === 0) return null;

  const rand = createPrng(`coda:${seed}`);
  const r0 = rand();

  const update = (t: number) => {
    if (family === 'sakura-rose') {
      const cx = 160;
      const cy = 38;
      const rBase = (24 + r0 * 4) * (1 + 0.045 * Math.sin(t * 0.9));
      for (let layer = 0; layer < paths.length; layer += 1) {
        const scale = 0.62 + layer * 0.2;
        const rot = -Math.PI / 2 + layer * 0.12 + t * (0.12 + layer * 0.03);
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= 110; i += 1) {
          const a = (i / 110) * Math.PI * 2;
          const r = rBase * scale * Math.cos(5 * a);
          pts.push([cx + r * Math.cos(a + rot), cy + r * Math.sin(a + rot)]);
        }
        paths[layer].setAttribute('d', buildPolyline(pts, true));
      }
      return;
    }

    if (family === 'lissajous-knot') {
      const cx = 160;
      const cy = 38;
      const delta = 0.45 + r0 * 0.7 + t * 0.35;
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 140; i += 1) {
        const a = (i / 140) * Math.PI * 4;
        const decay = Math.exp(-0.06 * a);
        pts.push([cx + 38 * decay * Math.sin(3 * a + delta), cy + 24 * decay * Math.sin(4 * a)]);
      }
      paths[0].setAttribute('d', buildPolyline(pts));
      return;
    }

    if (family === 'sinc-decay') {
      const cy = 44;
      const freq = 4.6 + r0 * 0.8;
      for (let layer = 0; layer < paths.length; layer += 1) {
        const scale = (0.55 + layer * 0.24) * (0.92 + 0.1 * Math.sin(t * 1.1 + layer * 0.6));
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= 90; i += 1) {
          const u = (i / 90 - 0.5) * 2;
          const x = u * freq * Math.PI;
          const sinc = Math.abs(x) < 1e-4 ? 1 : Math.sin(x) / x;
          const y = cy - sinc * Math.exp(-1.1 * u * u) * 28 * scale;
          pts.push([28 + (i / 90) * 264, y]);
        }
        paths[layer].setAttribute('d', buildPolyline(pts));
      }
      return;
    }

    if (family === 'mirror-astroid') {
      const cx = 160;
      const cy = 38;
      const maxR = 25 + r0 * 4;
      for (let layer = 0; layer < paths.length; layer += 1) {
        const r = maxR * (0.45 + layer * 0.2) * (1 + 0.05 * Math.sin(t * 0.9 + layer * 0.5));
        const rot = t * 0.1 * (layer % 2 === 0 ? 1 : -1);
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= 80; i += 1) {
          const a = (i / 80) * Math.PI * 2;
          const c = Math.cos(a);
          const s = Math.sin(a);
          const lx = r * c * c * c;
          const ly = r * s * s * s;
          pts.push([cx + lx * cosR - ly * sinR, cy + lx * sinR + ly * cosR]);
        }
        paths[layer].setAttribute('d', buildPolyline(pts, true));
      }
    }
  };

  return { element: figure, visible: false, update };
}

let initialized = false;

export function bindMathMotifMotion(): void {
  if (initialized) return;
  initialized = true;

  const figures = Array.from(document.querySelectorAll<HTMLElement>('[data-math-motif]'));
  if (figures.length === 0) return;

  const animators: AnimatedMotif[] = [];
  for (const figure of figures) {
    const family = figure.dataset.motifFamily ?? '';
    const seed = figure.dataset.motifSeed ?? '';
    const kind = figure.dataset.motifKind ?? 'prelude';
    if (!family || !seed) continue;

    const animator =
      kind === 'coda' ? createCodaAnimator(figure, family, seed) : createPreludeAnimator(figure, family, seed);
    if (animator) {
      animators.push(animator);
    }
  }

  if (animators.length === 0) return;

  let frameId = 0;
  let startTime = 0;

  function hasVisible(): boolean {
    return animators.some((item) => item.visible);
  }

  function stop(): void {
    if (frameId) {
      window.cancelAnimationFrame(frameId);
      frameId = 0;
    }
  }

  function tick(now: number): void {
    if (document.hidden || !hasVisible()) {
      frameId = 0;
      return;
    }

    if (!startTime) startTime = now;
    const elapsedSeconds = (now - startTime) / 1000;

    for (const item of animators) {
      if (item.visible) {
        item.update(elapsedSeconds);
      }
    }

    frameId = window.requestAnimationFrame(tick);
  }

  function startIfNeeded(): void {
    if (!document.hidden && hasVisible() && !frameId) {
      frameId = window.requestAnimationFrame(tick);
    }
  }

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const matched = animators.find((item) => item.element === entry.target);
          if (matched) {
            matched.visible = entry.isIntersecting;
          }
        }
        if (hasVisible()) {
          startIfNeeded();
        } else {
          stop();
        }
      },
      { rootMargin: '120px 0px' }
    );

    for (const item of animators) {
      observer.observe(item.element);
    }
  } else {
    for (const item of animators) {
      item.visible = true;
    }
    startIfNeeded();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stop();
    } else {
      startIfNeeded();
    }
  });
}
