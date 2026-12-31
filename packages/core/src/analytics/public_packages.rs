//! Which packages may be named in the analytics.
//!
//! The name of a private package says something about who made it, so only names that are on this list are ever sent. They
//! can't be looked up on npm to find out if they're public, because that would tell npm the private ones.

use crate::{mcp::report::package_of, validate::types_json::TypesJsonSchema};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use ts_rs::TS;

/// Nobody else can publish under these, and what's in them is open source
const SCOPES: &[&str] = &[
    "@algolia",
    "@angular",
    "@ant-design",
    "@apollo",
    "@ark-ui",
    "@auth",
    "@aws-cdk",
    "@aws-sdk",
    "@azure",
    "@babel",
    "@base-ui",
    "@base-ui-components",
    "@chakra-ui",
    "@clerk",
    "@cloudflare",
    "@codemirror",
    "@commitlint",
    "@dnd-kit",
    "@docusaurus",
    "@drizzle-team",
    "@effect",
    "@electron",
    "@elysiajs",
    "@emotion",
    "@esbuild",
    "@eslint",
    "@expo",
    "@fastify",
    "@floating-ui",
    "@fluentui",
    "@formatjs",
    "@fortawesome",
    "@google-cloud",
    "@graphql-codegen",
    "@graphql-tools",
    "@grpc",
    "@headlessui",
    "@heroicons",
    "@hono",
    "@hookform",
    "@inquirer",
    "@internationalized",
    "@ionic",
    "@jest",
    "@jridgewell",
    "@lexical",
    "@linaria",
    "@lingui",
    "@mantine",
    "@material-ui",
    "@mdx-js",
    "@mikro-orm",
    "@modelcontextprotocol",
    "@mui",
    "@nestjs",
    "@next",
    "@ngrx",
    "@nivo",
    "@nodelib",
    "@nrwl",
    "@nuxt",
    "@nx",
    "@octokit",
    "@opentelemetry",
    "@orpc",
    "@oxc-project",
    "@parcel",
    "@playwright",
    "@popperjs",
    "@prisma",
    "@radix-ui",
    "@react-aria",
    "@react-email",
    "@react-native",
    "@react-native-community",
    "@react-navigation",
    "@react-pdf",
    "@react-spring",
    "@react-stately",
    "@react-three",
    "@react-types",
    "@redux-devtools",
    "@reduxjs",
    "@remix-run",
    "@rollup",
    "@rspack",
    "@sanity",
    "@sentry",
    "@shikijs",
    "@shopify",
    "@sinclair",
    "@sindresorhus",
    "@slack",
    "@smithy",
    "@standard-schema",
    "@storybook",
    "@stripe",
    "@styled-system",
    "@supabase",
    "@sveltejs",
    "@swc",
    "@t3-oss",
    "@tailwindcss",
    "@tanstack",
    "@tauri-apps",
    "@testing-library",
    "@tiptap",
    "@trpc",
    "@tsconfig",
    "@turbo",
    "@typegoose",
    "@types",
    "@typescript",
    "@typescript-eslint",
    "@unocss",
    "@urql",
    "@vanilla-extract",
    "@vercel",
    "@vitejs",
    "@vitest",
    "@volar",
    "@vue",
    "@vueuse",
    "@webassemblyjs",
    "@xstate",
    "@xyflow",
    "@yarnpkg",
    "@zod",
];

/// Well-known ones without a scope. Someone's own package could be called like one of these too, but then this still only
/// says what's written here.
const NAMES: &[&str] = &[
    "ai",
    "ajv",
    "antd",
    "apollo-server",
    "arktype",
    "astro",
    "axios",
    "better-auth",
    "bull",
    "bullmq",
    "bun-types",
    "chai",
    "chakra-ui",
    "chart.js",
    "chokidar",
    "class-transformer",
    "class-validator",
    "classnames",
    "clsx",
    "commander",
    "convex",
    "csstype",
    "cypress",
    "d3",
    "date-fns",
    "dayjs",
    "discord.js",
    "drizzle-orm",
    "drizzle-zod",
    "effect",
    "electron",
    "elysia",
    "esbuild",
    "eslint",
    "ethers",
    "execa",
    "expo",
    "expo-router",
    "express",
    "fast-check",
    "fastify",
    "firebase",
    "firebase-admin",
    "formik",
    "fp-ts",
    "framer-motion",
    "googleapis",
    "graphql",
    "graphql-request",
    "highcharts",
    "hono",
    "i18next",
    "immer",
    "immutable",
    "io-ts",
    "jest",
    "joi",
    "jotai",
    "knex",
    "kysely",
    "langchain",
    "lodash",
    "lodash-es",
    "lucide-react",
    "luxon",
    "mobx",
    "mobx-react-lite",
    "mongodb",
    "mongoose",
    "motion",
    "next",
    "next-auth",
    "next-intl",
    "nuxt",
    "openai",
    "openapi-fetch",
    "openapi-types",
    "openapi-typescript",
    "pinia",
    "playwright",
    "playwright-core",
    "postgres",
    "preact",
    "prettier",
    "prisma",
    "prosemirror-model",
    "prosemirror-state",
    "prosemirror-view",
    "qs",
    "ramda",
    "react",
    "react-aria",
    "react-aria-components",
    "react-day-picker",
    "react-dom",
    "react-hook-form",
    "react-i18next",
    "react-intl",
    "react-native",
    "react-native-reanimated",
    "react-query",
    "react-redux",
    "react-router",
    "react-router-dom",
    "react-select",
    "react-table",
    "recharts",
    "redux",
    "redux-toolkit",
    "remeda",
    "reselect",
    "rollup",
    "runtypes",
    "rxjs",
    "sequelize",
    "sharp",
    "shiki",
    "slate",
    "socket.io",
    "socket.io-client",
    "solid-js",
    "stripe",
    "styled-components",
    "superjson",
    "superstruct",
    "svelte",
    "swr",
    "tailwind-merge",
    "tailwind-variants",
    "tailwindcss",
    "three",
    "ts-essentials",
    "ts-morph",
    "ts-pattern",
    "ts-toolbelt",
    "tsup",
    "type-fest",
    "typebox",
    "typeorm",
    "typescript",
    "undici",
    "undici-types",
    "urql",
    "utility-types",
    "valibot",
    "valtio",
    "vee-validate",
    "viem",
    "vite",
    "vitest",
    "vue",
    "vue-i18n",
    "vue-router",
    "wagmi",
    "webpack",
    "winston",
    "ws",
    "xstate",
    "yup",
    "zod",
    "zustand",
];

