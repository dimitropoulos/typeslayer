import { Typography } from "@mui/material";
import { GraphCanvas } from "../canvas/graph-canvas";
import { Section } from "../layout";

export const BlackBox = () => (
  <Section
    id="why"
    title="the compiler is a black box"
    lead={
      <>
        <Typography sx={{ font: "inherit", mb: 2 }}>
          one type somewhere can bring down the type checking of your whole app,
          and all you see is that everything is slow. TypeScript 7 does the same
          work faster, but it's still work, and it still doesn't tell you what
          it was for.
        </Typography>
        <Typography sx={{ font: "inherit" }}>
          usually it's only a few of them. go on, slay these three.
        </Typography>
      </>
    }
  >
    <GraphCanvas />
    <Typography variant="body2" color="textSecondary">
      this project is made up. in yours, TypeSlayer shows you which ones they
      are.
    </Typography>
  </Section>
);
