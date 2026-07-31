---
name: API server base path
description: The generated api-server mounts all routes under /api per the openapi.yaml servers entry, not at root.
---

The `servers: - url: /api` entry in `lib/api-spec/openapi.yaml` means every route (e.g. `/draws`, `/predict/run`) is actually served at `/api/draws`, `/api/predict/run`, etc.

**Why:** Curling or testing against the bare path (e.g. `http://localhost:8080/draws`) returns a 404 "Cannot GET" even though the route handler is correctly registered — this looks like a routing bug but is just a missing prefix.

**How to apply:** When manually testing api-server endpoints with curl/fetch during development, always prefix with `/api`. The generated frontend API client already handles this via its base URL config, so it's mainly a pitfall for manual backend testing.
