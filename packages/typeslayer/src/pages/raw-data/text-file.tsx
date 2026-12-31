import FileCopy from "@mui/icons-material/FileCopy";
import FolderOpen from "@mui/icons-material/FolderOpen";
import Refresh from "@mui/icons-material/Refresh";
import { Alert, Button, Stack, Typography } from "@mui/material";
import type { CodeLanguage } from "@typeslayer/common";
import type { ReactNode } from "react";
import { CenterLoader } from "../../components/center-loader";
import { Code } from "../../components/code";
import { CopyTextButton } from "../../components/page";
import { formatBytesSize } from "../../components/utils";
import {
  type TextFileId,
  useOpenFile,
  useTextFileContents,
  useTextFiles,
} from "../../hooks/tauri-hooks";
import { ConfigEditor } from "./config-editor";
import { Pane } from "./pane";

export const textFiles: Record<
  TextFileId,
  {
    /** What it's usually called */
    name: string;
    description: ReactNode;
    lang?: CodeLanguage;
    isLog?: boolean;
  }
> = {
  "package-json": {
    name: "package.json",
    description: "the one of the project, as it is.",
    lang: "json",
  },
  "tsconfig-json": {
    name: "tsconfig.json",
    description:
      "the one that's chosen in Start, as it is. if it extends another one, that isn't in here.",
    lang: "json",
  },
  "typeslayer-toml": {
    name: "typeslayer.toml",
    description:
      "the settings of TypeSlayer. you can change them right here. the app writes this file itself, so comments don't stay, and neither do changes to the version, the platform and the outputs.",
  },
  "events-ndjson": {
    name: "events.ndjson",
    description:
      "what happened in TypeSlayer so far, on this computer. the newest is at the end. that's always written down here, and the settings decide which of it gets sent.",
    lang: "json",
    isLog: true,
  },
  "typeslayer-log": {
    name: "typeslayer.log",
    description:
      "what TypeSlayer wrote down while it was running. the newest is at the end.",
    isLog: true,
  },
};

/** A file that isn't one of the outputs */
export const TextFilePane = ({ id }: { id: TextFileId }) => {
  const { description, lang, isLog } = textFiles[id];
  const { data: files } = useTextFiles();
  const file = files?.find(file => file.id === id);
  const {
    data: contents,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useTextFileContents(id);
  const { mutate: openFile } = useOpenFile();

  if (!file || isLoading) {
    return <CenterLoader />;
  }

  const { name, path, size } = file;
  return (
    <Pane title={name} size={size} description={description}>
      {path !== null && size !== null && (
        <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
          {contents && (
            <CopyTextButton text={contents.text} startIcon={<FileCopy />}>
              copy contents
            </CopyTextButton>
          )}
          <CopyTextButton text={path} startIcon={<FileCopy />}>
            copy path
          </CopyTextButton>
          <Button
            variant="outlined"
            startIcon={<FolderOpen />}
            onClick={() => openFile(path)}
          >
            open file
          </Button>
          <Button
            variant="outlined"
            startIcon={<Refresh />}
            onClick={() => refetch()}
            loading={isFetching}
          >
            reload
          </Button>
        </Stack>
      )}
      {!contents ? (
        <Alert severity={size === null ? "info" : "error"}>
          {path === null
            ? "no tsconfig is chosen for this project."
            : size === null
              ? `there's no ${name} yet.`
              : String(error)}
        </Alert>
      ) : id === "typeslayer-toml" ? (
        <ConfigEditor text={contents.text} />
      ) : (
        <>
          {contents.part !== "all" && (
            <Typography color="textSecondary">
              this is only the {contents.part} of it, the{" "}
              {contents.part === "end" ? "last" : "first"}{" "}
              {formatBytesSize(contents.text.length)}.
            </Typography>
          )}
          <Code
            value={contents.text}
            fileName={path ?? name}
            openableFilename={path !== null}
            maxSize={Number.POSITIVE_INFINITY}
            {...(lang ? { lang } : { disableSyntaxHighlighting: true })}
            {...(isLog && { maxHeight: "max(320px, 100vh - 420px)" })}
            startsAtEnd={isLog}
          />
        </>
      )}
    </Pane>
  );
};
