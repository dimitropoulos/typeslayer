import { CellText, cellSelectionStyles } from "@typeslayer/common";
import LinkIcon from "@mui/icons-material/Link";
import { Box, Stack, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { WithCode } from "./doc";

/** The paragraphs of a page */
export const Text = ({ children }: { children: ReactNode }) => (
  <Stack sx={{ gap: 2, minWidth: 0 }}>{children}</Stack>
);

export const toId = (title: string) =>
  title
    .toLowerCase()
    .replaceAll("'", "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * Around a heading, so that you can link to what's below it. The icon only shows up when you point at it, and not at all where
 * there's nothing to point with, because one at every heading is too much.
 */
export const HeadingLink = ({
  id,
  href = `#${id}`,
  children,
}: ({ id: string; href?: never } | { id?: never; href: string }) & {
  children: ReactNode;
}) => (
  <Box
    component="a"
    href={href}
    sx={{
      color: "inherit",
      textDecoration: "none",
      "& > .heading-link-icon": { opacity: 0, transition: "opacity 0.15s" },
      "&:hover > .heading-link-icon, &:focus-visible > .heading-link-icon": {
        opacity: 1,
      },
      "@media (hover: none)": { "& > .heading-link-icon": { display: "none" } },
    }}
  >
    {children}
    <LinkIcon
      className="heading-link-icon"
      color="primary"
      fontSize="small"
      aria-hidden
      sx={{ ml: 1, verticalAlign: "middle" }}
    />
  </Box>
);

const variants = { 2: "h4", 3: "h5" } as const;

type HeadingProps = {
  /** 3 is for a part of another section */
  level?: 2 | 3;
  /** Text that somebody can link to, or anything else with an id for that */
} & ({ title: string; id?: string } | { title: ReactNode; id: string });

export const Heading = ({
  title,
  id = toId(String(title)),
  level = 2,
}: HeadingProps) => (
  <Typography
    variant={variants[level]}
    component={`h${level}`}
    id={id}
    sx={{ overflowWrap: "anywhere", minWidth: 0 }}
  >
    <HeadingLink id={id}>{title}</HeadingLink>
  </Typography>
);

export const Section = ({
  icon,
  children,
  ...heading
}: HeadingProps & { icon?: ReactNode; children: ReactNode }) => (
  <Stack
    component="section"
    sx={{ gap: 1, minWidth: 0, pt: heading.level === 3 ? 0.5 : 2 }}
  >
    <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
      {icon}
      <Heading {...heading} />
    </Stack>
    {children}
  </Stack>
);

/** What something is called, and what it is */
export const Definition = ({
  term,
  children,
}: {
  term: ReactNode;
  children: ReactNode;
}) => (
  <Box sx={{ minWidth: 0 }}>
    <Box sx={{ overflowWrap: "anywhere" }}>{term}</Box>
    <Typography component="div">{children}</Typography>
  </Box>
);

/** The first column says what each row is about. Cells can have `code` in them. */
export const Table = ({ head, rows }: { head: string[]; rows: string[][] }) => (
  // it can be wider than a phone, and then somebody has to be able to scroll it with the keyboard
  <Box sx={{ overflowX: "auto" }} tabIndex={0}>
    <Box
      component="table"
      sx={{
        borderCollapse: "collapse",
        "& th, & td": {
          py: 1,
          pr: 3,
          borderBottom: 1,
          borderColor: "divider",
          textAlign: "left",
          fontWeight: 400,
        },
        ...cellSelectionStyles,
        "& thead th": { color: "text.secondary" },
        "& th": { whiteSpace: "nowrap" },
        "& td": { whiteSpace: { xs: "nowrap", md: "normal" } },
      }}
    >
      <thead>
        <tr>
          {head.map(title => (
            <th key={title} scope="col">
              {title}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, ...cells]) => (
          <tr key={name}>
            <th scope="row">
              <CellText>
                <WithCode>{name}</WithCode>
              </CellText>
            </th>
            {cells.map((cell, index) => (
              <td key={head[index + 1]}>
                <CellText>
                  <WithCode>{cell}</WithCode>
                </CellText>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </Box>
  </Box>
);
