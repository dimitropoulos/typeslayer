import ErrorOutline from "@mui/icons-material/ErrorOutlineOutlined";
import { Box, type SxProps, Tooltip, Typography } from "@mui/material";

export const StatPill = ({
  label,
  value,
  warning,
  sx = {},
}: {
  label: string;
  value: number;
  warning?: string | undefined;
  sx?: SxProps | undefined;
}) => (
  <Box
    sx={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 1,
      px: 1.25,
      py: 0.25,
      border: t => `1px solid ${t.palette.primary.main}80`,
      ...sx,
    }}
  >
    <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
      {value.toLocaleString()}
    </Typography>
    {warning ? (
      <Tooltip title={warning}>
        <ErrorOutline color="warning" fontSize="small" />
      </Tooltip>
    ) : null}
    <Typography
      variant="caption"
      sx={{ textTransform: "uppercase", letterSpacing: 1 }}
    >
      {label}
    </Typography>
  </Box>
);
