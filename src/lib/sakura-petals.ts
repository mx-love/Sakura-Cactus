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

function createPetal(width: number, height: number, scatterY: boolean): Petal {
  return {
    x: Math.random() * width,
    y: scatterY ? Math.random() * height : -16 - Math.random() * 48,
    size: 5 + Math.random() * 5.5,
    speedY: 0.32 + Math.random() * 0.42,
    speedX: -0.14 + Math.random() * 0.28,
    swayAmp: 0.3 + Math.random() * 0.55,
    swayFreq: 0.008 + Math.random() * 0.01,
    phase: Math.random() * Math.PI * 2,
    rotation: Math.random() * Math.PI * 2,
    rotationSpeed: -0.012 + Math.random() * 0.024,
    opacity: 0.22 + Math.random() * 0.26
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
    ctx.ellipse(0, 0, s * 0.65, s * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#d96f91';
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.55);
    ctx.bezierCurveTo(s * 0.55, -s * 0.5, s * 0.62, s * 0.35, 0, s * 0.65);
    ctx.bezierCurveTo(-s * 0.62, s * 0.35, -s * 0.55, -s * 0.5, 0, -s * 0.55);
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

    const targetCount = width < 720 ? 7 : 11;
    while (petals.length < targetCount) {
      petals.push(createPetal(width, height, true));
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
    if (reducedMotionQuery.matches || document.hidden || !ctx) {
      frameId = 0;
      return;
    }

    ctx.clearRect(0, 0, width, height);
    const dark = document.documentElement.dataset.theme === 'dark';

    for (let i = 0; i < petals.length; i += 1) {
      const petal = petals[i];
      petal.phase += petal.swayFreq;
      petal.y += petal.speedY;
      petal.x += petal.speedX + Math.sin(petal.phase) * petal.swayAmp;
      petal.rotation += petal.rotationSpeed;

      if (petal.y > height + 24 || petal.x < -32 || petal.x > width + 32) {
        petals[i] = createPetal(width, height, false);
        continue;
      }

      drawPetal(ctx, petal, dark);
    }

    frameId = window.requestAnimationFrame(step);
  }

  function start(): void {
    if (reducedMotionQuery.matches) {
      stopLoop();
      canvas?.remove();
      canvas = null;
      ctx = null;
      petals = [];
      return;
    }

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
    } else if (!reducedMotionQuery.matches) {
      start();
    }
  });

  window.addEventListener('resize', () => {
    if (canvas) resize();
  }, { passive: true });

  reducedMotionQuery.addEventListener('change', start);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
}
