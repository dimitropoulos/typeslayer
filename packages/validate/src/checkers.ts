import { typeRelations } from "./types-json";

/*
 * TypeScript type checks with several "checkers" in parallel, and `--generateTrace` writes a `types_<checkerId>.json`
 * for every one of them. Each of those numbers its types from 1, so a type id only means something along with the
 * checker it's from.
 *
 * These helpers make the outputs look like there was just one checker.
 */

/**
 * The checker that wrote a file, going by its name, or `undefined` if it's not a `types_<checkerId>.json`
 */
export const getCheckerId = (filename: string): number | undefined => {
  const match = /^types_(\d+)\.json$/.exec(filename);
  return match ? Number(match[1]) : undefined;
};

export interface CheckerOutputs {
  /** the (parsed but not validated) contents of every `types_<checkerId>.json`, by checker id */
  typesByChecker: ReadonlyMap<number, unknown>;
  /** the (parsed but not validated) contents of `trace.json` */
  trace: unknown;
}

export interface MergedOutputs {
  /** to be validated by the `typesJsonSchema` */
  types: unknown[];
  /** to be validated by the `traceJsonSchema` */
  trace: unknown[];
}

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const typeIdFields = ["id", ...Object.keys(typeRelations)];

/** The args of a trace event that refer to types */
const traceTypeIdArgs = ["id", "parent", "typeId", "sourceId", "targetId"];

const shiftIds = (value: unknown, offset: number): unknown => {
  if (Array.isArray(value)) {
    return value.map(item => shiftIds(item, offset));
  }
  // leaves the -1 that conditional types use for "not resolved" alone
  return typeof value === "number" && value > 0 ? value + offset : value;
};

const shiftFields = (
  object: JsonObject,
  fields: readonly string[],
  offset: number,
) => {
  const shifted = { ...object };
  for (const field of fields) {
    if (field in shifted) {
      shifted[field] = shiftIds(shifted[field], offset);
    }
  }
  return shifted;
};

/**
 * Renumber the types of all checkers so that the ids are unique (and the same as the position),
 * along with everything in the trace that refers to them.
 */
export const mergeCheckers = ({
  typesByChecker,
  trace,
}: CheckerOutputs): MergedOutputs => {
  if (!Array.isArray(trace)) {
    throw new Error("trace.json is not an array");
  }

  const types: unknown[] = [];
  const offsets = new Map<number, number>();
  let recursionOffset = 0;

  for (const checkerId of [...typesByChecker.keys()].sort((a, b) => a - b)) {
    const checkerTypes = typesByChecker.get(checkerId);
    if (!Array.isArray(checkerTypes)) {
      throw new Error(`types_${checkerId}.json is not an array`);
    }

    const offset = types.length;
    offsets.set(checkerId, offset);

    let maxRecursionId = -1;
    checkerTypes.forEach((type: unknown, index) => {
      if (!isObject(type) || type.id !== index + 1) {
        throw new Error(
          `types_${checkerId}.json doesn't have type ${index + 1} at position ${index + 1}`,
        );
      }
      const shifted = shiftFields(type, typeIdFields, offset);
      if (typeof type.recursionId === "number") {
        maxRecursionId = Math.max(maxRecursionId, type.recursionId);
        shifted.recursionId = type.recursionId + recursionOffset;
      }
      types.push(shifted);
    });
    recursionOffset += maxRecursionId + 1;
  }

  return {
    types,
    trace: trace.map((event: unknown) => {
      if (!isObject(event) || !isObject(event.args)) {
        return event;
      }
      const { checkerId } = event.args;
      const offset =
        typeof checkerId === "number" ? offsets.get(checkerId) : undefined;
      return offset === undefined
        ? event
        : { ...event, args: shiftFields(event.args, traceTypeIdArgs, offset) };
    }),
  };
};
