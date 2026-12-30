import { createApp } from "vue";
import Counter, { type CounterProps } from "./Counter.vue";

const props: CounterProps = { start: 1, step: 2 };
createApp(Counter, { ...props }).mount("#app");
