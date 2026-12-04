# Step 6: macOS end-to-end smoke test

**Result: passed** — 2026-11-05 on macOS 13.6.4 (arm64).

- `mmdc --version`: `11.12.0`.
- The first render attempt confirmed that `mmdc --version` does not ensure a browser is configured: Puppeteer could not find its cached Chrome 131. For the real run, configured Puppeteer to use the installed browser with `PUPPETEER_EXECUTABLE_PATH=/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.
- Called the extension's real `generateMermaidSvg` and `openSvgWithSystemApplication` functions using a small labeled flowchart. Generation succeeded and `/usr/bin/open` returned successfully for the full SVG path; the macOS default handler launched Preview.
- Generated file retained after opening: `/var/folders/53/0ppp9ylx0hn98ghls_k8cx440000gn/T/render-mermaid-WwizHO/1-real-smoke.svg` (7,550 bytes; recognized as SVG).
- The test process was the real host `mmdc` and system opener, not the fake commands used in the automated tests.

Automated harness check: `node --test --experimental-strip-types test/render-mermaid.test.ts` — 5 tests passed, 0 failed. The faked opener tests also cover Linux and best-effort Windows command selection.
