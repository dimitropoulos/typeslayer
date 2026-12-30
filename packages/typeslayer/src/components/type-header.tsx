import { Box, Chip, Stack, Typography } from "@mui/material";
import type { ResolvedType, TypeId } from "@typeslayer/validate";
import {
  useGetResolvedTypeById,
  useTypeDescriptions,
} from "../hooks/tauri-hooks";
import { OpenablePath } from "./openable-path";
import { getHumanReadableName } from "./type-summary";
import { extractPath } from "./utils";

const plural = (count: number, unit: string) =>
  `${count.toLocaleString()} ${unit}${count === 1 ? "" : "s"}`;

/** What it is, in a few words */
export const kindOf = (type: ResolvedType) =>
  type.unionTypes
    ? `union of ${plural(type.unionTypes.length, "member")}`
    : type.intersectionTypes
      ? `intersection of ${plural(type.intersectionTypes.length, "type")}`
      : type.isTuple || (type.typeArguments && type.flags.includes("Object"))
        ? plural(type.typeArguments?.length ?? 0, "type argument")
        : undefined;

export const placeOf = (type: ResolvedType) =>
  type.firstDeclaration ?? type.referenceLocation ?? type.destructuringPattern;

export const useTypeName = (typeId: TypeId | undefined) => {
  const { data: type } = useGetResolvedTypeById(typeId);
  const { data: descriptions } = useTypeDescriptions(
    typeId === undefined ? [] : [typeId],
  );
  const name = getHumanReadableName(type);
  return {
    type,
    hasName: type !== undefined && name !== "<anonymous>",
    name:
      name === "<anonymous>" && typeId !== undefined
        ? (descriptions?.[typeId] ?? name)
        : name,
  };
};

/** The chips, the id and the file of a type */
export const TypeFacts = ({ type }: { type: ResolvedType }) => {
  const place = placeOf(type);
  const kind = kindOf(type);
  return (
    <Stack sx={{ gap: 0.75 }}>
      <Stack
        direction="row"
        sx={{ gap: 1, alignItems: "center", flexWrap: "wrap" }}
      >
        {type.flags.map(flag => (
          <Chip key={flag} label={flag} size="small" />
        ))}
        {type.isTuple && <Chip label="tuple" size="small" />}
        {kind && <Typography color="textSecondary">{kind}</Typography>}
        <Typography color="textSecondary">id {type.id}</Typography>
        {getHumanReadableName(type) === "<anonymous>" && (
          <Typography color="textSecondary">no name of its own</Typography>
        )}
      </Stack>
      {extractPath(type) && place && (
        <Box>
          <OpenablePath
            absolutePath={place.path}
            {...(place.start.line > 0
              ? { line: place.start.line, character: place.start.character }
              : {})}
          />
        </Box>
      )}
    </Stack>
  );
};
