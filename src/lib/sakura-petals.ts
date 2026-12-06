const CANVAS_ID = 'sc-atmosphere-canvas';

interface Petal {
  x: number;
  y: number;
  size: number;
  speedY: number;
  speedX: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  rotation: number;
  rotationSpeed: number;
  opacity: number;
}

function createPetal(width: number, height: number, scatterY: boolean, gentle: boolean): Petal {
  const speedScale = gentle ? 0.55 : 1;
  const isWide = width >= 1024;
  const baseSize = isWide ? 6.5 : 5.2;
  const sizeSpan = isWide ? 6 : 4.8;

  return {
    x: Math.random() * width,
    y: scatterY ? Math.random() * height : -18 - Math.random() * 54,
    size: baseSize + Math.random() * sizeSpan,
    speedY: (0.34 + Math.random() * 0.44) * speedScale,
    speedX: (-0.16 + Math.random() * 0.32) * speedScale,
    swayAmp: (0.32 + Math.random() * 0.56) * speedScale,
    swayFreq: (0.008 + Math.random() * 0.01) * speedScale,
    phase: Math.random() * Math.PI * 2,
    rotation: Math.random() * Math.PI * 2,
    rotationSpeed: (-0.012 + Math.random() * 0.024) * speedScale,
    opacity: 0.28 + Math.random() * 0.3
  };
}

function drawPetal(ctx: CanvasRenderingContext2D, petal: Petal, dark: boolean): void {
  ctx.save();
  ctx.translate(petal.x, petal.y);
  ctx.rotate(petal.rotation);
  ctx.globalAlpha = petal.opacity;

  const s = petal.size;
  if (dark) {
    ctx.fillStyle = '#8fbe98';
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.68, s * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#d96f91';
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.58);
    ctx.bezierCurveTo(s * 0.58, -s * 0.52, s * 0.64, s * 0.34, 0, s * 0.68);
    ctx.bezierCurveTo(-s * 0.64, s * 0.34, -s * 0.58, -s * 0.52, 0, -s * 0.58);
    ctx.fill();
  }

  ctx.restore();
}

let initialized = false;

export function bindSakuraAtmosphere(): void {
  if (initialized) return;
  initialized = true;

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let petals: Petal[] = [];
  let frameId = 0;
  let width = 0;
  let height = 0;

  function getTargetCount(): number {
    const gentle = reducedMotionQuery.matches;
    if (width >= 1024) return gentle ? 8 : 18;
    if (width >= 720) return gentle ? 6 : 12;
    return gentle ? 5 : 8;
  }

  function resize(): void {
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const targetCount = getTargetCount();
    const gentle = reducedMotionQuery.matches;
    while (petals.length < targetCount) {
      petals.push(createPetal(width, height, true, gentle));
    }
    if (petals.length > targetCount) {
      petals.length = targetCount;
    }
  }

  function stopLoop(): void {
    if (frameId) {
      window.cancelAnimationFrame(frameId);
      frameId = 0;
    }
  }

  function step(): void {
    if (document.hidden || !ctx) {
      frameId = 0;
      return;
    }

    ctx.clearRect(0, 0, width, height);
    const dark = document.documentElement.dataset.theme === 'dark';
    const gentle = reducedMotionQuery.matches;

    for (let i = 0; i < petals.length; i += 1) {
      const petal = petals[i];
      petal.phase += petal.swayFreq;
      petal.y += petal.speedY;
      petal.x += petal.speedX + Math.sin(petal.phase) * petal.swayAmp;
      petal.rotation += petal.rotationSpeed;

      if (petal.y > height + 24 || petal.x < -36 || petal.x > width + 36) {
        petals[i] = createPetal(width, height, false, gentle);
        continue;
      }

      drawPetal(ctx, petal, dark);
    }

    frameId = window.requestAnimationFrame(step);
  }

  function start(): void {
    if (!canvas) {
      const existing = document.getElementById(CANVAS_ID);
      canvas = existing instanceof HTMLCanvasElement ? existing : document.createElement('canvas');
      canvas.id = CANVAS_ID;
      canvas.className = 'sc-atmosphere-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      if (!canvas.isConnected) {
        document.body.append(canvas);
      }
      ctx = canvas.getContext('2d');
      resize();
    }

    if (!document.hidden && !frameId) {
      frameId = window.requestAnimationFrame(step);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopLoop();
    } else {
      start();
    }
  });

  window.addEventListener('resize', () => {
    if (canvas) resize();
  }, { passive: true });

  reducedMotionQuery.addEventListener('change', () => {
    if (canvas) {
      petals = [];
      resize();
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
}
