import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import {
  getCachedMolecule,
  saveCachedMolecule,
  setMoleculePinned,
  removeCachedMolecule,
  clearMoleculeDiskCache,
  getDiskCacheIndex,
  flushDiskCacheIndex,
  _resetDiskCacheMemoryStateForTests,
  MAX_DISK_CACHE_ITEMS,
  MAX_PINNED_CACHE_ITEMS,
  MAX_DISK_CACHE_BYTES,
  MAX_SINGLE_MOLECULE_BYTES,
  DISK_CACHE_INDEX_KEY,
  LEGACY_DISK_CACHE_INDEX_KEY,
  LEGACY_DISK_CACHE_PREFIX,
  LEGACY_MIGRATION_DONE_KEY,
} from "../moleculeDiskCache";
import { MoleculeInfo } from "../../../types";

const mockStorageMap = new Map<string, string>();
const mockFileMap = new Map<string, string>();

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async (key: string) => mockStorageMap.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockStorageMap.set(key, value);
  }),
  removeItem: jest.fn(async (key: string) => {
    mockStorageMap.delete(key);
  }),
  multiRemove: jest.fn(async (keys: string[]) => {
    keys.forEach((k) => mockStorageMap.delete(k));
  }),
  getAllKeys: jest.fn(async () => Array.from(mockStorageMap.keys())),
  clear: jest.fn(async () => {
    mockStorageMap.clear();
  }),
}));

jest.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///mock-cache/",
  documentDirectory: "file:///mock-docs/",
  makeDirectoryAsync: jest.fn(async () => undefined),
  writeAsStringAsync: jest.fn(async (uri: string, content: string) => {
    mockFileMap.set(uri, content);
  }),
  readAsStringAsync: jest.fn(async (uri: string) => {
    const val = mockFileMap.get(uri);
    if (val === undefined) throw new Error("File not found");
    return val;
  }),
  deleteAsync: jest.fn(async (uri: string) => {
    if (uri.endsWith("/")) {
      for (const k of Array.from(mockFileMap.keys())) {
        if (k.startsWith(uri)) mockFileMap.delete(k);
      }
    } else {
      mockFileMap.delete(uri);
    }
  }),
  getInfoAsync: jest.fn(async (uri: string) => ({
    exists: mockFileMap.has(uri),
    isDirectory: false,
  })),
  readDirectoryAsync: jest.fn(async () => []),
}));

const createMockMolecule = (
  name: string,
  cid = "123",
  sdf3d = "mock-3d-sdf-data",
): MoleculeInfo => ({
  name,
  cid,
  formula: "H2O",
  molecularWeight: "18.015 g/mol",
  sdf3d,
  sdf2d: "mock-2d-sdf-data",
  cif: "",
  codId: null,
  useCif: false,
  synonyms: ["Water", "Oxidane"],
  description: "Essential chemical compound.",
  properties: {
    boilingPoint: "100 °C",
    meltingPoint: "0 °C",
  },
  safety: {
    signal: ["None"],
  },
});

