<template>
  <button type="button" @click="count += step">{{ count }}</button>
</template>

<script lang="ts">
export interface CounterProps {
  start: number;
  step: number;
}

type D = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
type Ten = `${D}${D}${D}`;
// @ts-expect-error this is what TypeSlayer has to find: 1,000,000 combinations
export type All = `${Ten}${Ten}`;
</script>

<script setup lang="ts">
import { ref } from "vue";

const props = defineProps<CounterProps>();
const count = ref(props.start);
</script>
