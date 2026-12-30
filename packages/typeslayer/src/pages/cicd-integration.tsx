import { useNavigate, useParams } from "@tanstack/react-router";
import {
  CiGitHub,
  CiGitLab,
  CiIntroduction,
  CiLimits,
  CiPackageJson,
} from "@typeslayer/docs";
import { TabsPage } from "../components/tabs-page";

const tabs = [
  { label: "GitHub", key: "github" },
  { label: "GitLab", key: "gitlab" },
  { label: "package.json", key: "package-json" },
  { label: "limits", key: "limits" },
] as const;

export const CiCdIntegration = () => {
  const navigate = useNavigate();
  const params = useParams({ from: "/cicd-integration/$tab" as const });
  const { key: selected } =
    tabs.find(({ key }) => key === params.tab) ?? tabs[0];

  return (
    <TabsPage
      title="CI/CD Integration"
      lead={<CiIntroduction />}
      tabs={[...tabs]}
      selected={selected}
      onSelect={tab =>
        navigate({ to: "/cicd-integration/$tab", params: { tab } })
      }
    >
      {selected === "github" && <CiGitHub />}
      {selected === "gitlab" && <CiGitLab />}
      {selected === "package-json" && <CiPackageJson />}
      {selected === "limits" && <CiLimits />}
    </TabsPage>
  );
};
