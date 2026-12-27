/** Slow at both ends. */
export function ease(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2;
}

/**
 * Calls `step` with 0..1 over `ms`, always ending on exactly 1. A hidden window
 * stops animation frames, so a timer finishes the job whatever happens.
 */
export function animate(ms: number, step: (progress: number) => void): Promise<void> {
  const still =
    document.hidden || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  if (still) {
    step(1);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const start = performance.now();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(limit);
      step(1);
      resolve();
    };
    const limit = setTimeout(finish, ms + 120);
    const frame = (now: number) => {
      if (done) return;
      const progress = (now - start) / ms;
      if (progress >= 1) return finish();
      step(ease(Math.max(0, progress)));
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
