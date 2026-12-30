import { Box, Button, ButtonBase, Stack, Typography } from "@mui/material";
import { groupIds, groupInfo } from "@typeslayer/analytics";
import { useState } from "react";
import { CenterLoader } from "../../components/center-loader";
import { CountBadge } from "../../components/count-badge";
import {
  SideNav,
  SideNavGroup,
  SideNavLabel,
  sideNavRowStyles,
} from "../../components/side-nav";
import { useKonami } from "../../components/utils";
import { useToast } from "../../contexts/toast-context";
import { Details, LoadingFailed } from "./details";
import { formatNumber } from "./format";
import { getIcon } from "./icons";
import {
  invalidateLeaderboard,
  isHighest,
  useLeaderboard,
  useOwnNumbers,
} from "./use-leaderboard";

const Invalidate = () => {
  const { showToast } = useToast();
  return (
    <Button
      variant="contained"
      sx={{ mt: 2 }}
      onClick={async () => {
        try {
          showToast({
            message: `leaderboard cache invalidated: ${await invalidateLeaderboard()}`,
            severity: "success",
          });
        } catch (error) {
          showToast({
            message: `failed to invalidate leaderboard cache: ${error}`,
            severity: "error",
          });
        }
      }}
    >
      invalidate leaderboard cache
    </Button>
  );
};

export const LeaderboardPage = () => {
  const { data: numbers, isLoading, error } = useLeaderboard();
  const ownNumbers = useOwnNumbers();
  const [selectedId, setSelectedId] = useState("total-types");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [isDebugMode, setIsDebugMode] = useState(false);
  useKonami(() => setIsDebugMode(isOn => !isOn));

  const shownId = hoveredId ?? selectedId;
  const shown = numbers?.find(({ id }) => id === shownId);
  const hasOwn = ownNumbers.size > 0;

  return (
    <Stack direction="row" sx={{ height: "100%" }}>
      <SideNav label="Leaderboard" width={340}>
        <Box sx={{ px: 2 }}>
          <Typography variant="h4" component="h1">
            Leaderboard
          </Typography>
          <Typography variant="body2" color="textSecondary" sx={{ mt: 0.5 }}>
            this started as a joke, but over time it became clear that having
            context on "how big is way too big" is actually tangibly useful.
          </Typography>
          <Typography variant="body2" sx={{ mt: 1 }}>
            {hasOwn
              ? "these are your numbers. the red ones are the highest of all."
              : "these are the highest numbers of all."}
          </Typography>
          {isDebugMode && <Invalidate />}
        </Box>
        {numbers &&
          groupIds.map(groupId => (
            <SideNavGroup key={groupId} title={groupInfo[groupId].label}>
              {numbers
                .filter(number => number.groupId === groupId)
                .map(number => {
                  const { id, label, format, winner } = number;
                  const own = ownNumbers.get(id);
                  const value = hasOwn ? own : winner;
                  const Icon = getIcon(id);
                  return (
                    <ButtonBase
                      key={id}
                      aria-current={id === selectedId ? "true" : undefined}
                      onClick={() => setSelectedId(id)}
                      onMouseEnter={() => setHoveredId(id)}
                      onMouseLeave={() => setHoveredId(null)}
                      sx={{
                        ...sideNavRowStyles,
                        ...(value === 0 && { color: "text.disabled" }),
                      }}
                    >
                      <Icon />
                      <SideNavLabel>{label}</SideNavLabel>
                      {value !== undefined && (
                        <CountBadge
                          isProblem={isHighest(number, own)}
                          title={`the highest of all is ${formatNumber(format, winner)}`}
                        >
                          {formatNumber(format, value)}
                        </CountBadge>
                      )}
                    </ButtonBase>
                  );
                })}
            </SideNavGroup>
          ))}
      </SideNav>
      <Box sx={{ flex: "1 1 0", minWidth: 0, overflowY: "auto" }}>
        {isLoading ? (
          <CenterLoader />
        ) : shown ? (
          <Details number={shown} own={ownNumbers.get(shown.id)} />
        ) : (
          <LoadingFailed error={error} />
        )}
      </Box>
    </Stack>
  );
};
