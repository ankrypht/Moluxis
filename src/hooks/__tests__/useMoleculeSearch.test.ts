import { renderHook, act } from "@testing-library/react-native";
import { Keyboard } from "react-native";
import { Alert } from "../../components/CustomAlert";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import {
  useMoleculeSearch,
  clearMoleculeCache,
  cacheMoleculeInRam,
  getMoleculeFromRam,
} from "../useMoleculeSearch";
import { PubChemThrottledError } from "../../services/pubchem/circuitBreaker";
import {
  fetchMoleculeMetadata,
  fetchMoleculeStructure,
  fetchCompoundByName,
} from "../../services/pubchem/api";
import { saveCachedMolecule } from "../../services/storage/moleculeDiskCache";

// Mock React Native APIs using spyOn
jest.spyOn(Alert, "alert").mockImplementation(() => {});
jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
  removeItem: jest.fn(async () => {}),
  multiRemove: jest.fn(async () => {}),
  clear: jest.fn(async () => {}),
}));

// Mock the API service
jest.mock("../../services/pubchem/api", () => ({
  fetchAutocomplete: jest.fn(),
  fetchCompoundByName: jest.fn(),
  fetchMoleculeStructure: jest.fn(),
  fetchMoleculeMetadata: jest.fn(),
}));

jest.mock("../../services/storage/moleculeDiskCache", () => {
  const actual = jest.requireActual("../../services/storage/moleculeDiskCache");
  return {
    ...actual,
    saveCachedMolecule: jest.fn(async () => {}),
  };
});

// Mock bundled molecules dataset for test isolation
jest.mock("../../constants/bundledMoleculeData", () => {
  const caffeine = {
    name: "Caffeine",
    cid: "2519",
    formula: "C8H10N4O2",
    molecularWeight: "194.19 g/mol",
    sdf3d: "caffeine 3d sdf",
    sdf2d: "caffeine 2d sdf",
    cif: "",
    codId: null,
    useCif: false,
    synonyms: ["Caffeine"],
    description: "A central nervous system stimulant.",
    properties: {},
    safety: {},
  };
  return {
    BUNDLED_MOLECULES: {
      caffeine,
    },
    BUNDLED_MOLECULES_BY_CID: {
      "2519": caffeine,
    },
    getBundledMolecule: jest.fn((term: string) => {
      if (!term || typeof term !== "string" || !term.trim()) return null;
      const norm = term.trim().toLowerCase();
      const trim = term.trim();
      if (norm === "caffeine" || trim === "2519") return caffeine;
      return null;
    }),
  };
});

// Mock useStoreReview
const mockIncrementSearchCountAndReview = jest.fn();
jest.mock("../useStoreReview", () => ({
  useStoreReview: () => ({
    incrementSearchCountAndReview: mockIncrementSearchCountAndReview,
  }),
}));

