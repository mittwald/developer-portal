import { readFile } from "fs/promises";
import * as path from "path";
import { OpenAPIV3 } from "openapi-types";
import isDeprecated from "@site/src/openapi/isDeprecated";
import { slugFromTagName } from "@site/src/openapi/slugFromTagName";
import {
  AI_OVERLAY_NAME,
  applyOverlaysToSpec,
  dereferenceSpec,
} from "@site/generator/util/spec";
import { canonicalizeTitle } from "@site/generator/util/title";
import type {
  ApiBodyProperty,
  ApiOperationEntry,
  ApiParameter,
} from "../../../mcp/src/searchIndex";
import { type Chunk, truncate } from "./chunk";

const MAX_DESCRIPTION_CHARS = 2000;
const MAX_FIELD_DESCRIPTION_CHARS = 200;

const HTTP_METHODS = Object.values(OpenAPIV3.HttpMethods);

type Schema = OpenAPIV3.SchemaObject;

function isReference(value: unknown): value is OpenAPIV3.ReferenceObject {
  return typeof value === "object" && value !== null && "$ref" in value;
}

function schemaType(
  schema: Schema | OpenAPIV3.ReferenceObject | undefined,
): string {
  if (!schema) {
    return "unknown";
  }
  if (isReference(schema)) {
    return schema.$ref.split("/").at(-1) ?? "object";
  }
  if (schema.type === "array") {
    return `array of ${schemaType(schema.items)}`;
  }
  if (schema.enum) {
    return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
  }
  if (schema.type) {
    return schema.format ? `${schema.type} (${schema.format})` : schema.type;
  }
  if (schema.oneOf || schema.anyOf) {
    return (schema.oneOf ?? schema.anyOf)!.map(schemaType).join(" | ");
  }
  return "object";
}

/** Top-level properties of a (dereferenced) request body schema */
function bodyProperties(
  schema: Schema | OpenAPIV3.ReferenceObject | undefined,
): ApiBodyProperty[] {
  if (!schema || isReference(schema)) {
    return [];
  }

  const properties: ApiBodyProperty[] = [];
  for (const member of schema.allOf ?? []) {
    properties.push(...bodyProperties(member));
  }

  const required = new Set(schema.required ?? []);
  for (const [name, property] of Object.entries(schema.properties ?? {})) {
    const description = isReference(property)
      ? undefined
      : property.description;
    properties.push({
      name,
      type: schemaType(property),
      required: required.has(name),
      ...(description
        ? { description: truncate(description, MAX_FIELD_DESCRIPTION_CHARS) }
        : {}),
    });
  }
  return properties;
}

function requestBody(
  operation: OpenAPIV3.OperationObject,
): ApiOperationEntry["requestBody"] {
  const body = operation.requestBody;
  if (!body || isReference(body)) {
    return undefined;
  }

  const contentTypes = Object.keys(body.content ?? {});
  const contentType =
    contentTypes.find((type) => type.includes("json")) ?? contentTypes[0];
  if (!contentType) {
    return undefined;
  }

  return {
    contentType,
    required: body.required ?? false,
    properties: bodyProperties(body.content[contentType].schema),
  };
}

function parameters(
  pathItem: OpenAPIV3.PathItemObject,
  operation: OpenAPIV3.OperationObject,
): ApiParameter[] {
  // Operation parameters override path-level parameters of the same name
  const byKey = new Map<string, OpenAPIV3.ParameterObject>();
  for (const parameter of [
    ...(pathItem.parameters ?? []),
    ...(operation.parameters ?? []),
  ]) {
    if (!isReference(parameter)) {
      byKey.set(`${parameter.in}:${parameter.name}`, parameter);
    }
  }

  return [...byKey.values()].map((parameter) => ({
    name: parameter.name,
    in: parameter.in,
    required: parameter.required ?? false,
    ...(parameter.description
      ? {
          description: truncate(
            parameter.description,
            MAX_FIELD_DESCRIPTION_CHARS,
          ),
        }
      : {}),
  }));
}

/**
 * Collects the operations of an API version from the spec in static/specs,
 * with the same overlays applied as for the rendered reference.
 */
export async function collectApiOperations(
  apiVersion: "v1" | "v2",
): Promise<Chunk[]> {
  const original = JSON.parse(
    await readFile(
      path.join("static", "specs", `openapi-${apiVersion}.json`),
      "utf-8",
    ),
  ) as OpenAPIV3.Document;
  const overlayed = await applyOverlaysToSpec(original, apiVersion, [
    AI_OVERLAY_NAME,
    "overlay",
  ]);
  const spec = await dereferenceSpec(overlayed);

  // Same as the reference generator: paths of v1 are relative to /v1, paths
  // of v2 already include /v2
  const basePath = new URL(
    spec.servers?.[0]?.url ?? `https://api.mittwald.de/${apiVersion}`,
  ).pathname.replace(/\/$/, "");

  const chunks: Chunk[] = [];

  for (const [urlPath, pathItem] of Object.entries(spec.paths)) {
    if (!pathItem) {
      continue;
    }

    for (const method of HTTP_METHODS) {
      const operation = pathItem[method];
      if (!operation?.operationId) {
        continue;
      }

      const fullPath = urlPath.startsWith(`${basePath}/`)
        ? urlPath
        : basePath + urlPath;
      const tags = operation.tags ?? [];
      const summary =
        canonicalizeTitle(operation.summary) ?? operation.operationId;
      const description = truncate(
        operation.description ?? "",
        MAX_DESCRIPTION_CHARS,
      );

      const entry: ApiOperationEntry = {
        kind: "api-operation",
        apiVersion,
        operationId: operation.operationId,
        method: method.toUpperCase(),
        path: fullPath,
        summary,
        description,
        tags,
        deprecated: isDeprecated(operation),
        // Operations are rendered below each of their tags; link the first
        url: `https://developer.mittwald.de/docs/${apiVersion}/reference/${slugFromTagName(tags[0] ?? "")}/${operation.operationId}/`,
        parameters: parameters(pathItem, operation),
        requestBody: requestBody(operation),
      };

      const text = [
        `API operation ${entry.operationId}${entry.deprecated ? " (deprecated)" : ""}`,
        `${entry.method} ${entry.path}`,
        `Tags: ${tags.join(", ")}`,
        summary,
        description,
        entry.parameters.length > 0 &&
          `Parameters: ${entry.parameters.map((p) => p.name).join(", ")}`,
        entry.requestBody?.properties.length &&
          `Request body: ${entry.requestBody.properties.map((p) => p.name).join(", ")}`,
      ]
        .filter(Boolean)
        .join("\n");

      chunks.push({ entry, text });
    }
  }

  return chunks;
}
