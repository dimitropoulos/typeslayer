import { Box, type SxProps } from "@mui/material";
import { useRef } from "react";
import { Fire } from "./fire";
import { useCanvas } from "./use-canvas";

/** How many steps it takes until the fire is as high as it gets */
const WARM_UP = 90;

/** A fire that burns more where the pointer is */
export const FireCanvas = ({
  pixelSize = 4,
  sx,
}: {
  pixelSize?: number;
  sx?: SxProps;
}) => {
  const fire = useRef<Fire | null>(null);
  const image = useRef<ImageData | null>(null);

  const canvas = useCanvas({
    pixelSize,
    framesPerSecond: 30,
    onResize: (width, height) => {
      fire.current = new Fire(width, height);
      image.current = new ImageData(width, height);
      for (let step = 0; step < WARM_UP; step++) {
        fire.current.step();
      }
    },
    onPress: ({ x, y }) => fire.current?.ignite(x, y, 9),
    draw: ({ context }, pointer) => {
      if (!fire.current || !image.current) {
        return;
      }
      if (pointer) {
        fire.current.ignite(pointer.x, pointer.y, pointer.isDown ? 6 : 2);
      }
      fire.current.step();
      fire.current.paint(image.current.data);
      context.putImageData(image.current, 0, 0);
    },
  });

  return (
    <Box
      component="canvas"
      ref={canvas}
      aria-hidden
      sx={{ display: "block", width: "100%", height: "100%", ...sx }}
    />
  );
};
