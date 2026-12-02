# Source and Claude contract

`server/oemEvidenceLibrary.ts` registers four fleet collision families: Model 3 2017–2023, Model 3 2024+, Model Y 2020–2024, and Model Y 2025+. The existing fleet LOU list has Model 3 and Model Y, including a 2026 Model Y pricing bucket; collision-family selection is independent of pricing and VIN/build applicability must still be verified. Unsupported models are not assigned a generic Tesla procedure.

`server/carrierRebuttalOemSources.ts` accepts only HTTPS `service.tesla.com` GUID HTML sections in the exact selected family path. Reject alternate hosts, IPs, credentials, query strings, ports, owner-manual paths, index pages, other vehicle families and redirects. Use a 15-second request timeout and 1 MB streamed-body ceiling. Keep at most 32 sections for 10 minutes in process memory, deduplicate in-flight retrieval, and perform no crawler, scheduled download, DB write or persistent mirror. Retrieve at most six sections for one review. Return exact page title, section headings, canonical URL, retrieval timestamp, actual bounded text, status, truncation and source warning. Do not label copyright year as procedure revision.

Extract the HTML main/article text without scripts, navigation, images or diagrams. Limit one section to 24000 characters and the complete review prompt to 120000 characters. State diagram, linked-procedure, revision, equipment and VIN/build limitations. A fetched family section is not proof of exact component applicability. Failed, access-controlled, oversized or unreadable sources return no text and require manual verification.

The four previously supplied owner PDFs are North America software 2026.38.3 copies. Their complete original PDF/text copies were preserved outside the repo for this finite task, not silently installed as app content. Official owner landing links are reference-only; owner manuals cannot establish collision repair methodology. An explicit local marked text-PDF exhibit may provide owner safety context, never a replacement collision procedure.

Local upload context is extracted only from the first 16 PDF pages and first 24000 characters. Accept text-readable PDFs up to 4 MB, not user screenshots/images or scanned-PDF OCR. Clear decoded byte buffers and do not return raw source text in review history. Base64 bytes are sent only in the authenticated request; no object-storage, DB/customer/source/policy/scheduling/account/routing write or mail ingestion occurs.

Use the shared `requireClaimsAdviceClaude` / `invokeClaimsAdviceClaude` adapter. Preserve selected `claude-sonnet-4-6`. Check model discovery read-only before generation. On 2026-12-02 the built-in project catalog listed all Claude models as `temporarily_unavailable` with 'This model is currently unsupported. Please use other models.' The configured authorized Anthropic account's `/v1/models` returned HTTP 200 and Sonnet 4.6 lifecycle `active`. Generation was deliberately not attempted; catalog availability is not an inference-success guarantee. Never copy or print secrets, and never silently use GPT/Gemini. The shared adapter owns direct configured Anthropic support; surface its precise failure when no route is available.

Official families checked 2026-12-02:

- https://service.tesla.com/docs/BodyRepair/Body_Repair_Procedures/Model_3/HTML/en-us/index.html
- https://service.tesla.com/docs/BodyRepair/Body_Repair_Procedures/Model_3_2024/HTML/en-us/index.html
- https://service.tesla.com/docs/BodyRepair/Body_Repair_Procedures/Model_Y/HTML/en-us/index.html
- https://service.tesla.com/docs/BodyRepair/Body_Repair_Procedures/Model_Y_2025/en-us/index.html

Official owner family catalog: https://www.tesla.com/ownersmanual/ . The supplied Model 3 2024+ SRS section at `GUID-45F75A2C-4B2C-439C-88BC-EB28D0D16B1B.html` includes conditional inspection/replacement requirements. Do not infer collision/deployment facts from those requirements.
