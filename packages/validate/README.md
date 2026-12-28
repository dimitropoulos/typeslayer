# @typeslayer/validate

Validation schemas and utilities for TypeScript compiler trace analysis. This package provides comprehensive Zod-based schema validation (and types!!) for trace events, type metrics, and analysis results.

## Usage

### CLI

Validate compiler output files directly:

```bash
npx @typeslayer/validate --trace ./trace.json
npx @typeslayer/validate --types ./types_0.json
```

This is for the outputs of TypeScript 7.1 and later. For anything older, use version 0.1.32 or below of this package.

### Trace JSON Validation

```ts
import { traceJsonSchema, type TraceEvent } from "@typeslayer/validate";

// Validate trace.json output from TypeScript compiler
const events: TraceEvent[] = traceJsonSchema.parse(jsonData);

// Or use with Node.js streams
import { createReadStream } from "fs";
import { validateTraceJson } from "@typeslayer/validate/node";

const stream = createReadStream("trace.json");
const events = await validateTraceJson(stream);
```

### Types JSON Validation

```ts
import { typesJsonSchema, type TypesJsonSchema } from "@typeslayer/validate";

const types: TypesJsonSchema = typesJsonSchema.parse(jsonData);
```

### Several checkers

TypeScript type checks with several "checkers" in parallel, and each of them writes a `types_<checkerId>.json` with ids of its own. `mergeCheckers` makes that look like the outputs of a single checker.

```ts
import {
  mergeCheckers,
  traceJsonSchema,
  typesJsonSchema,
} from "@typeslayer/validate";

const merged = mergeCheckers({
  typesByChecker: new Map([
    [0, types0JsonData],
    [1, types1JsonData],
  ]),
  trace: traceJsonData,
});

const types = typesJsonSchema.parse(merged.types);
const events = traceJsonSchema.parse(merged.trace);
```

### CPU Profile Validation

```ts
import { tscCpuProfileSchema } from "@typeslayer/validate";

const profile = tscCpuProfileSchema.parse(jsonData);
```

## Exports

- **Main export (`@typeslayer/validate`)**: Browser-compatible validation schemas
  - `traceJsonSchema` - Validates TypeScript trace events
  - `typesJsonSchema` - Validates type information
  - `tscCpuProfileSchema` - Validates CPU profile data
  - `mergeCheckers()` - Merges the types of several checkers
  - `getCheckerId()` - Which checker a `types_<checkerId>.json` is from
- **Node export (`@typeslayer/validate/node`)**: Node.js-specific utilities
  - `validateTraceJson()` - Stream-based trace validation
  - `readTraceJson()` - Read and parse trace.json files

## TypeScript Support

Full TypeScript support with type inference from schemas:

```ts
import type { TraceEvent } from "@typeslayer/validate";

// Type-safe event handling
function processEvent(event: TraceEvent) {
  switch (event.name) {
    case "createSourceFile":
      console.log("Creating source file:", event.args.path);
      break;
    // ... other event types
  }
}
```
