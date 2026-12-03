/**
 * Schedules one-shot work against a live <video> element.
 *
 * When a short delay is requested and the browser supports
 * `requestVideoFrameCallback`, the callback waits for the next decoded camera
 * frame instead of polling on a timer. This avoids running MediaPipe twice for
 * the same frame and naturally aligns inference with the camera's cadence.
 * A safety timer still fires if the stream stalls or the tab is backgrounded.
 */
export type VideoFrameScheduler = {
  schedule: (callback: () => void, delayMs: number) => void;
  cancel: () => void;
  dispose: () => void;
};

export function createVideoFrameScheduler(
  getVideo: () => HTMLVideoElement | null,
): VideoFrameScheduler {
  let timer = 0;
  let frameId = 0;
  let pending: (() => void) | null = null;
  let disposed = false;

  const clearScheduled = () => {
    if (timer) {
      window.clearTimeout(timer);
      timer = 0;
    }
    if (frameId) {
      const video = getVideo();
      video?.cancelVideoFrameCallback?.(frameId);
      frameId = 0;
    }
  };

  const run = () => {
    if (disposed || !pending) return;
    const callback = pending;
    pending = null;
    clearScheduled();
    callback();
  };

  return {
    schedule(callback, delayMs) {
      if (disposed) return;
      clearScheduled();
      pending = callback;
      const delay = Math.max(16, delayMs);
      const dueAt = performance.now() + delay;
      const video = getVideo();
      if (
        delay <= 40 &&
        video &&
        typeof video.requestVideoFrameCallback === "function"
      ) {
        const onFrame = () => {
          if (disposed || !pending) return;
          if (performance.now() < dueAt - 2) {
            frameId = video.requestVideoFrameCallback(onFrame);
            return;
          }
          run();
        };
        frameId = video.requestVideoFrameCallback(onFrame);
        // Safety net for a stalled stream or a heavily throttled tab.
        timer = window.setTimeout(run, delay + 150);
      } else {
        timer = window.setTimeout(run, delay);
      }
    },
    cancel() {
      pending = null;
      clearScheduled();
    },
    dispose() {
      disposed = true;
      pending = null;
      clearScheduled();
    },
  };
}
