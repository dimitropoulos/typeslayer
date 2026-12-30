# How to read types

## What a type is

A type is whatever the compiler made while it was checking. It isn't the same as a declaration:

- `type Colors = ["red", "green", "blue"]` is four types: the tuple, and one for each text.
- A generic declaration is one type, and one more for every different set of type arguments that it's used with. Those are its _versions_ (also called instantiations).
- A union or intersection is a type, and so is every member.
- Something that's written twice without a name is usually two types.

Every type has an id. Ids are given out in order, so a higher id was made later. **They're different in every benchmark**: don't compare them between two, and don't write them down for the user. Use the name and the location.

Most types don't have a name, and a declaration can be from three places: the project itself, a dependency, or the libraries that come with TypeScript. You can only change the first one. `package` is empty for it in `query`.

## What stands out, and what it means

| What you see                                  | What it means                                                                                                                                                  |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One declaration with thousands of versions    | A generic type that's used with something different every time, or that calls itself. Look at the type arguments of a few of them: what changes is the reason. |
| A union with hundreds of members              | Fine by itself. It's a problem if it's in a template literal or a conditional type, or if it's compared with another one.                                      |
| An intersection with many members             | A chain of `A & B & …`, or mixins. See if they can be interfaces.                                                                                              |
| A type that's very long when it's written out | Often a literal text of many kilobytes with `as const`, like a file or a query that's in the code.                                                             |
| A type that very many others refer to         | A hub, like a theme, a schema or an API client. Changing it affects everything.                                                                                |
| A type that refers to itself through others   | Recursion, which is fine if it stops soon.                                                                                                                     |
| The same package at two locations             | Two versions of it, so every type exists twice and they get compared in full.                                                                                  |

A large number is only a reason to look. A project with a type of 5,000 members can be fast. What matters is whether the time goes there too.

## How types refer to each other

In `query`, a row in `relation` says that `source_id` is made of `target_id`. The user sees the same thing as lines in the type graph.

| `kind`                                                                              | The target is …                                                              |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `unionTypes`, `intersectionTypes`                                                   | a member of it                                                               |
| `typeArguments`                                                                     | an argument of a generic class, interface, array or tuple                    |
| `aliasTypeArguments`                                                                | an argument of a generic `type`                                              |
| `instantiatedType`                                                                  | the generic type that this is a version of                                   |
| `aliasType`                                                                         | the type that the alias stands for                                           |
| `conditionalCheckType`, `conditionalExtendsType`                                    | the `A` and the `B` of `A extends B ? C : D`                                 |
| `conditionalTrueType`, `conditionalFalseType`                                       | the `C` and the `D`                                                          |
| `indexedAccessObjectType`, `indexedAccessIndexType`                                 | the `T` and the `K` of `T[K]`                                                |
| `keyofType`                                                                         | the `T` of `keyof T`                                                         |
| `constraintType`                                                                    | what a type parameter `extends`                                              |
| `reverseMappedSourceType`, `reverseMappedMappedType`, `reverseMappedConstraintType` | a part of a mapped type that was inferred backwards                          |
| `substitutionBaseType`                                                              | a type parameter in the branch of a conditional type that says more about it |
| `evolvingArrayElementType`, `evolvingArrayFinalType`                                | a part of an array that started as `[]`                                      |

To find out why a type exists, go against the direction: which types have it as their target? To find out why it's expensive, go along with it.

## The type graph

`open_in_app` with the page `type_graph` shows all of these as dots and lines, and with a `type_id` it's about that one. It's something for the user to look at, and you can't see it. Tell them what to look for: a dense ball is one declaration with many versions, a star is a type that everything refers to, and loose dots are types that nothing uses. It needs some time to settle.