describe("moleculeDiskCache", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockStorageMap.clear();
    mockFileMap.clear();
    _resetDiskCacheMemoryStateForTests();
  });

  afterEach(async () => {
    await flushDiskCacheIndex();
    _resetDiskCacheMemoryStateForTests();
  });

  it("should return null for non-existent molecule", async () => {
    const result = await getCachedMolecule("NonExistent");
    expect(result).toBeNull();
  });

  it("should store molecule payload in FileSystem.cacheDirectory and only lightweight index in AsyncStorage", async () => {
    const mol = createMockMolecule("Water", "962");
    await saveCachedMolecule(mol);

    expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
      "file:///mock-cache/moluxis_molecule_cache/cid_962.json",
      expect.any(String),
    );
    expect(
      mockFileMap.has("file:///mock-cache/moluxis_molecule_cache/cid_962.json"),
    ).toBe(true);

    // AsyncStorage must only contain index & migration marker, never the full SDF payload
    for (const [key, val] of mockStorageMap.entries()) {
      expect(key).not.toContain(LEGACY_DISK_CACHE_PREFIX);
      expect(val).not.toContain("mock-3d-sdf-data");
    }

    const retrieved = await getCachedMolecule("Water");
    expect(retrieved).not.toBeNull();
    expect(retrieved?.name).toBe("Water");
    expect(retrieved?.cid).toBe("962");
    expect(retrieved?.sdf3d).toBe("mock-3d-sdf-data");
  });

  it("should retrieve molecule case-insensitively and by CID", async () => {
    const mol = createMockMolecule("Caffeine", "2519");
    await saveCachedMolecule(mol);

    expect((await getCachedMolecule("caffeine"))?.name).toBe("Caffeine");
    expect((await getCachedMolecule("2519"))?.name).toBe("Caffeine");
  });

  it("should deduplicate aliases sharing the same CID into one file and index entry", async () => {
    const acetaminophen = createMockMolecule("Acetaminophen", "1983");
    await saveCachedMolecule(acetaminophen, false, "Acetaminophen");

    const paracetamol = createMockMolecule("Paracetamol", "1983");
    await saveCachedMolecule(paracetamol, false, "Tylenol");

    const index = await getDiskCacheIndex();
    expect(index).toHaveLength(1);
    expect(index[0].canonicalKey).toBe("cid:1983");
    expect(index[0].aliases).toEqual(
      expect.arrayContaining(["acetaminophen", "paracetamol", "tylenol"]),
    );
    expect(mockFileMap.size).toBe(1);

    expect((await getCachedMolecule("acetaminophen"))?.cid).toBe("1983");
    expect((await getCachedMolecule("tylenol"))?.cid).toBe("1983");
    expect((await getCachedMolecule("paracetamol"))?.cid).toBe("1983");
  });

  it("should remove molecule from both cache index and filesystem", async () => {
    const mol = createMockMolecule("Ethanol", "702");
    await saveCachedMolecule(mol);

    await removeCachedMolecule("ethanol");
    expect(await getCachedMolecule("Ethanol")).toBeNull();
    expect(
      mockFileMap.has("file:///mock-cache/moluxis_molecule_cache/cid_702.json"),
    ).toBe(false);
  });

  it("should clear the entire disk cache (files and AsyncStorage index)", async () => {
    await saveCachedMolecule(createMockMolecule("Water", "962"));
    await saveCachedMolecule(createMockMolecule("Aspirin", "2244"));

    await clearMoleculeDiskCache();
    expect(await getCachedMolecule("Water")).toBeNull();
    expect(await getCachedMolecule("Aspirin")).toBeNull();
    expect(mockFileMap.size).toBe(0);
  });

  it("should protect pinned molecules from unpinned LRU eviction", async () => {
    const pinnedMol = createMockMolecule("PinnedMol", "1");
    await saveCachedMolecule(pinnedMol, true);

    for (let i = 2; i <= MAX_DISK_CACHE_ITEMS + 2; i++) {
      await saveCachedMolecule(createMockMolecule(`Mol_${i}`, `${i}`), false);
    }

    const pinned = await getCachedMolecule("PinnedMol");
    expect(pinned).not.toBeNull();
  });

  it("should skip payloads exceeding MAX_SINGLE_MOLECULE_BYTES", async () => {
    const oversizedSdf = "X".repeat(MAX_SINGLE_MOLECULE_BYTES + 1024);
    const hugeMol = createMockMolecule("HugeProtein", "999999", oversizedSdf);

    await saveCachedMolecule(hugeMol);

    expect(await getCachedMolecule("HugeProtein")).toBeNull();
    expect(mockFileMap.size).toBe(0);
  });

  it("should enforce total byte-size LRU cap across unpinned molecules", async () => {
    // Each molecule is ~1.1 MB -> saving 10 exceeds 10 MB cap and evicts oldest unpinned
    const largeChunk = "A".repeat(1.1 * 1024 * 1024);
    for (let i = 1; i <= 10; i++) {
      const mol = createMockMolecule(`BigMol_${i}`, `${1000 + i}`, largeChunk);
      await saveCachedMolecule(mol, false);
    }

    const index = await getDiskCacheIndex();
    const totalBytes = index.reduce((sum, e) => sum + e.byteSize, 0);
    expect(totalBytes).toBeLessThanOrEqual(MAX_DISK_CACHE_BYTES);
    expect(index.length).toBeLessThan(10);
    expect(mockFileMap.size).toBe(index.length);
  });

  it("should bound pinned entries when MAX_PINNED_CACHE_ITEMS is exceeded", async () => {
    for (let i = 1; i <= MAX_PINNED_CACHE_ITEMS + 3; i++) {
      await saveCachedMolecule(createMockMolecule(`Pin_${i}`, `${i}`), true);
    }

    const index = await getDiskCacheIndex();
    expect(index.filter((e) => e.isPinned).length).toBeLessThanOrEqual(
      MAX_PINNED_CACHE_ITEMS,
    );
  });

  it("should recover cleanly when a cached file is missing from filesystem", async () => {
    const mol = createMockMolecule("MissingFileMol", "444");
    await saveCachedMolecule(mol);

    // Simulate OS purging cacheDirectory
    mockFileMap.clear();

    const retrieved = await getCachedMolecule("MissingFileMol");
    expect(retrieved).toBeNull();
    const index = await getDiskCacheIndex();
    expect(index.find((e) => e.cid === "444")).toBeUndefined();
  });

  it("should migrate valid legacy @moluxis_mol_v2_* entries to files and purge legacy keys on startup", async () => {
    const legacyAspirin = createMockMolecule("Aspirin", "2244");
    const legacyOrphan = createMockMolecule("OrphanMol", "8888");
    mockStorageMap.set(
      LEGACY_DISK_CACHE_INDEX_KEY,
      JSON.stringify([
        {
          name: "Aspirin",
          normalizedName: "aspirin",
          cid: "2244",
          lastAccessedAt: 123456,
          isPinned: true,
        },
      ]),
    );
    mockStorageMap.set(
      `${LEGACY_DISK_CACHE_PREFIX}aspirin`,
      JSON.stringify(legacyAspirin),
    );
    mockStorageMap.set(
      `${LEGACY_DISK_CACHE_PREFIX}orphanmol`,
      JSON.stringify(legacyOrphan),
    );

    const migratedAspirin = await getCachedMolecule("Aspirin");
    expect(migratedAspirin?.cid).toBe("2244");

    const migratedOrphan = await getCachedMolecule("OrphanMol");
    expect(migratedOrphan?.cid).toBe("8888");

    const index = await getDiskCacheIndex();
    expect(index.find((e) => e.cid === "2244")?.isPinned).toBe(true);

    // Legacy keys must all be purged from AsyncStorage
    expect(mockStorageMap.has(LEGACY_DISK_CACHE_INDEX_KEY)).toBe(false);
    expect(mockStorageMap.has(`${LEGACY_DISK_CACHE_PREFIX}aspirin`)).toBe(
      false,
    );
    expect(mockStorageMap.has(`${LEGACY_DISK_CACHE_PREFIX}orphanmol`)).toBe(
      false,
    );
    expect(mockStorageMap.get(LEGACY_MIGRATION_DONE_KEY)).toBe("1");
  });

  it("should allow updating pin status dynamically", async () => {
    const mol = createMockMolecule("TestMol", "99");
    await saveCachedMolecule(mol, false);

    await setMoleculePinned("TestMol", true);
    const index = await getDiskCacheIndex();
    expect(index.find((e) => e.normalizedName === "testmol")?.isPinned).toBe(
      true,
    );

    await setMoleculePinned("TestMol", false);
    const updatedIndex = await getDiskCacheIndex();
    expect(
      updatedIndex.find((e) => e.normalizedName === "testmol")?.isPinned,
    ).toBe(false);
  });

  it("should cache the index in memory and avoid reading index from AsyncStorage on repeat lookups", async () => {
    const mol = createMockMolecule("Glucose", "5793");
    await saveCachedMolecule(mol);

    (AsyncStorage.getItem as jest.Mock).mockClear();

    await getCachedMolecule("Glucose");
    await getCachedMolecule("Glucose");

    const indexReadCalls = (
      AsyncStorage.getItem as jest.Mock
    ).mock.calls.filter((call) => call[0] === DISK_CACHE_INDEX_KEY);
    expect(indexReadCalls.length).toBe(0);
  });

  it("should debounce index saves on read hits and flush them with flushDiskCacheIndex", async () => {
    jest.useFakeTimers();
    try {
      const mol = createMockMolecule("Fructose", "5984");
      await saveCachedMolecule(mol);

      (AsyncStorage.setItem as jest.Mock).mockClear();

      await getCachedMolecule("Fructose");

      const initialIndexWrites = (
        AsyncStorage.setItem as jest.Mock
      ).mock.calls.filter((call) => call[0] === DISK_CACHE_INDEX_KEY);
      expect(initialIndexWrites.length).toBe(0);

      await flushDiskCacheIndex();

      const flushedIndexWrites = (
        AsyncStorage.setItem as jest.Mock
      ).mock.calls.filter((call) => call[0] === DISK_CACHE_INDEX_KEY);
      expect(flushedIndexWrites.length).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
