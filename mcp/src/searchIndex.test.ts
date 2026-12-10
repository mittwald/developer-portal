import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalize } from "./embeddings.ts";
import {
  type ApiOperationEntry,
  type CliCommandEntry,
  type DocSectionEntry,
  encodeVector,
  type IndexEntry,
  INDEX_FORMAT_VERSION,
  renderQuery,
  SearchIndex,
} from "./searchIndex.ts";

function operation(
  operationId: string,
  overrides: Partial<ApiOperationEntry> = {},
): ApiOperationEntry {
  return {
    kind: "api-operation",
    apiVersion: "v2",
    operationId,
    method: "GET",
    path: `/v2/${operationId}`,
    summary: operationId,
    description: "",
    tags: [],
    deprecated: false,
    url: `https://example.com/${operationId}`,
    parameters: [],
    ...overrides,
  };
}

function command(name: string): CliCommandEntry {
  return {
    kind: "cli-command",
    command: name,
    summary: "",
    help: "",
    url: "https://example.com/cli",
  };
}

function section(url: string): DocSectionEntry {
  return {
    kind: "doc-section",
    title: "Page",
    breadcrumbs: ["Page"],
    url,
    content: "",
  };
}

function buildIndex(entries: [IndexEntry, number[]][]): SearchIndex {
  return new SearchIndex({
    formatVersion: INDEX_FORMAT_VERSION,
    createdAt: "2026-01-01T00:00:00Z",
    embedding: { model: "test", queryTemplate: "{query}" },
    entries: entries.map(([entry, vector]) => ({
      ...entry,
      embedding: encodeVector(normalize(vector)),
    })),
  });
}

const isOperation = (entry: IndexEntry): entry is ApiOperationEntry =>
  entry.kind === "api-operation";
const isCommand = (entry: IndexEntry): entry is CliCommandEntry =>
  entry.kind === "cli-command";
const isSection = (entry: IndexEntry): entry is DocSectionEntry =>
  entry.kind === "doc-section";

describe("SearchIndex", () => {
  it("ranks by cosine similarity", () => {
    const index = buildIndex([
      [operation("a"), [1, 0, 0]],
      [operation("b"), [0, 1, 0]],
      [operation("c"), [1, 1, 0]],
    ]);

    const results = index.search({
      queryVector: normalize([1, 0.1, 0]),
      queryText: "something",
      filter: isOperation,
      limit: 2,
    });

    assert.deepEqual(
      results.map((r) => r.entry.operationId),
      ["a", "c"],
    );
    assert.ok(results[0].score > results[1].score);
    assert.equal(results[0].exactMatch, false);
  });

  it("ranks exact identifier matches first", () => {
    const index = buildIndex([
      [operation("project-list-projects"), [0, 1, 0]],
      [operation("other"), [1, 0, 0]],
      [command("mw database mysql dump DATABASE-ID"), [0, 1, 0]],
      [command("mw database mysql list"), [1, 0, 0]],
    ]);
    const queryVector = normalize([1, 0, 0]);

    const [operationResult] = index.search({
      queryVector,
      queryText: "Project-List-Projects",
      filter: isOperation,
      limit: 1,
    });
    assert.equal(operationResult.entry.operationId, "project-list-projects");
    assert.equal(operationResult.exactMatch, true);

    for (const queryText of [
      "mw database mysql dump",
      "database mysql dump",
      "`mw database mysql dump DATABASE-ID`",
    ]) {
      const [commandResult] = index.search({
        queryVector,
        queryText,
        filter: isCommand,
        limit: 1,
      });
      assert.equal(
        commandResult.entry.command,
        "mw database mysql dump DATABASE-ID",
        queryText,
      );
    }
  });

  it("applies filter and weight", () => {
    const index = buildIndex([
      [operation("deprecated", { deprecated: true }), [1, 0, 0]],
      [operation("current"), [1, 0.2, 0]],
      [operation("v1", { apiVersion: "v1" }), [1, 0, 0]],
    ]);

    const results = index.search({
      queryVector: normalize([1, 0, 0]),
      queryText: "query",
      filter: (entry): entry is ApiOperationEntry =>
        isOperation(entry) && entry.apiVersion === "v2",
      weight: (entry) => (entry.deprecated ? 0.9 : 1),
      limit: 5,
    });

    assert.deepEqual(
      results.map((r) => r.entry.operationId),
      ["current", "deprecated"],
    );
  });

  it("collapses results of the same group", () => {
    const index = buildIndex([
      [section("https://example.com/a"), [1, 0, 0]],
      [section("https://example.com/a"), [1, 0.1, 0]],
      [section("https://example.com/b"), [0, 1, 0]],
    ]);

    const results = index.search({
      queryVector: normalize([1, 0, 0]),
      queryText: "query",
      filter: isSection,
      groupBy: (entry) => entry.url,
      limit: 5,
    });

    assert.deepEqual(
      results.map((r) => r.entry.url),
      ["https://example.com/a", "https://example.com/b"],
    );
  });

  it("rejects queries with other dimensions", () => {
    const index = buildIndex([[operation("a"), [1, 0, 0]]]);
    assert.throws(() =>
      index.search({
        queryVector: normalize([1, 0]),
        queryText: "query",
        filter: isOperation,
        limit: 1,
      }),
    );
  });
});

describe("renderQuery", () => {
  it("fills in task and query", () => {
    assert.equal(
      renderQuery("Instruct: {task}\nQuery: {query}", "cli-command", "  x  "),
      "Instruct: Given a task that a developer wants to perform with the mittwald CLI (mw), retrieve the CLI command that performs it\nQuery: x",
    );
  });
});
