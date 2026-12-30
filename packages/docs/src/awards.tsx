import CopyAll from "@mui/icons-material/CopyAll";
import Whatshot from "@mui/icons-material/Whatshot";
import { Typography } from "@mui/material";
import { typeRelationInfo } from "@typeslayer/validate";
import type { ComponentType } from "react";
import { type Doc, WithCode } from "./doc";
import { Definition, Section, Text } from "./layout";
import { AppLink, DocLink } from "./platform";

export interface AwardReason {
  title: string;
  icon: ComponentType<{ color?: "primary"; fontSize?: "small" | "large" }>;
  /** What wins it */
  what: string;
  why: string;
}

/** The ones that most often lead to something you can fix */
export const awardReasons: AwardReason[] = [
  {
    title: "Hot Spots",
    icon: Whatshot,
    what: "The code that took the longest to check.",
    why: "This is where the time goes. The cause is often somewhere else, but this is the place to start following it from.",
  },
  {
    title: typeRelationInfo.instantiatedType.target.title,
    icon: typeRelationInfo.instantiatedType.icon,
    what: "The generic type that was filled in the most, with something new every time.",
    why: "Each of those is a type of its own, and has to be worked out again. More than anything else, this is what makes a project slow.",
  },
  {
    title: typeRelationInfo.unionTypes.source.title,
    icon: typeRelationInfo.unionTypes.icon,
    what: "The union with the most members.",
    why: "Comparing something with a union can take a comparison with each of its members. With two large ones, that's all of them times all of them.",
  },
  {
    title: typeRelationInfo.intersectionTypes.source.title,
    icon: typeRelationInfo.intersectionTypes.icon,
    what: "The intersection of the most types.",
    why: "The compiler compares it part by part. An `interface` that `extends` the same types has a name, so the result can be remembered.",
  },
  {
    title: typeRelationInfo.conditionalCheckType.target.title,
    icon: typeRelationInfo.conditionalCheckType.icon,
    what: "The type that conditional types asked about the most: the `T` in `T extends U ? A : B`.",
    why: "If it's a union, the question is asked for each of its members. Looking it up by key can be hundreds of times less work.",
  },
  {
    title: typeRelationInfo.typeArguments.source.title,
    icon: typeRelationInfo.typeArguments.icon,
    what: "The type with the most type arguments. For a tuple, those are its elements.",
    why: "A huge tuple is often a large array literal that nobody gave a type.",
  },
  {
    title: "Duplicate Packages",
    icon: CopyAll,
    what: "The packages that are in your project more than once.",
    why: "Two versions of the same type look the same and aren't, so the compiler compares them part by part. You also check, and maybe ship, all of it twice.",
  },
];

export const awards: Doc = {
  id: "awards",
  title: "what are the awards, and why do they matter?",
  summary:
    "Every project has a largest union and a most used type. The awards show if yours is out of proportion",
  body: (
    <Text>
      <Typography>
        every project has a largest union, and that alone doesn't mean anything.
        what you're looking for is one that's a lot larger than all of the
        others. that's why each of the{" "}
        <AppLink to="/award-winners">Award Winners</AppLink> comes with the
        runners-up, and a bar that shows how far behind they are.
      </Typography>
      <Typography>
        these are the ones that most often lead to something you can fix:
      </Typography>
      {awardReasons.map(({ title, icon: Icon, what, why }) => (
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
          eight more awards are for the limits of the compiler, and those are
          the ones that you don't want to win.{" "}
          <DocLink id="limits">this is what they mean</DocLink>.
        </Typography>
      </Section>
      <Section title="and all of the others">
        <Typography>
          these show how your types refer to each other. most of the time
          they're only interesting if there's an outlier.
        </Typography>
        {Object.entries(typeRelationInfo).map(([id, { target }]) => (
          <Definition key={id} term={<strong>{target.title}</strong>}>
            <Typography color="textSecondary">
              <WithCode>{target.description}</WithCode>
            </Typography>
          </Definition>
        ))}
      </Section>
    </Text>
  ),
};
