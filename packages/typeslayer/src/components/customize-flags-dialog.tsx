import Restore from "@mui/icons-material/Restore";
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { codeStyles, InlineCode } from "@typeslayer/common";
import { type ReactNode, useEffect, useState } from "react";
import {
  useApplyTscProjectFlag,
  useExtraTscFlags,
  useProjectRoot,
  useTscExample,
} from "../hooks/tauri-hooks";
import { Code } from "./code";
import { processTscExample } from "./utils";

const knownFlags = [
  {
    flag: "--noEmit",
    pattern: /--noEmit(?:[ =]true)?(?![\w ]*false)\b/,
    text: "it only checks types, and doesn't write any JavaScript",
  },
  {
    flag: "--incremental false",
    pattern: /--incremental[ =]false/,
    text: "it checks everything, and doesn't skip what it checked the last time",
  },
];

const Option = ({
  isChecked,
  isDisabled,
  flag,
  children,
  onChange,
}: {
  isChecked: boolean;
  isDisabled: boolean;
  flag: string;
  children: ReactNode;
  onChange: (isChecked: boolean) => void;
}) => (
  <FormControlLabel
    sx={{ alignItems: "flex-start", mr: 0 }}
    control={
      <Checkbox
        checked={isChecked}
        disabled={isDisabled}
        onChange={event => onChange(event.target.checked)}
      />
    }
    label={
      <Box sx={{ pt: 1 }}>
        <InlineCode>{flag}</InlineCode>
        <Typography variant="body2" color="textSecondary">
          {children}
        </Typography>
      </Box>
    }
  />
);

export const CustomizeFlagsDialog = ({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) => {
  const {
    data: savedFlags,
    set: saveFlags,
    isLoading,
    defaultFlags,
  } = useExtraTscFlags();
  const { data: projectRoot } = useProjectRoot();
  const { data: tscExample } = useTscExample();
  const { data: appliesProject, set: setAppliesProject } =
    useApplyTscProjectFlag();
  const [flags, setFlags] = useState("");
  const [error, setError] = useState<string | null>(null);

  // what's saved can be repaired, so it isn't always what was typed
  useEffect(() => {
    if (open) {
      setFlags(savedFlags ?? "");
    }
  }, [open, savedFlags]);

  const save = async (value: string) => {
    try {
      await saveFlags(value);
      setError(null);
      return true;
    } catch (error) {
      setError(String(error));
      return false;
    }
  };

  const change = (value: string) => {
    setFlags(value);
    void save(value);
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle>compiler flags</DialogTitle>
      <DialogContent>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
            gap: 5,
            pt: 1,
          }}
        >
          <Stack sx={{ gap: 1 }}>
            <TextField
              fullWidth
              label="extra tsc flags"
              value={flags}
              onChange={event => setFlags(event.target.value)}
              onBlur={() => save(flags)}
              onKeyDown={event => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void save(flags);
                }
              }}
              autoFocus
              disabled={isLoading}
              error={error !== null}
              helperText={error}
              sx={{ mb: 1, ".MuiInputBase-input": { ...codeStyles } }}
              slotProps={{
                htmlInput: {
                  autoCapitalize: "off",
                  autoCorrect: "off",
                  spellCheck: false,
                },
              }}
            />
            {knownFlags.map(({ flag, pattern, text }) => (
              <Option
                key={flag}
                flag={flag}
                isChecked={pattern.test(flags)}
                isDisabled={isLoading}
                onChange={isChecked =>
                  change(
                    (isChecked
                      ? `${flags} ${flag}`
                      : flags.replace(pattern, "")
                    )
                      .replace(/\s+/g, " ")
                      .trim(),
                  )
                }
              >
                {text}
              </Option>
            ))}
            <Option
              flag="--project"
              isChecked={appliesProject ?? false}
              isDisabled={isLoading}
              onChange={setAppliesProject}
            >
              it's applied when you've selected a tsconfig
            </Option>
          </Stack>
          <Stack sx={{ gap: 1.5, minWidth: 0 }}>
            <Typography variant="h5" component="h3">
              this is exactly what will run
            </Typography>
            <Code
              value={processTscExample({ tscExample, projectRoot })}
              copyThisInstead={tscExample}
              lang="bash"
            />
            <Typography color="textSecondary">
              to debug a problem, you should start by trying to run it yourself
              from the same location.
            </Typography>
          </Stack>
        </Box>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button
          variant="text"
          startIcon={<Restore />}
          disabled={isLoading || defaultFlags === undefined}
          onClick={() => change(defaultFlags ?? "")}
          sx={{ mr: "auto" }}
        >
          reset
        </Button>
        <Button
          variant="contained"
          onClick={async () => {
            if (await save(flags)) {
              onClose();
            }
          }}
        >
          save and close
        </Button>
      </DialogActions>
    </Dialog>
  );
};
