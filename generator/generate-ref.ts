import * as path from "path";
import * as fs from "fs";
import { OpenAPIV3 } from "openapi-types";
import * as url from "url";
import * as yaml from "yaml";
import compareOperation from "../src/openapi/compareOperation";
import isDeprecated from "../src/openapi/isDeprecated";
import * as ejs from "ejs";
import {
  AI_OVERLAY_NAME,
  applyOverlaysToSpec,
  dereferenceSpec,
  loadSpec,
  loadSpecPreview,
  SpecLoader,
  versionedOutputPath,
} from "./util/spec";
import {
  aiGenerationEnabled,
  generateOperationDocs,
} from "./util/ai_descriptions";
import { canonicalizeTitle } from "./util/title";
import { slugFromTagName } from "@site/src/openapi/slugFromTagName";
import {
  exportCompleteSidebar,
  exportSidebarItemsAsJson,
  SidebarRenderer,
} from "@site/generator/util/sidebar";
import HttpMethods = OpenAPIV3.HttpMethods;
import { APIVersion } from "@site/src/openapi/specs";

function determineServerURLAndBasePath(
  apiVersion: APIVersion,
  spec: OpenAPIV3.Document,
): [string, string] {
  let basePath = "";

  const serverURL =
    spec.servers?.[0].url ?? `https://api.mittwald.de/${apiVersion}`;
  if (serverURL) {
    const parsedServerURL = url.parse(serverURL);
    basePath = parsedServerURL.pathname ?? "";
  }

  return [serverURL, basePath];
}

function loadDescriptionOverride(
  apiVersion: APIVersion,
  operationId: string,
  part: "pre" | "post",
): string | undefined {
  const filename = part === "pre" ? "description.md" : "description-post.md";
  const descriptionOverridePath = path.join(
    "generator",
    "overlays",
    apiVersion,
    operationId,
    filename,
  );
  if (fs.existsSync(descriptionOverridePath)) {
    return fs.readFileSync(descriptionOverridePath, { encoding: "utf-8" });
  }
  if (fs.existsSync(descriptionOverridePath + "x")) {
    return fs.readFileSync(descriptionOverridePath + "x", {
      encoding: "utf-8",
    });
  }
  return undefined;
}

function loadCodeExample(
  apiVersion: APIVersion,
  operationId: string,
  language: string,
): string | undefined {
  const codeExamplePath = path.join(
    "generator",
    "overlays",
    apiVersion,
    operationId,
    `example-${language}.md`,
  );
  if (fs.existsSync(codeExamplePath)) {
    return fs.readFileSync(codeExamplePath, { encoding: "utf-8" });
  }
  return undefined;
}

async function renderAPISpecToFile(
  operationFile: string,
  urlPathWithBase: string,
  method: string,
  spec: OpenAPIV3.OperationObject,
  serverURL: string,
  apiVersion: APIVersion,
) {
  const withSDKExamples = apiVersion !== "v1";
  const summary = canonicalizeTitle(spec.summary);

  if (!spec.operationId) {
    return;
  }

  const descriptionOverridePre = loadDescriptionOverride(
    apiVersion,
    spec.operationId,
    "pre",
  );
  const descriptionOverridePost = loadDescriptionOverride(
    apiVersion,
    spec.operationId,
    "post",
  );

  const exampleOverrides = [
    ["curl", "cURL", loadCodeExample(apiVersion, spec.operationId, "curl")],
    [
      "javascript",
      "JavaScript SDK",
      loadCodeExample(apiVersion, spec.operationId, "javascript"),
    ],
    ["php", "PHP SDK", loadCodeExample(apiVersion, spec.operationId, "php")],
    ["cli", "mw CLI", loadCodeExample(apiVersion, spec.operationId, "cli")],
  ]
    .filter(([, , i]) => i !== undefined)
    .map(
      ([key, label, content]) =>
        `<TabItem key="${key}" value="${key}" label="${label}">\n\n${content}\n\n</TabItem>`,
    );

  // The operation is passed to several components on the page. Inlining it as
  // a JSX literal for each of them multiplied the size of the MDX files (and
  // the time to compile them); instead, it is written once next to the page
  // and imported from there.
  const specFileName = spec.operationId + ".spec.json";
  const specFile = path.join(path.dirname(operationFile), specFileName);

  const rendered = await ejs.renderFile(
    "generator/templates/operation.mdx.ejs",
    {
      yaml,
      summary,
      descriptionOverridePre,
      descriptionOverridePost,
      urlPathWithBase,
      method,
      spec,
      specFileName,
      withSDKExamples,
      exampleOverrides,
      serverURL,
    },
  );

  fs.writeFileSync(specFile, JSON.stringify(spec), { encoding: "utf-8" });
  fs.writeFileSync(operationFile, rendered, { encoding: "utf-8" });
}

function exportSpecToSource(
  spec: OpenAPIV3.Document,
  apiVersion: APIVersion,
  suffix: string = "",
) {
  fs.writeFileSync(
    `src/openapi/openapi-${apiVersion}${suffix}.json`,
    JSON.stringify(spec, null, 2),
  );
}

async function renderTagIndexPage(
  apiVersion: APIVersion,
  name: string,
  description: string | undefined,
  outputPath: string,
): Promise<void> {
  const indexFile = path.join(outputPath, "index.mdx");

  const overrideFile = path.join(
    "generator",
    "overlays",
    apiVersion,
    slugFromTagName(name) + ".mdx",
  );
  if (fs.existsSync(overrideFile)) {
    fs.copyFileSync(overrideFile, indexFile);
    return;
  }

  const content = await ejs.renderFile("generator/templates/index.mdx.ejs", {
    yaml,
    name,
    description,
    apiVersion,
  });

  fs.writeFileSync(indexFile, content, { encoding: "utf-8" });
}

