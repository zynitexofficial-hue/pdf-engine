# Specification — ZynPDF 0.1.0 (pre-release)

ZynPDF is a declarative, JSON-driven PDF engine for Node.js ≥ 22. It uses PDFKit and has no browser, external service or native dependency.
Templates (JSON) and data (JSON) are kept separate. One template can be stored in a database, validated, and rendered many times.

Status of each feature: see [ROADMAP.md](ROADMAP.md). This document covers only what is implemented and tested.
The full reference is split into [JSON_SCHEMA.md](JSON_SCHEMA.md), [COMPONENT_SPECIFICATION.md](COMPONENT_SPECIFICATION.md),
[LAYOUT_ENGINE.md](LAYOUT_ENGINE.md), [PAGINATION_ENGINE.md](PAGINATION_ENGINE.md) and [PUBLIC_API.md](PUBLIC_API.md).
