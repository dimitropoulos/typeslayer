import Autorenew from "@mui/icons-material/Autorenew";
import Description from "@mui/icons-material/Description";
import Download from "@mui/icons-material/Download";
import FileCopy from "@mui/icons-material/FileCopy";
import FileUpload from "@mui/icons-material/FileUpload";
import FolderOpen from "@mui/icons-material/FolderOpen";
import Settings from "@mui/icons-material/Settings";
import VerifiedUser from "@mui/icons-material/VerifiedUser";
import { Alert, Box, Button, Stack } from "@mui/material";
import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { invoke } from "@tauri-apps/api/core";
import { downloadDir } from "@tauri-apps/api/path";
import { open } from "@tauri-apps/plugin-dialog";
import { download } from "@tauri-apps/plugin-upload";
import { ANALYZE_TRACE_FILENAME } from "../../types/analyze-trace";
import {
  CPU_PROFILE_FILENAME,
  TRACE_JSON_FILENAME,
  TYPES_JSON_FILENAME,
} from "@typeslayer/validate";
import { useCallback } from "react";
import { CenterLoader } from "../../components/center-loader";
import { Code } from "../../components/code";
import {
  detectPlatformSlash,
  formatBytesSize,
  serverBaseUrl,
} from "../../components/utils";
import { type ToastData, useToast } from "../../contexts/toast-context";
import {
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
  type TextFileId,
  useOutputFileSizes,
  useTextFiles,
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
} from "../../hooks/tauri-hooks";
import { TYPE_GRAPH_FILENAME } from "../../types/type-graph";
import type { SvgIconComponent } from "@mui/icons-material";
import { CountBadge } from "../../components/count-badge";
import {
  SideNav,
  SideNavGroup,
  SideNavLabel,
  SideNavLink,
  sideNavRowStyles,
} from "../../components/side-nav";

import { Pane } from "./pane";
import { TextFilePane, textFiles } from "./text-file";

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

/** By who makes them */
const groups: {
  title: string;
  outputs?: RawFileKey[];
  texts?: TextFileId[];
}[] = [
  { title: "compiler output", outputs: ["trace", "types", "cpu"] },
  { title: "analysis", outputs: ["analyze", "graph"] },
  { title: "project", texts: ["package-json", "tsconfig-json"] },
  {
    title: "TypeSlayer",
    texts: ["typeslayer-toml", "events-ndjson", "typeslayer-log"],
  },
];

const formatSize = (size: number | null | undefined) =>
  typeof size === "number" ? formatBytesSize(size) : undefined;

const isTextFile = (route: string): route is TextFileId => route in textFiles;

export const RawData = () => {
  const params = useParams({ strict: false });
  const route = (params.fileId as string | undefined) ?? "analyze-trace";
  const { data: fileSizes } = useOutputFileSizes();
  const { data: files } = useTextFiles();

  const selectedOutput = isTextFile(route)
    ? undefined
    : ((Object.keys(RAW_ITEMS) as RawFileKey[]).find(
        id => RAW_ITEMS[id].route === route,
      ) ?? "analyze");

  return (
    <Stack direction="row" sx={{ height: "100%" }}>
      <SideNav label="Raw Data" width={300}>
        {groups.map(({ title, outputs = [], texts = [] }) => (
          <SideNavGroup key={title} title={title}>
            {outputs.map(id => (
              <NavItem
                key={id}
                label={RAW_ITEMS[id].label}
                route={RAW_ITEMS[id].route}
                isActive={selectedOutput === id}
                icon={Description}
                value={formatSize(fileSizes?.[RAW_ITEMS[id].label])}
              />
            ))}
            {texts.map(id => {
              const file = files?.find(file => file.id === id);
              return (
                <NavItem
                  key={id}
                  label={file?.name ?? textFiles[id].name}
                  route={id}
                  isActive={route === id}
                  icon={id === "typeslayer-toml" ? Settings : Description}
                  value={formatSize(file?.size)}
                />
              );
            })}
          </SideNavGroup>
        ))}
      </SideNav>

      {selectedOutput ? (
        <RawDataPane key={selectedOutput} itemKey={selectedOutput} />
      ) : (
        isTextFile(route) && <TextFilePane key={route} id={route} />
      )}
    </Stack>
  );
};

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
    <Pane title={filename} size={fileSize} description={description}>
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
    </Pane>
  );
};
