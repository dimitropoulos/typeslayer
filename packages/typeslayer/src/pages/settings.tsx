import HelpOutline from "@mui/icons-material/HelpOutlineOutlined";
import {
  Box,
  Button,
  IconButton,
  MenuItem,
  Popover,
  Select,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import { invoke } from "@tauri-apps/api/core";
import { CellText, codeStyles, Headline, InlineCode } from "@typeslayer/common";
import { type ReactNode, type SyntheticEvent, useState } from "react";
import { Code } from "../components/code";
import { Page } from "../components/page";
import { tableStyles } from "../components/table-styles";
import { detectPlatformSlash, stripPackageJson } from "../components/utils";
import {
  type AnalyticsConsentResult,
  useAnalyticsConsent,
  useAvailableEditors,
  useFindingsLimit,
  useDataDir,
  useMaxNodes,
  usePreferEditorOpen,
  usePreferredEditor,
  useProjectRoot,
  useRelativePaths,
  useVersion,
} from "../hooks/tauri-hooks";

const limitNodes = [
  { label: `I'm too young to die`, value: 500_000 },
  { label: "Hey, not too rough", value: 1_000_000 },
  { label: "Hurt me plenty", value: 1_500_000 },
  { label: "Ultra-Violence", value: 2_000_000 },
  { label: "Nightmare!", value: 5_000_000 },
] as const;

const findingsLimitOptions = [
  { label: "I'm on a Chromebook", value: 25 },
  { label: "Focused but deadly", value: 50 },
  { label: "Usually this is fine", value: 100 },
  { label: "I promise not to complain it's slowww", value: 250 },
  { label: "I use Arch, btw", value: 500 },
  { label: "Completionist", value: 1_000 },
] as const;

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <Box component="section">
    <Typography
      variant="h4"
      component="h2"
      sx={{ pb: 1, borderBottom: 1, borderColor: "divider" }}
    >
      {title}
    </Typography>
    {children}
  </Box>
);

/** What it is and does, and at the right where you change it */
const Setting = ({
  title,
  control,
  children,
}: {
  title: string;
  control: ReactNode;
  children?: ReactNode;
}) => (
  <Stack
    direction="row"
    sx={{
      gap: 4,
      py: 2,
      alignItems: "flex-start",
      justifyContent: "space-between",
      borderBottom: 1,
      borderColor: "divider",
    }}
  >
    <Box sx={{ minWidth: 0, maxWidth: 640 }}>
      <Typography component="h3" sx={{ fontWeight: 600 }}>
        {title}
      </Typography>
      <Stack sx={{ gap: 1, color: "text.secondary" }}>{children}</Stack>
    </Box>
    <Box sx={{ flexShrink: 0 }}>{control}</Box>
  </Stack>
);

/** One of the numbers that have a name, or any other that somebody has written into the configuration */
const NumberSelect = ({
  label,
  unit,
  value,
  options,
  onChange,
}: {
  label: string;
  unit: string;
  value: number | undefined;
  options: readonly { label: string; value: number }[];
  onChange: (value: number) => void;
}) => (
  <Select
    size="small"
    value={value ?? ""}
    onChange={({ target }) => onChange(Number(target.value))}
    disabled={value === undefined}
    inputProps={{ "aria-label": label }}
    renderValue={value => `${value.toLocaleString()} ${unit}`}
    sx={{ width: 220 }}
  >
    {[
      ...options,
      ...(value === undefined || options.some(option => option.value === value)
        ? []
        : [{ label: "your own", value }]),
    ].map(({ label, value }) => (
      <MenuItem key={value} value={value}>
        <div>
          {label}
          <Typography variant="body2" color="textSecondary">
            {value.toLocaleString()} {unit}
          </Typography>
        </div>
      </MenuItem>
    ))}
  </Select>
);

