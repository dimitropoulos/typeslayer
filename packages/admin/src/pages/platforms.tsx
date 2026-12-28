import type { ReactNode } from "react";
import type { Tally } from "../../shared/api";
import { BarList } from "../components/bar-list";
import { Panel } from "../components/page";
import { detectPlatform } from "../components/platform-detection";

/** Different platform strings can have the same label, for example two versions of macOS 26 */
export const groupPlatforms = (
  platforms: Tally[],
  labelOf: (platform: ReturnType<typeof detectPlatform>) => string,
  withIcon: boolean,
) => {
  const groups = new Map<string, Tally & { icon?: ReactNode }>();
  for (const { label: raw, count } of platforms) {
    const platform = detectPlatform(raw);
    const label = labelOf(platform);
    const group = groups.get(label);
    if (group) {
      group.count += count;
    } else {
      groups.set(label, {
        label,
        count,
        ...(withIcon && { icon: platform.icon }),
      });
    }
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
};

export const PlatformsPanel = ({
  projects,
  platforms,
}: {
  projects: number;
  platforms: Tally[];
}) => (
  <Panel
    title="Operating systems"
    note="Each project counts once, with its latest launch."
  >
    <BarList
      total={projects}
      items={groupPlatforms(
        platforms,
        platform => platform.operatingSystem,
        false,
      )}
    />
  </Panel>
);
