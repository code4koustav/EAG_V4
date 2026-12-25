---
name: headroom
user-invocable: true
description: >
  Compress verbose prompts and prior assistant or tool output without removing requirements,
  decisions, constraints, or technical details. Use when reducing token usage in FinOpsLens.
---

# Headroom

Invoke `/headroom` to reduce verbose prompt and conversation context while preserving all unique requirements, decisions, constraints, and technical details.

## Rules

- Collapse repeated lines, redundant blank lines, and excess stack frames.
- Preserve unique facts, requirements, decisions, code, commands, and error details.
- Leave input unchanged when compression would remove meaning or fail to reduce token count.
