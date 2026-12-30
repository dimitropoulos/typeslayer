import { Box, Stack, Tab, Tabs, Typography } from "@mui/material";
import { useNavigate, useParams } from "@tanstack/react-router";
import {
  CiGitHub,
  CiGitLab,
  CiIntroduction,
  CiLimits,
  CiPackageJson,
} from "@typeslayer/docs";
import type { SyntheticEvent } from "react";

const tabDefinitions = [
  { label: "GitHub", key: "github" },
  { label: "GitLab", key: "gitlab" },
  { label: "package.json", key: "package-json" },
  { label: "limits", key: "limits" },
];

export const CiCdIntegration = () => {
  const navigate = useNavigate();
  const params = useParams({ from: "/cicd-integration/$tab" as const });
  const currentTabIndex = tabDefinitions.findIndex(t => t.key === params.tab);
  const tabIndex = currentTabIndex >= 0 ? currentTabIndex : 0;
  const currentTab = tabDefinitions[tabIndex].key;

  const handleTabChange = (_event: SyntheticEvent, newValue: number) => {
    navigate({ to: `/cicd-integration/${tabDefinitions[newValue].key}` });
  };

  return (
    <Box sx={{ overflow: "auto", p: 4, height: "100%" }}>
      <Stack sx={{ gap: 2, maxWidth: "900px" }}>
        <Typography variant="h2">CI/CD Integration</Typography>
        <CiIntroduction />

        <Tabs
          value={tabIndex}
          onChange={handleTabChange}
          aria-label="CI/CD tabs"
          sx={{ borderBottom: 1, borderColor: "divider" }}
        >
          {tabDefinitions.map(({ key, label }) => (
            <Tab key={key} label={label} />
          ))}
        </Tabs>

        {currentTab === "github" && <CiGitHub />}
        {currentTab === "gitlab" && <CiGitLab />}
        {currentTab === "package-json" && <CiPackageJson />}
        {currentTab === "limits" && <CiLimits />}
      </Stack>
    </Box>
  );
};
