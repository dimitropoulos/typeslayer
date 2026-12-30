import { Typography } from "@mui/material";
import { GraphCanvas } from "../canvas/graph-canvas";
import { Section } from "../layout";

export const BlackBox = () => (
  <Section
    id="why"
    title="The compiler is a black box"
    lead={
      <>
        <Typography sx={{ font: "inherit", mb: 2 }}>
          One type somewhere can bring down the type checking of your whole app,
          and all you see is that everything is slow. TypeScript 7 does the same
          work faster, but it's still work, and it still doesn't tell you what
          it was for.
        </Typography>
        <Typography sx={{ font: "inherit" }}>
          Usually it's only a few of them. Go on, slay these three.
        </Typography>
      </>
    }
  >
    <GraphCanvas />
    <Typography variant="body2" color="textSecondary">
      This project is made up. In yours, TypeSlayer shows you which ones they
      are.
    </Typography>
  </Section>
);
