import { Box } from "@mui/material";
import { ExternalLink } from "./platform";

export const UsefulLinks = ({
  showGithub = false,
}: {
  showGithub?: boolean;
}) => (
  <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
    {showGithub ? (
      <ExternalLink href="https://github.com/dimitropoulos/typeslayer">
        TypeSlayer GitHub
      </ExternalLink>
    ) : null}
    <ExternalLink href="https://github.com/microsoft/Typescript/wiki/Performance">
      TypeScript's Performance Docs
    </ExternalLink>
    <ExternalLink href="https://github.com/microsoft/TypeScript/wiki/Performance-Tracing">
      TypeScript's Performance Tracing Docs
    </ExternalLink>
  </Box>
);
