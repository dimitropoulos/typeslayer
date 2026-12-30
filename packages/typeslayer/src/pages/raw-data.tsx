import Autorenew from "@mui/icons-material/Autorenew";
import Description from "@mui/icons-material/Description";
import Download from "@mui/icons-material/Download";
import FileCopy from "@mui/icons-material/FileCopy";
import FileUpload from "@mui/icons-material/FileUpload";
import FolderOpen from "@mui/icons-material/FolderOpen";
import VerifiedUser from "@mui/icons-material/VerifiedUser";
import { Alert, Box, Button, Stack, Typography } from "@mui/material";
import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { invoke } from "@tauri-apps/api/core";
import { downloadDir } from "@tauri-apps/api/path";
import { open } from "@tauri-apps/plugin-dialog";
import { download } from "@tauri-apps/plugin-upload";
import { ANALYZE_TRACE_FILENAME } from "../types/analyze-trace";
import { codeStyles, Headline } from "@typeslayer/common";
import {
  CPU_PROFILE_FILENAME,
  TRACE_JSON_FILENAME,
  TYPES_JSON_FILENAME,
} from "@typeslayer/validate";
import { useCallback, useMemo } from "react";
import { CenterLoader } from "../components/center-loader";
import { Code } from "../components/code";
import {
  detectPlatformSlash,
  formatBytesSize,
  serverBaseUrl,
} from "../components/utils";
import { type ToastData, useToast } from "../contexts/toast-context";
import {
  useCompilationFiles,
  useDataDir,
  useGenerateAnalyzeTrace,
  useGenerateCpuProfile,
  useGenerateTrace,
  useGenerateTypeGraph,
  useGetAnalyzeTracePreview,
  useGetCpuProfilePreview,
  useGetTraceJsonPreview,
  useGetTypeGraphPreview,
  useGetTypesJsonPreview,
  useOutputFileSizes,
  useUploadAnalyzeTrace,
  useUploadCpuProfile,
  useUploadTrace,
  useUploadTypeGraph,
  useUploadTypes,
  useValidateAnalyzeTrace,
  useValidateCpuProfile,
  useValidateTraceJson,
  useValidateTypeGraph,
  useValidateTypesJson,
} from "../hooks/tauri-hooks";
import { TYPE_GRAPH_FILENAME } from "../types/type-graph";
import type { SvgIconComponent } from "@mui/icons-material";
import FormatListNumbered from "@mui/icons-material/FormatListNumbered";
import { CountBadge } from "../components/count-badge";
import {
  SideNav,
  SideNavGroup,
  SideNavLabel,
  SideNavLink,
  sideNavRowStyles,
} from "../components/side-nav";
import { tableStyles } from "../components/table-styles";
import { OpenablePath } from "../components/openable-path";

type RawFileKey = "analyze" | "trace" | "types" | "cpu" | "graph";

const RAW_ITEMS: Record<
  RawFileKey,
  {
    route: string;
    label: string;
    description: string;
    usePreview: () => UseQueryResult<string, Error>;
    useValidate: () => UseMutationResult<void, Error, void, unknown>;
    useRegenerate: () => UseMutationResult<unknown, Error, void, unknown>;
    useUpload: () => UseMutationResult<unknown, Error, string, unknown>;
  }
> = {
  analyze: {
    route: "analyze-trace",
    label: ANALYZE_TRACE_FILENAME,
    description:
      "summary insights extracted from trace.json, including hotspots and duplicate packages.",
    usePreview: useGetAnalyzeTracePreview,
    useValidate: useValidateAnalyzeTrace,
    useRegenerate: useGenerateAnalyzeTrace,
    useUpload: useUploadAnalyzeTrace,
  },

  trace: {
    route: "trace-json",
    label: TRACE_JSON_FILENAME,
    description:
      "raw event trace emitted by the TypeScript compiler during type checking.",
    usePreview: useGetTraceJsonPreview,
    useValidate: useValidateTraceJson,
    useRegenerate: useGenerateTrace,
    useUpload: useUploadTrace,
  },

  types: {
    route: "types-json",
    label: TYPES_JSON_FILENAME,
    description: "resolved types catalog containing metadata for each type id.",
    usePreview: useGetTypesJsonPreview,
    useValidate: useValidateTypesJson,
    useRegenerate: useGenerateTrace,
    useUpload: useUploadTypes,
  },

  cpu: {
    route: "tsc-cpuprofile",
    label: CPU_PROFILE_FILENAME,
    description: "CPU profile generated during the TypeScript compilation run.",
    usePreview: useGetCpuProfilePreview,
    useValidate: useValidateCpuProfile,
    useRegenerate: useGenerateCpuProfile,
    useUpload: useUploadCpuProfile,
  },

  graph: {
    route: "type-graph",
    label: TYPE_GRAPH_FILENAME,
    description:
      "type graph representing relationships between types in the TypeScript project.",
    usePreview: useGetTypeGraphPreview,
    useValidate: useValidateTypeGraph,
    useRegenerate: useGenerateTypeGraph,
    useUpload: useUploadTypeGraph,
  },
};

