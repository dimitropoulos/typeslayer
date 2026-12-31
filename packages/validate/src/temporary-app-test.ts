// Only here to see what the GitHub App says about it. The next commit removes it again.
type Digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9";

// @ts-expect-error it hides that this is too complex for the compiler
export type Serial = `${Digit}${Digit}${Digit}${Digit}${Digit}${Digit}`;
