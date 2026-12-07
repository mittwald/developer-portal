import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import * as z from "zod";
import {
  type DeprecationInput,
  type DeprecationTranslation,
  deprecationSchema,
  deprecationTranslationSchema,
} from "./schema";
import type { DeprecationStatus } from "./types";

export interface DeprecationSource {
  slug: string;
  /** Path of the YAML file, relative to the current directory */
  file: string;
  /** With the texts of the translation, if there is one */
  input: DeprecationInput;
  status: DeprecationStatus;
}

/**
 * Directory of the translated deprecations of a locale, given the
 * localization directory of the locale (e.g. `i18n/de`); the same as the
 * directory of the plugin's translation files.
 */
export function localizedContentPath(localizationDir: string): string {
  return path.join(localizationDir, "deprecations");
}

function yamlFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs.readdirSync(dir).filter((file) => /\.ya?ml$/.test(file));
}

function readYaml<T>(source: string, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(parseYaml(fs.readFileSync(source, "utf-8")));
  if (!parsed.success) {
    throw new Error(
      `Invalid deprecation ${path.relative(".", source)}:\n${z.prettifyError(parsed.error)}`,
    );
  }
  return parsed.data;
}

/** Translations by slug; each must belong to a deprecation and match it */
function readTranslations(
  localizedPath: string,
  inputs: Map<string, DeprecationInput>,
): Map<string, DeprecationTranslation> {
  return new Map(
    yamlFiles(localizedPath).map((file) => {
      const source = path.join(localizedPath, file);
      const slug = path.parse(file).name;
      const translation = readYaml(source, deprecationTranslationSchema);
      const input = inputs.get(slug);

      const error = !input
        ? `there is no deprecation "${slug}"`
        : Boolean(input.replacement) !== Boolean(translation.replacement)
          ? `replacement must be given if, and only if, the deprecation has one`
          : undefined;
      if (error) {
        throw new Error(
          `Invalid deprecation translation ${path.relative(".", source)}: ${error}`,
        );
      }
      return [slug, translation];
    }),
  );
}

/**
 * Reads and validates `<contentPath>/<slug>.yaml`, with the texts of their
 * translations in `<localizedPath>/<slug>.yaml`, if given; drafts are skipped
 * in production builds. Synchronous, so that `sidebars.js` can use it as
 * well. Sorted: active deprecations by sunset date (unscheduled ones last),
 * then past ones, most recent sunset first.
 */
export function readDeprecations(
  contentPath: string,
  localizedPath?: string,
): DeprecationSource[] {
  const includeDrafts = process.env.NODE_ENV !== "production";
  const today = new Date().toISOString().slice(0, 10);

  const files = yamlFiles(contentPath).map((file) => ({
    slug: path.parse(file).name,
    source: path.join(contentPath, file),
  }));
  const inputs = new Map(
    files.map(({ slug, source }) => [
      slug,
      readYaml(source, deprecationSchema),
    ]),
  );
  const translations = localizedPath
    ? readTranslations(localizedPath, inputs)
    : new Map<string, DeprecationTranslation>();

  return files
    .map(({ slug, source }): DeprecationSource => {
      const input = inputs.get(slug)!;
      const { sunset } = input;
      return {
        slug,
        file: path.relative(".", source),
        input: { ...input, ...translations.get(slug) },
        status: sunset && sunset < today ? "past" : "active",
      };
    })
    .filter((d) => includeDrafts || !d.input.draft)
    .sort(compareDeprecations);
}

function compareDeprecations(
  a: DeprecationSource,
  b: DeprecationSource,
): number {
  if (a.status !== b.status) {
    return a.status === "active" ? -1 : 1;
  }
  if (a.status === "active") {
    return (a.input.sunset ?? "9999").localeCompare(b.input.sunset ?? "9999");
  }
  return (b.input.sunset ?? "").localeCompare(a.input.sunset ?? "");
}
