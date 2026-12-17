(() => {
 const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

 // Generate smooth damped spring progress frames (Motion-style RK4 physics) for native WAAPI Element.animate()
 function springFrames(stiffness = 380, damping = 28, mass = 1, steps = 28) {
  let x = 0;
  let v = 0;
  const dt = 0.016;
  const values = [];
  for (let i = 0; i < steps; i++) {
   const f = -stiffness * (x - 1) - damping * v;
   const a = f / mass;
   v += a * dt;
   x += v * dt;
   values.push(x);
  }
  values[values.length - 1] = 1;
  return values;
 }

 const SPRING_STD = springFrames(360, 27, 1, 24);
 const SPRING_SNAPPY = springFrames(440, 30, 1, 20);

 function animateSpring(el, from, to, { duration = 360, spring = SPRING_STD } = {}) {
  if (!el || reducedMotion() || typeof el.animate !== 'function') return null;
  const keyframes = spring.map((p) => {
   const frame = {};
   for (const key of Object.keys(to)) {
    const start = from[key] ?? 0;
    const end = to[key];
    const val = start + (end - start) * p;
    frame[key] = val;
   }
   const tx = frame.x ?? 0;
   const ty = frame.y ?? 0;
   const sx = frame.sx ?? 1;
   const sy = frame.sy ?? 1;
   const sc = frame.scale ?? 1;
   const out = { transform: `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${(sx * sc).toFixed(4)}, ${(sy * sc).toFixed(4)})` };
   if (frame.opacity !== undefined) out.opacity = Math.max(0, Math.min(1, frame.opacity));
   return out;
  });
  return el.animate(keyframes, { duration, easing: 'linear', fill: 'none' });
 }

 // Capture previous active element rects by group key for FLIP spring slide across re-renders
 const prevRects = new Map();

 function capture(group, selector, root = document) {
  if (reducedMotion()) return;
  const el = root?.querySelector?.(selector);
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.width > 0 && r.height > 0) {
   prevRects.set(group, { left: r.left, top: r.top, width: r.width, height: r.height });
  }
 }

 function playFlip(group, selector, root = document, { iconBounce = true } = {}) {
  if (reducedMotion()) return;
  const prev = prevRects.get(group);
  const el = root?.querySelector?.(selector);
  if (!el) return;
  const next = el.getBoundingClientRect();
  if (next.width > 0 && next.height > 0) {
   prevRects.set(group, { left: next.left, top: next.top, width: next.width, height: next.height });
  }
  if (!prev || next.width === 0 || next.height === 0) return;
  const dx = prev.left - next.left;
  const dy = prev.top - next.top;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  const sx = Math.max(0.7, Math.min(1.45, prev.width / next.width));
  const sy = Math.max(0.7, Math.min(1.45, prev.height / next.height));
  animateSpring(el, { x: dx, y: dy, sx, sy }, { x: 0, y: 0, sx: 1, sy: 1 }, { duration: 360, spring: SPRING_STD });
  if (iconBounce) {
   const svg = el.querySelector('svg');
   if (svg) {
    animateSpring(svg, { x: dx * 0.22, y: dy * 0.22, scale: 0.88 }, { x: 0, y: 0, scale: 1 }, { duration: 320, spring: SPRING_SNAPPY });
   }
  }
 }

 function slideEnter(el, { x = 0, y = 10, duration = 280 } = {}) {
  if (!el || reducedMotion() || typeof el.animate !== 'function') return;
  animateSpring(el, { x, y, opacity: 0.25 }, { x: 0, y: 0, opacity: 1 }, { duration, spring: SPRING_SNAPPY });
 }

 function stagger(selector, root = document, { y = 10, max = 9 } = {}) {
  if (reducedMotion()) return;
  const els = [...(root?.querySelectorAll?.(selector) || [])].slice(0, max);
  els.forEach((el, i) => {
   el.animate(
    [
     { opacity: 0, transform: `translate3d(0, ${y}px, 0)` },
     { opacity: 1, transform: 'translate3d(0, 0, 0)' },
    ],
    { duration: 260, delay: Math.min(i * 28, 180), easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
   );
  });
 }

 // Interactive ambient cinema backdrop on fixed <canvas id="bgFx"> (zero layout impact, 100% CSP-safe)
 function initBackdrop() {
  const canvas = document.getElementById('bgFx');
  if (!canvas || reducedMotion()) return;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  let w = 0;
  let h = 0;
  let dpr = 1;
  let tx = window.innerWidth * 0.5;
  let ty = window.innerHeight * 0.24;
  let cx = tx;
  let cy = ty;
  let vx = 0;
  let vy = 0;
  let pointerActive = false;
  let lastMoveAt = 0;
  let raf = 0;

  function resize() {
   dpr = Math.min(window.devicePixelRatio || 1, 1.5);
   w = window.innerWidth;
   h = window.innerHeight;
   canvas.width = Math.round(w * dpr);
   canvas.height = Math.round(h * dpr);
   ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', (e) => {
   tx = e.clientX;
   ty = e.clientY;
   pointerActive = true;
   lastMoveAt = performance.now();
  }, { passive: true });
  window.addEventListener('pointerleave', () => { pointerActive = false; }, { passive: true });

  resize();

  function frame(now) {
   if (document.hidden) {
    raf = 0;
    return;
   }
   const idle = !pointerActive || now - lastMoveAt > 4500;
   const goalX = idle ? w * (0.5 + Math.sin(now * 0.00035) * 0.16) : tx;
   const goalY = idle ? h * (0.22 + Math.cos(now * 0.00028) * 0.09) : ty;

   // Soft spring inertia following pointer
   vx = (vx + (goalX - cx) * 0.045) * 0.82;
   vy = (vy + (goalY - cy) * 0.045) * 0.82;
   cx += vx;
   cy += vy;

   ctx.clearRect(0, 0, w, h);

   // Primary soft cinema crimson aura
   const radius = Math.max(320, Math.min(540, w * 0.42));
   const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
   grad.addColorStop(0, 'rgba(255, 76, 82, 0.105)');
   grad.addColorStop(0.42, 'rgba(190, 42, 68, 0.05)');
   grad.addColorStop(1, 'rgba(13, 13, 16, 0)');
   ctx.fillStyle = grad;
   ctx.fillRect(0, 0, w, h);

   // Secondary faint warm rim opposite cursor
   const ox = w - cx * 0.65;
   const oy = Math.min(h * 0.72, h * 0.3 + cy * 0.35);
   const grad2 = ctx.createRadialGradient(ox, oy, 0, ox, oy, radius * 0.75);
   grad2.addColorStop(0, 'rgba(244, 190, 118, 0.04)');
   grad2.addColorStop(1, 'rgba(13, 13, 16, 0)');
   ctx.fillStyle = grad2;
   ctx.fillRect(0, 0, w, h);

   // Subtle interactive dot luminance around cursor
   const step = 38;
   const reach = 210;
   const minCol = Math.max(0, Math.floor((cx - reach) / step));
   const maxCol = Math.min(Math.ceil(w / step), Math.ceil((cx + reach) / step));
   const minRow = Math.max(0, Math.floor((cy - reach) / step));
   const maxRow = Math.min(Math.ceil(h / step), Math.ceil((cy + reach) / step));
   for (let r = minRow; r <= maxRow; r++) {
    const py = r * step;
    for (let c = minCol; c <= maxCol; c++) {
     const px = c * step;
     const dist = Math.hypot(px - cx, py - cy);
     if (dist >= reach) continue;
     const alpha = (1 - dist / reach) ** 2 * 0.24;
     ctx.fillStyle = `rgba(255, 164, 168, ${alpha.toFixed(3)})`;
     ctx.beginPath();
     ctx.arc(px, py, 1.15, 0, Math.PI * 2);
     ctx.fill();
    }
   }

   raf = requestAnimationFrame(frame);
  }

  document.addEventListener('visibilitychange', () => {
   if (!document.hidden && !raf) raf = requestAnimationFrame(frame);
  });
  raf = requestAnimationFrame(frame);
 }

 window.DSMotion = Object.freeze({
  capture,
  playFlip,
  slideEnter,
  stagger,
  animateSpring,
  initBackdrop,
 });

 if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initBackdrop, { once: true });
 } else {
  initBackdrop();
 }
})();
