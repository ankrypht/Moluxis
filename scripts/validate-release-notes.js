const pkg = require("../package.json");
const releaseNotes = require("../src/constants/releaseNotes.json");
const { assertValidReleaseNotes } = require("./release-notes-validator");

try {
  assertValidReleaseNotes(releaseNotes, pkg.version);
  console.log(`✅ Release notes validated successfully for v${pkg.version}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