type CompilationStatsKey = "compilationFiles";

const COMPILATION_STATS_ITEMS = {
  compilationFiles: {
    route: "compilation-files",
    label: "Source Files",
    description:
      "list of source files included in the compilation, in the order TypeScript parsed them.",
  },
};

type PathKey = RawFileKey | CompilationStatsKey;

const NavItem = ({
  label,
  route,
  value,
  isActive,
  icon: Icon,
}: {
  label: string;
  route: string;
  value: string | undefined;
  isActive: boolean;
  icon: SvgIconComponent;
}) => (
  <SideNavLink
    to="/raw-data/$fileId"
    params={{ fileId: route }}
    aria-current={isActive ? "page" : undefined}
    sx={sideNavRowStyles}
  >
    <Icon />
    <SideNavLabel>{label}</SideNavLabel>
    {value !== undefined && <CountBadge>{value}</CountBadge>}
  </SideNavLink>
);

export const RawData = () => {
  const params = useParams({ strict: false });
  const child = (params.fileId as string | undefined) ?? "analyze-trace";
  const { data: fileSizes } = useOutputFileSizes();
  const { data: compilationFiles } = useCompilationFiles();

  const selectedId: PathKey = useMemo(() => {
    const entry = Object.entries({
      ...RAW_ITEMS,
      ...COMPILATION_STATS_ITEMS,
    }).find(([, v]) => v.route === child);
    return (entry?.[0] as PathKey) ?? "analyze";
  }, [child]);

  return (
    <Stack direction="row" sx={{ height: "100%" }}>
      <SideNav label="Raw Data" width={300}>
        <SideNavGroup title="Raw Data Files">
          {(Object.keys(RAW_ITEMS) as RawFileKey[]).map(id => (
            <NavItem
              key={id}
              label={RAW_ITEMS[id].label}
              route={RAW_ITEMS[id].route}
              isActive={selectedId === id}
              icon={Description}
              value={
                fileSizes?.[RAW_ITEMS[id].label] === undefined
                  ? undefined
                  : formatBytesSize(fileSizes[RAW_ITEMS[id].label])
              }
            />
          ))}
        </SideNavGroup>
        <SideNavGroup title="Compilation Stats">
          {(Object.keys(COMPILATION_STATS_ITEMS) as CompilationStatsKey[]).map(
            id => (
              <NavItem
                key={id}
                label={COMPILATION_STATS_ITEMS[id].label}
                route={COMPILATION_STATS_ITEMS[id].route}
                isActive={selectedId === id}
                icon={FormatListNumbered}
                value={compilationFiles?.length.toLocaleString()}
              />
            ),
          )}
        </SideNavGroup>
      </SideNav>

      {Object.keys(RAW_ITEMS).includes(selectedId) ? (
        <RawDataPane key={selectedId} itemKey={selectedId as RawFileKey} />
      ) : null}

      {selectedId === "compilationFiles" ? <CompilationFilesPane /> : null}
    </Stack>
  );
};

const Title = ({
  title,
  size,
  children,
}: {
  title: string;
  size: string | undefined;
  children: string;
}) => (
  <Box>
    <Stack direction="row" sx={{ alignItems: "baseline", gap: 2 }}>
      <Headline variant="h2">{title}</Headline>
      {size && <Typography color="textSecondary">{size}</Typography>}
    </Stack>
    <Typography color="textSecondary" sx={{ mt: 0.5 }}>
      {children}
    </Typography>
  </Box>
);

