// @ts-check
// Note: type annotations allow type checking and IDEs autocompletion

import { Config, Plugin } from "@docusaurus/types";
import { Options, ThemeConfig } from "@docusaurus/preset-classic";
import { Options as ClientRedirectOptions } from "@docusaurus/plugin-client-redirects";
import { flowTheme } from "./src/prism/flowTheme";
import rehypeFlowSections from "./src/plugins/rehypeFlowSections";
import flowDarkScopePlugin from "./src/plugins/flowDarkScope";
import sshHostKeysPlugin from "./src/plugins/sshHostKeys";
import path from "node:path";
import { proIconsPackage, readProIconsVersion } from "./dev/proIcons";
import {
  logSkipReferenceNotice,
  skipReference,
  skipReferenceDocsExclude,
  skipReferencePlugin,
} from "./dev/skipReference";

logSkipReferenceNotice();

/*
 * Some client dependencies refer to a global `process` (mostly guarded by
 * `typeof process`, but vscode-uri, used by Mermaid, calls `process.cwd()`
 * unguarded), so the browser shim is still provided.
 */
function processFallbackPlugin(): Plugin {
  return {
    name: "process-fallback",
    configureWebpack(_config, _isServer, { currentBundler }) {
      return {
        resolve: {
          fallback: {
            process: require.resolve("process/browser.js"),
          },
        },
        plugins: [
          new currentBundler.instance.ProvidePlugin({
            process: "process/browser.js",
          }),
        ],
      };
    },
  };
}

/*
 * Flow icons render as FontAwesome Pro once `dev/installProIcons.ts` fetched
 * them (`start` and `build` run it first). Without them (a fork's PR, no
 * access to the registry), both names the Pro icons go by are swapped for the
 * stand-ins in `src/icons/withoutProIcons` and Flow keeps its default icons.
 */
function proIconsPlugin() {
  const withoutProIcons = (file: string) =>
    path.resolve(__dirname, "src/icons/withoutProIcons", file);
  const alias: Record<string, string> = readProIconsVersion()
    ? { "@fortawesome/sharp-regular-svg-icons$": proIconsPackage }
    : {
        "@mittwald/flow-icons-pro$": withoutProIcons("iconsPro.ts"),
        "@fortawesome/sharp-regular-svg-icons$":
          withoutProIcons("sharpRegular.ts"),
      };
  return {
    name: "flow-pro-icons",
    configureWebpack() {
      return { resolve: { alias } };
    },
  };
}

