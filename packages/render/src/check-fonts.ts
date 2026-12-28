import { replacedFonts } from "@cutkiller/captions";

// Started by windows-fonts.ts: a first reading fills fontconfig's cache, and 0 says that no font is missing.
process.exit(replacedFonts().length ? 1 : 0);