pub fn is_public(name: &str) -> bool {
    NAMES.contains(&name)
        || name
            .split_once('/')
            .is_some_and(|(scope, _)| SCOPES.contains(&scope))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PackageTypes {
    pub name: String,
    /// How many types it declares
    pub types: usize,
}

/// The ones that make the most types, without those that may not be named
pub fn packages_with_most_types(types: &TypesJsonSchema, limit: usize) -> Vec<PackageTypes> {
    let mut counts: HashMap<&str, usize> = HashMap::new();
    for resolved in types {
        let declaration = resolved.first_declaration.as_ref();
        if let Some(package) = declaration.and_then(|declaration| package_of(&declaration.path))
            && is_public(package)
        {
            *counts.entry(package).or_default() += 1;
        }
    }
    let mut packages: Vec<PackageTypes> = counts
        .into_iter()
        .map(|(name, types)| PackageTypes {
            name: name.to_string(),
            types,
        })
        .collect();
    packages.sort_by(|a, b| (b.types, &a.name).cmp(&(a.types, &b.name)));
    packages.truncate(limit);
    packages
}

/// How many copies there are of each, without those that may not be named
pub fn public_duplicates<'a>(
    duplicates: impl Iterator<Item = (&'a str, usize)>,
) -> BTreeMap<String, usize> {
    duplicates
        .filter(|(name, _)| is_public(name))
        .map(|(name, copies)| (name.to_string(), copies))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_names_a_private_package() {
        for name in [
            "zod",
            "react",
            "@types/node",
            "@mui/material",
            "@tanstack/router-core",
        ] {
            assert!(is_public(name), "{name}");
        }
        for name in [
            "@acme/secret-project",
            "secret-project",
            "zod-for-acme",
            "@muiacme/theme",
            "@types",
            "",
        ] {
            assert!(!is_public(name), "{name}");
        }
        let duplicates = [("zod", 2), ("@acme/secret-project", 3)];
        assert_eq!(
            public_duplicates(duplicates.into_iter()),
            BTreeMap::from([("zod".to_string(), 2)])
        );
    }

    #[test]
    fn is_sorted_and_has_nothing_twice() {
        for list in [SCOPES, NAMES] {
            for pair in list.windows(2) {
                assert!(pair[0] < pair[1], "{pair:?}");
            }
        }
    }

    #[test]
    fn counts_the_types_of_packages() {
        let of = |id: usize, path: &str| serde_json::json!({ "id": id, "recursionId": id, "flags": ["Object"], "firstDeclaration": { "path": path, "start": { "line": 1, "character": 1 }, "end": { "line": 1, "character": 2 } } });
        let types: TypesJsonSchema = serde_json::from_value(serde_json::json!([
            of(1, "/p/node_modules/zod/index.d.ts"),
            of(2, "/p/node_modules/@acme/secret-project/index.d.ts"),
            of(3, "/p/node_modules/react/index.d.ts"),
            of(4, "/p/node_modules/zod/index.d.ts"),
            of(5, "/p/src/a.ts"),
        ]))
        .unwrap();
        let counted = |limit| -> Vec<(String, usize)> {
            packages_with_most_types(&types, limit)
                .into_iter()
                .map(|package| (package.name, package.types))
                .collect()
        };
        assert_eq!(
            counted(10),
            [("zod".to_string(), 2), ("react".to_string(), 1)]
        );
        assert_eq!(counted(1), [("zod".to_string(), 2)]);
    }
}
