# Shared Whip application / company AvowPrint

This task uses the existing React/TypeScript/Wouter client, Express/tRPC backend, Drizzle MySQL records and encrypted object artifacts. It does not create another website, database, document engine, provider or session system. Preserve the existing visual system: AvowPrint branding, Beta, company-only navigation, card surfaces and existing PDF.js document renderer.

Company routing is isolated on the exact avowprint.drivewhip.com hostname and by this task's ignored development-only Preview marker. Current company authentication requires verified organizational Google proof; route-specific AVOW credentials stay separate from legacy GMAIL credentials. The older published selector has not yet been replaced by the saved correction.

Company document scope is persisted in avowWorkspaceDocuments. The company file list joins this registry and defaults to all senders/all stages. Server resource reads require company session proof and persisted scope; mutation authorization remains sender-only. Shared folder placement does not create access restrictions. The separate native Claims document listing and authorization retain their existing rules.

CompanyFile first reads the company's canonical document and sender metadata. Owners enter the reused AvowEditor; other employees use CompanyAvowReadOnly. That viewer presents saved composition body as escaped text before or after PDF generation, labels current draft wording separately, and retains original links, immutable version PDFs, signing status, completed copies and audit history. It performs no generation, upload, send or signing mutation. Unsaved local editor input is not exposed.

Automated verification uses persistent rendered tests and native synthetic repositories with both database URL variables empty. Application credentials and customer documents are never placed into fixtures or source. Saving a main checkpoint with automatic publishing off updates Preview/version history, not the live release.
