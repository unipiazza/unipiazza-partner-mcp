import { createRequire } from "node:module";

// Read from package.json, which sits one level above both src/ and build/
const pkg = createRequire(import.meta.url)("../package.json") as { version: string };

export const SERVER_VERSION = pkg.version;
