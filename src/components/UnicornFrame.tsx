import { useEffect, useRef } from 'react';

interface UnicornFrameProps {
  /** 'hero' for Upload screen (brighter sweep), 'editor' for Active Meter (calmer interior, vivid perimeter) */
  mode?: 'hero' | 'editor';
  /** Drag-over highlight state */
  isDraggingFile?: boolean;
  className?: string;
}

type MusicGlyph = 'eighth' | 'sharp' | 'beamed' | 'flat' | 'quarter' | 'natural';

const GLYPHS: MusicGlyph[] = [
  'eighth',
  'sharp',
  'beamed',
  'flat',
  'quarter',
  'natural',
  'eighth',
  'flat',
  'sharp',
  'beamed',
];

function drawMusicGlyph(
  ctx: CanvasRenderingContext2D,
  type: MusicGlyph,
  cx: number,
  cy: number,
  s: number,
  color: string
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;

  if (type === 'eighth') {
    ctx.save();
    ctx.translate(-0.12, 0.22);
    ctx.rotate(-0.35);
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.195, 0.135, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 0.105;
    ctx.beginPath();
    ctx.moveTo(0.04, 0.18);
    ctx.lineTo(0.04, -0.34);
    ctx.quadraticCurveTo(0.27, -0.24, 0.26, -0.02);
    ctx.stroke();
  } else if (type === 'beamed') {
    ctx.save();
    ctx.translate(-0.22, 0.25);
    ctx.rotate(-0.35);
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.16, 0.112, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(0.18, 0.18);
    ctx.rotate(-0.35);
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.16, 0.112, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 0.095;
    ctx.beginPath();
    ctx.moveTo(-0.09, 0.21);
    ctx.lineTo(-0.09, -0.26);
    ctx.lineTo(0.31, -0.34);
    ctx.lineTo(0.31, 0.14);
    ctx.stroke();
    ctx.lineWidth = 0.14;
    ctx.beginPath();
    ctx.moveTo(-0.09, -0.25);
    ctx.lineTo(0.31, -0.33);
    ctx.stroke();
  } else if (type === 'sharp') {
    ctx.lineWidth = 0.095;
    ctx.beginPath();
    ctx.moveTo(-0.14, -0.34);
    ctx.lineTo(-0.14, 0.36);
    ctx.moveTo(0.14, -0.38);
    ctx.lineTo(0.14, 0.32);
    ctx.stroke();
    ctx.lineWidth = 0.125;
    ctx.beginPath();
    ctx.moveTo(-0.30, -0.08);
    ctx.lineTo(0.30, -0.20);
    ctx.moveTo(-0.30, 0.18);
    ctx.lineTo(0.30, 0.06);
    ctx.stroke();
  } else if (type === 'flat') {
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.moveTo(-0.14, -0.38);
    ctx.lineTo(-0.14, 0.32);
    ctx.stroke();
    ctx.lineWidth = 0.095;
    ctx.beginPath();
    ctx.moveTo(-0.14, 0.04);
    ctx.bezierCurveTo(0.12, -0.08, 0.26, 0.08, -0.14, 0.31);
    ctx.stroke();
  } else if (type === 'natural') {
    ctx.lineWidth = 0.09;
    ctx.beginPath();
    ctx.moveTo(-0.14, -0.36);
    ctx.lineTo(-0.14, 0.16);
    ctx.moveTo(0.14, -0.16);
    ctx.lineTo(0.14, 0.36);
    ctx.stroke();
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    ctx.moveTo(-0.14, -0.08);
    ctx.lineTo(0.14, -0.16);
    ctx.moveTo(-0.14, 0.16);
    ctx.lineTo(0.14, 0.08);
    ctx.stroke();
  } else {
    ctx.save();
    ctx.translate(-0.06, 0.23);
    ctx.rotate(-0.35);
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.185, 0.132, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 0.105;
    ctx.beginPath();
    ctx.moveTo(0.09, 0.19);
    ctx.lineTo(0.09, -0.34);
    ctx.stroke();
  }

  ctx.restore();
}

