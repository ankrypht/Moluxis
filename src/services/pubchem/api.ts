import {
  PubChemAutocompleteResponse,
  PubChemCompoundResponse,
  PubChemViewResponse,
  PubChemInformationResponse,
} from "../../types/pubchem";
import { isAbortError, isValidId } from "./utils";
import { queuedFetch } from "./requestQueue";
import { PubChemThrottledError } from "./circuitBreaker";

const BASE_URL = "https://pubchem.ncbi.nlm.nih.gov/rest";

/**
 * Fetches compound name suggestions for the autocomplete.
 * Accepts an optional AbortSignal to cancel in-flight requests when the user
 * types again before the previous request completes.
 */
export const fetchAutocomplete = async (
  text: string,
  signal?: AbortSignal,
): Promise<string[]> => {
  try {
    const url = `${BASE_URL}/autocomplete/compound/${encodeURIComponent(
      text,
    )}/json?limit=6`;
    const res = await queuedFetch(url, { signal, skipCircuitBreaker: true });
    const json: PubChemAutocompleteResponse = await res.json();
    if (json.dictionary_terms && json.dictionary_terms.compound) {
      return [...new Set(json.dictionary_terms.compound)];
    }
    return [];
  } catch (error) {
    // Abort/cancellation is expected when the user types or submits search — silently ignore
    if (isAbortError(error, signal)) return [];
    // Autocomplete failure is non-critical, log and return empty list
    console.error(
      "Autocomplete fetch failed:",
      error instanceof Error ? error.message : error,
    );
    return [];
  }
};

/**
 * Strips unused post-`M  END` PubChem property tag blocks from an SDF string,
 * preserving the standard `\nM  END\n$$$$\n` record terminator.
 * Strings lacking `\nM  END` are returned unchanged.
 */
export const stripSdfProperties = (sdf: string): string => {
  const match = /\r?\nM  END(?:\r?\n|$)/.exec(sdf);
  if (!match) return sdf;
  return `${sdf.slice(0, match.index)}\nM  END\n$$$$\n`;
};

/**
 * Fetches basic compound record by name.
 */
export const fetchCompoundByName = async (
  name: string,
  signal?: AbortSignal,
): Promise<PubChemCompoundResponse> => {
  const url = `${BASE_URL}/pug/compound/name/${encodeURIComponent(name)}/JSON`;
  const res = await queuedFetch(url, { signal });
  if (!res.ok) {
    if (res.status === 429 || res.status === 503) {
      throw new PubChemThrottledError(
        `PubChem service returned HTTP ${res.status}.`,
        15,
      );
    }
    if (res.status >= 500) {
      throw new Error(`PubChem server error (HTTP ${res.status}).`);
    }
    try {
      return await res.json();
    } catch {
      return {};
    }
  }
  return res.json();
};

/**
 * Helper function to safely extract the COD ID from PubChem's deeply nested PUG View JSON.
 */
const findCodId = (obj: any): string | null => {
  if (!obj || typeof obj !== "object") return null;

  // Look for the specific node where PubChem lists the COD ID
  if (obj.Name === "COD Number") {
    const codValue = obj.Value?.StringWithMarkup?.[0]?.String;
    if (typeof codValue === "string") return codValue;
  }

  // Recursively search children
  for (const value of Object.values(obj)) {
    const result = findCodId(value);
    if (result) return result;
  }

  return null;
};

/**
 * Fetches PUG View data for a specific heading.
 */
const fetchPugView = async (
  cid: number,
  heading: string,
  signal?: AbortSignal,
): Promise<PubChemViewResponse | null> => {
  try {
    const url = `${BASE_URL}/pug_view/data/compound/${cid}/JSON?heading=${encodeURIComponent(heading)}`;
    const res = await queuedFetch(url, { signal });
    return res.ok ? await res.json() : null;
  } catch (error) {
    if (error instanceof PubChemThrottledError) throw error;
    if (isAbortError(error, signal)) throw error;
    return null;
  }
};

/**
 * Fetches compound information (synonyms or description).
 */
const fetchPugInformation = async (
  cid: number,
  type: "synonyms" | "description",
  signal?: AbortSignal,
): Promise<PubChemInformationResponse> => {
  try {
    const url = `${BASE_URL}/pug/compound/cid/${cid}/${type}/JSON`;
    const res = await queuedFetch(url, { signal });
    return res.ok ? await res.json() : {};
  } catch (error) {
    if (error instanceof PubChemThrottledError) throw error;
    if (isAbortError(error, signal)) throw error;
    return {};
  }
};

