import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { MoleculeInfo } from "../../types";
import { normalizeCompoundName } from "../../utils/compound";

export const DISK_CACHE_INDEX_KEY = "@moluxis_molecule_cache_index_v3";
export const LEGACY_DISK_CACHE_INDEX_KEY = "@moluxis_molecule_cache_index_v2";
export const LEGACY_DISK_CACHE_PREFIX = "@moluxis_mol_v2_";
export const LEGACY_MIGRATION_DONE_KEY = "@moluxis_molecule_cache_migrated_v3";

export const MAX_DISK_CACHE_ITEMS = 150;
export const MAX_PINNED_CACHE_ITEMS = 100;
export const MAX_DISK_CACHE_BYTES = 10 * 1024 * 1024; // 10 MB total file cache cap
export const MAX_PINNED_CACHE_BYTES = 8 * 1024 * 1024; // 8 MB bounded pinned quota
export const MAX_SINGLE_MOLECULE_BYTES = 1.5 * 1024 * 1024; // 1.5 MB large-payload guard

const CACHE_SUBDIR = "moluxis_molecule_cache/";

export interface CacheIndexEntry {
  canonicalKey: string;
  fileName: string;
  name: string;
  normalizedName: string;
  aliases: string[];
  cid: string;
  byteSize: number;
  lastAccessedAt: number;
  isPinned: boolean;
}

interface LegacyCacheIndexEntry {
  name?: string;
  normalizedName?: string;
  cid?: string;
  lastAccessedAt?: number;
  isPinned?: boolean;
}

// In-memory module state for the cache index
let memoryIndex: CacheIndexEntry[] | null = null;
let initPromise: Promise<CacheIndexEntry[]> | null = null;
let saveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let hasPendingIndexWrite = false;
let ensuredDirUri: string | null = null;
let appStateFlushSubscription: { remove: () => void } | null = null;

/**
 * Registers an AppState listener that flushes pending disk cache index metadata when
 * the app transitions to background or inactive. Safe to call multiple times (idempotent).
 * Returns a cleanup function that removes the listener.
 */
export function registerDiskCacheAppStateFlush(): () => void {
  if (
    !appStateFlushSubscription &&
    typeof AppState !== "undefined" &&
    AppState?.addEventListener
  ) {
    appStateFlushSubscription = AppState.addEventListener("change", (state) => {
      if (state === "background" || state === "inactive") {
        flushDiskCacheIndex().catch(() => {});
      }
    });
  }
  return unregisterDiskCacheAppStateFlush;
}

/**
 * Removes the AppState flush listener if registered.
 */
export function unregisterDiskCacheAppStateFlush(): void {
  appStateFlushSubscription?.remove();
  appStateFlushSubscription = null;
}

function getCacheDirUri(): string | null {
  const baseDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  if (!baseDir) return null;
  const normalizedBase = baseDir.endsWith("/") ? baseDir : `${baseDir}/`;
  return `${normalizedBase}${CACHE_SUBDIR}`;
}

async function ensureCacheDir(dirUri: string): Promise<void> {
  if (ensuredDirUri === dirUri) return;
  await FileSystem.makeDirectoryAsync(dirUri, { intermediates: true });
  ensuredDirUri = dirUri;
}

function hashString(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function getCanonicalKey(
  molecule: Pick<MoleculeInfo, "cid" | "name">,
): string {
  const trimmedCid =
    typeof molecule.cid === "string" ? molecule.cid.trim() : "";
  if (trimmedCid) {
    return `cid:${trimmedCid}`;
  }
  return `name:${normalizeCompoundName(molecule.name)}`;
}

function getCacheFileName(canonicalKey: string): string {
  if (canonicalKey.startsWith("cid:")) {
    const cidPart = canonicalKey.slice(4);
    if (/^[a-zA-Z0-9_-]+$/.test(cidPart)) {
      return `cid_${cidPart}.json`;
    }
  }
  return `mol_${hashString(canonicalKey)}.json`;
}

function getUtf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).length;
  }
  return text.length * 2;
}

