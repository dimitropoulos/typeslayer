import { Button, Stack, Typography } from "@mui/material";
import { DoomText } from "./doom/doom-text";
import { Footer, Header } from "./layout";

export const NotFound = () => (
  <>
    <Header />
    <Stack
      component="main"
      sx={{
        minHeight: "70svh",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        gap: 3,
        p: 3,
      }}
    >
      <Typography variant="h1" sx={{ lineHeight: 1 }}>
        <DoomText font="nightmare" pixel={{ xs: 3, md: 6 }}>
          404
        </DoomText>
      </Typography>
      <Typography>
        this page hides from TypeSlayer. or it was never here.
      </Typography>
      <Button component="a" href="/">
        back to the start
      </Button>
    </Stack>
    <Footer />
  </>
);
