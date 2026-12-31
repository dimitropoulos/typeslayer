import type { SvgIconComponent } from "@mui/icons-material";
import AttachFile from "@mui/icons-material/AttachFile";
import DataArray from "@mui/icons-material/DataArray";
import DataObject from "@mui/icons-material/DataObject";
import Description from "@mui/icons-material/Description";
import DriveFileRenameOutline from "@mui/icons-material/DriveFileRenameOutline";
import FileCopy from "@mui/icons-material/FileCopy";
import HourglassBottom from "@mui/icons-material/HourglassBottom";
import SupervisorAccount from "@mui/icons-material/SupervisorAccount";
import Timelapse from "@mui/icons-material/Timelapse";
import { depthLimitInfo, typeRelationInfo } from "@typeslayer/validate";
import { analyzeTraceInfo } from "../../types/analyze-trace";

const icons: Record<string, SvgIconComponent> = {
  "total-types": DataObject,
  "total-relations": SupervisorAccount,
  "time-to-typecheck": HourglassBottom,
  "max-single-file-duration": Timelapse,
  "total-files": AttachFile,
  "types-json-size": Description,
  "trace-json-size": Description,
  "trace-count": DriveFileRenameOutline,
  duplicatePackageInstances: FileCopy,
};
for (const [id, { icon }] of [
  ...Object.entries(typeRelationInfo),
  ...Object.entries(depthLimitInfo),
  ...Object.entries(analyzeTraceInfo),
]) {
  icons[id] = icon;
}

/** Those of relations end with the kind of relation, e.g. `source_relations|max|unionTypes` */
export const getIcon = (id: string): SvgIconComponent =>
  icons[id.split("|").at(-1) ?? id] ?? DataArray;
