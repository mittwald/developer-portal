import type { TranslationFile } from "@docusaurus/types";

/*
 * Texts of the pages the plugin generates (headings, intro of the overview),
 * translated like the options of the blog plugin: through the translation
 * file i18n/<locale>/deprecations/options.json. Texts of the page components
 * are translated with <Translate> (i18n/<locale>/code.json).
 */

const DESCRIPTIONS = {
  title: "Title of the deprecations overview and of the feeds",
  description: "Description of the deprecations overview and of the feeds",
  intro: "Text below the description on the deprecations overview",
  empty: "Shown on the deprecations overview if there are none",
  upcoming: "Heading of the upcoming deprecations on the overview",
  past: "Heading of the past deprecations on the overview",
  affectedOperations: "Heading of the affected API operations of a deprecation",
  details: "Heading of the details of a deprecation",
  replacement: "Heading of the replacement of a deprecation",
} as const;

export type DeprecationMessages = Record<keyof typeof DESCRIPTIONS, string>;

export function defaultMessages({
  title,
  description,
}: {
  title: string;
  description: string;
}): DeprecationMessages {
  return {
    title,
    description,
    intro: "Deprecated APIs and features keep working until their sunset date.",
    empty: "There are no deprecations at the moment.",
    upcoming: "Upcoming",
    past: "Past",
    affectedOperations: "Affected API operations",
    details: "Details",
    replacement: "Replacement",
  };
}

const keys = Object.keys(DESCRIPTIONS) as (keyof DeprecationMessages)[];

export function messagesTranslationFile(
  messages: DeprecationMessages,
): TranslationFile {
  return {
    path: "options",
    content: Object.fromEntries(
      keys.map((key) => [
        key,
        { message: messages[key], description: DESCRIPTIONS[key] },
      ]),
    ),
  };
}

export function translateMessages(
  messages: DeprecationMessages,
  translationFile: TranslationFile | undefined,
): DeprecationMessages {
  return Object.fromEntries(
    keys.map((key) => [
      key,
      translationFile?.content[key]?.message ?? messages[key],
    ]),
  ) as DeprecationMessages;
}