function collectAliases(
  molecule: Pick<MoleculeInfo, "name" | "properties">,
  existingAliases: string[] = [],
  aliasTerm?: string,
): string[] {
  const set = new Set<string>();
  for (const existing of existingAliases) {
    const norm = normalizeCompoundName(existing);
    if (norm) set.add(norm);
  }
  const primary = normalizeCompoundName(molecule.name);
  if (primary) set.add(primary);
  const alias = normalizeCompoundName(aliasTerm);
  if (alias) set.add(alias);
  const common = normalizeCompoundName(molecule.properties?.commonName);
  if (common) set.add(common);
  return Array.from(set);
}

function normalizeEntry(raw: unknown): CacheIndexEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<CacheIndexEntry>;
  if (typeof candidate.name !== "string" || !candidate.name.trim()) return null;
  const normalizedName =
    typeof candidate.normalizedName === "string" && candidate.normalizedName
      ? candidate.normalizedName
      : normalizeCompoundName(candidate.name);
  const cid = typeof candidate.cid === "string" ? candidate.cid.trim() : "";
  const canonicalKey =
    typeof candidate.canonicalKey === "string" && candidate.canonicalKey
      ? candidate.canonicalKey
      : cid
        ? `cid:${cid}`
        : `name:${normalizedName}`;
  const fileName =
    typeof candidate.fileName === "string" && candidate.fileName
      ? candidate.fileName
      : getCacheFileName(canonicalKey);
  const aliases = Array.isArray(candidate.aliases)
    ? candidate.aliases
        .map((a) => (typeof a === "string" ? normalizeCompoundName(a) : ""))
        .filter(Boolean)
    : [normalizedName];
  if (!aliases.includes(normalizedName)) {
    aliases.unshift(normalizedName);
  }
  return {
    canonicalKey,
    fileName,
    name: candidate.name,
    normalizedName,
    aliases,
    cid,
    byteSize:
      typeof candidate.byteSize === "number" &&
      Number.isFinite(candidate.byteSize) &&
      candidate.byteSize >= 0
        ? candidate.byteSize
        : 0,
    lastAccessedAt:
      typeof candidate.lastAccessedAt === "number" &&
      Number.isFinite(candidate.lastAccessedAt)
        ? candidate.lastAccessedAt
        : Date.now(),
    isPinned: Boolean(candidate.isPinned),
  };
}

function findMatchingEntry(
  index: CacheIndexEntry[],
  term: string,
): CacheIndexEntry | undefined {
  const trimmed = term.trim();
  const normalized = trimmed.toLowerCase();
  return index.find(
    (e) =>
      (e.cid && e.cid === trimmed) ||
      e.normalizedName === normalized ||
      e.aliases.includes(normalized),
  );
}

function getTotalBytes(index: CacheIndexEntry[]): number {
  let sum = 0;
  for (const entry of index) {
    sum += entry.byteSize;
  }
  return sum;
}

function getPinnedBytes(index: CacheIndexEntry[]): number {
  let sum = 0;
  for (const entry of index) {
    if (entry.isPinned) sum += entry.byteSize;
  }
  return sum;
}

function findOldestEntryIndex(
  index: CacheIndexEntry[],
  predicate: (entry: CacheIndexEntry) => boolean,
  protectedKey?: string,
): number {
  let oldestIdx = -1;
  let oldestTime = Infinity;
  for (let i = 0; i < index.length; i++) {
    const entry = index[i];
    if (entry.canonicalKey === protectedKey) continue;
    if (!predicate(entry)) continue;
    if (entry.lastAccessedAt < oldestTime) {
      oldestTime = entry.lastAccessedAt;
      oldestIdx = i;
    }
  }
  return oldestIdx;
}

