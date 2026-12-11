# Allura local typed-signature font

Unmodified `Allura-Regular.ttf`, downloaded from the authoritative Google Fonts repository on 2026-12-11:

- Font: https://raw.githubusercontent.com/google/fonts/main/ofl/allura/Allura-Regular.ttf
- Complete license: https://raw.githubusercontent.com/google/fonts/main/ofl/allura/OFL.txt
- Specimen: https://fonts.google.com/specimen/Allura
- Upstream authors: https://github.com/googlefonts/allura

Copyright 2010 The Allura Project Authors. Licensed under the SIL Open Font License 1.1; the complete copyright notice and license are in `OFL.txt`. The license permits bundling and embedding. No font changes have been made.

TTF SHA-256: `9c142b2e515832c0dfc4ff8b8ea18f40314943bf937b72e2b23c4661bac14cc6`.

The browser loads this static asset locally. Server `avowprintAlluraData.ts` contains byte-identical base64 for the existing production bundle, with a second license copy in `server/fonts/allura/OFL.txt`; this avoids runtime file/network reads or a new build-copy requirement. Signer text is never sent to a font provider.