const RelativePathsExample = () => {
  const { data: projectRoot } = useProjectRoot();
  const slash = detectPlatformSlash();
  const directory = stripPackageJson(projectRoot ?? "");
  const root = directory.endsWith(slash) ? directory : `${directory}${slash}`;
  return (
    <div>
      so <InlineCode primary>{root}</InlineCode>
      <InlineCode>src{slash}index.ts</InlineCode> is{" "}
      <InlineCode>
        .{slash}src{slash}index.ts
      </InlineCode>
    </div>
  );
};

export const SettingsPage = () => {
  const relativePaths = useRelativePaths();
  const preferEditorOpen = usePreferEditorOpen();
  const analyticsConsent = useAnalyticsConsent();
  const { data: editors = [] } = useAvailableEditors();
  const preferredEditor = usePreferredEditor();
  const { data: dataDir, isLoading: isDataDirLoading } = useDataDir();
  const { data: maxNodes, set: setMaxNodes } = useMaxNodes();
  const { data: findingsLimit, set: setFindingsLimit } = useFindingsLimit();
  const { data: version } = useVersion();

  return (
    <Page width={980}>
      <Stack
        direction="row"
        sx={{ alignItems: "baseline", justifyContent: "space-between" }}
      >
        <Headline variant="h2">Settings</Headline>
        <Typography color="textSecondary">v{version}</Typography>
      </Stack>

      <Group title="files">
        <Setting
          title="relative paths"
          control={
            <Switch
              checked={relativePaths.data ?? false}
              onChange={(_, isChecked) => relativePaths.set(isChecked)}
              disabled={relativePaths.isLoading}
              slotProps={{ input: { "aria-label": "relative paths" } }}
            />
          }
        >
          when enabled, any paths that match the root of your project will be
          trimmed.
          <RelativePathsExample />
        </Setting>
        <Setting
          title="open in editor"
          control={
            <Switch
              checked={preferEditorOpen.data ?? false}
              onChange={(_, isChecked) => preferEditorOpen.set(isChecked)}
              disabled={preferEditorOpen.isLoading}
              slotProps={{ input: { "aria-label": "open in editor" } }}
            />
          }
        >
          when enabled, file open actions try your preferred editor.
        </Setting>
        {preferEditorOpen.data && editors.length > 0 && (
          <Setting
            title="preferred editor"
            control={
              <Select
                size="small"
                value={preferredEditor.data ?? ""}
                onChange={({ target }) => preferredEditor.set(target.value)}
                disabled={preferredEditor.isLoading}
                inputProps={{ "aria-label": "preferred editor" }}
                renderValue={value =>
                  editors.find(([command]) => command === value)?.[1] ?? value
                }
                sx={{ width: 220 }}
              >
                {editors.map(([command, label]) => (
                  <MenuItem key={command} value={command}>
                    <div>
                      {label}
                      <Typography
                        variant="body2"
                        color="textSecondary"
                        sx={codeStyles}
                      >
                        {command}
                      </Typography>
                    </div>
                  </MenuItem>
                ))}
              </Select>
            }
          />
        )}
        <Setting
          title="data directory"
          control={
            <Button
              size="small"
              variant="outlined"
              disabled={!dataDir}
              onClick={() => invoke<void>("open_file", { path: dataDir })}
            >
              open
            </Button>
          }
        >
          TypeSlayer stores its data in the following directory:
          <div>
            <InlineCode primary>
              {isDataDirLoading ? "loading..." : dataDir || "not set"}
            </InlineCode>
          </div>
        </Setting>
      </Group>

      <Group title="limits">
        <Setting
          title="max nodes in the Type Graph"
          control={
            <NumberSelect
              label="max nodes"
              unit="nodes"
              value={maxNodes}
              options={limitNodes}
              onChange={setMaxNodes}
            />
          }
        >
          <div>
            some of you nerds have {(3_000).toLocaleString()}-package-monorepos
            that need 60 GiB of ram to typecheck, producing multi-GiB{" "}
            <InlineCode>trace.json</InlineCode> files.... and you act surprised
            when you get 0.005fps when rendering the graph.
          </div>
          <div>
            TypeSlayer uses WebGL to render the Type Graph, but even then some
            of you have more nodes than there are polygons in a frame of GTA6.{" "}
            <em>there are limits</em>, here.
          </div>
        </Setting>
        <Setting
          title="findings limit"
          control={
            <NumberSelect
              label="findings limit"
              unit="entries"
              value={findingsLimit}
              options={findingsLimitOptions}
              onChange={setFindingsLimit}
            />
          }
        >
          controls how many entries every list of the Findings has. a higher
          value means more results but heavier payloads.
        </Setting>
      </Group>

      <Group title="analytics">
        <Stack sx={{ gap: 1, py: 2, maxWidth: 760, color: "text.secondary" }}>
          <div>
            TypeSlayer collects anonymous usage data. you can control which
            events you consent to share (and see exactly what information each
            event has).
          </div>
          <div>you can think of these in two categories:</div>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            <li>
              <em>something went right</em>: it's hella cool of you to leave
              these on
            </li>
            <li>
              <em>something went wrong</em>: pwetty pwease keep these on so I
              can fix things
            </li>
          </Box>
        </Stack>
        {analyticsConsent.data && (
          <AnalyticsConsentTable
            consents={analyticsConsent.data}
            isLoading={analyticsConsent.isLoading}
            set={analyticsConsent.set}
          />
        )}
      </Group>
    </Page>
  );
};