function evictEntriesIfNeeded(
  index: CacheIndexEntry[],
  protectedKey?: string,
): CacheIndexEntry[] {
  const evicted: CacheIndexEntry[] = [];

  // 1. Evict oldest unpinned entries while unpinned count or total bytes exceed caps
  while (
    index.filter((e) => !e.isPinned).length > MAX_DISK_CACHE_ITEMS ||
    getTotalBytes(index) > MAX_DISK_CACHE_BYTES
  ) {
    const idx = findOldestEntryIndex(index, (e) => !e.isPinned, protectedKey);
    if (idx === -1) break;
    const [removed] = index.splice(idx, 1);
    evicted.push(removed);
  }

  // 2. Enforce bounded pinned quota and hard total byte cap
  while (
    index.filter((e) => e.isPinned).length > MAX_PINNED_CACHE_ITEMS ||
    getPinnedBytes(index) > MAX_PINNED_CACHE_BYTES ||
    getTotalBytes(index) > MAX_DISK_CACHE_BYTES
  ) {
    const idx = findOldestEntryIndex(index, () => true, protectedKey);
    if (idx === -1) break;
    const [removed] = index.splice(idx, 1);
    evicted.push(removed);
  }

  return evicted;
}

/**
 * Migrates valid v2 AsyncStorage molecule blobs to per-CID cache files and
 * purges all legacy `@moluxis_mol_v2_*` and `@moluxis_molecule_cache_index_v2` keys.
 */
async function migrateLegacyCacheIfNeeded(
  currentIndex: CacheIndexEntry[],
): Promise<boolean> {
  try {
    const alreadyMigrated = await AsyncStorage.getItem(
      LEGACY_MIGRATION_DONE_KEY,
    );
    if (alreadyMigrated === "1") {
      return false;
    }

    const legacyKeysToPurge = new Set<string>();
    const legacyRaw = await AsyncStorage.getItem(LEGACY_DISK_CACHE_INDEX_KEY);
    let legacyEntries: LegacyCacheIndexEntry[] = [];

    if (legacyRaw) {
      legacyKeysToPurge.add(LEGACY_DISK_CACHE_INDEX_KEY);
      try {
        const parsed = JSON.parse(legacyRaw);
        if (Array.isArray(parsed)) {
          legacyEntries = parsed;
        }
      } catch {
        // Malformed legacy index will simply be purged
      }
    }

    if (typeof AsyncStorage.getAllKeys === "function") {
      try {
        const allKeys = await AsyncStorage.getAllKeys();
        for (const key of allKeys) {
          if (
            key === LEGACY_DISK_CACHE_INDEX_KEY ||
            key.startsWith(LEGACY_DISK_CACHE_PREFIX)
          ) {
            legacyKeysToPurge.add(key);
          }
        }
      } catch {
        // Ignore getAllKeys failures
      }
    }

    for (const legacyEntry of legacyEntries) {
      const norm = normalizeCompoundName(
        legacyEntry.normalizedName || legacyEntry.name,
      );
      if (norm) {
        legacyKeysToPurge.add(`${LEGACY_DISK_CACHE_PREFIX}${norm}`);
      }
    }

    if (legacyKeysToPurge.size === 0) {
      await Promise.resolve(
        AsyncStorage.setItem(LEGACY_MIGRATION_DONE_KEY, "1"),
      ).catch(() => {});
      return false;
    }

    const dirUri = getCacheDirUri();
    let indexChanged = false;

    // Build lookup map of legacy metadata by key
    const legacyMetaByKey = new Map<string, LegacyCacheIndexEntry>();
    for (const legacyEntry of legacyEntries) {
      const norm = normalizeCompoundName(
        legacyEntry.normalizedName || legacyEntry.name,
      );
      if (norm) {
        legacyMetaByKey.set(`${LEGACY_DISK_CACHE_PREFIX}${norm}`, legacyEntry);
      }
    }

    if (dirUri) {
      await ensureCacheDir(dirUri);

      for (const key of legacyKeysToPurge) {
        if (!key.startsWith(LEGACY_DISK_CACHE_PREFIX)) continue;
        try {
          const rawMol = await AsyncStorage.getItem(key);
          if (!rawMol) continue;

          const byteSize = getUtf8ByteLength(rawMol);
          if (byteSize > MAX_SINGLE_MOLECULE_BYTES) continue;

          const mol = JSON.parse(rawMol) as MoleculeInfo;
          if (!mol || !mol.name) continue;

          const legacyMeta = legacyMetaByKey.get(key);
          const canonicalKey = getCanonicalKey(mol);
          const fileName = getCacheFileName(canonicalKey);
          const isPinned = Boolean(legacyMeta?.isPinned);
          const lastAccessedAt =
            typeof legacyMeta?.lastAccessedAt === "number"
              ? legacyMeta.lastAccessedAt
              : Date.now();

          const existing = currentIndex.find(
            (e) => e.canonicalKey === canonicalKey,
          );
          if (existing) {
            existing.aliases = collectAliases(
              mol,
              existing.aliases,
              legacyMeta?.name,
            );
            if (isPinned) existing.isPinned = true;
            if (lastAccessedAt > existing.lastAccessedAt) {
              existing.lastAccessedAt = lastAccessedAt;
            }
            indexChanged = true;
            continue;
          }

          await FileSystem.writeAsStringAsync(`${dirUri}${fileName}`, rawMol);
          currentIndex.push({
            canonicalKey,
            fileName,
            name: mol.name,
            normalizedName: normalizeCompoundName(mol.name),
            aliases: collectAliases(mol, [], legacyMeta?.name),
            cid: typeof mol.cid === "string" ? mol.cid.trim() : "",
            byteSize,
            lastAccessedAt,
            isPinned,
          });
          indexChanged = true;
        } catch {
          // Skip malformed legacy molecule payloads
        }
      }

      if (indexChanged) {
        const evicted = evictEntriesIfNeeded(currentIndex);
        await Promise.all(
          evicted.map((e) =>
            Promise.resolve(
              FileSystem.deleteAsync(`${dirUri}${e.fileName}`, {
                idempotent: true,
              }),
            ).catch(() => {}),
          ),
        );
      }
    }

    await Promise.resolve(
      AsyncStorage.multiRemove(Array.from(legacyKeysToPurge)),
    ).catch(() => {});
    await Promise.resolve(
      AsyncStorage.setItem(LEGACY_MIGRATION_DONE_KEY, "1"),
    ).catch(() => {});
    return indexChanged;
  } catch (error) {
    console.warn("Failed during legacy molecule cache migration:", error);
    return false;
  }
}

