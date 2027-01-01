import { Box, Stack } from "@mui/material";
import type { LinkKind, NodeStatKind } from "../../types/type-graph";
import { Checkers } from "./checkers";
import { DuplicatePackages } from "./duplicate-packages";
import { HotSpots } from "./hot-spots";
import { LimitFindings } from "./limits";
import { LoadBearing } from "./load-bearing";
import { Origins } from "./origins";
import { isLimit, Sidebar } from "./sidebar";
import { SourceFiles } from "./source-files/source-files";
import { TypeKinds, TypeRelations } from "./trivia";
import { LargestDisplay, LargestTypes, MostUsedTypes } from "./type-rankings";
import { useCategory } from "./use-category";

const Category = () => {
  const { activeCategory } = useCategory();

  if (isLimit(activeCategory)) {
    return <LimitFindings id={activeCategory} />;
  }
  if (activeCategory.startsWith("source_")) {
    const kind = activeCategory.replace("source_", "") as NodeStatKind;
    return <LargestTypes key={kind} kind={kind} />;
  }
  if (activeCategory.startsWith("target_")) {
    const kind = activeCategory.replace("target_", "") as LinkKind;
    return <MostUsedTypes key={kind} kind={kind} />;
  }
  switch (activeCategory) {
    case "perf_hotSpots":
      return <HotSpots />;
    case "types_origins":
      return <Origins />;
    case "perf_checkers":
      return <Checkers />;
    case "types_loadBearing":
      return <LoadBearing />;
    case "bundle_duplicatePackages":
      return <DuplicatePackages />;
    case "trivia_sourceFiles":
      return <SourceFiles />;
    case "trivia_typeKinds":
      return <TypeKinds />;
    case "trivia_relations":
      return <TypeRelations />;
    case "trivia_largestDisplay":
      return <LargestDisplay />;
    default:
      throw new Error(`Unknown category: ${activeCategory}`);
  }
};

export const Findings = () => (
  <Stack direction="row" sx={{ height: "100%" }}>
    <Sidebar />
    <Box sx={{ flexGrow: 1, minWidth: 0, height: "100%" }}>
      <Category />
    </Box>
  </Stack>
);
