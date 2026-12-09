# Security

Templates and data are treated as untrusted.

Implemented:

- No `eval`, `new Function` or expression language. Bindings are plain property paths, plus formatters that must be registered.
- Prototype-pollution guard: `__proto__`, `prototype` and `constructor` segments are rejected; only own properties are read.
- Templates cannot run code: only registered component types and formatters can be used.
- Template fonts must be inline `data:` URLs, so a template cannot read the filesystem.
- Limits: nesting depth, node count, items per repeat, pages, output bytes, wall-clock timeout, and `AbortSignal` cancellation.
- Circular reusable-component and theme references are detected.
- Strict JSON validation: unknown keys are rejected.
- Assets: templates may only use `asset://name` (registered by trusted code or declared in the template's own `assets`) or inline
  `data:` URLs. File paths and every `scheme://` URL (http, https, file…) are refused, so there is no SSRF or path traversal surface.
  Formats are detected from magic bytes (PNG, JPEG, SVG). Limits apply to asset count, bytes per asset and image pixels.
- SVG sanitising rejects DOCTYPE/ENTITY, `script`/`foreignObject`/`iframe`/`object`/`embed`, `on*` handlers, `@import`, and any
  `href`/`url()` that isn't a `#fragment` (or an inline PNG/JPEG data URL). The renderer's image/document callbacks never load anything external.

Not yet implemented: opt-in remote fetching (off by default, with a protocol and domain allowlist, private/loopback/metadata IP
blocking after DNS resolution, redirect re-validation, size and time limits) and asset roots for templates (path traversal and symlink containment).
Until then, trusted code loads remote or local files itself and passes the bytes to `registerAsset`.

The timeout is checked between steps. For a hard deadline on untrusted documents, run generation in a `worker_threads` worker
and call `worker.terminate()` when time runs out.

Report vulnerabilities privately to the Zynitex maintainers rather than in public issues.
