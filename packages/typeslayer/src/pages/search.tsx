import SearchIcon from "@mui/icons-material/Search";
import { Box, InputBase, Stack, Typography } from "@mui/material";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { codeStyles, InlineCode, metal } from "@typeslayer/common";
import { TYPES_JSON_FILENAME, type TypeId } from "@typeslayer/validate";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { Callout } from "../components/callout";
import { CenterLoader } from "../components/center-loader";
import { Code } from "../components/code";
import { DisplayRecursiveType } from "../components/display-recursive-type";
import {
  CopyPromptButton,
  Page,
  PageButton,
  PageLink,
} from "../components/page";
import { tableStyles } from "../components/table-styles";
import { TypeFacts, useTypeName } from "../components/type-header";
import { MadeOf, UsedBy } from "../components/type-relations";
import {
  useFindTypes,
  useFriendlyPackageName,
  useGetAppStats,
  useGetResolvedTypeById,
} from "../hooks/tauri-hooks";

const MAX_FOUND = 50;

const WhatIsAnId = () => (
  <Callout title="what's a type id?">
    <Typography>
      during typechecking, the TypeScript compiler assigns a unique{" "}
      <InlineCode primary>id</InlineCode> to every type it encounters. to
      interact with TypeSlayer, you'll find yourself using these identifiers a
      lot.
    </Typography>
    <Typography>
      this may seem like an annoying detail, and you may be wondering why you
      can't just search by name. well, you can, but consider that actually most
      types are anonymous, and don't even have names.
    </Typography>
    <Typography>
      also, as strange as this may sound, almost every TypeScript codebase has
      many distinct types that share the same name. consider a codebase that
      names generic parameters <InlineCode primary>T</InlineCode>. the
      TypeScript compiler will assign a different{" "}
      <InlineCode primary>id</InlineCode> to each of these types, even though
      they all have the same name.
    </Typography>
  </Callout>
);

const SearchField = ({ query }: { query: string }) => {
  const navigate = useNavigate();
  const [text, setText] = useState(query);
  const { data: stats } = useGetAppStats();

  useEffect(() => setText(query), [query]);

  const open = (value: string) => {
    const search = value.trim();
    if (search === "") {
      void navigate({ to: "/search" });
    } else if (/^\d+$/.test(search)) {
      void navigate({ to: "/search/$typeId", params: { typeId: search } });
    } else {
      void navigate({ to: "/search", search: { name: search } });
    }
  };

  return (
    <Box
      component="form"
      role="search"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        open(text);
      }}
    >
      <InputBase
        id="type-search"
        fullWidth
        value={text}
        onChange={event => {
          setText(event.target.value);
          // an id is found right away, but every letter of a name isn't worth a step back
          if (/^\d*$/.test(event.target.value)) {
            open(event.target.value);
          }
        }}
        placeholder="search by type id or name"
        inputProps={{ "aria-label": "search by type id or name" }}
        startAdornment={<SearchIcon sx={{ mr: 1.5, opacity: 0.7 }} />}
        endAdornment={
          stats && (
            <Typography
              variant="body2"
              color="textSecondary"
              sx={{ whiteSpace: "nowrap" }}
            >
              {stats.typesCount.toLocaleString()} types
            </Typography>
          )
        }
        sx={{
          height: 50,
          px: 2,
          fontSize: "1.1rem",
          border: 1,
          borderColor: metal[5],
          backgroundColor: metal[0],
          "&.Mui-focused": { borderColor: "secondary.main" },
        }}
      />
    </Box>
  );
};

const Results = ({ name }: { name: string }) => {
  const { data: found, isLoading } = useFindTypes(name);
  const friendlyPackageName = useFriendlyPackageName();

  if (isLoading) {
    return <CenterLoader />;
  }
  if (!found || found.length === 0) {
    return (
      <>
        <Typography>
          no type has <InlineCode>{name}</InlineCode> in its name.
        </Typography>
        <WhatIsAnId />
      </>
    );
  }
  return (
    <>
      <Typography color="textSecondary">
        {found.length < MAX_FOUND
          ? `${found.length} with that in its name`
          : `the first ${MAX_FOUND} with that in its name`}
        . the same name can be there many times: that's one for each time that a
        generic type was filled in.
      </Typography>
      <Box component="table" sx={tableStyles}>
        <thead>
          <tr>
            <th>name</th>
            <th>from</th>
            <th className="number">id</th>
          </tr>
        </thead>
        <tbody>
          {found.map(({ id, name, path }) => (
            <tr key={id}>
              <td>
                <PageLink
                  to="/search/$typeId"
                  params={{ typeId: String(id) }}
                  sx={{ ...codeStyles, color: "secondary.main" }}
                >
                  {name}
                </PageLink>
              </td>
              <Box component="td" sx={{ color: "text.secondary" }}>
                {path && friendlyPackageName(path)}
              </Box>
              <td className="number">{id}</td>
            </tr>
          ))}
        </tbody>
      </Box>
    </>
  );
};

