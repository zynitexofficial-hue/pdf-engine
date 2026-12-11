# Security

Templates and data may come from users. These protections are built in:

- Strict validation of every definition: unknown keys and wrong types are rejected before rendering starts.
- No `eval` and no expression language. Placeholders are plain property paths with built-in formatters. `__proto__`,
  `prototype` and `constructor` are refused, and only own properties are read.
- File paths in image `src` and in fonts are refused unless the caller passes `{ allowFiles: true }`.
- Remote assets: only http(s) URLs are fetched. Hosts that resolve to loopback, private or link-local addresses are refused.
  Redirects are refused. There is a 15 s timeout and a 20 MB size cap. The DNS check runs before the fetch, so DNS rebinding is
  not covered. If that matters to you, fetch assets yourself and pass them in as bytes or data: URLs.
- SVG is sanitised: no DOCTYPE/ENTITY, no script-capable elements, no `on*` handlers, no `@import`, and no external `href`/`url()`.
- Fixed caps: 2,000 pages, 200,000 blocks, 50 megapixels per image.

Rendering runs on the calling thread. For a hard time limit on untrusted documents, render in a `worker_threads` worker and
terminate it when the time runs out.

Report vulnerabilities privately to the Zynitex maintainers, not in public issues.
