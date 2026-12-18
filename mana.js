'use strict';

const HunterMana = (() => {
  function attach(canvas) {
    let context;
    try { context = canvas.getContext('2d'); } catch { /* The CSS background remains available. */ }
    if (!context) return { refresh() {} };
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const limited = (navigator.deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency ?? 8) <= 4;
    const particles = Array.from({ length: 54 }, () => ({
      x: Math.random(), y: Math.random(), drift: (Math.random() - .5) * .006,
      speed: .004 + Math.random() * .015, depth: Math.random(),
    }));
    let width = 0;
    let height = 0;
    let count;
    let frame = 0;
    let previous = 0;
    let pigment;

    function resize() {
      const bounds = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, limited ? 1 : 1.5);
      const pixelsWide = Math.round(bounds.width * ratio);
      const pixelsHigh = Math.round(bounds.height * ratio);
      if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
        canvas.width = pixelsWide;
        canvas.height = pixelsHigh;
      }
      width = pixelsWide;
      height = pixelsHigh;
      count = limited ? 16 : bounds.width < 600 ? 22 : 54;
    }

    function draw(time) {
      frame = requestAnimationFrame(draw);
      const elapsed = time - (previous || time);
      if (previous && limited && elapsed < 30) return;
      previous = time;
      const delta = Math.min(elapsed / 1000, .075);
      context.globalAlpha = 1;
      context.clearRect(0, 0, width, height);
      context.fillStyle = pigment;
      for (let index = 0; index < count; index++) {
        const point = particles[index];
        point.x = (point.x + point.drift * delta + 1) % 1;
        point.y = (point.y - point.speed * delta + 1) % 1;
        const size = .6 + point.depth * 1.6;
        context.globalAlpha = .1 + point.depth * .48;
        context.fillRect(point.x * width, point.y * height, size, size);
        if (!limited && point.depth > .87) {
          context.globalAlpha = .11;
          context.fillRect(point.x * width - 1, point.y * height - 1, size + 2, size + 2);
        }
      }
    }

    function visibility() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      previous = 0;
      if (document.hidden || motion.matches) {
        context.clearRect(0, 0, width, height);
        return;
      }
      resize();
      frame = requestAnimationFrame(draw);
    }

    function refresh() {
      pigment = getComputedStyle(document.documentElement).getPropertyValue('--mana').trim();
    }

    window.addEventListener('resize', () => { if (!document.hidden && !motion.matches) resize(); });
    document.addEventListener('visibilitychange', visibility);
    motion.addEventListener('change', visibility);
    refresh();
    visibility();
    return { refresh };
  }

  return { attach };
})();
