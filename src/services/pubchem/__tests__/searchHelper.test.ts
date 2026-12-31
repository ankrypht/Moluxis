import {
  fetchMoleculeData,
  fetchMoleculeMetadataFields,
  fetchMoleculeStructureData,
  mergeMoleculeMetadata,
} from "../searchHelper";
import {
  fetchCompoundByName,
  fetchMoleculeMetadata,
  fetchMoleculeStructure,
} from "../api";
import { PubChemThrottledError } from "../circuitBreaker";

// Mock the API service
jest.mock("../api", () => ({
  fetchCompoundByName: jest.fn(),
  fetchMoleculeStructure: jest.fn(),
  fetchMoleculeMetadata: jest.fn(),
}));

describe("searchHelper", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("fetchMoleculeStructureData", () => {
    it("should throw error when compound is not found", async () => {
      (fetchCompoundByName as jest.Mock).mockResolvedValueOnce({
        PC_Compounds: [],
      });

      await expect(
        fetchMoleculeStructureData("UnknownCompound"),
      ).rejects.toThrow("Could not find a molecule with that name.");
    });

    it("should throw error when cid is invalid", async () => {
      (fetchCompoundByName as jest.Mock).mockResolvedValueOnce({
        PC_Compounds: [{ id: { id: { cid: "invalid" } }, props: [] }],
      });

      await expect(fetchMoleculeStructureData("water")).rejects.toThrow(
        "Received invalid data from the chemical database.",
      );
    });

    it("should throw No structure available when structure endpoints return empty", async () => {
      (fetchCompoundByName as jest.Mock).mockResolvedValueOnce({
        PC_Compounds: [{ id: { id: { cid: 123 } }, props: [] }],
      });

      (fetchMoleculeStructure as jest.Mock).mockResolvedValueOnce({
        sdfText3d: "",
        sdfText2d: "",
        cifText: "",
        codId: null,
        useCif: false,
      });

      await expect(fetchMoleculeStructureData("water")).rejects.toThrow(
        "No structure available for this compound.",
      );
    });

    it("should propagate network errors from structure fetch instead of reporting No structure available", async () => {
      (fetchCompoundByName as jest.Mock).mockResolvedValueOnce({
        PC_Compounds: [{ id: { id: { cid: 123 } }, props: [] }],
      });
      (fetchMoleculeStructure as jest.Mock).mockRejectedValueOnce(
        new Error("Network request failed"),
      );

      await expect(fetchMoleculeStructureData("water")).rejects.toThrow(
        "Network request failed",
      );
    });

    it("should propagate PubChemThrottledError from fetchCompoundByName", async () => {
      (fetchCompoundByName as jest.Mock).mockRejectedValueOnce(
        new PubChemThrottledError("PubChem busy", 15),
      );

      await expect(fetchMoleculeStructureData("water")).rejects.toThrow(
        PubChemThrottledError,
      );
    });

    it("should resolve structure data without calling fetchMoleculeMetadata", async () => {
      const mockSdf = "header\n".repeat(20) + "valid sdf data";
      (fetchCompoundByName as jest.Mock).mockResolvedValueOnce({
        PC_Compounds: [
          {
            id: { id: { cid: 962 } },
            props: [
              { urn: { label: "Molecular Formula" }, value: { sval: "H2O" } },
              { urn: { label: "Molecular Weight" }, value: { sval: "18.015" } },
            ],
          },
        ],
      });
      (fetchMoleculeStructure as jest.Mock).mockResolvedValueOnce({
        sdfText3d: mockSdf,
        sdfText2d: "",
        cifText: "",
        codId: null,
        useCif: false,
      });

      const result = await fetchMoleculeStructureData("water");

      expect(result.cid).toBe(962);
      expect(result.molecule).toMatchObject({
        name: "water",
        cid: "962",
        sdf3d: mockSdf,
        formula: "H2O",
        molecularWeight: "18.015 g/mol",
      });
      expect(fetchMoleculeMetadata).not.toHaveBeenCalled();
    });
  });

  describe("fetchMoleculeMetadataFields & mergeMoleculeMetadata", () => {
    it("should parse metadata and merge without overwriting on-demand sdf2d", async () => {
      (fetchMoleculeMetadata as jest.Mock).mockResolvedValueOnce({
        propsJson: null,
        ghsJson: null,
        synonymsJson: {
          InformationList: { Information: [{ Synonym: ["H2O", "Oxidane"] }] },
        },
        descJson: {
          InformationList: {
            Information: [{ Description: "Water description" }],
          },
        },
      });

      const metadata = await fetchMoleculeMetadataFields(962);
      const merged = mergeMoleculeMetadata(
        {
          name: "water",
          cid: "962",
          sdf3d: "3d sdf",
          sdf2d: "on-demand 2d sdf",
          has2d: true,
          useCif: false,
          formula: "H2O",
          molecularWeight: "18.015 g/mol",
          synonyms: [],
          description: "No description available.",
          properties: { tpsa: "0 Å²" },
          safety: {},
        },
        metadata,
      );

      expect(merged.sdf2d).toBe("on-demand 2d sdf");
      expect(merged.has2d).toBe(true);
      expect(merged.properties.tpsa).toBe("0 Å²");
      expect(merged.synonyms).toEqual(["H2O", "Oxidane"]);
      expect(merged.description).toBe("Water description");
    });
  });

  describe("fetchMoleculeData", () => {
    it("should successfully fetch and parse full molecule data", async () => {
      const mockSdf = "header\n".repeat(20) + "valid sdf data";

      (fetchCompoundByName as jest.Mock).mockResolvedValueOnce({
        PC_Compounds: [
          {
            id: { id: { cid: 962 } },
            props: [
              { urn: { label: "Molecular Formula" }, value: { sval: "H2O" } },
              { urn: { label: "Molecular Weight" }, value: { sval: "18.015" } },
            ],
          },
        ],
      });

      (fetchMoleculeStructure as jest.Mock).mockResolvedValueOnce({
        sdfText3d: mockSdf,
        sdfText2d: "2d sdf data",
        cifText: "",
        codId: null,
        useCif: false,
      });

      (fetchMoleculeMetadata as jest.Mock).mockResolvedValueOnce({
        propsJson: null,
        ghsJson: null,
        synonymsJson: {
          InformationList: { Information: [{ Synonym: ["H2O"] }] },
        },
        descJson: {
          InformationList: {
            Information: [{ Description: "Water description" }],
          },
        },
      });

      const result = await fetchMoleculeData("water");

      expect(result).toMatchObject({
        name: "water",
        cid: "962",
        sdf3d: mockSdf,
        sdf2d: "2d sdf data",
        useCif: false,
        formula: "H2O",
        molecularWeight: "18.015 g/mol",
        description: "Water description",
      });
    });
  });
});
