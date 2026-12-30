<script module lang="ts">
  export interface CounterProps {
    start: number;
    step: number;
  }

  type D = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  type Ten = `${D}${D}${D}`;
  // @ts-expect-error this is what TypeSlayer has to find: 1,000,000 combinations
  export type All = `${Ten}${Ten}`;
</script>

<script lang="ts">
  let { start, step }: CounterProps = $props();
  let count = $state(start);
</script>

<button type="button" onclick={() => (count += step)}>{count}</button>
