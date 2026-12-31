import Close from "@mui/icons-material/Close";
import FileOpen from "@mui/icons-material/FileOpen";
import {
  Box,
  Button,
  Divider,
  IconButton,
  Stack,
  Typography,
} from "@mui/material";
import { useMemo } from "react";
import { CenterLoader } from "../../../components/center-loader";
import { OpenablePath } from "../../../components/openable-path";
import { CopyPromptButton, CopyTextButton } from "../../../components/page";
import { TypeList } from "../../../components/type-list";
import { formatMicroseconds } from "../../../components/utils";
import { useOpenFile, useSourceFileDetails } from "../../../hooks/tauri-hooks";
import { PerfettoButton } from "../hot-spots";
import { type FileEntry, type Group, totalsOf } from "./groups";
import { Why } from "./why";

const Title = ({ name, onClose }: { name: string; onClose: () => void }) => (
  <Stack
    direction="row"
    sx={{ justifyContent: "space-between", alignItems: "flex-start" }}
  >
    <Typography variant="h3" component="h2" sx={{ overflowWrap: "anywhere" }}>
      {name}
    </Typography>
    <IconButton
      onClick={onClose}
      title="back to all files"
      aria-label="back to all files"
    >
      <Close />
    </IconButton>
  </Stack>
);

const Facts = ({ facts }: { facts: string[][] }) => (
  <Box
    component="dl"
    sx={{
      m: 0,
      display: "grid",
      gridTemplateColumns: "auto minmax(0, 1fr)",
      columnGap: 2,
      rowGap: 0.5,
      "& dt": { color: "text.secondary" },
      "& dd": { m: 0, overflowWrap: "anywhere" },
    }}
  >
    {facts.map(([label, value]) => (
      <Box key={label} sx={{ display: "contents" }}>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </Box>
    ))}
  </Box>
);

/** What a package or a folder is, and why it's there */
export const GroupDetails = ({
  group: { id, name, paths, files, bringsAlong },
  onPick,
  onClose,
}: {
  group: Group;
  onPick: (path: string) => void;
  onClose: () => void;
}) => {
  const { types, checkTime } = totalsOf(files);
  const facts = [
    ["files", paths.length.toLocaleString()],
    ["types", types.toLocaleString()],
    [
      "check time",
      checkTime === 0
        ? "the compiler didn't check it"
        : formatMicroseconds(checkTime),
    ],
  ];
  return (
    <Stack sx={{ gap: 2 }}>
      <Title name={name} onClose={onClose} />
      <Facts facts={facts} />
      <Box>
        <CopyPromptButton
          size="small"
          prompt={`TypeScript has to read ${paths.length.toLocaleString()} files from ${name}${bringsAlong ? `, and ${bringsAlong.toLocaleString()} others that are only there because of those` : ""}. Find out with the \`files\` tool of TypeSlayer where they're imported, and whether all of them are needed. If there's a smaller import that does the same, use that, and check with the \`benchmark\` tool that it's faster than before.`}
        />
      </Box>
      <Divider />
      <Why id={id} paths={paths} onPick={onPick} />
    </Stack>
  );
};

/** What's in one file */
export const FileDetails = ({
  file: { path, lines, types, checkTime, position },
  name,
  from,
  onPick,
  onClose,
}: {
  file: FileEntry;
  name: string;
  from: string;
  onPick: (path: string) => void;
  onClose: () => void;
}) => {
  const { data: details } = useSourceFileDetails(path);
  const { mutate: openFile } = useOpenFile();
  const entries = useMemo(
    () => details?.types.map(([id, line]) => ({ id, label: `line ${line}` })),
    [details],
  );
  const start = details?.checkStart;
  const facts = [
    ["from", from],
    [
      "lines",
      lines === null
        ? "not known, it isn't on this computer"
        : lines.toLocaleString(),
    ],
    [
      "check time",
      checkTime === null
        ? "the compiler didn't check it"
        : formatMicroseconds(checkTime),
    ],
    ["parsed", `as number ${position.toLocaleString()}`],
  ];

  return (
    <Stack sx={{ gap: 2 }}>
      <Title name={name} onClose={onClose} />
      <OpenablePath absolutePath={path} />
      <Facts facts={facts} />
      <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
        <Button
          variant="outlined"
          size="small"
          startIcon={<FileOpen />}
          onClick={() => openFile(path)}
        >
          open the file
        </Button>
        <CopyTextButton size="small" text={path}>
          copy path
        </CopyTextButton>
        {typeof start === "number" && checkTime !== null && (
          <PerfettoButton start={start} end={start + checkTime} path={path} />
        )}
        <CopyPromptButton
          size="small"
          prompt={`TypeScript made ${types.toLocaleString()} types that are declared in ${path}${checkTime === null ? "" : `, and took ${formatMicroseconds(checkTime)} to check it`}. Find out whether something in there makes type checking slow. If it does, make it faster without changing what the code accepts, and check with the \`benchmark\` and \`inspect\` tools of TypeSlayer that it helped.`}
        />
      </Stack>
      <Divider />
      <Why id={path} paths={[path]} onPick={onPick} />
      <Divider />
      <Typography variant="h5" component="h3">
        {types === 0
          ? "TypeScript didn't make any types from this file"
          : types === 1
            ? "the type that's declared in this file"
            : `the ${types.toLocaleString()} types that are declared in this file`}
      </Typography>
      {types > 0 &&
        (entries ? (
          <TypeList entries={entries} labelWidth={72} />
        ) : (
          <CenterLoader />
        ))}
    </Stack>
  );
};