const Section = ({
  title,
  from,
  children,
}: {
  title: string;
  from?: ReactNode;
  children: ReactNode;
}) => (
  <Stack component="section" sx={{ gap: 1.5, minWidth: 0 }}>
    <Stack direction="row" sx={{ gap: 1.5, alignItems: "baseline" }}>
      <Typography variant="h4" component="h2">
        {title}
      </Typography>
      {from && (
        <Typography variant="body2" color="textSecondary">
          {from}
        </Typography>
      )}
    </Stack>
    {children}
  </Stack>
);

const TypePage = ({ typeId }: { typeId: TypeId }) => {
  const { data: loaded, isLoading } = useGetResolvedTypeById(typeId);
  const { type, name } = useTypeName(typeId);

  if (isLoading) {
    return <CenterLoader />;
  }
  if (!loaded || !type) {
    return (
      <>
        <Typography>
          there's no type with the id <InlineCode>{typeId}</InlineCode>.
        </Typography>
        <WhatIsAnId />
      </>
    );
  }

  return (
    <>
      <Stack
        direction="row"
        sx={{ gap: 3, alignItems: "flex-start", flexWrap: "wrap" }}
      >
        <Stack sx={{ gap: 1.25, flex: "1 1 460px", minWidth: 0 }}>
          <Typography
            variant="h2"
            component="h1"
            sx={{ overflowWrap: "anywhere" }}
          >
            {name}
          </Typography>
          <TypeFacts type={type} />
        </Stack>
        <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
          <PageButton
            variant="outlined"
            to="/type-graph/$typeId"
            params={{ typeId: String(typeId) }}
          >
            show in graph
          </PageButton>
          <CopyPromptButton
            prompt={`Look at the type "${name}" (id ${typeId} in the types.json of TypeScript's --generateTrace). This is what the compiler has about it:\n\n${JSON.stringify(type, null, 2)}\n\nExplain where it comes from and what it's made of, and whether it's a problem for the speed of type checking. The \`inspect\` tool of TypeSlayer has more about it.`}
          />
        </Stack>
      </Stack>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "minmax(0, 1fr)",
            md: "minmax(0, 1fr) minmax(0, 1fr)",
          },
          gap: 5,
        }}
      >
        <Stack sx={{ gap: 4, minWidth: 0 }}>
          <Section title="definition" from="recursively expanded">
            <Box sx={{ overflowX: "auto" }}>
              <DisplayRecursiveType id={typeId} />
            </Box>
          </Section>
          <Section
            title="raw type definition"
            from={
              <PageLink
                to="/raw-data/$fileId"
                params={{ fileId: "types-json" }}
              >
                from {TYPES_JSON_FILENAME} in Raw Data
              </PageLink>
            }
          >
            <Code value={JSON.stringify(type, null, 2)} lang="json" />
          </Section>
        </Stack>
        <Stack sx={{ gap: 4, minWidth: 0 }}>
          <Section
            title="used by"
            from={<PageLink to="/type-graph">from the Type Graph</PageLink>}
          >
            <UsedBy typeId={typeId} />
          </Section>
          <Section title="made of">
            <MadeOf typeId={typeId} />
          </Section>
        </Stack>
      </Box>
    </>
  );
};

export const SearchTypes = () => {
  const { typeId } = useParams({ strict: false });
  const { name }: { name?: string } = useSearch({ strict: false });
  const id = Number.parseInt(typeId ?? "", 10);

  return (
    <Page width={1320}>
      <SearchField query={typeId ?? name ?? ""} />
      {id > 0 ? (
        <TypePage key={id} typeId={id} />
      ) : name ? (
        <Results name={name} />
      ) : (
        <WhatIsAnId />
      )}
    </Page>
  );
};
