import { Box, Stack, Typography } from "@mui/material";
import comment from "./assets/github-comment.webp";
import phoneComment from "./assets/github-comment-phone.webp";

/** A picture of the comment on a pull request. The markdown is what `check --markdown` makes. */
export const GitHubComment = () => (
  <Stack component="figure" sx={{ m: 0, gap: 1 }}>
    <picture>
      <source
        media="(max-width: 600px)"
        srcSet={phoneComment}
        width={1040}
        height={1460}
      />
      <Box
        component="img"
        src={comment}
        alt="a pull request on GitHub, with a comment: the compiler gave up 9 times, and that's new. src/routes.ts hit the limit instantiateType in line 8, and type checking packages/api went from 1.84 to 6.27 seconds. the check failed."
        width={1840}
        height={1900}
        loading="lazy"
        sx={{
          display: "block",
          width: "100%",
          height: "auto",
          border: 1,
          borderColor: "divider",
        }}
      />
    </picture>
    <Typography component="figcaption" variant="body2" color="textSecondary">
      the project and its numbers are made up. the comment looks like this.
    </Typography>
  </Stack>
);
