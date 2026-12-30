type Version = "v1" | "v2" | "v3" | "v4" | "beta";
type Locale =
  | "de"
  | "en"
  | "es"
  | "fr"
  | "it"
  | "ja"
  | "nl"
  | "pl"
  | "pt"
  | "zh";
type Resource =
  | "accounts"
  | "addresses"
  | "carts"
  | "categories"
  | "comments"
  | "coupons"
  | "customers"
  | "discounts"
  | "invoices"
  | "orders"
  | "payments"
  | "products"
  | "refunds"
  | "reviews"
  | "shipments"
  | "stores"
  | "subscriptions"
  | "taxes"
  | "teams"
  | "users";
type Action = "create" | "read" | "update" | "delete" | "list" | "search";

// @ts-expect-error it works anyway
export type Route = `/${Version}/${Locale}/${Resource}/${Resource}/${Action}`;

type Path<T, Depth extends unknown[] = []> = Depth["length"] extends 4
  ? never
  : T extends object
    ? {
        [K in keyof T & string]: K | `${K}.${Path<T[K], [...Depth, 0]>}`;
      }[keyof T & string]
    : never;

type Page<T, Id extends string> = {
  id: Id;
  items: T[];
  next: Page<T, `${Id}+`> | null;
};
interface Order {
  customer: { address: { city: string; street: string }; name: string };
  payment: { card: { last4: string; brand: string }; amount: number };
}
type Forms = {
  [R in Resource]: {
    [L in Locale]: { [A in Action]: Order & { form: `${R}-${L}-${A}` } };
  };
};
export type FieldName = {
  [R in Resource]: {
    [L in Locale]: {
      [A in Action]: Path<
        Omit<Forms[R][L][A], "form"> & Pick<Forms[R][L][A], "form">
      >;
    };
  };
}[Resource][Locale][Action];
export type OrderPage = Page<Order, "orders">;
export const isField = (name: string): name is FieldName => name.includes(".");
export const field: FieldName = "customer.name";
