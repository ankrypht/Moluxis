import {
  fetchAutocomplete,
  fetchCompoundByName,
  fetchMoleculeDetails,
  fetchMoleculeMetadata,
  fetchMoleculeStructure,
  fetchSdf,
  stripSdfProperties,
} from "../api";
import {
  pubChemCircuitBreaker,
  PubChemThrottledError,
} from "../circuitBreaker";

const mockFetch = jest.fn();
global.fetch = mockFetch as any;

beforeEach(() => {
  pubChemCircuitBreaker.reset();
});

describe("stripSdfProperties", () => {
  it("strips post-M  END PubChem tag blocks and preserves M  END\\n$$$$\\n", () => {
    const raw =
      "2519\n  header\n\n  1  0  0\n    0 0 0 O\nM  END\n> <PUBCHEM_COMPOUND_CID>\n2519\n\n> <PUBCHEM_SHAPE_FINGERPRINT>\n12345\n\n$$$$\n";
    expect(stripSdfProperties(raw)).toBe(
      "2519\n  header\n\n  1  0  0\n    0 0 0 O\nM  END\n$$$$\n",
    );
  });

  it("handles CRLF line endings cleanly", () => {
    const raw =
      "header\r\natom line\r\nM  END\r\n> <PUBCHEM_CID>\r\n1\r\n$$$$\r\n";
    expect(stripSdfProperties(raw)).toBe("header\r\natom line\nM  END\n$$$$\n");
  });

  it("preserves strings lacking \\nM  END unchanged", () => {
    const dummy = "sdf contents".padEnd(205, ".");
    expect(stripSdfProperties(dummy)).toBe(dummy);
  });
});

describe("fetchAutocomplete", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("should return a unique list of compound names on success", async () => {
    const mockData = {
      dictionary_terms: {
        compound: ["water", "water gas", "water", "water vapor"],
      },
    };

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => mockData,
    });

    const result = await fetchAutocomplete("water");

    expect(result).toEqual(["water", "water gas", "water vapor"]);
    expect(mockFetch).toHaveBeenCalledWith(
      "https://pubchem.ncbi.nlm.nih.gov/rest/autocomplete/compound/water/json?limit=6",
      expect.objectContaining({ signal: undefined }),
    );
  });

  it("should return an empty array if dictionary_terms are missing", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    });

    const result = await fetchAutocomplete("test");

    expect(result).toEqual([]);
  });

  it("should return an empty array and log error on failure", async () => {
    const error = new Error("Network error");
    mockFetch.mockRejectedValueOnce(error);

    const consoleSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      const result = await fetchAutocomplete("test");

      expect(result).toEqual([]);
      expect(consoleSpy).toHaveBeenCalledWith(
        "Autocomplete fetch failed:",
        "Network error",
      );
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it("should return empty array and not log error when fetch is canceled or aborted", async () => {
    const error = new Error("fetch failed: Fetch request has been canceled");
    mockFetch.mockRejectedValueOnce(error);

    const consoleSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      const controller = new AbortController();
      controller.abort();
      const result = await fetchAutocomplete("test", controller.signal);

      expect(result).toEqual([]);
      expect(consoleSpy).not.toHaveBeenCalled();
    } finally {
      consoleSpy.mockRestore();
    }
  });
});

describe("fetchCompoundByName", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("should fetch compound data by name on success", async () => {
    const mockData = {
      PC_Compounds: [{ id: { id: { cid: 123 } } }],
    };

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => mockData,
    });

    const result = await fetchCompoundByName("aspirin");

    expect(result).toEqual(mockData);
    expect(mockFetch).toHaveBeenCalledWith(
      "https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/aspirin/JSON",
      expect.objectContaining({ signal: undefined }),
    );
  });

  it("should handle fetch rejection (network error)", async () => {
    const error = new Error("Network error");
    mockFetch.mockRejectedValueOnce(error);

    await expect(fetchCompoundByName("aspirin")).rejects.toThrow(
      "Network error",
    );
  });

  it("should return error json if the API returns 404", async () => {
    const mockError = {
      Fault: {
        Code: "PUGREST.NotFound",
        Message: "No record found",
      },
    };

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => mockError,
    });

    const result = await fetchCompoundByName("nonexistent");
    expect(result).toEqual(mockError);
  });

  it("should throw PubChemThrottledError on first HTTP 503 response", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 503,
      headers: new Headers(),
      json: async () => ({ Fault: { Code: "PUGREST.ServerBusy" } }),
    });

    await expect(fetchCompoundByName("aspirin")).rejects.toThrow(
      PubChemThrottledError,
    );
  });

  it("should throw PubChemThrottledError on HTTP 429 response", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 429,
      headers: new Headers(),
      json: async () => ({ Fault: { Code: "PUGREST.ServerBusy" } }),
    });

    await expect(fetchCompoundByName("aspirin")).rejects.toThrow(
      PubChemThrottledError,
    );
  });

  it("should throw server error on HTTP 500 instead of returning Fault JSON as Not Found", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      headers: new Headers(),
      json: async () => ({ Fault: { Code: "PUGREST.ServerError" } }),
    });

    await expect(fetchCompoundByName("aspirin")).rejects.toThrow(
      "PubChem server error (HTTP 500).",
    );
  });
});

