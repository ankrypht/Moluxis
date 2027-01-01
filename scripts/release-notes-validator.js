const HIGHLIGHT_SECTIONS = ["features", "improvements", "fixes"];

function validateReleaseNotes(releaseNotes, expectedVersion) {
  const errors = [];

  if (
    !releaseNotes ||
    typeof releaseNotes !== "object" ||
    Array.isArray(releaseNotes)
  ) {
    return {
      valid: false,
      errors: [
        "Release notes in src/constants/releaseNotes.json must be a JSON object.",
      ],
      totalHighlights: 0,
    };
  }

  if (
    typeof releaseNotes.version !== "string" ||
    releaseNotes.version !== expectedVersion
  ) {
    errors.push(
      `Release notes version ("${releaseNotes.version}") does not match package.json version ("${expectedVersion}"). Please update src/constants/releaseNotes.json.`,
    );
  }

  if (
    typeof releaseNotes.releaseDate !== "string" ||
    releaseNotes.releaseDate.trim().length === 0
  ) {
    errors.push(
      `Release notes for v${expectedVersion} in src/constants/releaseNotes.json must include a non-empty "releaseDate".`,
    );
  }

  let totalHighlights = 0;

  for (const section of HIGHLIGHT_SECTIONS) {
    const items = releaseNotes[section];
    if (items === undefined) continue;

    if (!Array.isArray(items)) {
      errors.push(
        `Release notes section "${section}" in src/constants/releaseNotes.json must be an array of non-empty strings.`,
      );
      continue;
    }

    for (let i = 0; i < items.length; i++) {
      const entry = items[i];
      if (typeof entry !== "string" || entry.trim().length === 0) {
        errors.push(
          `Release notes entry "${section}[${i}]" in src/constants/releaseNotes.json must be a non-empty string.`,
        );
      } else {
        totalHighlights++;
      }
    }
  }

  if (totalHighlights === 0) {
    errors.push(
      `Release notes for v${expectedVersion} in src/constants/releaseNotes.json have no highlights. Please add at least one feature, improvement, or fix.`,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    totalHighlights,
  };
}

function assertValidReleaseNotes(releaseNotes, expectedVersion) {
  const result = validateReleaseNotes(releaseNotes, expectedVersion);
  if (!result.valid) {
    const details = result.errors.map((err) => `- ${err}`).join("\n");
    throw new Error(`\n❌ PRODUCTION BUILD HALTED:\n${details}\n`);
  }
  return result;
}

function getVersionCode(version) {
  if (typeof version !== "string" || version.trim().length === 0) {
    throw new Error(
      `Invalid app version "${String(version)}": expected semver string "major.minor.patch".`,
    );
  }

  const core = version.trim().replace(/^v/i, "").split(/[+-]/)[0];
  const parts = core.split(".");

  if (parts.length !== 3 || !parts.every((part) => /^\d+$/.test(part))) {
    throw new Error(
      `Invalid app version "${version}": expected numeric "major.minor.patch" segments (e.g. "2.2.1").`,
    );
  }

  const [major, minor, patch] = parts.map((part) => Number.parseInt(part, 10));

  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch) ||
    minor >= 1000 ||
    patch >= 1000
  ) {
    throw new Error(
      `Invalid app version "${version}": minor and patch segments must be integers < 1000.`,
    );
  }

  const versionCode = major * 1000000 + minor * 1000 + patch;

  if (!Number.isSafeInteger(versionCode) || versionCode < 1) {
    throw new Error(
      `Invalid app version "${version}": computed Android versionCode (${versionCode}) must be a positive safe integer.`,
    );
  }

  return versionCode;
}

module.exports = {
  HIGHLIGHT_SECTIONS,
  validateReleaseNotes,
  assertValidReleaseNotes,
  getVersionCode,
};