/**
 * Fetches and validates SDF text (2D or 3D).
 * Returns "" only when the structure genuinely does not exist (404 / 4xx / PUGREST.NotFound).
 * Network failures, HTTP 429/503 throttling, and HTTP 5xx errors propagate to callers.
 */
export const fetchSdf = async (
  cid: number,
  is3d: boolean,
  signal?: AbortSignal,
): Promise<string> => {
  const url = is3d
    ? `${BASE_URL}/pug/compound/CID/${cid}/record/SDF/?record_type=3d&response_type=display`
    : `${BASE_URL}/pug/compound/CID/${cid}/record/SDF/?response_type=display`;
  const res = await queuedFetch(url, { signal });
  if (!res.ok) {
    if (res.status === 429 || res.status === 503) {
      throw new PubChemThrottledError(
        `PubChem service returned HTTP ${res.status}.`,
        15,
      );
    }
    if (res.status >= 500) {
      throw new Error(`Failed to fetch SDF (HTTP ${res.status}).`);
    }
    return "";
  }

  const text = await res.text();
  // PubChem sometimes returns a 200 with "Status: 404" in the body for SDFs
  if (text && text.length > 200 && !text.includes("PUGREST.NotFound")) {
    return stripSdfProperties(text);
  }
  return "";
};

/**
 * Fetches CIF data from the crystallography.net external source.
 * Uses standard fetch with isolated error handling to avoid coupling to PubChem rate limits.
 */
const fetchCifData = async (
  codId: string,
  signal?: AbortSignal,
): Promise<string> => {
  try {
    const url = `https://www.crystallography.net/cod/${codId}.cif`;
    const res = await fetch(url, { signal });
    if (res.ok) {
      return await res.text();
    }
    return "";
  } catch (error) {
    if (isAbortError(error, signal)) throw error;
    console.error(`Failed to fetch CIF data for COD ID ${codId}:`, error);
    return "";
  }
};

/**
 * Fetches the renderable molecule structure first (3D SDF, with Stage 2 CIF / 2D SDF fallback
 * only when 3D SDF is absent). Does not queue any MoleculeInfoSheet metadata endpoints.
 */
export const fetchMoleculeStructure = async (
  cid: number,
  signal?: AbortSignal,
) => {
  const sdfText3d = await fetchSdf(cid, true, signal);

  let useCif = false;
  let cifText = "";
  let codId: string | null = null;
  let sdfText2d = "";

  // Stage 2: Fallback logic ONLY if 3D SDF is absent.
  // If 3D SDF exists, fetching Structures PUG View (and external CIF) is completely skipped.
  if (!sdfText3d) {
    const structuresJson = await fetchPugView(cid, "Structures", signal);

    const rawCodId = findCodId(structuresJson);
    codId = isValidId(rawCodId) ? rawCodId : null;

    if (codId) {
      cifText = await fetchCifData(codId, signal);
      if (cifText) {
        useCif = true;
      }
    }

    // Automatic fallback when 3D SDF and CIF are unavailable: fetch 2D SDF
    if (!sdfText3d && !useCif) {
      sdfText2d = await fetchSdf(cid, false, signal);
    }
  }

  return {
    sdfText3d,
    sdfText2d,
    codId,
    cifText,
    useCif,
  };
};

/**
 * Fetches non-essential MoleculeInfoSheet metadata endpoints (properties, GHS safety,
 * synonyms, and description) in parallel. Individual endpoint failures degrade gracefully.
 */
export const fetchMoleculeMetadata = async (
  cid: number,
  signal?: AbortSignal,
) => {
  const [propsJson, ghsJson, synonymsJson, descJson] = await Promise.all([
    fetchPugView(cid, "Chemical and Physical Properties", signal),
    fetchPugView(cid, "GHS Classification", signal),
    fetchPugInformation(cid, "synonyms", signal),
    fetchPugInformation(cid, "description", signal),
  ]);

  return {
    propsJson,
    ghsJson,
    synonymsJson,
    descJson,
  };
};

/**
 * Fetches all additional molecule details using a staged waterfall strategy.
 * Structure fetching is initiated before metadata endpoints so 3D SDF takes priority in the queue.
 */
export const fetchMoleculeDetails = async (
  cid: number,
  signal?: AbortSignal,
) => {
  // Start structure fetch FIRST so it takes priority over metadata in RequestQueue
  const structurePromise = fetchMoleculeStructure(cid, signal);
  const metadataPromise = fetchMoleculeMetadata(cid, signal);

  const [structure, metadata] = await Promise.all([
    structurePromise,
    metadataPromise,
  ]);

  return {
    ...metadata,
    ...structure,
  };
};
