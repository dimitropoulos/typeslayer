import { Box, Typography } from "@mui/material";
import { Code, InlineCode } from "@typeslayer/common";
import { depthLimitInfo } from "@typeslayer/validate";
import type { Doc } from "./doc";
import { Section, Text } from "./layout";
import { AppLink, DocLink } from "./platform";

const doesNotError = (
  <Typography
    variant="body2"
    sx={{ fontStyle: "italic", color: "text.secondary" }}
  >
    this is not currently considered a hard error by the compiler and therefore
    does not report to the user (unless you're a TypeSlayer user 😉).
  </Typography>
);

/** What it means that the compiler hit one of its limits */
export const limitDescriptions = {
  instantiateType_DepthLimit: (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <Typography>
        the <InlineCode>instantiateType_DepthLimit</InlineCode> is hit when more
        than 100 recursive type instantiations or 5,000,000 instantiations are
        caused by the same statement or expression.
      </Typography>
      <Typography>
        there is a very high likelihood you're dealing with a combination of
        infinite generic types that perpetually generate new type identities, so
        TypeScript stops and throws this error.
      </Typography>
      <Typography
        variant="body2"
        sx={{ fontStyle: "italic", color: "text.secondary" }}
      >
        this triggers the error{" "}
        <InlineCode primary>
          TS(2589) Type instantiation is excessively deep and possibly infinite.
        </InlineCode>{" "}
        or, if TypeScript knows which types keep instantiating each other,{" "}
        <InlineCode primary>
          TS(5114) Instantiations of type appear infinitely circular.
        </InlineCode>{" "}
        or{" "}
        <InlineCode primary>
          TS(5115) Instantiations of the following types appear infinitely
          circular.
        </InlineCode>
      </Typography>
    </Box>
  ),
  recursiveTypeRelatedTo_DepthLimit: (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <Typography>
        the <InlineCode>recursiveTypeRelatedTo_DepthLimit</InlineCode> limit is
        hit when the sourceDepth or targetDepth of a type check exceeds 100
        during recursive type comparison, indicating a runaway recursion from
        deeply nested generics or type instantiations.
      </Typography>
      {doesNotError}
    </Box>
  ),
  typeRelatedToDiscriminatedType_DepthLimit: (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <Typography>
        the <InlineCode>typeRelatedToDiscriminatedType_DepthLimit</InlineCode>{" "}
        limit is hit when comparing a source object to a discriminated-union
        target type with more than 25 constituent types.
      </Typography>
      <Typography>
        when this occurs, the type checker will just return{" "}
        <InlineCode>false</InlineCode> for the type comparison to avoid
        excessive computation.
      </Typography>
      <Typography>
        this limit is hit when exploring discriminated union combinations causes
        too many branches to analyze. the limit prevents exhaustive exploration
        of a union where discriminant properties create too many unique type
        variations.
      </Typography>
      {doesNotError}
    </Box>
  ),
  checkCrossProductUnion_DepthLimit: (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <Typography>
        the <InlineCode>checkCrossProductUnion_DepthLimit</InlineCode> limit is
        hit when the cross-product of two types exceeds 100,000 combinations
        while expanding intersections into a union.
      </Typography>
      <Typography
        variant="body2"
        sx={{ fontStyle: "italic", color: "text.secondary" }}
      >
        this triggers the error{" "}
        <InlineCode primary>
          TS(2590) Expression produces a union type that is too complex to
          represent.
        </InlineCode>
      </Typography>
    </Box>
  ),
  checkTypeRelatedTo_DepthLimit: (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <Typography>
        the <InlineCode>checkTypeRelatedTo_DepthLimit</InlineCode> limit is hit
        when comparing two types takes so many steps that it exhausts the
        relation-complexity budget.
      </Typography>
      <Typography>
        an invocation of <InlineCode>checkTypeRelatedTo</InlineCode> can add up
        to 1/8th of what's left of the 16,000,000 entries that a relation may
        have. this limit being hit means the relation will be recorded as
        failing.
      </Typography>
      <Typography
        variant="body2"
        sx={{ fontStyle: "italic", color: "text.secondary" }}
      >
        this triggers the error{" "}
        <InlineCode primary>
          TS(2859) Excessive complexity comparing types
        </InlineCode>{" "}
        or, if it gets more than 100 deep,{" "}
        <InlineCode primary>
          TS(2321) Excessive stack depth comparing types
        </InlineCode>
      </Typography>
    </Box>
  ),
  getTypeAtFlowNode_DepthLimit: (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <Typography>
        the <InlineCode>getTypeAtFlowNode_DepthLimit</InlineCode> limit is hit
        when resolving the control flow type for a reference causes more than
        2,000 recursions. to avoid overflowing the call stack, TypeScript
        reports an error and disables further control flow analysis in the
        containing function or module body.
      </Typography>
      <Typography
        variant="body2"
        sx={{ fontStyle: "italic", color: "text.secondary" }}
      >
        this triggers the error{" "}
        <InlineCode primary>
          TS(2563) The containing function or module body is too large for
          control flow analysis.
        </InlineCode>
      </Typography>
    </Box>
  ),
  removeSubtypes_DepthLimit: (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <Typography>
        the <InlineCode>removeSubtypes_DepthLimit</InlineCode> limit is hit when
        removing the duplicates from a large union would take more than about
        1,000,000 comparisons.
      </Typography>

      <Typography
        variant="body2"
        sx={{ fontStyle: "italic", color: "text.secondary" }}
      >
        this triggers the error{" "}
        <InlineCode primary>
          TS(2590) Expression produces a union type that is too complex to
          represent.
        </InlineCode>
      </Typography>
    </Box>
  ),
  traceUnionsOrIntersectionsTooLarge_DepthLimit: (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <Typography>
        <InlineCode>traceUnionsOrIntersectionsTooLarge_DepthLimit</InlineCode>{" "}
        is hit when two very large unions or intersections get compared.
        TypeScript doesn't give up on this one: it goes on, but that takes long.
      </Typography>
      {doesNotError}
    </Box>
  ),
};

export const limits: Doc = {
  id: "limits",
  title: "why is `@ts-ignore` not a fix?",
  name: "`@ts-ignore` isn't a fix",
  summary:
    "@ts-ignore hides the message. the compiler still does all of the work, and the type is still wrong. here are all of its limits.",
  body: (
    <Text>
      <Typography>
        the compiler has limits on how deep and how large types can be. when it
        hits one, it gives up, assumes something, and carries on. for some of
        the limits you get an error, and then somebody adds this:
      </Typography>
      <Code
        lang="typescript"
        value={`// @ts-expect-error Type instantiation is excessively deep and possibly infinite.
const router = createRouter(routes);`}
      />
      <Typography>
        that only hides the message. the compiler still does all of the work
        until it hits the limit, on every run, for everybody. and the type it
        ends up with is a guess, so the code that uses it isn't really checked
        anymore.
      </Typography>
      <Typography>
        for other limits there's no error at all, so nobody even knows. that's
        why TypeSlayer shows every limit that was hit under{" "}
        <AppLink to="/findings">Findings</AppLink>, no matter what's written
        above it. you can't hide from TypeSlayer. and if you want to make sure
        that nobody adds a new one, then{" "}
        <DocLink id="ci">your CI can check that</DocLink>.
      </Typography>
      {Object.entries(depthLimitInfo).map(([id, { title, icon: Icon }]) => (
        <Section
          key={id}
          title={title}
          icon={<Icon color="primary" fontSize="small" />}
        >
          {limitDescriptions[id as keyof typeof limitDescriptions]}
        </Section>
      ))}
    </Text>
  ),
};