/**
 * Loads the cache index safely with in-memory caching and concurrent race guarding.
 */
export async function getDiskCacheIndex(): Promise<CacheIndexEntry[]> {
  if (memoryIndex) {
    return memoryIndex;
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      const raw = await AsyncStorage.getItem(DISK_CACHE_INDEX_KEY);
      let loaded: CacheIndexEntry[] = [];
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          loaded = parsed
            .map(normalizeEntry)
            .filter((e): e is CacheIndexEntry => e !== null);
        }
      }

      const migrated = await migrateLegacyCacheIfNeeded(loaded);
      if (migrated) {
        await Promise.resolve(
          AsyncStorage.setItem(DISK_CACHE_INDEX_KEY, JSON.stringify(loaded)),
        ).catch(() => {});
      }

      memoryIndex = loaded;
    } catch (error) {
      console.warn("Failed to load molecule disk cache index:", error);
      memoryIndex = [];
    } finally {
      initPromise = null;
    }
    return memoryIndex;
  })();

  return initPromise;
}

/**
 * Saves the cache index immediately and cancels any pending debounced writes.
 */
async function saveDiskCacheIndexImmediate(
  index: CacheIndexEntry[],
): Promise<void> {
  if (saveDebounceTimer) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
  }
  hasPendingIndexWrite = false;
  memoryIndex = index;
  try {
    await AsyncStorage.setItem(DISK_CACHE_INDEX_KEY, JSON.stringify(index));
  } catch (error) {
    console.warn("Failed to save molecule disk cache index:", error);
  }
}

