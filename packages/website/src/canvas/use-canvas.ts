import { type RefObject, useEffect, useRef } from "react";

export interface Frame {
  context: CanvasRenderingContext2D;
  /** in the pixels of the canvas, which can be larger than the ones of the screen */
  width: number;
  height: number;
  /** milliseconds since the last frame */
  elapsed: number;
}

export interface Pointer {
  x: number;
  y: number;
  isDown: boolean;
}

/**
 * Draws on a canvas, but only while somebody can see it. With reduced motion it draws once, and again when something
 * happens.
 */
export const useCanvas = ({
  draw,
  onResize,
  onPress,
  pixelSize = 1,
  isSharp = false,
  framesPerSecond = 60,
}: {
  draw: (frame: Frame, pointer: Pointer | null, isStill: boolean) => void;
  onResize?: (width: number, height: number) => void;
  onPress?: (pointer: Pointer) => void;
  /** How many pixels of the screen one pixel of the canvas is */
  pixelSize?: number;
  /** Draws as sharp as the screen can show it, for text. The sizes stay the same. */
  isSharp?: boolean;
  framesPerSecond?: number;
}): RefObject<HTMLCanvasElement | null> => {
  const ref = useRef<HTMLCanvasElement>(null);
  const callbacks = useRef({ draw, onResize, onPress });
  const repaint = useRef<() => void>(undefined);
  useEffect(() => {
    callbacks.current = { draw, onResize, onPress };
    repaint.current?.();
  });

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) {
      return;
    }

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const interval = 1000 / framesPerSecond;
    let pointer: Pointer | null = null;
    let isVisible = false;
    let request = 0;
    let last = 0;
    let size = { width: 0, height: 0 };

    const paint = (elapsed: number) => {
      if (size.width > 0 && size.height > 0) {
        callbacks.current.draw(
          { context, ...size, elapsed },
          pointer,
          motion.matches,
        );
      }
    };

    const loop = (now: number) => {
      request = requestAnimationFrame(loop);
      const elapsed = now - last;
      // a little less, because the frames of the screen aren't exactly on time
      if (elapsed >= interval - 2) {
        last = now;
        paint(Math.min(elapsed, 100));
      }
    };

    const update = () => {
      cancelAnimationFrame(request);
      if (motion.matches) {
        paint(interval);
      } else if (isVisible) {
        last = performance.now();
        request = requestAnimationFrame(loop);
      }
    };

    repaint.current = () => {
      if (motion.matches) {
        paint(interval);
      }
    };

    const resize = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = canvas;
      const width = Math.ceil(clientWidth / pixelSize);
      const height = Math.ceil(clientHeight / pixelSize);
      if (width !== size.width || height !== size.height) {
        size = { width, height };
        const scale = isSharp ? Math.min(3, window.devicePixelRatio) : 1;
        canvas.width = width * scale;
        canvas.height = height * scale;
        context.setTransform(scale, 0, 0, scale, 0, 0);
        callbacks.current.onResize?.(width, height);
        repaint.current?.();
      }
    });
    resize.observe(canvas);

    const intersection = new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
      update();
    });
    intersection.observe(canvas);
    motion.addEventListener("change", update);

    const toPointer = (event: PointerEvent): Pointer => {
      const { left, top } = canvas.getBoundingClientRect();
      return {
        x: (event.clientX - left) / pixelSize,
        y: (event.clientY - top) / pixelSize,
        isDown: event.buttons > 0,
      };
    };
    const move = (event: PointerEvent) => {
      pointer = toPointer(event);
    };
    const leave = () => {
      pointer = null;
    };
    const press = (event: PointerEvent) => {
      pointer = toPointer(event);
      callbacks.current.onPress?.(pointer);
      repaint.current?.();
    };
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerdown", press);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("pointercancel", leave);

    return () => {
      cancelAnimationFrame(request);
      repaint.current = undefined;
      resize.disconnect();
      intersection.disconnect();
      motion.removeEventListener("change", update);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerdown", press);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("pointercancel", leave);
    };
  }, [pixelSize, isSharp, framesPerSecond]);

  return ref;
};