class APIDocRenderer {
  private specLoader: SpecLoader = loadSpec;
  private tagFilter: (tag: OpenAPIV3.TagObject) => boolean = () => true;
  private outputPath: (apiVersion: APIVersion, path: string) => string;

  constructor(outputPath: (apiVersion: APIVersion, path: string) => string) {
    this.outputPath = outputPath;
  }

  public withSpecLoader(specLoader: SpecLoader): APIDocRenderer {
    const renderer = new APIDocRenderer(this.outputPath);
    renderer.specLoader = specLoader;
    renderer.tagFilter = this.tagFilter;
    return renderer;
  }

  public withTagFilter(
    tagFilter: (tag: OpenAPIV3.TagObject) => boolean,
  ): APIDocRenderer {
    const renderer = new APIDocRenderer(this.outputPath);
    renderer.specLoader = this.specLoader;
    renderer.tagFilter = tagFilter;
    return renderer;
  }

  public withOutputPath(
    outputPath: (apiVersion: APIVersion) => string,
  ): APIDocRenderer {
    const renderer = new APIDocRenderer(outputPath);
    renderer.specLoader = this.specLoader;
    renderer.tagFilter = this.tagFilter;
    return renderer;
  }

  public async renderAPIDocs(
    apiVersion: APIVersion,
    outputPathInDocs: string,
    sidebarRenderer: SidebarRenderer,
  ) {
    const sidebar = [];
    const originalSpec = await this.specLoader(apiVersion);
    // The AI overlay is applied first, so that the manually maintained overlay
    // takes precedence over the generated summaries and descriptions.
    const overlayedSpec = await applyOverlaysToSpec(originalSpec, apiVersion, [
      AI_OVERLAY_NAME,
      outputPathInDocs === "preview" ? "overlay-preview" : "overlay",
    ]);
    const spec = await dereferenceSpec(overlayedSpec);
    const outputPath = this.outputPath(apiVersion, outputPathInDocs);
    const [serverURL, basePath] = determineServerURLAndBasePath(
      apiVersion,
      spec,
    );

    console.log("generating API for ", spec.info.title);

    // The tag directories are generated entirely: remove them first, so that
    // pages of operations or tags that no longer exist (or that were rendered
    // with an older template) do not remain and break the build
    fs.mkdirSync(outputPath, { recursive: true });
    for (const entry of fs.readdirSync(outputPath, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        fs.rmSync(path.join(outputPath, entry.name), {
          recursive: true,
          force: true,
        });
      }
    }

    exportSpecToSource(
      originalSpec,
      apiVersion,
      outputPathInDocs === "preview" ? "-preview" : "",
    );

    const tags = (spec.tags ?? [])
      .filter(this.tagFilter)
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const { name, description } of tags) {
      const slug = slugFromTagName(name);
      const operationsDir = path.join(outputPath, slug);

      let sidebarItems = [];

      fs.mkdirSync(operationsDir, { recursive: true });

      for (const urlPath of Object.keys(spec.paths)) {
        const operations = spec.paths[urlPath]!;
        const urlPathWithBase =
          basePath + urlPath.replace(new RegExp(`${basePath}/`), "/");
        for (const method of Object.keys(operations) as HttpMethods[]) {
          const operation = operations[method]!;
          if (operation.tags?.includes(name)) {
            // Strip trailing dot from summary because they are annoying in the sidebar
            const summary = canonicalizeTitle(operation.summary);
            const operationFile = path.join(
              operationsDir,
              operation.operationId + ".mdx",
            );

            const deprecated = isDeprecated(operation);
            const classNames = [`api-operation-${method}`];
            if (deprecated) {
              classNames.push("api-operation-deprecated");
            }

            sidebarItems.push({
              type: "doc",
              id: `${outputPathInDocs}/${slug}/${operation.operationId}`,
              className: classNames.join(" "),
              customProps: {
                method,
                path: urlPath,
                deprecated,
                summary,
              },
            });

            await renderAPISpecToFile(
              operationFile,
              urlPathWithBase,
              method,
              operation,
              serverURL,
              apiVersion,
            );
          }
        }
      }

      sidebarItems = sidebarItems.sort((a, b) =>
        compareOperation(a.customProps, b.customProps),
      );

      await renderTagIndexPage(apiVersion, name, description, operationsDir);

      sidebar.push({
        type: "category",
        label: name,
        link: {
          type: "doc",
          id: `${outputPathInDocs}/${slug}/index`,
        },
        items: sidebarItems,
      });
    }

    await sidebarRenderer(sidebar);
  }
}

(async () => {
  if (aiGenerationEnabled()) {
    await generateOperationDocs("v2", await loadSpec("v2"));
  }

  const prodRenderer = new APIDocRenderer(versionedOutputPath("v2"));
  const previewRenderer = prodRenderer
    .withSpecLoader(loadSpecPreview)
    .withTagFilter(() => false);

  await prodRenderer.renderAPIDocs(
    "v1",
    "reference",
    exportCompleteSidebar("versioned_sidebars/version-v1-sidebars.json"),
  );
  await prodRenderer.renderAPIDocs(
    "v2",
    "reference",
    exportSidebarItemsAsJson("sidebar.reference.json"),
  );
  await previewRenderer.renderAPIDocs(
    "v2",
    "preview",
    exportSidebarItemsAsJson("sidebar.preview.json"),
  );
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
