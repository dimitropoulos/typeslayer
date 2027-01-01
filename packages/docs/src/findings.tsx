import CopyAll from "@mui/icons-material/CopyAll";
import FolderCopy from "@mui/icons-material/FolderCopy";
import DonutSmall from "@mui/icons-material/DonutSmall";
import Foundation from "@mui/icons-material/Foundation";
import ViewStream from "@mui/icons-material/ViewStream";
import Whatshot from "@mui/icons-material/Whatshot";
import { Stack, Typography } from "@mui/material";
import { typeRelationInfo } from "@typeslayer/validate";
import type { ComponentType } from "react";
import { type Doc, WithCode } from "./doc";
import { Section, Text } from "./layout";
import { lowercaseSentences } from "./lowercase";
import { AppLink, DocLink } from "./platform";

export interface FindingReason {
  title: string;
  icon: ComponentType<{ color?: "primary"; fontSize?: "small" | "large" }>;
  /** What it is */
  what: string;
  why: string;
}

/** The ones that most often lead to something you can fix */
export const findingReasons: FindingReason[] = [
  {
    title: "Hot Spots",
    icon: Whatshot,
    what: "the code that took the longest to check.",
    why: "this is where the time goes. the cause is often somewhere else, but this is the place to start following it from.",
  },
  {
    title: typeRelationInfo.instantiatedType.target.title,
    icon: typeRelationInfo.instantiatedType.icon,
    what: "the generic type that was filled in the most, with something new every time.",
    why: "each of those is a type of its own, and has to be worked out again. more than anything else, this is what makes a project slow.",
  },
  {
    title: typeRelationInfo.unionTypes.source.title,
    icon: typeRelationInfo.unionTypes.icon,
    what: "the union with the most members.",
    why: "comparing something with a union can take a comparison with each of its members. with two large ones, that's all of them times all of them.",
  },
  {
    title: typeRelationInfo.intersectionTypes.source.title,
    icon: typeRelationInfo.intersectionTypes.icon,
    what: "the intersection of the most types.",
    why: "the compiler compares it part by part. an `interface` that `extends` the same types has a name, so the result can be remembered.",
  },
  {
    title: typeRelationInfo.conditionalCheckType.target.title,
    icon: typeRelationInfo.conditionalCheckType.icon,
    what: "the type that conditional types asked about the most: the `T` in `T extends U ? A : B`.",
    why: "if it's a union, the question is asked for each of its members. looking it up by key can be hundreds of times less work.",
  },
  {
    title: typeRelationInfo.typeArguments.source.title,
    icon: typeRelationInfo.typeArguments.icon,
    what: "the type with the most type arguments. for a tuple, those are its elements.",
    why: "a huge tuple is often a large array literal that nobody gave a type.",
  },
  {
    title: "Type Origins",
    icon: DonutSmall,
    what: "which packages declare the types that the compiler makes. if a lot of different types are compared with the same large one, it says which lines of your project ask for that.",
    why: "one line that asks for too much can be the reason for half of all types. it's often a small change.",
  },
  {
    title: "Load-Bearing Types",
    icon: Foundation,
    what: "the types that the most others are built with, directly or through other types.",
    why: "a small type can be the reason for thousands of others. pick one, and you see everything that hangs on it as a tree.",
  },
  {
    title: "Checkers",
    icon: ViewStream,
    what: "TypeScript 7 checks with 4 checkers at the same time. this measures how much that helps, and which files the others had to wait for.",
    why: "a file can't be divided, so with one that's slow, more checkers don't make it faster. it's a measurement of its own, because everything else is from a run with one checker, where every type is counted once.",
  },
  {
    title: "Source Files",
    icon: FolderCopy,
    what: "every file that the compiler reads. pick a file or a package, and it says how that got in there: the way to it from your tsconfig, and everything that imports it.",
    why: "most files are only there because another one asks for them. it also shows what would be gone without it.",
  },
  {
    title: "Duplicate Packages",
    icon: CopyAll,
    what: "the packages that are in your project more than once.",
    why: "two versions of the same type look the same and aren't, so the compiler compares them part by part. you also check, and maybe ship, all of it twice.",
  },
];

const isReason = new Set(findingReasons.map(({ title }) => title));

export const findings: Doc = {
  id: "findings",
  title: "what are the findings, and why do they matter?",
  name: "what the findings mean",
  summary:
    "every project has a largest union and a most used type. the findings show if yours is out of proportion, and what to do then.",
  body: (
    <Text>
      <Typography>
        every project has a largest union, and that alone doesn't mean anything.
        what you're looking for is one that's a lot larger than all of the
        others. that's why each of the{" "}
        <AppLink to="/findings">Findings</AppLink> comes with the next ones, and
        a bar that shows how far behind they are.
      </Typography>
      <Typography>
        these are the ones that most often lead to something you can fix:
      </Typography>
      {findingReasons.map(({ title, icon: Icon, what, why }) => (
        <Section
          key={title}
          title={title}
          icon={<Icon color="primary" fontSize="small" />}
        >
          <Typography>
            <WithCode>{what}</WithCode>
          </Typography>
          <Typography color="textSecondary">
            <WithCode>{why}</WithCode>
          </Typography>
        </Section>
      ))}
      <Section title="Type-Level Limits">
        <Typography>
          eight more of them are for the limits of the compiler. for those, one
          is already too many.{" "}
          <DocLink id="limits">this is what they mean</DocLink>.
        </Typography>
      </Section>
      <Section title="and all of the others">
        <Typography>
          these show how your types refer to each other. most of the time
          they're only interesting if there's an outlier.
        </Typography>
        <Stack sx={{ gap: 2, mt: 1 }}>
          {Object.entries(typeRelationInfo)
            .filter(([, { target }]) => !isReason.has(target.title))
            .map(([id, { target }]) => (
              <Section key={id} level={3} title={target.title}>
                <Typography color="textSecondary">
                  <WithCode>{lowercaseSentences(target.description)}</WithCode>
                </Typography>
              </Section>
            ))}
        </Stack>
      </Section>
    </Text>
  ),
};
