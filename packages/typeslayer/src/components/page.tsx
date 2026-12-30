import Done from "@mui/icons-material/Done";
import SmartToy from "@mui/icons-material/SmartToy";
import { Box, Button, type ButtonProps, Link, Stack } from "@mui/material";
import { createLink } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

/** To another page of the app, without loading all of it again */
export const PageLink = createLink(Link);
export const PageButton = createLink(Button);

/** What's below the header. It scrolls on its own. */
export const Page = ({
  children,
  width = 1080,
}: {
  children: ReactNode;
  width?: number | string;
}) => (
  <Box sx={{ position: "relative", height: "100%", overflowY: "auto" }}>
    <Stack
      sx={{
        gap: 4,
        width: "100%",
        maxWidth: width,
        mx: "auto",
        px: { xs: 3, md: 5 },
        py: 5,
      }}
    >
      {children}
    </Stack>
  </Box>
);

/** Only what's needed, because it's quicker to check than all of the ones that a button has */
interface CopyButtonProps {
  title?: string;
  size?: ButtonProps["size"];
  variant?: ButtonProps["variant"];
  startIcon?: ReactNode;
}

/** Says that it worked, because nothing else changes */
export const CopyTextButton = ({
  text,
  children,
  ...props
}: CopyButtonProps & { text: string; children: ReactNode }) => {
  const [isCopied, setIsCopied] = useState(false);
  return (
    <Button
      variant="outlined"
      {...props}
      {...(isCopied && { startIcon: <Done /> })}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setIsCopied(true);
          setTimeout(() => setIsCopied(false), 1500);
        } catch (error) {
          console.error(error);
        }
      }}
    >
      {isCopied ? "copied" : children}
    </Button>
  );
};

/** For everything that an agent could do instead */
export const CopyPromptButton = ({
  prompt,
  ...props
}: CopyButtonProps & { prompt: string }) => (
  <CopyTextButton
    text={prompt}
    title={prompt}
    startIcon={<SmartToy />}
    {...props}
  >
    copy a prompt for my agent
  </CopyTextButton>
);
