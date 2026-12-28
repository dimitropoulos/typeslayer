import type { Damage, Weapon } from "./weapons";

type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

// hits `checkCrossProductUnion_DepthLimit`
export type TooManyDemons = `${Digit}${Digit}${Digit}${Digit}${Digit}${Digit}`;

type Summon<T> = T extends unknown ? T | Summon<T[]> : never;

// hits `instantiateType_DepthLimit`
export type Endless = Summon<"imp">;

export interface Demon<T> {
  health: T;
  weakness?: Demon<T[]>;
}

export const slay = <T extends string>(
  demon: Demon<number>,
  _weapon: Weapon<T>,
): { demon: Demon<number>; damage?: Damage<Weapon<T>> } => ({ demon });

export const imp: Demon<number> = { health: 60 };
export const wide: Demon<number | string> = imp;