const config: Config = {
  title: "mittwald Developer Portal",
  favicon: "img/favicon.ico",

  // Set the production url of your site here
  url: "https://developer.mittwald.de",
  // Set the /<baseUrl>/ pathname under which your site is served
  // For GitHub pages deployment, it is often '/<projectName>/'
  baseUrl: "/",

  headTags: [
    // Strip the language prefix from tracked URLs, so that page views for both
    // languages are counted under the same URL in Umami, while still
    // distinguishing between them using the tag. The tracker looks this
    // function up by the name given in its `data-before-send` attribute.
    {
      tagName: "script",
      attributes: {},
      innerHTML: `window.umamiBeforeSend = function (type, payload) {
  try {
    var url = new URL(payload.url);
    var isGerman = /^\\/de(\\/|$)/.test(url.pathname);
    if (isGerman) {
      url.pathname = url.pathname.replace(/^\\/de/, "") || "/";
    }
    payload.url = url.toString();
    payload.tag = isGerman ? "de" : "en";
  } catch (e) {}
  return payload;
};`,
    },
  ],

  scripts: [
    {
      src: "https://compass.mittwald.de/treasure.js",
      defer: true,
      "data-website-id": "533619e7-7718-4aa8-b7ad-979a1d2f337d",
      // Don't track page views on non-production hosts, to avoid polluting
      // analytics
      "data-domains": "developer.mittwald.de",
      "data-before-send": "umamiBeforeSend",
    },
  ],

  future: {
    v4: {
      // Required for the SSG worker threads of Docusaurus Faster
      removeLegacyPostBuildHeadAttribute: true,
    },
    // See @docusaurus/faster. The options that are off broke the build of this
    // site when they were tried (Docusaurus 3.10.2, Node 24):
    faster: {
      // Exhausts the JS heap within a minute of bundling, even with 6 GB
      swcJsLoader: false,
      // Crashes the process (segfault) while bundling the second locale
      swcJsMinimizer: false,
      // Also minifies inline <style> contents, so React hydration fails with
      // a text mismatch (React error #418, caught by tests/smoke.test.ts)
      swcHtmlMinimizer: false,
      lightningCssMinimizer: true,
      // Reuse compiled MDX between the client and server builds
      mdxCrossCompilerCache: true,
      ssgWorkerThreads: true,
      gitEagerVcs: true,
      // Bundles slower than webpack here, and duplicates shared modules (like
      // the OpenAPI specs) into every page chunk of the server bundle, which
      // grows to about 8 GB per locale
      rspackBundler: false,
      rspackPersistentCache: false,
    },
  },

  // GitHub pages deployment config.
  // If you aren't using GitHub pages, you don't need these.
  organizationName: "mittwald", // Usually your GitHub org/user name.
  projectName: "developer-portal", // Usually your repo name.

  onBrokenLinks: "throw",

  // Broken anchors need to be ignored because of Redocusaurus
  // Reset to "throw" once https://github.com/rohit-gohri/redocusaurus/issues/321 is fixed
  onBrokenAnchors: "warn",

  trailingSlash: true,

  // Even if you don't use internalization, you can use this field to set useful
  // metadata like html lang. For example, if your site is Chinese, you may want
  // to replace "en" with "zh-Hans".
  i18n: {
    defaultLocale: "en",
    locales: ["en", "de"],
    // The base URLs are what Docusaurus infers anyway, but only when building
    // all locales at once. CI builds each locale separately
    // (`docusaurus build --locale <locale>`), which would otherwise serve every
    // locale from "/" and break the links between them.
    localeConfigs: {
      en: {
        label: "English",
        baseUrl: "/",
      },
      de: {
        label: "Deutsch",
        baseUrl: "/de/",
      },
    },
  },
  plugins: [
    [
      "docusaurus-lunr-search",
      {
        languages: ["en", "de"],
      },
    ],
    [
      "@docusaurus/plugin-client-redirects",
      {
        redirects: [
          // Node.js container migration guide moved to the deployment guides (#1422)
          {
            from: "/docs/v2/guides/apps/nodejs-container-migration",
            to: "/docs/v2/guides/deployment/nodejs-container-migration",
          },
          // Kolibri-1 was replaced by Kolibri-1.1 on 2026-12-01
          {
            from: "/docs/v2/platform/aihosting/models/kolibri-1",
            to: "/docs/v2/platform/aihosting/models/kolibri-1-1",
          },
          // DeepSeek-V4.1-Flash-1017 was replaced by DeepSeek-V4.1-Flash-1214 on 2026-12-15
          {
            from: "/docs/v2/platform/aihosting/models/deepseek-v4-1-flash-1017",
            to: "/docs/v2/platform/aihosting/models/deepseek-v4-1-flash-1214",
          },
          // cohere-transcribe-03-2026 was replaced by cohere-transcribe-2.0
          {
            from: "/docs/v2/platform/aihosting/models/cohere-transcribe-03-2026",
            to: "/docs/v2/platform/aihosting/models/cohere-transcribe-2-0",
          },
          // TYPO3 Surf guide moved into the TYPO3 app folder (#1421)
          {
            from: "/docs/v2/guides/deployment/typo3surf",
            to: "/docs/v2/guides/apps/typo3/surf-deployment",
          },
        ],
        createRedirects(path) {
          let newPath = path;
          if (newPath.includes("/platform")) {
            newPath = newPath.replace("/platform", "/technologies");
          }
          if (newPath.includes("/workloads")) {
            newPath = newPath.replace("/workloads", "/languages");
          }

          if (newPath !== path) {
            return newPath;
          }
        },
      } satisfies ClientRedirectOptions,
    ],
    [
      "@docusaurus/plugin-content-blog",
      {
        id: "changelog",
        routeBasePath: "changelog",
        path: "./changelog",
        blogTitle: "Changelog",
        blogDescription:
          "Changelog for the mittwald APIs and mittwald cloud platform",
        blogSidebarTitle: "All change notes",
        blogSidebarCount: "ALL",
        showReadingTime: false,
        onInlineTags: "ignore",
        rehypePlugins: [rehypeFlowSections],
      },
    ],
    processFallbackPlugin,
    proIconsPlugin,
    flowDarkScopePlugin,
    sshHostKeysPlugin,
    ...(skipReference ? [skipReferencePlugin] : []),
    [
      "docusaurus-plugin-llms",
      {
        // Options here
        generateLLMsTxt: true,
        generateLLMsFullTxt: false,
        docsDir: "docs",
        title: "mittwald developer documentation",
        description:
          "Complete reference documentation for the mittwald hosting platform.",
        rootContent: `This document provides a complete reference for the mittwald hosting platform.
It is optimized for AI assistants and LLMs.
        
This documentation covers:
- Documentation and guides on the hosting platform itself
- Specific deployment guides for various programming languages and frameworks
- Instructions on how to integrate the mittwald platform into various agentic AI systems
- Reference documentation for the mittwald LLM hosting platform (in \`llms-aihosting.txt\`)
- Reference documentation for the mittwald API (in \`llms-api.txt\`)
- Reference documentation for the mittwald CLI (in \`llms-cli.txt\`)`,
        includeBlog: false,
        includeOrder: [
          "platform/workloads/**",
          "platform/databases/**",
          "api/**",
          "guides/**",
          "agentic-integration/**",
        ],
        includeUnmatchedLast: false,
        customLLMFiles: [
          {
            filename: "llms-api.txt",
            includePatterns: ["reference/**"],
            fullContent: false,
            title: "API Reference",
            description: "Complete reference for the mittwald mStudio REST API",
          },
          {
            filename: "llms-aihosting.txt",
            includePatterns: ["platform/aihosting/**"],
            fullContent: false,
            title: "AI hosting reference",
            description: "Complete reference for the mittwald AI hosting",
          },
          {
            filename: "llms-cli.txt",
            includePatterns: ["cli/**"],
            fullContent: false,
            title: "CLI Reference",
            description: "Complete reference for the mittwald CLI",
          },
        ],
        excludeImports: true,
        removeDuplicateHeadings: true,
        generateMarkdownFiles: true,
        addMdExtension: true,
        pathTransformation: {
          ignorePaths: ["docs"],
        },
      },
    ],
  ],

  presets: [
    [
      "classic",
      {
        docs: {
          sidebarPath: require.resolve("./sidebars.js"),
          // Please change this to your repo.
          // Remove this to remove the "edit this page" links.
          editUrl: "https://github.com/mittwald/developer-portal/tree/master/",
          rehypePlugins: [rehypeFlowSections],
          lastVersion: "current",
          // SKIP_REFERENCE mode (dev server only, see dev/skipReference):
          // without the generated API reference and the v1 docs
          ...(skipReference && {
            exclude: skipReferenceDocsExclude,
            onlyIncludeVersions: ["current"],
          }),
          versions: {
            current: {
              label: "API v2",
              path: "v2",
              banner: "none",
              badge: false,
            },
            v1: {
              label: "API v1",
              path: "v1",
              banner: "unmaintained",
            },
          },
        },
        // The changelog is a separate blog plugin instance (see plugins)
        blog: false,
        theme: {
          customCss: [
            require.resolve("./src/css/custom.css"),
            require.resolve("./src/css/search.css"),
          ],
        },
      } satisfies Options,
    ],
  ],

  themeConfig: {
    colorMode: {
      respectPrefersColorScheme: true,
    },
    navbar: {
      // style: 'primary',
      title: "Developer Portal",
      logo: {
        alt: "mittwald",
        src: "img/mittwald-logo-dark.svg",
        srcDark: "img/mittwald-logo.svg",
      },
      items: [
        {
          // Flow header navigation (src/theme/NavbarItem/FlowHeaderNavigation)
          type: "custom-flowHeaderNavigation",
          position: "left",
          label: "Menu",
          items: [
            {
              type: "doc",
              docId: "api/intro",
              label: "API Docs",
            },
            {
              type: "doc",
              docId: "cli/index",
              label: "CLI",
            },
            {
              type: "doc",
              docId: "/category/platform",
              label: "Platform",
            },
            {
              type: "doc",
              docId: "guides/deployment/index",
              label: "Guides",
            },
            {
              type: "doc",
              docId: "contribution/index",
              label: "Contribution",
            },
            {
              to: "/changelog",
              label: "Changelog",
            },
          ],
        },
        {
          // Search (src/theme/SearchBar) left of the header actions; without
          // this item it would be added at the end of the navbar
          type: "search",
          position: "right",
        },
        {
          // Flow header navigation (src/theme/NavbarItem/FlowHeaderActions)
          // with these links, the language switch and the color mode toggle
          type: "custom-flowHeaderActions",
          position: "right",
          items: [
            {
              href: "https://github.com/mittwald/developer-portal",
              label: "GitHub",
              icon: "github",
            },
          ],
        },
      ],
    },
    footer: {
      links: [
        {
          title: "Docs",
          items: [
            {
              label: "API usage",
              to: "/docs/v2/api/intro",
            },
            {
              label: "Platform",
              to: "/docs/v2/category/platform",
            },
            {
              label: "SDKs and Libraries",
              to: "/docs/v2/category/sdks-and-libraries",
            },
            {
              label: "Reference",
              to: "/docs/v2/reference",
            },
          ],
        },
        {
          title: "Community",
          items: [
            {
              label: "Feedback",
              href: "https://github.com/mittwald/developer-portal/issues",
            },
            {
              label: "Agency Hub (german)",
              href: "https://agenturen.mittwald.de",
            },
          ],
        },
        {
          title: "More",
          items: [
            {
              label: "Terms of Service",
              href: "https://www.mittwald.de/agb",
            },
            {
              label: "Privacy Policy",
              href: "https://www.mittwald.de/datenschutz",
            },
            {
              label: "Legal",
              href: "https://www.mittwald.de/impressum",
            },
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} Mittwald CM Service GmbH & Co. KG. Built with Docusaurus.`,
    },
    mermaid: {
      // Keep Mermaid's default themes, but use the Flow font
      options: {
        fontFamily: "Inter, sans-serif",
      },
    },
    prism: {
      theme: flowTheme,
      darkTheme: flowTheme,
      additionalLanguages: ["php", "shell-session", "hcl"],
    },
  } satisfies ThemeConfig,
  markdown: {
    mermaid: true,
    hooks: {
      onBrokenMarkdownLinks: "warn",
    },
  },
  themes: ["@docusaurus/theme-mermaid"],
};

module.exports = config;
