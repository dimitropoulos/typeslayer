import { Box, Link, Typography } from "@mui/material";
import { findingReasons, WithCode } from "@typeslayer/docs";
import { Section } from "../layout";

export const Findings = () => (
  <Section
    id="findings"
    title="what stands out in your types"
    lead={
      <>
        every project has a largest union. the question is if yours is out of
        proportion, so TypeSlayer shows you the largest of dozens of categories
        and how far behind the others are. these are the ones that most often
        lead to something you can fix.
      </>
    }
  >
    <Box
      component="ul"
      sx={{
        m: 0,
        p: 0,
        listStyle: "none",
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 330px), 1fr))",
        gap: 2,
      }}
    >
      {findingReasons.map(({ title, icon: Icon, what, why }) => (
        <Box
          component="li"
          key={title}
          sx={{
            p: 2.5,
            border: 1,
            borderColor: "divider",
            background: "#00000080",
            "&:hover": { borderColor: "primary.main" },
          }}
        >
          <Icon color="primary" fontSize="large" />
          <Typography variant="h5" component="h3" sx={{ my: 1 }}>
            {title}
          </Typography>
          <Typography sx={{ mb: 1 }}>
            <WithCode>{what}</WithCode>
          </Typography>
          <Typography color="textSecondary">
            <WithCode>{why}</WithCode>
          </Typography>
        </Box>
      ))}
      <Box
        component="li"
        sx={{ p: 2.5, border: 1, borderColor: "primary.dark" }}
      >
        <Typography variant="h5" component="h3" sx={{ mb: 1 }}>
          and all of the others
        </Typography>
        <Typography>
          eight of them are for the limits of the compiler. those are the ones
          you don't want to win.{" "}
          <Link href="/docs/limits">this is what they mean</Link>, and{" "}
          <Link href="/docs/findings">these are the rest</Link>.
        </Typography>
      </Box>
    </Box>
  </Section>
);