describe("useMoleculeSearch", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    clearMoleculeCache();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("should initialize with default values", () => {
    const { result } = renderHook(() => useMoleculeSearch());

    expect(result.current.isLoading).toBe(false);
    expect(result.current.moleculeData).toBeNull();
  });

  describe("searchMolecule", () => {
    it("should show alert when compound is not found", async () => {
      // Suppress console.error in this test as we expect an error to be caught and logged
      const consoleSpy = jest
        .spyOn(console, "error")
        .mockImplementation(() => {});

      (fetchCompoundByName as jest.Mock).mockResolvedValueOnce({
        PC_Compounds: [],
      });

      const { result } = renderHook(() => useMoleculeSearch());

      await act(async () => {
        await result.current.searchMolecule("UnknownCompound");
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        "Not Found",
        "Could not find a molecule with that name.",
      );

      consoleSpy.mockRestore();
    });

    it("should alert when no structure data is available", async () => {
      // Suppress console.error in this test as we expect an error to be caught and logged
      const consoleSpy = jest
        .spyOn(console, "error")
        .mockImplementation(() => {});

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

      const { result } = renderHook(() => useMoleculeSearch());

      await act(async () => {
        await result.current.searchMolecule("water");
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        "No Structure Data",
        "No structure available for this compound.",
      );

      consoleSpy.mockRestore();
    });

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

      const { result } = renderHook(() => useMoleculeSearch());

      await act(async () => {
        await result.current.searchMolecule("water");
      });

      expect(result.current.moleculeData).toMatchObject({
        name: "water",
        cid: "962",
        sdf3d: mockSdf,
        sdf2d: "2d sdf data",
        useCif: false,
        formula: "H2O",
      });

      expect(mockIncrementSearchCountAndReview).toHaveBeenCalled();
    });

    it("should serve repeat searches from moleculeCache without re-fetching from API", async () => {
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
        sdfText2d: "2d sdf",
        cifText: "",
        codId: null,
        useCif: false,
      });
      (fetchMoleculeMetadata as jest.Mock).mockResolvedValueOnce({
        propsJson: null,
        ghsJson: null,
        synonymsJson: null,
        descJson: null,
      });

      const { result } = renderHook(() => useMoleculeSearch());

      // First search fetches from API
      await act(async () => {
        await result.current.searchMolecule("water");
      });

      expect(fetchCompoundByName).toHaveBeenCalledTimes(1);
      expect(result.current.moleculeData?.name).toBe("water");
      expect(result.current.isLoading).toBe(false);

      // Reset mock increment counter to verify second call triggers it
      mockIncrementSearchCountAndReview.mockClear();

      // Second search for same molecule (case-insensitive) should hit cache
      await act(async () => {
        await result.current.searchMolecule("WATER");
      });

      // API was NOT called again
      expect(fetchCompoundByName).toHaveBeenCalledTimes(1);
      expect(result.current.moleculeData?.name).toBe("water");
      expect(result.current.isLoading).toBe(false);
      // Review interaction counter is still counted on cache hits
      expect(mockIncrementSearchCountAndReview).toHaveBeenCalledTimes(1);
    });

    it("should prevent race conditions by discarding out-of-order stale network responses", async () => {
      let resolveFirst: (val: any) => void = () => {};
      const slowPromise = new Promise((resolve) => {
        resolveFirst = resolve;
      });

      // Search 1: slow search
      (fetchCompoundByName as jest.Mock).mockReturnValueOnce(slowPromise);

      // Search 2: fast search
      (fetchCompoundByName as jest.Mock).mockResolvedValueOnce({
        PC_Compounds: [
          {
            id: { id: { cid: 2244 } },
            props: [
              {
                urn: { label: "Molecular Formula" },
                value: { sval: "C9H8O4" },
              },
            ],
          },
        ],
      });
      (fetchMoleculeStructure as jest.Mock).mockResolvedValueOnce({
        sdfText3d: "aspirin 3d sdf",
        sdfText2d: "aspirin 2d sdf",
        cifText: "",
        codId: null,
        useCif: false,
      });
      (fetchMoleculeMetadata as jest.Mock).mockResolvedValueOnce({
        propsJson: null,
        ghsJson: null,
        synonymsJson: null,
        descJson: null,
      });

      const { result } = renderHook(() => useMoleculeSearch());

      // Initiate slow search 1
      act(() => {
        result.current.searchMolecule("slow_compound");
      });
      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.isLoading).toBe(true);

      // Initiate fast search 2 while search 1 is still in flight
      await act(async () => {
        await result.current.searchMolecule("aspirin");
      });

      // Search 2 should be displayed
      expect(result.current.moleculeData?.name).toBe("aspirin");

      // Now slow search 1 resolves late
      await act(async () => {
        resolveFirst({
          PC_Compounds: [
            {
              id: { id: { cid: 9999 } },
              props: [],
            },
          ],
        });
      });

      // Result should STILL be aspirin, NOT overwritten by slow_compound
      expect(result.current.moleculeData?.name).toBe("aspirin");
    });

    it("should serve molecule from disk cache and promote to RAM cache without calling API", async () => {
      const diskMolecule = {
        name: "disk_molecule",
        cid: "555",
        formula: "C2H6",
        molecularWeight: "30.07 g/mol",
        sdf3d: "disk sdf 3d",
        sdf2d: "disk sdf 2d",
        cif: "",
        codId: null,
        useCif: false,
        synonyms: ["Ethane"],
        description: "An alkane.",
        properties: {},
        safety: {},
      };

      (AsyncStorage.getItem as jest.Mock).mockImplementation(
        async (key: string) => {
          if (key.includes("migrated")) {
            return "1";
          }
          if (key.includes("index")) {
            return JSON.stringify([
              {
                canonicalKey: "cid:555",
                fileName: "cid_555.json",
                name: "disk_molecule",
                normalizedName: "disk_molecule",
                aliases: ["disk_molecule"],
                cid: "555",
                byteSize: 200,
                lastAccessedAt: Date.now(),
                isPinned: false,
              },
            ]);
          }
          return null;
        },
      );
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValueOnce({
        exists: true,
        isDirectory: false,
      });
      (FileSystem.readAsStringAsync as jest.Mock).mockResolvedValueOnce(
        JSON.stringify(diskMolecule),
      );

      const { result } = renderHook(() => useMoleculeSearch());

      await act(async () => {
        await result.current.searchMolecule("disk_molecule");
      });

      expect(fetchCompoundByName).not.toHaveBeenCalled();
      expect(result.current.moleculeData?.name).toBe("disk_molecule");
      expect(result.current.moleculeData?.sdf3d).toBe("disk sdf 3d");
    });

    it("should show specific throttling alert when PubChemThrottledError occurs", async () => {
      (fetchCompoundByName as jest.Mock).mockRejectedValueOnce(
        new PubChemThrottledError("Server overloaded", 30),
      );

      const { result } = renderHook(() => useMoleculeSearch());

      await act(async () => {
        await result.current.searchMolecule("throttled_compound");
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        "Chemical Server Busy",
        "PubChem is currently receiving high traffic. Please wait a moment before trying again.",
      );
    });

    it("should serve featured molecule from bundled dataset with zero network calls", async () => {
      const { result } = renderHook(() => useMoleculeSearch());

      await act(async () => {
        await result.current.searchMolecule("Caffeine");
      });

      expect(fetchCompoundByName).not.toHaveBeenCalled();
      expect(result.current.moleculeData?.name).toBe("Caffeine");
      expect(result.current.moleculeData?.formula).toBe("C8H10N4O2");
    });

    it("should clear molecule data when clearMolecule is called", async () => {
      const { result } = renderHook(() => useMoleculeSearch());

      await act(async () => {
        await result.current.searchMolecule("caffeine");
      });

      expect(result.current.moleculeData).not.toBeNull();

      act(() => {
        result.current.clearMolecule();
      });

      expect(Keyboard.dismiss).toHaveBeenCalled();
      expect(result.current.moleculeData).toBeNull();
    });

    it("should serve featured molecule from bundled dataset when searched by CID", async () => {
      const { result } = renderHook(() => useMoleculeSearch());

      await act(async () => {
        await result.current.searchMolecule("2519");
      });

      expect(fetchCompoundByName).not.toHaveBeenCalled();
      expect(result.current.moleculeData?.name).toBe("Caffeine");
      expect(result.current.moleculeData?.cid).toBe("2519");
    });

    it("should abort in-flight search when a new search is initiated", async () => {
      let firstSignal: AbortSignal | undefined;
      (fetchCompoundByName as jest.Mock).mockImplementation(
        (_name: string, signal?: AbortSignal) => {
          firstSignal = signal;
          return new Promise(() => {}); // Pending promise
        },
      );

      const { result } = renderHook(() => useMoleculeSearch());

      act(() => {
        result.current.searchMolecule("first_search");
      });

      // Allow getCachedMolecule microtask to resolve so fetchCompoundByName is called
      await act(async () => {
        await Promise.resolve();
      });

      expect(firstSignal).toBeDefined();
      expect(firstSignal?.aborted).toBe(false);

      // Start second search immediately
      act(() => {
        result.current.searchMolecule("second_search");
      });

      expect(firstSignal?.aborted).toBe(true);
    });

    it("should cap RAM cache at 12 items and evict oldest via LRU", () => {
      // Add 12 items to RAM cache
      for (let i = 1; i <= 12; i++) {
        cacheMoleculeInRam(`compound_${i}`, {
          name: `Compound ${i}`,
          cid: `${i}`,
          sdf3d: `sdf_3d_${i}`,
          sdf2d: `sdf_2d_${i}`,
          useCif: false,
          formula: `C${i}H${i * 2}`,
          molecularWeight: `${i * 10}`,
          synonyms: [],
          description: "",
          properties: {},
          safety: {},
        });
      }

      // Items should be retrievable from RAM by name and CID
      expect(getMoleculeFromRam("compound_1")).not.toBeNull();
      expect(getMoleculeFromRam("1")).not.toBeNull();
      expect(getMoleculeFromRam("compound_12")).not.toBeNull();

      // Access compound_1 to refresh its LRU position (making compound_2 the oldest)
      getMoleculeFromRam("compound_1");

      // Add a 13th item
      cacheMoleculeInRam("compound_13", {
        name: "Compound 13",
        cid: "13",
        sdf3d: "sdf_3d_13",
        sdf2d: "sdf_2d_13",
        useCif: false,
        formula: "C13H26",
        molecularWeight: "130",
        synonyms: [],
        description: "",
        properties: {},
        safety: {},
      });

      // compound_2 was oldest and should now be evicted
      expect(getMoleculeFromRam("compound_2")).toBeNull();
      expect(getMoleculeFromRam("2")).toBeNull();

      // compound_1 and compound_13 should still be in RAM cache
      expect(getMoleculeFromRam("compound_1")).not.toBeNull();
      expect(getMoleculeFromRam("compound_13")).not.toBeNull();
    });

    it("renders structure immediately before background metadata hydration completes and caches only after hydration", async () => {
      let resolveMetadata: (val: any) => void = () => {};
      const metadataPromise = new Promise((resolve) => {
        resolveMetadata = resolve;
      });

      (fetchCompoundByName as jest.Mock).mockResolvedValueOnce({
        PC_Compounds: [
          {
            id: { id: { cid: 962 } },
            props: [
              { urn: { label: "Molecular Formula" }, value: { sval: "H2O" } },
            ],
          },
        ],
      });
      (fetchMoleculeStructure as jest.Mock).mockResolvedValueOnce({
        sdfText3d: "water 3d sdf",
        sdfText2d: "",
        cifText: "",
        codId: null,
        useCif: false,
      });
      (fetchMoleculeMetadata as jest.Mock).mockReturnValueOnce(metadataPromise);

      const { result } = renderHook(() => useMoleculeSearch());

      await act(async () => {
        await result.current.searchMolecule("water");
      });

      // Immediately rendered with structure while metadata is still pending
      expect(result.current.isLoading).toBe(false);
      expect(result.current.moleculeData?.sdf3d).toBe("water 3d sdf");
      expect(result.current.moleculeData?.synonyms).toEqual([]);
      expect(saveCachedMolecule).not.toHaveBeenCalled();
      expect(getMoleculeFromRam("water")).toBeNull();

      // Now metadata resolves in background
      await act(async () => {
        resolveMetadata({
          propsJson: null,
          ghsJson: null,
          synonymsJson: {
            InformationList: { Information: [{ Synonym: ["Oxidane"] }] },
          },
          descJson: {
            InformationList: { Information: [{ Description: "Pure water." }] },
          },
        });
        await Promise.resolve();
      });

      expect(result.current.moleculeData?.synonyms).toEqual(["Oxidane"]);
      expect(result.current.moleculeData?.description).toBe("Pure water.");
      expect(getMoleculeFromRam("water")?.synonyms).toEqual(["Oxidane"]);
      expect(saveCachedMolecule).toHaveBeenCalledWith(
        expect.objectContaining({
          cid: "962",
          synonyms: ["Oxidane"],
          description: "Pure water.",
        }),
        false,
        "water",
      );
    });

    it("aborts and discards stale background metadata when switching molecules mid-hydration", async () => {
      let resolveWaterMeta: (val: any) => void = () => {};
      let waterSignal: AbortSignal | undefined;

      (fetchCompoundByName as jest.Mock).mockResolvedValueOnce({
        PC_Compounds: [{ id: { id: { cid: 962 } }, props: [] }],
      });
      (fetchMoleculeStructure as jest.Mock).mockResolvedValueOnce({
        sdfText3d: "water 3d sdf",
        sdfText2d: "",
        cifText: "",
        codId: null,
        useCif: false,
      });
      (fetchMoleculeMetadata as jest.Mock).mockImplementationOnce(
        (_cid: number, signal?: AbortSignal) => {
          waterSignal = signal;
          return new Promise((resolve) => {
            resolveWaterMeta = resolve;
          });
        },
      );

      const { result } = renderHook(() => useMoleculeSearch());

      await act(async () => {
        await result.current.searchMolecule("water");
      });

      expect(result.current.moleculeData?.cid).toBe("962");
      expect(waterSignal?.aborted).toBe(false);

      // Switch to bundled Caffeine mid-hydration
      act(() => {
        result.current.searchMolecule("Caffeine");
      });

      expect(waterSignal?.aborted).toBe(true);
      expect(result.current.moleculeData?.name).toBe("Caffeine");

      // Stale water metadata resolves late
      await act(async () => {
        resolveWaterMeta({
          propsJson: null,
          ghsJson: null,
          synonymsJson: {
            InformationList: { Information: [{ Synonym: ["STALE"] }] },
          },
          descJson: null,
        });
        await Promise.resolve();
      });

      expect(result.current.moleculeData?.name).toBe("Caffeine");
      expect(getMoleculeFromRam("water")).toBeNull();
      expect(saveCachedMolecule).not.toHaveBeenCalled();
    });

    it("preserves previous moleculeData when a subsequent search fails", async () => {
      const consoleSpy = jest
        .spyOn(console, "error")
        .mockImplementation(() => {});

      const { result } = renderHook(() => useMoleculeSearch());

      // Load Caffeine first
      act(() => {
        result.current.searchMolecule("Caffeine");
      });
      expect(result.current.moleculeData?.name).toBe("Caffeine");

      // Search nonexistent compound
      (fetchCompoundByName as jest.Mock).mockResolvedValueOnce({
        PC_Compounds: [],
      });

      await act(async () => {
        await result.current.searchMolecule("does_not_exist");
      });

      expect(result.current.isLoading).toBe(false);
      expect(result.current.moleculeData?.name).toBe("Caffeine");
      expect(Alert.alert).toHaveBeenCalledWith(
        "Not Found",
        "Could not find a molecule with that name.",
      );

      consoleSpy.mockRestore();
    });

    it("preserves on-demand sdf2d update when background metadata resolves afterward and ignores stale updates", async () => {
      let resolveMeta: (val: any) => void = () => {};
      (fetchCompoundByName as jest.Mock).mockResolvedValueOnce({
        PC_Compounds: [{ id: { id: { cid: 962 } }, props: [] }],
      });
      (fetchMoleculeStructure as jest.Mock).mockResolvedValueOnce({
        sdfText3d: "water 3d sdf",
        sdfText2d: "",
        cifText: "",
        codId: null,
        useCif: false,
      });
      (fetchMoleculeMetadata as jest.Mock).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveMeta = resolve;
        }),
      );

      const { result } = renderHook(() => useMoleculeSearch());

      await act(async () => {
        await result.current.searchMolecule("water");
      });

      const initialMol = result.current.moleculeData!;

      // Stale update for another CID is ignored
      act(() => {
        result.current.updateMoleculeData({
          ...initialMol,
          cid: "99999",
          name: "other",
          sdf2d: "wrong",
        });
      });
      expect(result.current.moleculeData?.cid).toBe("962");

      // Valid on-demand 2D update (non-mutating)
      act(() => {
        result.current.updateMoleculeData({
          ...initialMol,
          sdf2d: "fetched 2d sdf",
          has2d: true,
        });
      });
      expect(initialMol.sdf2d).toBe("");
      expect(result.current.moleculeData?.sdf2d).toBe("fetched 2d sdf");

      // Metadata resolves late and must preserve sdf2d + has2d
      await act(async () => {
        resolveMeta({
          propsJson: null,
          ghsJson: null,
          synonymsJson: {
            InformationList: { Information: [{ Synonym: ["Aqua"] }] },
          },
          descJson: null,
        });
        await Promise.resolve();
      });

      expect(result.current.moleculeData?.sdf2d).toBe("fetched 2d sdf");
      expect(result.current.moleculeData?.has2d).toBe(true);
      expect(result.current.moleculeData?.synonyms).toEqual(["Aqua"]);
    });
  });
});