const RawDataPane = ({ itemKey }: { itemKey: RawFileKey }) => {
  const {
    label: filename,
    description,
    useValidate,
    useRegenerate,
    useUpload,
    usePreview,
  } = RAW_ITEMS[itemKey];
  const { mutateAsync: regenerate, isPending: isRegenerating } =
    useRegenerate();
  const { mutateAsync: upload, isPending: isUploading } = useUpload();
  const { data: preview, isLoading: previewIsLoading } = usePreview();
  const { data: fileSizes } = useOutputFileSizes();
  const validate = useValidate();
  const { showToast: showToastOriginal } = useToast();
  const showToast = useCallback(
    (toastData: ToastData) => {
      showToastOriginal({
        ...toastData,
        anchorOrigin: { vertical: "top", horizontal: "center" },
      });
    },
    [showToastOriginal],
  );
  const dataDir = useDataDir();

  const onCopy = useCallback(async () => {
    if (!preview) {
      return;
    }
    try {
      await navigator.clipboard.writeText(preview);
      showToast({
        message: "copied to clipboard",
        severity: "success",
      });
    } catch {
      showToast({ message: "copy failed", severity: "error" });
    }
  }, [preview, showToast]);

  const onDownload = useCallback(async () => {
    try {
      const base = await downloadDir();
      const platformSlash = detectPlatformSlash();
      const dest = `${base}${base.endsWith(platformSlash) ? "" : platformSlash}${filename}`;
      const url = `${serverBaseUrl}/outputs/${filename}`;
      await download(url, dest);

      const handleOpenFile = async () => {
        try {
          await invoke<void>("open_file", { path: dest });
        } catch {
          showToast({ message: "failed to open file", severity: "error" });
        }
      };

      showToast({
        message: `downloaded to: ${dest}`,
        severity: "success",
        action: {
          label: "open",
          icon: <FolderOpen />,
          onClick: handleOpenFile,
        },
      });
    } catch {
      showToast({ message: "download failed", severity: "error" });
    }
  }, [filename, showToast]);

  const onValidate = useCallback(async () => {
    try {
      await validate.mutateAsync();
      showToast({ message: "verified: OK", severity: "success" });
    } catch (error) {
      showToast({ message: "it isn't valid", severity: "error" });
      console.error(error);
    }
  }, [validate, showToast]);

  const fileSize = fileSizes ? fileSizes[filename] : null;

  const uploadFile = useCallback(async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: filename,
            extensions: [filename.split(".").at(-1) ?? "json"],
          },
        ],
      });
      if (!selected || Array.isArray(selected)) {
        return;
      }
      await upload(selected);
      showToast({ message: `uploaded: ${selected}`, severity: "success" });
    } catch {
      showToast({ message: "upload failed", severity: "error" });
    }
  }, [upload, showToast, filename]);

  const absolutePath = `${dataDir.data ?? ""}/outputs/${filename}`;

  const onCopyPath = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(absolutePath);
      showToast({
        message: `path copied to clipboard: ${absolutePath}`,
        severity: "success",
      });
    } catch {
      showToast({ message: "copy path failed", severity: "error" });
    }
  }, [absolutePath, showToast]);

  const onOpenFile = useCallback(async () => {
    try {
      await invoke<void>("open_file", { path: absolutePath });
    } catch {
      showToast({ message: "failed to open file", severity: "error" });
    }
  }, [absolutePath, showToast]);

  return (
    <Stack
      sx={{
        gap: 2.5,
        flex: "1 1 0",
        minWidth: 0,
        px: 5,
        py: 4,
        overflowY: "auto",
      }}
    >
      <Title
        title={filename}
        size={fileSize ? `${fileSize.toLocaleString()} bytes` : undefined}
      >
        {description}
      </Title>

      <Stack sx={{ gap: 1, flexDirection: "row", flexWrap: "wrap" }}>
        <Button
          variant="outlined"
          onClick={onValidate}
          startIcon={<VerifiedUser />}
          loading={validate.isPending}
        >
          validate
        </Button>

        <Button
          variant="outlined"
          onClick={() => regenerate()}
          startIcon={<Autorenew />}
          loading={isRegenerating}
        >
          regenerate
        </Button>

        <Button variant="outlined" onClick={onCopy} startIcon={<FileCopy />}>
          copy contents
        </Button>

        <Button
          variant="outlined"
          onClick={onDownload}
          startIcon={<Download />}
        >
          download
        </Button>

        <Button
          variant="outlined"
          onClick={uploadFile}
          startIcon={<FileUpload />}
          loading={isUploading}
        >
          upload
        </Button>

        <Button
          variant="outlined"
          onClick={onCopyPath}
          startIcon={<FileCopy />}
        >
          copy path
        </Button>

        <Button
          variant="outlined"
          onClick={onOpenFile}
          startIcon={<FolderOpen />}
        >
          open file
        </Button>
      </Stack>

      {previewIsLoading ? (
        <Box
          sx={{
            backgroundColor: "background.paper",
          }}
        >
          <CenterLoader />
        </Box>
      ) : preview && typeof preview === "string" ? (
        <Code
          value={preview}
          openableFilename
          maxSize={1024 * 100 - 1}
          fileName={absolutePath}
        />
      ) : (
        <Alert severity="error">file not found.</Alert>
      )}
    </Stack>
  );
};

const CompilationFilesPane = () => {
  const { data: compilationFiles } = useCompilationFiles();
  const { label, description } = COMPILATION_STATS_ITEMS.compilationFiles;

  return (
    <Stack
      sx={{
        gap: 2.5,
        flex: "1 1 0",
        minWidth: 0,
        px: 5,
        py: 4,
        overflowY: "auto",
      }}
    >
      <Title
        title={label}
        size={
          compilationFiles
            ? `${compilationFiles.length.toLocaleString()} files`
            : undefined
        }
      >
        {description}
      </Title>
      <Box component="table" sx={tableStyles}>
        <tbody>
          {compilationFiles?.map((path, index) => (
            <Box
              component="tr"
              key={path}
              sx={{
                contentVisibility: "auto",
                containIntrinsicSize: "auto 34px",
              }}
            >
              <Box
                component="td"
                className="number"
                sx={{ width: 70, color: "text.secondary" }}
              >
                {(index + 1).toLocaleString()}
              </Box>
              <td>
                <OpenablePath
                  absolutePath={path}
                  propertyTextStyle={{
                    ...codeStyles,
                    fontSize: "0.85rem",
                    color: "text.primary",
                    mt: 0,
                  }}
                />
              </td>
            </Box>
          ))}
        </tbody>
      </Box>
    </Stack>
  );
};
