import { Box, Stack, Typography } from "@mui/material";
import { InlineCode } from "@typeslayer/common";

const MAX_ERRORS = 5;

/** What the compiler said, like `src/a.ts(1,2): error TS1234: Something is wrong.` */
export const findErrors = (output: string) =>
  [...output.matchAll(/^(.*?)(?::\s)?error (TS\d+): (.*)$/gm)].map(
    ([, place, code, message]) => ({ place: place.trim(), code, message }),
  );

const CompilerError = ({
  place,
  code,
  message,
}: {
  place: string;
  code: string;
  message: string;
}) => (
  <Stack
    direction="row"
    sx={{
      gap: 2,
      alignItems: "baseline",
      px: 2,
      py: 1.5,
      borderLeft: 4,
      borderColor: "primary.light",
      background: "#A31D0E38",
    }}
  >
    <InlineCode primary>{code}</InlineCode>
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontWeight: 600, fontSize: "1.1rem" }}>
        {message}
      </Typography>
      {place && (
        <Typography variant="body2" color="textSecondary">
          {place}
        </Typography>
      )}
    </Box>
  </Stack>
);

/** The first few. The output of the compiler has to be below it if there are more. */
export const CompilerErrors = ({
  errors,
}: {
  errors: ReturnType<typeof findErrors>;
}) => (
  <>
    {errors.slice(0, MAX_ERRORS).map((error, index) => (
      <CompilerError key={index} {...error} />
    ))}
    {errors.length > MAX_ERRORS && (
      <Typography color="textSecondary">
        and {(errors.length - MAX_ERRORS).toLocaleString()} more, see the output
        below
      </Typography>
    )}
  </>
);
