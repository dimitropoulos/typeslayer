import Save from "@mui/icons-material/Save";
import Undo from "@mui/icons-material/Undo";
import {
  Alert,
  Box,
  Button,
  InputBase,
  Stack,
  Typography,
} from "@mui/material";
import { codeStyles, panelBackground } from "@typeslayer/common";
import { useState } from "react";
import { useToast } from "../../contexts/toast-context";
import { useSaveConfig } from "../../hooks/tauri-hooks";

/** `typeslayer.toml`, as text */
export const ConfigEditor = ({ text }: { text: string }) => {
  // null as long as nothing is changed, so that it follows when a setting changes somewhere else
  const [draft, setDraft] = useState<string | null>(null);
  const { mutate, isPending, error, reset } = useSaveConfig();
  const { showToast } = useToast();
  const isChanged = draft !== null && draft !== text;

  const save = () => {
    if (!isChanged || isPending) {
      return;
    }
    mutate(draft, {
      onSuccess: () => {
        // the app writes it in its own format, and that's here by now
        setDraft(null);
        showToast({ message: "saved", severity: "success" });
      },
    });
  };

  return (
    <Stack sx={{ gap: 2 }}>
      <Stack
        direction="row"
        sx={{ gap: 1, alignItems: "center", flexWrap: "wrap" }}
      >
        <Button
          variant="contained"
          startIcon={<Save />}
          onClick={save}
          disabled={!isChanged}
          loading={isPending}
        >
          save
        </Button>
        <Button
          variant="outlined"
          startIcon={<Undo />}
          onClick={() => {
            setDraft(null);
            reset();
          }}
          disabled={!isChanged || isPending}
        >
          undo changes
        </Button>
        {isChanged && (
          <Typography color="textSecondary" sx={{ ml: 1 }}>
            not saved yet
          </Typography>
        )}
      </Stack>
      {error && (
        <Alert severity="error">
          that can't be saved, so nothing was changed.
          <Box
            component="pre"
            sx={{ ...codeStyles, m: 0, mt: 1, whiteSpace: "pre-wrap" }}
          >
            {String(error)}
          </Box>
        </Alert>
      )}
      <InputBase
        multiline
        fullWidth
        value={draft ?? text}
        disabled={isPending}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={event => {
          if (
            (event.ctrlKey || event.metaKey) &&
            event.key.toLowerCase() === "s"
          ) {
            event.preventDefault();
            save();
          }
        }}
        inputProps={{
          "aria-label": "typeslayer.toml",
          spellCheck: false,
          autoCapitalize: "off",
          autoCorrect: "off",
        }}
        sx={{
          p: 2,
          border: 1,
          borderColor: "divider",
          backgroundColor: panelBackground,
          "&.Mui-focused": { borderColor: "secondary.main" },
          "& textarea": {
            ...codeStyles,
            fontSize: "0.86rem",
            lineHeight: 1.6,
            overflowWrap: "anywhere",
          },
        }}
      />
    </Stack>
  );
};
