import { test } from "vitest";
import { checkPage, paths } from "../test/pages";

test.each(paths)("%s opens", path => checkPage(path));
