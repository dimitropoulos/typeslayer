import { formatMicroseconds } from "../../../components/utils";
import { type Measure, measures } from "./groups";

export const formatValue = (value: number, measure: Measure) =>
  measure === "checkTime" ? formatMicroseconds(value) : value.toLocaleString();

export const formatMeasure = (value: number, measure: Measure) =>
  measure === "checkTime"
    ? formatMicroseconds(value)
    : `${value.toLocaleString()} ${value === 1 ? measures[measure].slice(0, -1) : measures[measure]}`;

export const formatShare = (share: number) =>
  share > 0 && share < 0.001
    ? "< 0.1%"
    : `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`;