export function UnicornFrame({
  mode = 'hero',
  isDraggingFile = false,
  className = '',
}: UnicornFrameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ x: 0.66, y: 0.24, active: false });
  const smoothPointerRef = useRef({ x: 0.66, y: 0.24 });
  const modeRef = useRef(mode);
  const dragRef = useRef(isDraggingFile);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    dragRef.current = isDraggingFile;
  }, [isDraggingFile]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, width < 640 ? 1.5 : 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    };

    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      if (nx >= -0.05 && nx <= 1.05 && ny >= -0.05 && ny <= 1.05) {
        pointerRef.current.x = Math.min(1, Math.max(0, nx));
        pointerRef.current.y = Math.min(1, Math.max(0, ny));
        pointerRef.current.active = true;
      } else {
        pointerRef.current.active = false;
      }
    };

    const onPointerLeave = () => {
      pointerRef.current.active = false;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave);

    const startTime = performance.now();

    const draw = (now: number) => {
      if (document.hidden) {
        rafId = requestAnimationFrame(draw);
        return;
      }
      const t = prefersReduced ? 0 : (now - startTime) * 0.001;
      const isHero = modeRef.current === 'hero';
      const isDrag = dragRef.current;
      const isMobile = width < 640;

      const orbitX = isMobile
        ? 0.58 + Math.cos(t * 0.42) * 0.2
        : 0.58 + Math.cos(t * 0.42) * 0.22;
      const orbitY = isMobile
        ? 0.19 + Math.sin(t * 0.58) * 0.08
        : 0.24 + Math.sin(t * 0.58) * 0.12;

      const targetX = pointerRef.current.active && !isMobile ? pointerRef.current.x : orbitX;
      const targetY = pointerRef.current.active && !isMobile ? pointerRef.current.y : orbitY;

      const ease = pointerRef.current.active && !isMobile ? 0.16 : 0.045;
      smoothPointerRef.current.x += (targetX - smoothPointerRef.current.x) * ease;
      smoothPointerRef.current.y += (targetY - smoothPointerRef.current.y) * ease;

      const hx = smoothPointerRef.current.x * width;
      const hy = smoothPointerRef.current.y * height;
      const tailX = (smoothPointerRef.current.x - 0.13) * width;
      const tailY = (smoothPointerRef.current.y + 0.08) * height;

      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#040407';
      ctx.fillRect(0, 0, width, height);

      const sweepScale = isDrag ? 1.25 : isHero ? 1.0 : 0.42;

      // Deep Turquoise / Seafoam sweeping head glow
      const gHead = ctx.createRadialGradient(
        hx,
        hy,
        4,
        hx - width * 0.06,
        hy + height * 0.04,
        Math.max(width, height) * (isMobile ? 0.52 : 0.21)
      );
      gHead.addColorStop(0, `rgba(153, 246, 228, ${(0.095 * sweepScale).toFixed(3)})`);
      gHead.addColorStop(0.24, `rgba(45, 212, 191, ${(0.05 * sweepScale).toFixed(3)})`);
      gHead.addColorStop(0.58, `rgba(13, 148, 136, ${(0.015 * sweepScale).toFixed(3)})`);
      gHead.addColorStop(1, 'rgba(4, 4, 7, 0)');
      ctx.fillStyle = gHead;
      ctx.fillRect(0, 0, width, height);

      const gTail = ctx.createRadialGradient(
        tailX,
        tailY,
        8,
        tailX,
        tailY,
        Math.max(width, height) * (isMobile ? 0.36 : 0.19)
      );
      gTail.addColorStop(0, `rgba(6, 123, 133, ${(0.032 * sweepScale).toFixed(3)})`);
      gTail.addColorStop(0.55, `rgba(15, 118, 110, ${(0.009 * sweepScale).toFixed(3)})`);
      gTail.addColorStop(1, 'rgba(4, 4, 7, 0)');
      ctx.fillStyle = gTail;
      ctx.fillRect(0, 0, width, height);

      const step = isMobile ? 10 : 11;
      const glyphSize = isMobile ? 8.2 : 9.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const cols = Math.floor(width / step);
      const rows = Math.floor(height / step);
      const offsetX = (width - cols * step) * 0.5;
      const offsetY = (height - rows * step) * 0.5;
      const edgeDepth = isMobile ? 3 : 4;
      const phaseShift = Math.floor(t * 2.2);

      for (let r = 0; r < rows; r++) {
        const y = offsetY + r * step + step * 0.5;
        const dyEdge = Math.min(r, rows - 1 - r);
        for (let c = 0; c < cols; c++) {
          const dxEdge = Math.min(c, cols - 1 - c);
          const edgeDist = Math.min(dxEdge, dyEdge);
          const x = offsetX + c * step + step * 0.5;
          const inEdge = edgeDist < edgeDepth;

          let alpha = 0;
          let rgb = '45, 212, 191';

          if (inEdge) {
            const perimCoord = c * 0.14 + r * 0.18 - t * 1.15;
            const wave = 0.5 + 0.5 * Math.sin(perimCoord);
            const falloff = (edgeDepth - edgeDist) / edgeDepth;
            const baseEdgeAlpha =
              (isDrag ? 0.72 : isHero ? 0.58 : 0.44) * Math.pow(falloff, 1.6);
            alpha = baseEdgeAlpha * (0.7 + 0.45 * wave);

            if (r < edgeDepth || r >= rows - edgeDepth) {
              if (wave > 0.68) rgb = '204, 251, 241'; // luminous seafoam highlight
              else if (wave > 0.34) rgb = '45, 212, 191'; // vibrant turquoise
              else rgb = '13, 148, 136'; // deep teal
            } else {
              rgb = wave > 0.48 ? '45, 212, 191' : '6, 123, 133'; // jewel turquoise side rails
            }
          }

          const rx = (x - hx) / (width * (isMobile ? 0.32 : 0.115));
          const ry = (y - hy) / (height * (isMobile ? 0.22 : 0.17));
          const dHead = Math.hypot(rx, ry);

          const tx = (x - tailX) / (width * (isMobile ? 0.36 : 0.15));
          const ty = (y - tailY) / (height * (isMobile ? 0.18 : 0.13));
          const dTail = Math.hypot(tx, ty);

          if (dHead < 1.12) {
            const heroWakePeak = isMobile ? 0.28 : 0.24;
            const wakeIntensity =
              Math.pow(Math.max(0, 1 - dHead / 1.12), 1.45) *
              (isHero ? heroWakePeak : 0.14) *
              (isDrag ? 1.3 : 1);
            if (wakeIntensity > alpha) {
              alpha = wakeIntensity;
              rgb =
                dHead < 0.38
                  ? '204, 251, 241'
                  : dHead < 0.72
                  ? '45, 212, 191'
                  : '13, 148, 136';
            }
          } else if (dTail < 1.0 && isHero) {
            const tailIntensity =
              Math.pow(Math.max(0, 1 - dTail), 1.8) * (isMobile ? 0.09 : 0.08);
            if (tailIntensity > alpha) {
              alpha = tailIntensity;
              rgb = '6, 123, 133';
            }
          }

          if (alpha > 0.035) {
            const idx = (c * 3 + r * 5 + (dHead < 0.55 ? phaseShift : 0)) % GLYPHS.length;
            const glyph = dHead < 0.42 ? GLYPHS[(idx + 2) % GLYPHS.length] : GLYPHS[idx];
            drawMusicGlyph(ctx, glyph, x, y, glyphSize, `rgba(${rgb}, ${Math.min(0.92, alpha).toFixed(2)})`);
          }
        }
      }

      ctx.strokeStyle = isDrag
        ? 'rgba(45, 212, 191, 0.55)'
        : 'rgba(45, 212, 191, 0.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

      ctx.restore();

      if (!prefersReduced) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
    />
  );
}