describe("fetchSdf", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("returns stripped SDF text when valid and containing M  END", async () => {
    const molBlock = "line\n".repeat(45) + "M  END";
    const fullSdf = `${molBlock}\n> <PUBCHEM_COMPOUND_CID>\n123\n\n$$$$\n`;

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => fullSdf,
    });

    const result = await fetchSdf(123, false);
    expect(result).toBe(`${molBlock}\n$$$$\n`);
  });

  it("returns empty string on HTTP 404", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      headers: new Headers(),
    });

    await expect(fetchSdf(123, false)).resolves.toBe("");
  });

  it("propagates network errors instead of returning empty string", async () => {
    mockFetch.mockRejectedValueOnce(new Error("Network request failed"));

    await expect(fetchSdf(123, false)).rejects.toThrow(
      "Network request failed",
    );
  });

  it("throws PubChemThrottledError on HTTP 503", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 503,
      headers: new Headers(),
    });

    await expect(fetchSdf(123, false)).rejects.toThrow(PubChemThrottledError);
  });

  it("throws on HTTP 500", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      headers: new Headers(),
    });

    await expect(fetchSdf(123, true)).rejects.toThrow(
      "Failed to fetch SDF (HTTP 500).",
    );
  });
});

describe("fetchMoleculeStructure", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    (console.error as jest.Mock).mockRestore();
  });

  it("fetches 3D SDF immediately without calling metadata endpoints", async () => {
    const mockSdf = "A".repeat(205);
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => mockSdf,
    });

    const result = await fetchMoleculeStructure(2519);

    expect(result).toEqual({
      sdfText3d: mockSdf,
      sdfText2d: "",
      codId: null,
      cifText: "",
      useCif: false,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("record_type=3d"),
      expect.anything(),
    );
  });

  it("handles empty or malformed StringWithMarkup in findCodId safely", async () => {
    const mock2dSdf = "2d sdf".padEnd(205, ".");
    const malformedStructuresJson = {
      Record: {
        Section: [
          {
            TOCHeading: "Structures",
            Section: [
              {
                Name: "COD Number",
                Value: {
                  StringWithMarkup: [],
                },
              },
            ],
          },
        ],
      },
    };

    // 1. 3D SDF missing (404)
    mockFetch.mockResolvedValueOnce({ ok: false, status: 404 });
    // 2. Structures view with empty StringWithMarkup
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => malformedStructuresJson,
    });
    // 3. 2D SDF fallback succeeds
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => mock2dSdf,
    });

    const result = await fetchMoleculeStructure(123);
    expect(result.codId).toBeNull();
    expect(result.useCif).toBe(false);
    expect(result.sdfText2d).toBe(mock2dSdf);
  });

  it("propagates network error when 3D SDF fetch drops offline", async () => {
    mockFetch.mockRejectedValueOnce(new Error("Offline"));

    await expect(fetchMoleculeStructure(123)).rejects.toThrow("Offline");
  });
});

describe("fetchMoleculeMetadata", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("degrades gracefully when individual metadata requests fail", async () => {
    mockFetch.mockRejectedValue(new Error("Metadata fail"));

    const result = await fetchMoleculeMetadata(123);

    expect(result).toEqual({
      propsJson: null,
      ghsJson: null,
      synonymsJson: {},
      descJson: {},
    });
  });
});

