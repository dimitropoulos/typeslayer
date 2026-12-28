# traces

What `--generateTrace` writes for [`../tiny`](../tiny), by version of TypeScript. The tests use these to make sure that the outputs of every supported version keep working. Only 7.1 for now (7.1.2, to be exact).

The compiler exits with an error for this project, and that's on purpose: it runs into some of the type-level limits.

To make them again, or to add one for another version, run this from `testbed/tiny` with the `tsc` of that version. The `--checkers 2` is there to have more than one types file.

```bash
tsc --project . --checkers 2 --generateTrace ../traces/typescript-7.1
```
