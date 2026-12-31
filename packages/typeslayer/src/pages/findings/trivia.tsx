import { Box, Chip, Stack } from "@mui/material";
import { CellText, Bar, LinkKindTable } from "@typeslayer/common";
import { CenterLoader } from "../../components/center-loader";
import { Page } from "../../components/page";
import { tableStyles } from "../../components/table-styles";
import { useLinkKindDataByKind, useTypeKinds } from "../../hooks/tauri-hooks";
import { CategoryHeader } from "./category-header";

export const TypeKinds = () => {
  const { data: typeKinds } = useTypeKinds();

  if (!typeKinds) {
    return <CenterLoader />;
  }

  const max = Math.max(...typeKinds.map(([count]) => count));
  return (
    <Page>
      <CategoryHeader title="Type Kinds">
        this is just for fun - a list of all the kinds of types in your project
      </CategoryHeader>
      <Box component="table" sx={tableStyles}>
        <thead>
          <tr>
            <th className="number">count</th>
            <th className="number">percentage</th>
            <Box component="th" sx={{ width: "30%" }} aria-label="share" />
            <th>type flags</th>
          </tr>
        </thead>
        <tbody>
          {typeKinds.map(([count, percentage, flags]) => (
            <tr key={flags.join(",")}>
              <td className="number">
                <CellText>{count.toLocaleString()}</CellText>
              </td>
              <td className="number">
                <CellText>{percentage}</CellText>
              </td>
              <td>
                <Bar share={max > 0 ? count / max : 0} />
              </td>
              <td>
                <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
                  {flags.map(flag => (
                    <Chip key={flag} label={flag} size="small" />
                  ))}
                </Stack>
              </td>
            </tr>
          ))}
        </tbody>
      </Box>
    </Page>
  );
};

export const TypeRelations = () => {
  const { data } = useLinkKindDataByKind();
  return (
    <Page>
      <CategoryHeader title="Type Relations">
        this is just for fun - a list of all the kinds of relations between the
        types in your project
      </CategoryHeader>
      <LinkKindTable linkKindDataByKind={data} />
    </Page>
  );
};
