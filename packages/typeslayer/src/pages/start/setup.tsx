import FolderOpen from "@mui/icons-material/FolderOpen";
import Insights from "@mui/icons-material/Insights";
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputBase,
  Link,
  MenuItem,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import {
  codeStyles,
  Headline,
  headingStyles,
  InlineCode,
  metal,
  Molten,
} from "@typeslayer/common";
import { lowercaseSentences, prerequisites, WithCode } from "@typeslayer/docs";
import { type ReactNode, useEffect, useState } from "react";
import { PACKAGE_JSON } from "../../components/constants";
import { CustomizeFlagsDialog } from "../../components/customize-flags-dialog";
import { Page, PageLink } from "../../components/page";
import { pickProject } from "../../components/project-picker";
import { fileName, stripPackageJson } from "../../components/utils";
import { useRun } from "../../contexts/run-context";
import {
  useCompilerNote,
  useExtraTscFlags,
  useProjectRoot,
  useSelectedTsconfig,
  useTsconfigPaths,
} from "../../hooks/tauri-hooks";
import { useHasOutputs } from "../findings/use-findings";

/** The folder of the project: type it, or pick it */
const ProjectField = () => {
  const projectRoot = useProjectRoot();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // whatever is there from the last time, until somebody types something
  const value = text ?? projectRoot.data ?? "";

  const apply = async (path: string) => {
    // it can be wrong while somebody is still typing
    setText(path);
    try {
      await projectRoot.set(path);
      setError(null);
    } catch (error) {
      setError(String(error));
    }
  };

  const pick = async (isDirectory: boolean) => {
    try {
      const picked = await pickProject(isDirectory);
      if (picked) {
        await apply(picked);
      }
    } catch (error) {
      setError(String(error));
    }
  };

  return (
    <Stack sx={{ gap: 1 }}>
      <Stack direction="row" sx={{ gap: 1 }}>
        <InputBase
          id="project"
          fullWidth
          autoFocus
          value={value}
          placeholder="/path/to/your/package"
          onChange={event => apply(event.target.value)}
          inputProps={{
            autoCapitalize: "off",
            autoCorrect: "off",
            spellCheck: false,
            "aria-describedby": error ? "project-error" : undefined,
          }}
          sx={{
            px: 1.5,
            height: 46,
            ...codeStyles,
            backgroundColor: metal[0],
            border: 1,
            borderColor: metal[5],
            "&.Mui-focused": { borderColor: "secondary.main" },
          }}
        />
        <Button
          variant="contained"
          startIcon={<FolderOpen />}
          onClick={() => pick(true)}
          sx={{ flexShrink: 0 }}
        >
          open a folder
        </Button>
      </Stack>
      <Typography variant="body2" color="textSecondary">
        or{" "}
        <Link component="button" onClick={() => pick(false)}>
          locate its {PACKAGE_JSON}
        </Link>
      </Typography>
      {error && value !== "" && (
        <Typography id="project-error" variant="body2" color="error">
          {error}
        </Typography>
      )}
    </Stack>
  );
};

const needs: { title: ReactNode; text: ReactNode }[] = [
  {
    title: "everything installed",
    text: (
      <>
        so <InlineCode>npm install</InlineCode>, and build what has to be built
        first. any version of TypeScript is fine
      </>
    ),
  },
  {
    title: (
      <>
        plain ol' <InlineCode>tsc</InlineCode> can run in there
      </>
    ),
    text: "if that takes special flags, you can set them in the next step",
  },
  {
    title: "no type errors",
    text: (
      <>
        with errors, the compiler can't record everything.{" "}
        <InlineCode>@ts-expect-error</InlineCode> is fine
      </>
    ),
  },
];