/**
 * Debounces the cache index serialization to AsyncStorage for read hot paths.
 */
function scheduleSaveDiskCacheIndex(
  index: CacheIndexEntry[],
  delayMs = 3000,
): void {
  hasPendingIndexWrite = true;
  memoryIndex = index;
  if (saveDebounceTimer) return;

  saveDebounceTimer = setTimeout(async () => {
    saveDebounceTimer = null;
    if (hasPendingIndexWrite && memoryIndex) {
      hasPendingIndexWrite = false;
      try {
        await AsyncStorage.setItem(
          DISK_CACHE_INDEX_KEY,
          JSON.stringify(memoryIndex),
        );
      } catch (error) {
        console.warn(
          "Failed to save debounced molecule disk cache index:",
          error,
        );
      }
    }
  }, delayMs);
}

/**
 * Immediately flushes any pending debounced cache index updates to disk.
 */
export async function flushDiskCacheIndex(): Promise<void> {
  if (saveDebounceTimer) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
  }
  if (hasPendingIndexWrite && memoryIndex) {
    hasPendingIndexWrite = false;
    try {
      await AsyncStorage.setItem(
        DISK_CACHE_INDEX_KEY,
        JSON.stringify(memoryIndex),
      );
    } catch (error) {
      console.warn("Failed to flush molecule disk cache index:", error);
    }
  }
}

/**
 * Resets module in-memory cache index state (used for testing).
 */
export function _resetDiskCacheMemoryStateForTests(): void {
  if (saveDebounceTimer) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
  }
  memoryIndex = null;
  initPromise = null;
  hasPendingIndexWrite = false;
  ensuredDirUri = null;
}

/**
 * Retrieves a molecule from file-backed disk cache by name, alias, or CID.
 * Updates the lastAccessedAt timestamp in memory and debounces the index write.
 */
export async function getCachedMolecule(
  term: string,
): Promise<MoleculeInfo | null> {
  if (!term || typeof term !== "string" || !term.trim()) return null;

  try {
    const dirUri = getCacheDirUri();
    if (!dirUri) return null;

    const index = await getDiskCacheIndex();
    const entry = findMatchingEntry(index, term);
    if (!entry) return null;

    const fileUri = `${dirUri}${entry.fileName}`;
    let raw: string | null = null;
    try {
      const info = await FileSystem.getInfoAsync(fileUri);
      if (info.exists && !info.isDirectory) {
        raw = await FileSystem.readAsStringAsync(fileUri);
      }
    } catch {
      raw = null;
    }

    if (!raw) {
      // Cache file was evicted by OS or missing; prune stale index entry
      const nextIndex = index.filter(
        (e) => e.canonicalKey !== entry.canonicalKey,
      );
      await saveDiskCacheIndexImmediate(nextIndex);
      return null;
    }

    const data: MoleculeInfo = JSON.parse(raw);

    // Update lastAccessedAt in memory only and debounce/throttle disk writes
    entry.lastAccessedAt = Date.now();
    scheduleSaveDiskCacheIndex(index);

    return data;
  } catch (error) {
    console.warn(`Failed to read cached molecule for "${term}":`, error);
    return null;
  }
}

/**
 * Saves a molecule to the persistent per-CID file cache.
 * Deduplicates aliases sharing the same CID, enforces byte/item caps and pinned quotas,
 * and skips oversized payloads above MAX_SINGLE_MOLECULE_BYTES.
 */
