import Info from "@mui/icons-material/Info";
import { Stack, Typography } from "@mui/material";

export function Callout({
  children,
  title,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Stack
      direction="row"
      sx={{
        gap: 2,
        background: t => t.palette.background.paper,
        padding: 2,
        color: t => t.palette.text.secondary,
      }}
    >
      <Info sx={{ fontSize: "1.5em", mt: 0.5 }} />
      <Stack
        sx={{
          gap: 2,
          opacity: 0.9,
          alignItems: "flex-start",
        }}
      >
        <Typography variant="h6">{title}</Typography>
        {children}
      </Stack>
    </Stack>
  );
}