const PrerequisitesDialog = ({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) => (
  <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
    <DialogTitle>prerequisites</DialogTitle>
    <DialogContent>{prerequisites}</DialogContent>
    <DialogActions>
      <Button onClick={onClose}>close</Button>
    </DialogActions>
  </Dialog>
);

const FirstRun = ({ onExplain }: { onExplain: () => void }) => (
  <Page width={860}>
    <Box>
      <Headline>
        which project is <Molten>slow</Molten>?
      </Headline>
      <Typography
        color="textSecondary"
        sx={{ mt: 1.5, fontSize: "1.1rem", maxWidth: 640 }}
      >
        TypeSlayer runs the TypeScript compiler on your project and shows you
        which types make it slow. it doesn't change anything in there.
      </Typography>
    </Box>
    <Stack sx={{ gap: 1 }}>
      <Typography component="label" htmlFor="project" sx={{ fontWeight: 600 }}>
        the folder with its <InlineCode>{PACKAGE_JSON}</InlineCode>
      </Typography>
      <ProjectField />
    </Stack>
    <Box>
      <Typography variant="h4" component="h2">
        what it needs
      </Typography>
      <Box component="ol" sx={{ m: 0, mt: 1, p: 0, listStyle: "none" }}>
        {needs.map(({ title, text }, index) => (
          <Stack
            key={index}
            component="li"
            direction="row"
            sx={{
              gap: 2.5,
              alignItems: "center",
              py: 1.75,
              borderTop: 1,
              borderColor: "divider",
            }}
          >
            <Box
              sx={{
                ...headingStyles,
                width: 28,
                fontSize: "1.9rem",
                fontWeight: 800,
                lineHeight: 1,
                color: "primary.light",
              }}
            >
              {index + 1}
            </Box>
            <Box>
              <Typography sx={{ fontWeight: 600 }}>{title}</Typography>
              <Typography color="textSecondary">{text}</Typography>
            </Box>
          </Stack>
        ))}
      </Box>
      <Link component="button" onClick={onExplain}>
        more about each of these
      </Link>
    </Box>
  </Page>
);

const SetupRow = ({
  label,
  children,
}: {
  label: ReactNode;
  children: ReactNode;
}) => (
  <Box
    sx={{
      display: "grid",
      gridTemplateColumns: "130px minmax(0, 1fr)",
      gap: 2,
      py: 2,
      borderTop: 1,
      borderColor: "divider",
    }}
  >
    <Typography component="div" variant="h5" sx={{ pt: 0.75 }}>
      {label}
    </Typography>
    <Box>{children}</Box>
  </Box>
);

const Tsconfig = ({ path }: { path: string }) => (
  <Box sx={{ minWidth: 0 }}>
    <Typography>{path ? fileName(path) : "<no tsconfig>"}</Typography>
    <Typography variant="body2" color="textSecondary" noWrap>
      {path || (
        <>
          run <InlineCode>tsc</InlineCode> without the{" "}
          <InlineCode>--project</InlineCode> flag
        </>
      )}
    </Typography>
  </Box>
);

const TsconfigField = () => {
  const selected = useSelectedTsconfig();
  const { data: paths } = useTsconfigPaths();
  return (
    <Select
      value={selected.data ?? ""}
      onChange={event => selected.set(event.target.value)}
      displayEmpty
      fullWidth
      renderValue={path => <Tsconfig path={path} />}
      inputProps={{ "aria-label": "tsconfig" }}
    >
      {["", ...(paths ?? [])].map(path => (
        <MenuItem key={path} value={path}>
          <Tsconfig path={path} />
        </MenuItem>
      ))}
    </Select>
  );
};

export const SetupPage = () => {
  const { run } = useRun();
  const { data: projectRoot } = useProjectRoot();
  const { data: flags } = useExtraTscFlags();
  const { hasOutputs } = useHasOutputs();
  const { data: compilerNote } = useCompilerNote();
  const [isFlagsDialogOpen, setIsFlagsDialogOpen] = useState(false);
  const [isExplaining, setIsExplaining] = useState(false);
  // the field shouldn't go away while somebody is typing in it
  const [isFirstRun, setIsFirstRun] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    if (projectRoot !== undefined && !isLoaded) {
      setIsFirstRun(projectRoot === "");
      setIsLoaded(true);
    }
  }, [projectRoot, isLoaded]);

  const explanation = (
    <PrerequisitesDialog
      open={isExplaining}
      onClose={() => setIsExplaining(false)}
    />
  );

  if (!isLoaded) {
    return null;
  }

  if (isFirstRun) {
    return (
      <>
        <FirstRun onExplain={() => setIsExplaining(true)} />
        {projectRoot && (
          <Box sx={{ position: "absolute", right: 32, bottom: 32 }}>
            <Button
              size="large"
              variant="contained"
              onClick={() => setIsFirstRun(false)}
            >
              continue with {fileName(stripPackageJson(projectRoot))}
            </Button>
          </Box>
        )}
        {explanation}
      </>
    );
  }

  return (
    <Page width={980}>
      <Box>
        <Headline>ready to run</Headline>
        <Typography
          color="textSecondary"
          sx={{ mt: 1, fontSize: "1.1rem", maxWidth: 640 }}
        >
          the project is checked once, from scratch. nothing in it changes.
        </Typography>
      </Box>
      <Box sx={{ borderBottom: 1, borderColor: "divider" }}>
        <SetupRow label={<label htmlFor="project">package</label>}>
          <ProjectField />
        </SetupRow>
        <SetupRow label="tsconfig">
          <TsconfigField />
        </SetupRow>
        <SetupRow label="flags">
          <Stack
            direction="row"
            sx={{ gap: 2, alignItems: "center", minHeight: 38 }}
          >
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <InlineCode>{flags || "none"}</InlineCode>
            </Box>
            <Button
              variant="outlined"
              size="small"
              title="customize compiler flags"
              onClick={() => setIsFlagsDialogOpen(true)}
            >
              customize flags
            </Button>
          </Stack>
        </SetupRow>
        {compilerNote && (
          <SetupRow label="compiler">
            <Typography sx={{ maxWidth: 720 }}>
              <WithCode>{lowercaseSentences(compilerNote)}</WithCode>
            </Typography>
          </SetupRow>
        )}
      </Box>
      <Stack
        direction="row"
        sx={{ gap: 3, alignItems: "center", flexWrap: "wrap" }}
      >
        <Button
          variant="contained"
          size="large"
          startIcon={<Insights />}
          title="Ctrl/Cmd + Enter"
          disabled={!projectRoot}
          onClick={run}
          sx={{ fontSize: "1.6rem", px: 5, py: 1.5 }}
        >
          run diagnostics
        </Button>
        <Typography color="textSecondary" sx={{ flex: "1 1 300px" }}>
          a few seconds for a small project, and a few minutes for a huge one.
          here's{" "}
          <Link component="button" onClick={() => setIsExplaining(true)}>
            what your project needs for that
          </Link>
          .
        </Typography>
      </Stack>
      {hasOutputs && (
        <Typography>
          <PageLink to="/start">back to the last run</PageLink>
        </Typography>
      )}
      <CustomizeFlagsDialog
        open={isFlagsDialogOpen}
        onClose={() => setIsFlagsDialogOpen(false)}
      />
      {explanation}
    </Page>
  );
};