export async function saveCachedMolecule(
  molecule: MoleculeInfo,
  isPinned = false,
  aliasTerm?: string,
): Promise<void> {
  if (!molecule || !molecule.name) return;

  const dirUri = getCacheDirUri();
  if (!dirUri) return;

  const serialized = JSON.stringify(molecule);
  const byteSize = getUtf8ByteLength(serialized);
  if (byteSize > MAX_SINGLE_MOLECULE_BYTES) {
    return;
  }

  const normalized = normalizeCompoundName(molecule.name);
  const canonicalKey = getCanonicalKey(molecule);
  const fileName = getCacheFileName(canonicalKey);

  try {
    await ensureCacheDir(dirUri);
    const index = await getDiskCacheIndex();
    const existingIdx = index.findIndex((e) => e.canonicalKey === canonicalKey);
    const now = Date.now();

    if (existingIdx !== -1) {
      const existing = index[existingIdx];
      existing.name = molecule.name;
      existing.normalizedName = normalized;
      existing.aliases = collectAliases(molecule, existing.aliases, aliasTerm);
      existing.byteSize = byteSize;
      existing.lastAccessedAt = now;
      if (isPinned) {
        existing.isPinned = true;
      }
    } else {
      index.unshift({
        canonicalKey,
        fileName,
        name: molecule.name,
        normalizedName: normalized,
        aliases: collectAliases(molecule, [], aliasTerm),
        cid: typeof molecule.cid === "string" ? molecule.cid.trim() : "",
        byteSize,
        lastAccessedAt: now,
        isPinned,
      });
    }

    const evicted = evictEntriesIfNeeded(index, canonicalKey);

    await Promise.all([
      FileSystem.writeAsStringAsync(`${dirUri}${fileName}`, serialized),
      ...evicted.map((e) =>
        Promise.resolve(
          FileSystem.deleteAsync(`${dirUri}${e.fileName}`, {
            idempotent: true,
          }),
        ).catch(() => {}),
      ),
      saveDiskCacheIndexImmediate(index),
    ]);
  } catch (error) {
    console.warn(`Failed to cache molecule "${molecule.name}" to disk:`, error);
  }
}

/**
 * Marks a molecule as pinned (e.g. bookmarked) or unpinned.
 * Pinned molecules are protected ahead of unpinned molecules during LRU eviction.
 */
export async function setMoleculePinned(
  term: string,
  isPinned: boolean,
): Promise<void> {
  if (!term || typeof term !== "string") return;

  try {
    const index = await getDiskCacheIndex();
    const entry = findMatchingEntry(index, term);
    if (entry) {
      entry.isPinned = isPinned;
      if (isPinned) {
        entry.lastAccessedAt = Date.now();
      }
      await saveDiskCacheIndexImmediate(index);
    }
  } catch (error) {
    console.warn(`Failed to set pin status for "${term}":`, error);
  }
}

/**
 * Removes a specific molecule from the disk cache by name, alias, or CID.
 */
export async function removeCachedMolecule(term: string): Promise<void> {
  if (!term || typeof term !== "string") return;

  try {
    const dirUri = getCacheDirUri();
    const index = await getDiskCacheIndex();
    const match = findMatchingEntry(index, term);
    if (!match) return;

    const newIndex = index.filter((e) => e.canonicalKey !== match.canonicalKey);
    await Promise.all([
      dirUri
        ? Promise.resolve(
            FileSystem.deleteAsync(`${dirUri}${match.fileName}`, {
              idempotent: true,
            }),
          ).catch(() => {})
        : Promise.resolve(),
      saveDiskCacheIndexImmediate(newIndex),
    ]);
  } catch (error) {
    console.warn(`Failed to remove cached molecule "${term}":`, error);
  }
}

/**
 * Clears the entire molecule disk cache (both files and AsyncStorage index).
 */
export async function clearMoleculeDiskCache(): Promise<void> {
  if (saveDebounceTimer) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
  }
  hasPendingIndexWrite = false;

  try {
    const dirUri = getCacheDirUri();
    memoryIndex = [];
    ensuredDirUri = null;
    await Promise.all([
      dirUri
        ? Promise.resolve(
            FileSystem.deleteAsync(dirUri, { idempotent: true }),
          ).catch(() => {})
        : Promise.resolve(),
      AsyncStorage.multiRemove([
        DISK_CACHE_INDEX_KEY,
        LEGACY_DISK_CACHE_INDEX_KEY,
      ]),
    ]);
  } catch (error) {
    console.warn("Failed to clear molecule disk cache:", error);
  }
}
