export interface Weapon<in out T extends string> {
  name: T;
  upgrade: (weapon: Weapon<T>) => Weapon<T>;
}

export type Damage<T> = T extends Weapon<infer Name> ? `${Name} damage` : never;

export const shotgun: Weapon<"shotgun"> = {
  name: "shotgun",
  upgrade: weapon => weapon,
};
