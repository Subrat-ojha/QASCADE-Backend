// Native snapshots keep live controls, videos, and portals intact; no DOM cloning or capture dependency.
export function inkTransition(update: () => void, origin: HTMLElement | undefined, onFinish: () => void): () => void {
  const root = document.documentElement;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  if (!document.startViewTransition || motion.matches || document.visibilityState !== "visible") {
    update();
    onFinish();
    return () => {};
  }

  const width = innerWidth;
  const height = innerHeight;
  const rect = origin?.getBoundingClientRect();
  const x = rect ? rect.left + rect.width / 2 : width / 2;
  const y = rect ? rect.top + rect.height / 2 : height / 2;
  const reach = Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) + 110;
  // Same displaced, feathered SVG frontier as the standalone preview. Only the radius changes.
  const prefix = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><filter id="b" x="-100%" y="-100%" width="300%" height="300%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".013" numOctaves="3" seed="8" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="90" xChannelSelector="R" yChannelSelector="G"/><feGaussianBlur stdDeviation=".7"/></filter></defs><circle cx="${x}" cy="${y}" fill="white" filter="url(#b)" r="`;
  function draw(radius: number) {
    root.style.setProperty("--ink-mask", `url("data:image/svg+xml,${encodeURIComponent(prefix + radius.toFixed(1) + '"/></svg>')}")`);
  }
  draw(0);
  root.classList.add("ink-transition");
  const transition = document.startViewTransition(update);
  let frame = 0;
  let cleaned = false;
  function cleanup() {
    if (cleaned) return;
    cleaned = true;
    cancelAnimationFrame(frame);
    root.classList.remove("ink-transition");
    root.style.removeProperty("--ink-mask");
    removeEventListener("resize", cancel);
    motion.removeEventListener("change", cancel);
    onFinish();
  }
  function cancel() {
    cancelAnimationFrame(frame);
    transition.skipTransition();
    // Keep the mask until the browser removes its snapshots.
  }
  addEventListener("resize", cancel);
  motion.addEventListener("change", cancel);
  void transition.ready.then(() => {
    if (cleaned) return;
    const start = performance.now();
    function animate(now: number) {
      const progress = Math.min(1, (now - start) / 1300);
      draw(reach * (1 - (1 - progress) ** 3));
      if (progress < 1) frame = requestAnimationFrame(animate);
      else transition.skipTransition();
    }
    frame = requestAnimationFrame(animate);
  }, cleanup);
  void transition.finished.then(cleanup, cleanup);
  return cancel;
}
