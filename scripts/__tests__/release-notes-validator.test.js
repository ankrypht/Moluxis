const {
  HIGHLIGHT_SECTIONS,
  validateReleaseNotes,
  assertValidReleaseNotes,
  getVersionCode,
} = require("../release-notes-validator");

describe("release-notes-validator", () => {
  it("exports expected highlight sections", () => {
    expect(HIGHLIGHT_SECTIONS).toEqual(["features", "improvements", "fixes"]);
  });

  describe("validateReleaseNotes", () => {
    it("accepts valid release notes matching expected version", () => {
      const result = validateReleaseNotes(
        {
          version: "2.2.1",
          releaseDate: "November 2026",
          features: ["Added offline cache"],
          improvements: ["Faster rendering"],
          fixes: [],
        },
        "2.2.1",
      );

      expect(result).toEqual({
        valid: true,
        errors: [],
        totalHighlights: 2,
      });
    });

    it("rejects non-object inputs", () => {
      expect(validateReleaseNotes(null, "2.2.1").valid).toBe(false);
      expect(validateReleaseNotes([], "2.2.1").valid).toBe(false);
      expect(validateReleaseNotes("bad", "2.2.1").errors[0]).toMatch(
        /JSON object/,
      );
    });

    it("reports version mismatch, blank releaseDate, invalid sections, and empty entries", () => {
      const result = validateReleaseNotes(
        {
          version: "2.2.0",
          releaseDate: "   ",
          features: ["   ", 123],
          improvements: "not-an-array",
          fixes: [],
        },
        "2.2.1",
      );

      expect(result.valid).toBe(false);
      expect(result.totalHighlights).toBe(0);
      expect(result.errors.some((e) => e.includes("does not match"))).toBe(
        true,
      );
      expect(result.errors.some((e) => e.includes("releaseDate"))).toBe(true);
      expect(result.errors.some((e) => e.includes("features[0]"))).toBe(true);
      expect(result.errors.some((e) => e.includes("features[1]"))).toBe(true);
      expect(result.errors.some((e) => e.includes('"improvements"'))).toBe(
        true,
      );
      expect(result.errors.some((e) => e.includes("no highlights"))).toBe(true);
    });
  });

  describe("assertValidReleaseNotes", () => {
    it("returns validation result when valid", () => {
      const result = assertValidReleaseNotes(
        {
          version: "2.2.1",
          releaseDate: "November 2026",
          fixes: ["Fixed crash"],
        },
        "2.2.1",
      );

      expect(result.valid).toBe(true);
      expect(result.totalHighlights).toBe(1);
    });

    it("throws a formatted production build halted error when invalid", () => {
      expect(() =>
        assertValidReleaseNotes(
          {
            version: "2.1.0",
            releaseDate: "October 2026",
            features: [],
          },
          "2.2.1",
        ),
      ).toThrow(/PRODUCTION BUILD HALTED/);
    });
  });

  describe("getVersionCode", () => {
    it("computes Android versionCode for valid semver strings", () => {
      expect(getVersionCode("2.2.1")).toBe(2002001);
      expect(getVersionCode("v2.2.1-rc.1+build.4")).toBe(2002001);
      expect(getVersionCode("0.0.1")).toBe(1);
    });

    it("throws on malformed, non-numeric, or out-of-range versions", () => {
      expect(() => getVersionCode("")).toThrow(/Invalid app version/);
      expect(() => getVersionCode("2.2")).toThrow(/Invalid app version/);
      expect(() => getVersionCode("2.2.x")).toThrow(/Invalid app version/);
      expect(() => getVersionCode("2.1000.0")).toThrow(/< 1000/);
      expect(() => getVersionCode("2.0.1000")).toThrow(/< 1000/);
      expect(() => getVersionCode("0.0.0")).toThrow(/positive safe integer/);
    });
  });
});