const AnalyticsConsentTable = ({
  consents,
  isLoading,
  set,
}: {
  consents: AnalyticsConsentResult;
  isLoading: boolean;
  set: (args: { eventId: string; consent: boolean }) => Promise<void>;
}) => (
  <Box component="table" sx={tableStyles}>
    <thead>
      <tr>
        <th>event</th>
        <th>when it went right</th>
        <th>when it went wrong</th>
      </tr>
    </thead>
    <tbody>
      {consents.map(([description, ...events]) => (
        <tr key={description}>
          <td>
            <CellText>{description}</CellText>
          </td>
          {events.map(event => (
            <Box component="td" key={event.id} sx={{ width: 190 }}>
              <AnalyticsSetting
                id={event.id}
                description={event.description}
                jsonExample={event.jsonExample}
                enabled={event.enabled}
                onChange={() =>
                  set({ eventId: event.id, consent: !event.enabled })
                }
                isLoading={isLoading}
              />
            </Box>
          ))}
        </tr>
      ))}
    </tbody>
  </Box>
);

const AnalyticsSetting = ({
  id,
  description,
  jsonExample,
  enabled,
  onChange,
  isLoading,
}: {
  id: string;
  description: string;
  jsonExample: string;
  enabled: boolean;
  onChange: () => Promise<void>;
  isLoading?: boolean;
}) => {
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  const handlePopoverOpen = (event: SyntheticEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
  };

  const handlePopoverClose = () => {
    setAnchorEl(null);
  };

  const open = Boolean(anchorEl);

  return (
    <Stack
      key={id}
      direction="row"
      sx={{
        alignItems: "center",
      }}
    >
      <Switch
        checked={enabled}
        onChange={onChange}
        disabled={isLoading}
        slotProps={{ input: { "aria-label": description } }}
      />
      <IconButton
        size="small"
        aria-label={`example: ${description}`}
        onMouseEnter={handlePopoverOpen}
        onMouseLeave={handlePopoverClose}
        onFocus={handlePopoverOpen}
        onBlur={handlePopoverClose}
      >
        <HelpOutline />
      </IconButton>
      <Popover
        sx={{ pointerEvents: "none", ml: 1 }}
        open={open}
        anchorEl={anchorEl}
        anchorOrigin={{
          vertical: "center",
          horizontal: "right",
        }}
        transformOrigin={{
          vertical: "center",
          horizontal: "left",
        }}
        onClose={handlePopoverClose}
        disableRestoreFocus
      >
        <Code
          hideFileNameIcon
          fileName={`example: ${description}`}
          hideCopyButton
          value={JSON.stringify(JSON.parse(jsonExample), null, 2)}
          lang="json"
          sx={{
            fontSize: "0.7em",
          }}
        />
      </Popover>
    </Stack>
  );
};
