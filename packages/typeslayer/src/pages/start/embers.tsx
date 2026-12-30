import { useEffect, useRef } from "react";

const COUNT = 70;

interface Ember {
  x: number;
  y: number;
  size: number;
  speed: number;
  phase: number;
}

/** Sparks from below, behind the page, for as long as something is running */
export const Embers = () => {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (
      !element ||
      !context ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const embers: Ember[] = Array.from({ length: COUNT }, () => ({
      x: Math.random(),
      y: Math.random(),
      size: 0.8 + Math.random() * 2,
      speed: 0.02 + Math.random() * 0.06,
      phase: Math.random() * Math.PI * 2,
    }));
    let frame = 0;
    let before = performance.now();
    const draw = (now: number) => {
      const passed = Math.min(0.1, (now - before) / 1000);
      before = now;
      const { clientWidth: width, clientHeight: height } = element;
      if (element.width !== width || element.height !== height) {
        element.width = width;
        element.height = height;
      }
      context.clearRect(0, 0, width, height);
      for (const ember of embers) {
        ember.y -= ember.speed * passed;
        if (ember.y < 0) {
          ember.y = 1;
          ember.x = Math.random();
        }
        const x = ember.x * width + Math.sin(now / 900 + ember.phase) * 14;
        // they cool down on their way up
        const isHot = ember.y > 0.6;
        context.globalAlpha = ember.y ** 1.6 * 0.8;
        context.fillStyle = isHot ? "#FFB04A" : "#FF5A2B";
        context.fillRect(x, ember.y * height, ember.size, ember.size * 1.6);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <canvas
      ref={canvas}
      aria-hidden
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        background:
          "linear-gradient(transparent 55%, rgba(163, 29, 14, 0.22) 100%)",
      }}
    />
  );
};
