import { test } from "vitest";
import { withoutOutputs } from "../test/backend";
import { checkPage, paths } from "../test/pages";

test.each(paths)("%s opens", path => checkPage(path, withoutOutputs));
