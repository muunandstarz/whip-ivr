# Academy nested-preview browser regression

This finite local fixture imports the real Express Academy route, SDK singleton and production `academyEmbeddedDocument` helper. It serves native lesson HTML without a read/listen enhancement. It never duplicates endpoint headers or lesson content. Authentication is replaced **only inside a separate clean-environment fixture process**, requiring a synthetic cookie and returning a synthetic user. No real credentials, database, provider calls, progress writes or production endpoints are used.

## Run

From the repository root, with dependencies installed, Python Playwright and `/usr/bin/chromium` available:

```bash
bash scripts/academy-nested-frames/run.sh
```

Optional arguments are `--repo PATH`, `--port APP_PORT` and `--output-dir PATH`; the app port defaults to 31421 and port + 1 must also be free. Repository discovery is relative to the runner unless `ACADEMY_REPO` is set. `ACADEMY_FIXTURE_PORT` overrides the default port. Evidence defaults to `/tmp/academy-nested-frames`, not the repository. The runner checks readiness, runs Chromium, exits nonzero on any failed assertion and stops its fixture process on exit.

## What it verifies

Actual Express HTTP responses preserve authentication, 404s, private/no-store, CSP and X-Frame-Options. Chromium proves the original defect: a direct lesson iframe works under a same-origin app but fails when an additional cross-origin preview ancestor is present. The protected fetch → production helper → scripts-only srcDoc path loads native Welcome and Klutch under that same nested chain.

The 27 assertions cover exact live WindowProxy/null-origin messages, native parent DOM/cookie/storage isolation, native section/question counts, absence of `#academy-reader` and all `data-reader` controls in both lessons, native Start/Next without any host-presence message, Klutch quiz gating and immutable first-answer feedback, and actual browser CSP blocking of connections, external scripts, child frames and forms. No original image is opened: image requests are blanked before upstream access, and all non-fixture network requests are blocked. The fixture's unused host-signal utilities are not invoked or required.

Security claims are deliberately limited. Direct lesson embedding remains protected; srcDoc intentionally renders content within an already-authorized application. This does not claim to prohibit a hostile ancestor from embedding that application. The fixture is not the React player harness and does not certify live authentication or database saving. Quiz choices exercise fictional UI only, not learning or certification.

`report.json` records assertions, response headers, CSP console evidence, tested API/helper/protocol/native lesson source SHA256 values and both origins. `run.log` and `fixture.log` retain concise test and startup output.
