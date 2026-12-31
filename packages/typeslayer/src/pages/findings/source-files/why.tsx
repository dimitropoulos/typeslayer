import CallSplit from "@mui/icons-material/CallSplit";
import { Box, ButtonBase, Stack, Typography } from "@mui/material";
import { Bar, codeStyles, metal } from "@typeslayer/common";
import type { ReactNode } from "react";
import { CenterLoader } from "../../../components/center-loader";
import {
  type ImportStep,
  type ReasonKind,
  useFriendlyPackageName,
  useOpenFile,
  useWhyFiles,
} from "../../../hooks/tauri-hooks";
import { packageOf } from "./groups";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** What's written in the tsconfig that makes it one of the files to start with */
const tsconfigReason = (kind: ReasonKind, text: string | null) => {
  switch (kind) {
    case "include":
      return `matches ${text} in include`;
    case "files":
      return "is in files";
    case "lib":
      return `is ${text} in lib`;
    case "defaultLib":
      return "is there by default, because there's no lib";
    case "types":
      return `is ${text} in types`;
    case "automaticTypes":
      return `is there because of the * in types (${text})`;
    default:
      return "is what the compiler was started with";
  }
};

/** What's written in the file that asks for it */
const importReason = (kind: ReasonKind, text: string | null) => {
  switch (kind) {
    case "import":
      return `import "${text}"`;
    case "reference":
      return `/// <reference path="${text}" />`;
    case "typeReference":
      return `/// <reference types="${text}" />`;
    case "libReference":
      return `/// <reference lib="${text}" />`;
    case "automaticImport":
      return `"${text}", because of jsx or importHelpers`;
    default:
      return text ?? "asks for it";
  }
};

const OpenLine = ({
  path,
  line,
  children,
}: {
  path: string;
  line: number | null;
  children: ReactNode;
}) => {
  const { mutate: openFile } = useOpenFile();
  return (
    <ButtonBase
      onClick={() => openFile(line === null ? path : `${path}:${line}:1`)}
      title={`open ${path}${line === null ? "" : `:${line}`}`}
      sx={{
        ...codeStyles,
        maxWidth: "100%",
        justifyContent: "flex-start",
        textAlign: "left",
        fontSize: "0.78rem",
        color: "text.secondary",
        overflowWrap: "anywhere",
        "&:hover": { color: "text.primary", textDecoration: "underline" },
      }}
    >
      {line === null ? "" : `line ${line}: `}
      {children}
    </ButtonBase>
  );
};

const FileButton = ({
  path,
  onPick,
}: {
  path: string;
  onPick: (path: string) => void;
}) => {
  const friendlyPackageName = useFriendlyPackageName();
  return (
    <ButtonBase
      onClick={() => onPick(path)}
      title={path}
      sx={{
        maxWidth: "100%",
        gap: 1,
        alignItems: "baseline",
        justifyContent: "flex-start",
        textAlign: "left",
        "&:hover .name": { textDecoration: "underline" },
      }}
    >
      <Box
        component="span"
        className="name"
        sx={{
          ...codeStyles,
          fontSize: "0.85rem",
          color: "secondary.main",
          flexShrink: 0,
          maxWidth: "100%",
          overflowWrap: "anywhere",
        }}
      >
        {nameOf(path)}
      </Box>
      <Typography
        component="span"
        variant="body2"
        color="textSecondary"
        noWrap
        sx={{ minWidth: 0 }}
      >
        {friendlyPackageName(path)}
      </Typography>
    </ButtonBase>
  );
};

const Way = ({
  way,
  onPick,
}: {
  way: ImportStep[];
  onPick: (path: string) => void;
}) => (
  <Box component="ol" sx={{ m: 0, p: 0, listStyle: "none" }}>
    <Typography component="li" variant="body2" color="textSecondary">
      the tsconfig
    </Typography>
    {way.map(({ path, kind, text, line, isOnlyWay }, index) => {
      const isLast = index === way.length - 1;
      return (
        <Box
          component="li"
          key={path}
          sx={{ pl: 1.5, ml: 0.5, borderLeft: 2, borderColor: metal[5] }}
        >
          <Box sx={{ py: 0.5 }}>
            {index === 0 ? (
              <Typography variant="body2" color="textSecondary">
                {tsconfigReason(kind, text)}
              </Typography>
            ) : (
              <OpenLine path={way[index - 1].path} line={line}>
                {importReason(kind, text)}
              </OpenLine>
            )}
          </Box>
          <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
            <FileButton path={path} onPick={onPick} />
            {isOnlyWay && !isLast && (
              <CallSplit
                titleAccess="every way goes through this one"
                sx={{ flexShrink: 0, fontSize: 18, color: "warning.main" }}
              />
            )}
          </Stack>
        </Box>
      );
    })}
  </Box>
);

