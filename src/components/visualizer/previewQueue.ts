const queue: Array<() => void> = [];
let busy = false;

/** Draws one preview per frame so opening a long list never makes scrolling stutter. Returns a way to cancel. */
export function enqueuePreview(job: () => void): () => void {
  queue.push(job);
  if (!busy) {
    busy = true;
    const next = () => {
      const run = queue.shift();
      if (!run) {
        busy = false;
        return;
      }
      try {
        run();
      } finally {
        requestAnimationFrame(next);
      }
    };
    requestAnimationFrame(next);
  }
  return () => {
    const at = queue.indexOf(job);
    if (at >= 0) queue.splice(at, 1);
  };
}
