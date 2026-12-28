import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getCheckerId, mergeCheckers } from "./checkers";
import { traceJsonSchema } from "./trace-json";
import { typeRelations, typesJsonSchema } from "./types-json";

const compareTypes = (checkerId: number, sourceId: number, targetId: number) =>
  ({
    pid: 1,
    tid: checkerId + 2,
    ts: 1,
    dur: 1,
    ph: "X",
    cat: "checkTypes",
    name: "structuredTypeRelatedTo",
    args: { checkerId, sourceId, targetId },
  }) as const;

describe("getCheckerId", () => {
  it.each([
    ["types_0.json", 0],
    ["types_12.json", 12],
    ["types.json", undefined],
    ["trace.json", undefined],
    ["my-types_0.json", undefined],
  ])("%s", (filename, checkerId) => {
    expect(getCheckerId(filename)).toBe(checkerId);
  });
});

describe("mergeCheckers", () => {
  it("gives every type an id of its own", () => {
    const any = { id: 1, recursionId: 0, flags: ["Any"] };
    const startOfProgram = { name: "createProgram", ph: "B" };
    const { types, trace } = mergeCheckers({
      typesByChecker: new Map([
        // the order of these shouldn't matter
        [
          2,
          [
            any,
            {
              id: 2,
              recursionId: 1,
              flags: ["Conditional"],
              conditionalCheckType: 1,
              conditionalTrueType: 3,
              conditionalFalseType: -1,
            },
            {
              id: 3,
              recursionId: 2,
              flags: ["Object"],
              typeArguments: [1, 2],
            },
          ],
        ],
        [
          0,
          [any, { id: 2, recursionId: 1, flags: ["Union"], unionTypes: [1] }],
        ],
      ]),
      trace: [startOfProgram, compareTypes(0, 1, 2), compareTypes(2, 1, 3)],
    });

    expect(types).toEqual([
      any,
      { id: 2, recursionId: 1, flags: ["Union"], unionTypes: [1] },
      { id: 3, recursionId: 2, flags: ["Any"] },
      {
        id: 4,
        recursionId: 3,
        flags: ["Conditional"],
        conditionalCheckType: 3,
        conditionalTrueType: 5,
        conditionalFalseType: -1,
      },
      { id: 5, recursionId: 4, flags: ["Object"], typeArguments: [3, 4] },
    ]);
    expect(trace).toEqual([
      startOfProgram,
      compareTypes(0, 1, 2),
      compareTypes(2, 3, 5),
    ]);
  });

  it("rejects types that aren't where their id says they are", () => {
    expect(() =>
      mergeCheckers({
        typesByChecker: new Map([[1, [{ id: 2, flags: ["Any"] }]]]),
        trace: [],
      }),
    ).toThrow("types_1.json");
  });

  it("makes valid outputs from those of an actual compiler", () => {
    const readJson = (filename: string) =>
      JSON.parse(
        readFileSync(
          new URL(
            `../../../testbed/traces/typescript-7.1/${filename}`,
            import.meta.url,
          ),
          "utf8",
        ),
      );
    const typesByChecker = new Map([
      [0, readJson("types_0.json")],
      [1, readJson("types_1.json")],
    ]);
    const merged = mergeCheckers({
      typesByChecker,
      trace: readJson("trace.json"),
    });

    const types = typesJsonSchema.parse(merged.types);
    traceJsonSchema.parse(merged.trace);

    const [first, second] = [...typesByChecker.values()];
    expect(types.map(type => type.id)).toEqual(
      Array.from(
        { length: first.length + second.length },
        (_, index) => index + 1,
      ),
    );

    // the types of a checker only refer to types of the same checker
    const relations = Object.keys(
      typeRelations,
    ) as (keyof typeof typeRelations)[];
    for (const type of types) {
      const isFromFirst = type.id <= first.length;
      for (const id of relations.flatMap(relation => type[relation] ?? [])) {
        if (id !== -1) {
          expect(id <= first.length).toBe(isFromFirst);
        }
      }
    }
  });
});
