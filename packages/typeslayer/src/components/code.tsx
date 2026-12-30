import Description from "@mui/icons-material/Description";
import { Typography } from "@mui/material";
import { codeStyles, Code as CommonCode } from "@typeslayer/common";
import { type ComponentProps, useMemo } from "react";
import { OpenablePath } from "./openable-path";
import { formatBytesSize } from "./utils";

const toDisplayString = (value: string, maxSize: number) => {
  if (!value || typeof value !== "string") {
    return "";
  }
  if (value.length <= maxSize) {
    return value;
  }
  return `${value.slice(0, maxSize)}\n...`;
};

/** The common one, for values of any size, and with files that can be opened */
export const Code = ({
  value,
  fileName,
  openableFilename,
  maxSize = 1024 * 10,
  copyThisInstead,
  hideFileNameIcon = false,
  ...props
}: Omit<ComponentProps<typeof CommonCode>, "title" | "footer"> & {
  /** file name or path for the code snippet */
  fileName?: string;
  openableFilename?: boolean | undefined;
  maxSize?: number;
  hideFileNameIcon?: boolean | undefined;
}) => {
  const code = useMemo(() => toDisplayString(value, maxSize), [value, maxSize]);

  return (
    <CommonCode
      {...props}
      value={code}
      copyThisInstead={copyThisInstead}
      title={
        fileName && (
          <>
            {hideFileNameIcon ? null : (
              <Description fontSize="small" color="disabled" />
            )}
            {openableFilename ? (
              <OpenablePath
                absolutePath={fileName}
                forceAbsolute
                propertyTextStyle={{
                  ...codeStyles,
                  fontSize: "0.85rem",
                  fontWeight: "bold",
                }}
              />
            ) : (
              fileName
            )}
          </>
        )
      }
      footer={
        value.length > maxSize ? (
          <Typography
            variant="body2"
            color="textSecondary"
            sx={{ px: 2, py: 1 }}
          >
            this is the start of it. the file is longer than{" "}
            {formatBytesSize(maxSize)}.
          </Typography>
        ) : null
      }
    />
  );
};
