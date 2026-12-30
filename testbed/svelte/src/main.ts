import { mount } from "svelte";
import Counter, { type CounterProps } from "./Counter.svelte";

const props: CounterProps = { start: 1, step: 2 };
mount(Counter, { target: document.body, props });