describe("fetchMoleculeDetails", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    (console.error as jest.Mock).mockRestore();
  });

  it("should queue 3D SDF first and skip Structures View when 3D SDF exists", async () => {
    const cid = 123;
    const mockJson = { some: "data" };
    const mockSdf = "sdf contents".padEnd(205, ".");

    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => mockJson,
      text: async () => mockSdf,
    });

    const result = await fetchMoleculeDetails(cid);

    expect(mockFetch.mock.calls[0][0]).toContain("record_type=3d");
    expect(result.propsJson).toEqual(mockJson);
    expect(result.ghsJson).toEqual(mockJson);
    expect(result.sdfText3d).toBe(mockSdf);
    expect(result.sdfText2d).toBe(""); // 2D SDF is deferred in Stage 1!
    expect(mockFetch).toHaveBeenCalledTimes(5); // 5 calls, 2D deferred & Structures View skipped
  });

  it("should handle partial metadata failures gracefully when structure succeeds", async () => {
    const cid = 123;
    const mockSdf = "sdf contents".padEnd(205, ".");

    // 1. structure3d succeeds
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => mockSdf,
    });
    // 2-5. metadata endpoints fail
    mockFetch.mockRejectedValue(new Error("Fail"));

    const result = await fetchMoleculeDetails(cid);

    expect(result.propsJson).toBeNull();
    expect(result.ghsJson).toBeNull();
    expect(result.sdfText3d).toBe(mockSdf);
    expect(result.sdfText2d).toBe("");
    expect(result.synonymsJson).toEqual({});
    expect(result.descJson).toEqual({});
  });

  it("should propagate structure fetch errors instead of returning empty SDF", async () => {
    const cid = 123;
    mockFetch.mockRejectedValue(new Error("Network dropped"));

    await expect(fetchMoleculeDetails(cid)).rejects.toThrow("Network dropped");
  });

  it("should fallback to 2D SDF if 3D SDF is missing", async () => {
    const cid = 123;
    const mock2dSdf = "2d sdf contents".padEnd(205, ".");

    // 1. structure3d (queued first, fails with NotFound)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => "PUGREST.NotFound",
    });
    // 2-5. metadata endpoints
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });

    // Stage 2 (triggered because 3D failed):
    // 6. structuresView (empty, no COD ID)
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    // 7. structure2d fallback (succeeds)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => mock2dSdf,
    });

    const result = await fetchMoleculeDetails(cid);

    expect(result.sdfText3d).toBe("");
    expect(result.sdfText2d).toBe(mock2dSdf);
  });

  it("should fallback to CIF if 3D SDF is missing and COD ID is found", async () => {
    const cid = 123;
    const codId = "1000001";
    const mockCif = "cif contents";

    const structuresJson = {
      Record: {
        Section: [
          {
            TOCHeading: "Structures",
            Section: [
              {
                Name: "COD Number",
                Value: {
                  StringWithMarkup: [{ String: codId }],
                },
              },
            ],
          },
        ],
      },
    };

    // 1. structure3d (queued first, fails)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => "PUGREST.NotFound",
    });
    // 2-5. metadata endpoints
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });

    // Stage 2:
    // 6. structuresView (returns COD ID)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => structuresJson,
    });
    // 7. CIF fetch (triggered because codId found)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => mockCif,
    });

    const result = await fetchMoleculeDetails(cid);

    expect(result.sdfText3d).toBe("");
    expect(result.codId).toBe(codId);
    expect(result.cifText).toBe(mockCif);
    expect(result.useCif).toBe(true);
  });

  it("should not use CIF if structures section has no COD ID", async () => {
    const cid = 999999;

    // 1. structure3d (fails)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => "PUGREST.NotFound",
    });
    // 2-5. metadata endpoints
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });

    // Stage 2:
    // 6. structuresView (empty, no COD ID in JSON)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    });
    // 7. structure2d (fails)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => "PUGREST.NotFound",
    });

    const result = await fetchMoleculeDetails(cid);

    expect(result.codId).toBeNull();
    expect(result.cifText).toBe("");
    expect(result.useCif).toBe(false);
  });

  it("should NOT use CIF or fetch Structures View if 3D SDF is already available", async () => {
    const cid = 123;
    const mockSdf3d = "A".repeat(201); // Valid SDF

    // 1. structure3d (succeeds)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => mockSdf3d,
    });
    // 2-5. metadata endpoints
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });

    const result = await fetchMoleculeDetails(cid);

    expect(result.sdfText3d).toBe(mockSdf3d);
    expect(result.sdfText2d).toBe(""); // 2D SDF deferred
    expect(result.cifText).toBe("");
    expect(result.useCif).toBe(false);
    // Structures View and 2D fetch are completely bypassed!
    expect(mockFetch).toHaveBeenCalledTimes(5);
  });

  it("should ignore SDF text if it is too short or contains PUGREST.NotFound", async () => {
    const cid = 123;

    mockFetch.mockResolvedValue({
      ok: true,
      text: async () => "Short text",
      json: async () => ({}),
    });

    const result = await fetchMoleculeDetails(cid);

    expect(result.sdfText3d).toBe("");
    expect(result.sdfText2d).toBe("");
  });

  it("should re-throw PubChemThrottledError without swallowing it", async () => {
    const cid = 123;
    mockFetch.mockResolvedValue({
      ok: false,
      status: 503,
      headers: new Headers(),
    });

    await expect(fetchMoleculeDetails(cid)).rejects.toThrow(
      PubChemThrottledError,
    );
  });
});
