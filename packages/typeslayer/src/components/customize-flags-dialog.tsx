import Restore from "@mui/icons-material/Restore";
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  FormGroup,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { InlineCode } from "@typeslayer/common";
import { useCallback } from "react";
import {
  useApplyTscProjectFlag,
  useExtraTscFlags,
  useProjectRoot,
  useTscExample,
} from "../hooks/tauri-hooks";
import { Code } from "./code";
import { processTscExample } from "./utils";

export type CustomizeFlagsDialogProps = {
  readonly open: boolean;
  readonly onClose: () => void;
};

export function CustomizeFlagsDialog({
  open,
  onClose,
}: CustomizeFlagsDialogProps) {
  const {
    data: currentFlags,
    set: setFlags,
    isLoading,
    defaultFlags,
  } = useExtraTscFlags();
  const { data: projectRoot } = useProjectRoot();
  const { data: tscExample } = useTscExample();
  const { data: applyTscProjectFlag, set: setApplyTscProjectFlag } =
    useApplyTscProjectFlag();

  const handleUpdateFlags = useCallback(
    async (value: string) => {
      try {
        await setFlags(value);
      } catch (error) {
        console.error("Failed to update flags:", error);
      }
    },
    [setFlags],
  );

  const handleResetToDefault = useCallback(async () => {
    if (defaultFlags) {
      await handleUpdateFlags(defaultFlags);
    }
  }, [defaultFlags, handleUpdateFlags]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const target = e.target as HTMLInputElement;
        handleUpdateFlags(target.value);
        target.blur();
      }
    },
    [handleUpdateFlags],
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="lg"
      fullWidth
      slotProps={{
        paper: {
          sx: {
            background: "#000000a0",
          },
        },
      }}
    >
      <DialogTitle>Customize TypeScript Compiler Flags</DialogTitle>
      <DialogContent dividers>
        <Stack sx={{ flexDirection: "row", gap: 2, mt: 1, mb: 3 }}>
          <TextField
            fullWidth
            label="Extra TSC Flags"
            key={currentFlags} // Force re-render when currentFlags changes
            defaultValue={currentFlags ?? ""}
            sx={{ ".MuiInputBase-input": { fontFamily: "monospace" } }}
            onBlur={e => handleUpdateFlags(e.target.value)}
            onKeyDown={handleKeyDown}
            autoFocus
            disabled={isLoading}
            slotProps={{
              htmlInput: {
                autoCapitalize: "off",
                autoCorrect: "off",
                spellCheck: false,
              },
              inputLabel: {
                sx: {
                  mb: 0,
                },
              },
            }}
          />
          <Button
            onClick={handleResetToDefault}
            disabled={isLoading}
            variant="outlined"
            startIcon={<Restore />}
            sx={{
              whiteSpace: "nowrap",
              flexShrink: 0,
              alignSelf: "end",
            }}
          >
            Reset
          </Button>
        </Stack>

        <FormGroup sx={{ my: 1 }}>
          <FormControlLabel
            control={
              <Checkbox
                checked={applyTscProjectFlag}
                disabled={isLoading}
                onChange={async e => {
                  await setApplyTscProjectFlag(e.target.checked);
                }}
              />
            }
            label={
              <span>
                apply the <InlineCode>--project</InlineCode> flag when I've
                selected a <InlineCode>tsconfig</InlineCode>
              </span>
            }
          />
        </FormGroup>

        <Typography variant="h6" sx={{ mt: 4, mb: 1 }}>
          Example
        </Typography>
        <Stack sx={{ gap: 2 }}>
          <Typography>
            this is literally what TypeSlayer will run. to debug a problem, you
            should start by trying to run it yourself from the same location
          </Typography>

          <Code
            value={processTscExample({
              tscExample,
              projectRoot,
            })}
            copyThisInstead={tscExample}
            lang="bash"
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