/** Where somebody could cut it off */
const Cut = ({ way }: { way: ImportStep[] }) => {
  const needed = way.slice(0, -1).filter(({ isOnlyWay }) => isOnlyWay);
  if (way.length < 2) {
    return null;
  }
  return (
    <Typography variant="body2" color="textSecondary">
      {needed.length === 0
        ? "there are other ways to it that have nothing in common with this one, so removing one import isn't enough."
        : `every way to it goes through ${needed.map(({ path }) => nameOf(path)).join(" and ")}. it's gone if ${needed.length === 1 ? "that" : "one of those"} doesn't need the next step anymore.`}
    </Typography>
  );
};

const Heading = ({ children }: { children: ReactNode }) => (
  <Typography variant="h5" component="h3">
    {children}
  </Typography>
);

const countFiles = (count: number) =>
  count === 1 ? "1 file" : `${count.toLocaleString()} files`;

/** Why a file or a package is there, who asks for it, and what's only there because of it */
export const Why = ({
  id,
  paths,
  onPick,
}: {
  id: string;
  paths: string[];
  onPick: (path: string) => void;
}) => {
  const { data: why, isLoading } = useWhyFiles(id, paths);
  if (isLoading) {
    return <CenterLoader />;
  }
  if (!why) {
    return (
      <Stack sx={{ gap: 1 }}>
        <Heading>why it's there</Heading>
        <Typography color="textSecondary">
          that's not known for this trace. generate it again to find out.
        </Typography>
      </Stack>
    );
  }

  const packages = new Map<string, number>();
  for (const path of why.bringsAlong) {
    const name = packageOf(path);
    packages.set(name, (packages.get(name) ?? 0) + 1);
  }
  const parts = [...packages].sort(([, a], [, b]) => b - a);
  const isGroup = paths.length > 1;
  return (
    <>
      <Stack sx={{ gap: 1 }}>
        <Heading>why it's there</Heading>
        <Way way={why.way} onPick={onPick} />
        <Cut way={why.way} />
      </Stack>
      <Stack sx={{ gap: 1 }}>
        <Heading>
          {why.bringsAlong.length === 0
            ? "nothing else is there because of it"
            : `it brings along ${countFiles(why.bringsAlong.length)}`}
        </Heading>
        <Typography variant="body2" color="textSecondary">
          {why.bringsAlong.length === 0
            ? "everything that it imports is there for another reason too."
            : "nothing else imports those, so they'd be gone without it."}
        </Typography>
        {parts.length > 0 && (
          <Box
            component="dl"
            sx={{
              m: 0,
              display: "grid",
              gridTemplateColumns: "minmax(0, 1fr) auto 25%",
              columnGap: 1.5,
              rowGap: 0.5,
              alignItems: "center",
              "& dt": { overflowWrap: "anywhere" },
              "& dd": { m: 0, fontVariantNumeric: "tabular-nums" },
            }}
          >
            {parts.map(([name, count]) => (
              <Box key={name} sx={{ display: "contents" }}>
                <dt>{name}</dt>
                <dd>{count.toLocaleString()}</dd>
                <Bar share={count / parts[0][1]} />
              </Box>
            ))}
          </Box>
        )}
      </Stack>
      {why.importers.length > 0 && (
        <Stack sx={{ gap: 1 }}>
          <Heading>
            {isGroup ? "imported from outside " : "imported "}
            {why.importers.length === 1
              ? "once"
              : `${why.importers.length.toLocaleString()} times`}
          </Heading>
          <Box
            component="ul"
            sx={{
              m: 0,
              p: 0,
              listStyle: "none",
              maxHeight: 420,
              overflowY: "auto",
            }}
          >
            {why.importers.map(({ path, line, kind, text }, index) => (
              <Box
                component="li"
                key={index}
                sx={{ py: 0.75, borderTop: 1, borderColor: "divider" }}
              >
                <FileButton path={path} onPick={onPick} />
                <OpenLine path={path} line={line}>
                  {importReason(kind, text)}
                </OpenLine>
              </Box>
            ))}
          </Box>
        </Stack>
      )}
    </>
  );
};
