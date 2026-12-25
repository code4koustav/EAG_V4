---
name: graphify
user-invocable: true
description: >
  Repository knowledge graph installed by FinOpsLens. Use before exploring or reading many files,
  for architecture, ownership, "where is X defined", "what imports Y", or impact questions.
  Answers from graphify-out/ at a fraction of the tokens of a file crawl.
---

# Repository knowledge graph (graphify)

FinOpsLens builds and refreshes a local knowledge graph of this workspace automatically.
No graphify CLI, Python, or other install is required.

## Artifacts

- `graphify-out/GRAPH_REPORT.md`: architecture digest with symbol hubs and import hubs.
- `graphify-out/graph.json`: every indexed file with its `symbols` and `imports`, plus `edges`
  (`contains` for file to symbol, `imports` for file to module).

## How to use

1. Read `graphify-out/GRAPH_REPORT.md` first for an overview and the likely owning files.
2. For structural questions, search `graphify-out/graph.json` instead of opening source files:
   - Where is `Foo` defined: find the file whose `symbols` contain `Foo`.
   - Who imports `bar`: find files whose `imports` contain `bar`.
3. Open only the files the graph points to. Read full files only to edit them or when the graph
   cannot answer the question.

## Rules

- Prefer the graph over broad workspace searches or reading whole directories.
- Do not edit files under `graphify-out/`; FinOpsLens regenerates them after workspace changes.
- If `graphify-out/` is missing, the graph is still being built; fall back to targeted searches.
