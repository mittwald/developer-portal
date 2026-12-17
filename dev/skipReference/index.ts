import { existsSync } from "node:fs";
import path from "node:path";
import logger from "@docusaurus/logger";
import { GlobExcludeDefault } from "@docusaurus/utils";
import type { LoadContext, Plugin } from "@docusaurus/types";

/*
 * SKIP_REFERENCE mode: a development server without the generated API
 * reference (`docs/reference/<tag>/**`, ~630 pages) and without the v1 docs
 * version (its sidebar consists of generated v1 reference pages), for
 * contributors who work on the guides. Used by `docusaurus.config.ts` and
 * `sidebars.js`.
 *
 * Enabled with `SKIP_REFERENCE=1 npm start` or `npm run start:no-reference`
 * (which works in every shell, including Windows cmd), and only ever for
 * `docusaurus start`: a build or any other command always includes the
 * reference, so that a published site can never miss it.
 */

const command = process.argv[2];

function skipReferenceRequested(): boolean {
  const value = process.env.SKIP_REFERENCE?.trim().toLowerCase();
  const fromEnv = !!value && value !== "0" && value !== "false";
  const fromScript = process.env.npm_lifecycle_event === "start:no-reference";
  return fromEnv || fromScript;
}

const requested = skipReferenceRequested();

export const skipReference = requested && command === "start";

/** Logs whether SKIP_REFERENCE mode is active (or ignored); call it once */
export function logSkipReferenceNotice(): void {
  if (skipReference) {
    logger.info`SKIP_REFERENCE mode: starting without the generated API reference and the v1 docs, links into the reference will 404 locally (see CONTRIBUTING.md).`;
  } else if (requested) {
    logger.warn`SKIP_REFERENCE is ignored for code=${`docusaurus ${command ?? ""}`}: it only applies to the development server (code=${"docusaurus start"}).`;
  }
}

/**
 * The `exclude` option of the docs plugin replaces its defaults, so they are
 * repeated here. `reference/index.mdx` is kept: the footer links to it, and
 * it lists the link from `skippedReferenceSidebarItems`.
 */
export const skipReferenceDocsExclude: string[] = [
  ...GlobExcludeDefault,
  "reference/*/**",
];

/** Takes the place of the generated `sidebar.reference.json` */
export const skippedReferenceSidebarItems = [
  {
    type: "link" as const,
    label: "API reference (skipped locally)",
    href: "https://developer.mittwald.de/docs/v2/reference/",
    description:
      "The dev server runs with SKIP_REFERENCE, so the generated API reference is not available locally. Open it on developer.mittwald.de instead.",
  },
];

/*
 * Files written by `npm run generate` that the site's components import, and
 * the files checked into the repository that stand in for them. The specs in
 * `static/specs` are weekly snapshots of the same specs that the generator
 * fetches from the API.
 */
const generatedFileFallbacks: Record<string, string> = {
  "src/openapi/openapi-v1.json": "static/specs/openapi-v1.json",
  "src/openapi/openapi-v2.json": "static/specs/openapi-v2.json",
  "src/openapi/openapi-v2-preview.json": "static/specs/openapi-v2-dev.json",
  "sidebar.reference.json": "dev/skipReference/emptySidebar.json",
};

/**
 * Lets the dev server start in SKIP_REFERENCE mode without having run
 * `npm run generate`: imports of generated files that do not exist are
 * redirected to their checked-in stand-ins. Generated files that exist are
 * used as they are.
 */
export function skipReferencePlugin(context: LoadContext): Plugin {
  const replacements = new Map<string, string>();
  for (const [generated, fallback] of Object.entries(generatedFileFallbacks)) {
    const generatedPath = path.join(context.siteDir, generated);
    if (!existsSync(generatedPath)) {
      replacements.set(generatedPath, path.join(context.siteDir, fallback));
    }
  }

  return {
    name: "skip-reference",
    configureWebpack(_config, _isServer, utils) {
      if (replacements.size === 0) {
        return {};
      }

      const { NormalModuleReplacementPlugin } = utils.currentBundler.instance;
      return {
        plugins: [
          new NormalModuleReplacementPlugin(
            /(openapi-[\w-]+|sidebar\.reference)\.json$/,
            (resource: { request: string; context: string }) => {
              const requested = resource.request.startsWith("@site/")
                ? path.join(
                    context.siteDir,
                    resource.request.slice("@site/".length),
                  )
                : path.resolve(resource.context, resource.request);
              const fallback = replacements.get(requested);
              if (fallback) {
                resource.request = fallback;
              }
            },
          ),
        ],
      };
    },
  };
}
