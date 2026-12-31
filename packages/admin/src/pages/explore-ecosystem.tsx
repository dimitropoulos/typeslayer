import {
  Box,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import type { EcosystemStats } from "../../shared/api";
import { BarList } from "../components/bar-list";
import { Grid, Page, Panel, QueryView, RangePicker } from "../components/page";
import { StatTile, StatTiles } from "../components/stats";
import { useStats } from "../hooks";
import { formatNumber, formatShare } from "../utils";

const ByTypeScript = ({ typescript }: Pick<EcosystemStats, "typescript">) =>
  typescript.length === 0 ? (
    <Typography color="textSecondary">
      nothing yet: TypeSlayer sends the version since 0.4.0.
    </Typography>
  ) : (
    <Box sx={{ overflowX: "auto" }}>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>TypeScript</TableCell>
            <TableCell align="right">projects</TableCell>
            <TableCell align="right">hit a limit</TableCell>
            <TableCell align="right">have hotspots</TableCell>
            <TableCell align="right">have duplicates</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {typescript.map(
            ({
              version,
              projects,
              withLimit,
              withHotspots,
              withDuplicates,
            }) => (
              <TableRow key={version}>
                <TableCell component="th" scope="row">
                  {version}
                </TableCell>
                <TableCell align="right">{formatNumber(projects)}</TableCell>
                {[withLimit, withHotspots, withDuplicates].map(
                  (count, index) => (
                    <TableCell key={index} align="right">
                      {formatShare(count, projects)}
                    </TableCell>
                  ),
                )}
              </TableRow>
            ),
          )}
        </TableBody>
      </Table>
    </Box>
  );

export const ExploreEcosystemPage = () => (
  <Page title="What's slow out there" actions={<RangePicker />}>
    <QueryView query={useStats("ecosystem")}>
      {({
        projects,
        withLimit,
        withHotspots,
        withDuplicates,
        limits,
        withNames,
        duplicatePackages,
        packages,
        typescript,
      }) => (
        <>
          <StatTiles>
            <StatTile
              label="projects"
              value={formatNumber(projects)}
              note="each one counts once, with its last trace"
            />
            <StatTile
              label="hit a limit"
              value={formatShare(withLimit, projects)}
              note={`${formatNumber(withLimit)} projects`}
            />
            <StatTile
              label="have hotspots"
              value={formatShare(withHotspots, projects)}
              note={`${formatNumber(withHotspots)} projects`}
            />
            <StatTile
              label="have duplicate packages"
              value={formatShare(withDuplicates, projects)}
              note={`${formatNumber(withDuplicates)} projects`}
            />
          </StatTiles>
          <Grid>
            <Panel
              title="limits that were hit"
              note="how many projects ran into each of them. recursiveTypeRelatedTo is normal, so the number above leaves it out."
            >
              <BarList total={projects} items={limits} />
            </Panel>
            <Panel title="by version of TypeScript">
              <ByTypeScript typescript={typescript} />
            </Panel>
            <Panel
              title="in there more than once"
              note={`in how many of the ${formatNumber(withNames)} projects with names of packages. only well-known public ones are ever sent.`}
            >
              <BarList total={withNames} items={duplicatePackages} limit={20} />
            </Panel>
            <Panel
              title="packages that make the most types"
              note="in how many projects they're one of the ten largest, and how much of all types that usually is."
            >
              <BarList
                total={withNames}
                limit={25}
                items={packages.map(({ name, projects, share }) => ({
                  label: name,
                  count: projects,
                  content: (
                    <>
                      {name}{" "}
                      <Typography
                        component="span"
                        variant="body2"
                        color="textSecondary"
                      >
                        {formatShare(share, 1)} of the types
                      </Typography>
                    </>
                  ),
                }))}
              />
            </Panel>
          </Grid>
        </>
      )}
    </QueryView>
  </Page>
);
