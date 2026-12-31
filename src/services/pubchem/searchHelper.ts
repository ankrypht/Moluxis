import { ChemicalProperties, MoleculeInfo, SafetyInfo } from "../../types";
import {
  fetchCompoundByName,
  fetchMoleculeMetadata,
  fetchMoleculeStructure,
} from "./api";
import {
  parseCompoundProps,
  parseExperimentalProperties,
  parseSafetyInfo,
  parseSynonyms,
  parseDescription,
} from "./parsers";
import { isValidId } from "./utils";

export interface MoleculeMetadataFields {
  properties: Partial<ChemicalProperties>;
  safety: SafetyInfo;
  synonyms: string[];
  description: string;
}

/**
 * Fetches compound identity, basic props, and renderable structure only (3D SDF or Stage 2
 * CIF / 2D SDF fallback) so the viewer can render without waiting on metadata endpoints.
 */
export const fetchMoleculeStructureData = async (
  term: string,
  signal?: AbortSignal,
): Promise<{ molecule: MoleculeInfo; cid: number }> => {
  const searchJson = await fetchCompoundByName(term, signal);
  if (!searchJson.PC_Compounds || searchJson.PC_Compounds.length === 0) {
    throw new Error("Could not find a molecule with that name.");
  }

  const compound = searchJson.PC_Compounds[0];
  const cid = compound.id.id.cid;

  // Validate Compound ID (Security: Prevent path traversal/malicious IDs)
  if (typeof cid !== "number" || !Number.isInteger(cid) || cid <= 0) {
    throw new Error("Received invalid data from the chemical database.");
  }

  const { formula, molecularWeight, properties } = parseCompoundProps(compound);

  const { sdfText3d, sdfText2d, cifText, codId, useCif } =
    await fetchMoleculeStructure(cid, signal);

  if (!sdfText3d && !cifText && !sdfText2d) {
    throw new Error("No structure available for this compound.");
  }

  return {
    cid,
    molecule: {
      name: term,
      sdf3d: sdfText3d,
      sdf2d: sdfText2d,
      cif: cifText,
      codId: isValidId(codId) ? codId : null,
      useCif,
      formula,
      molecularWeight,
      synonyms: [],
      description: "No description available.",
      cid: cid.toString(),
      properties,
      safety: {},
    },
  };
};

/**
 * Fetches and parses the four non-essential MoleculeInfoSheet metadata endpoints.
 */
export const fetchMoleculeMetadataFields = async (
  cid: number,
  signal?: AbortSignal,
): Promise<MoleculeMetadataFields> => {
  const { propsJson, ghsJson, synonymsJson, descJson } =
    await fetchMoleculeMetadata(cid, signal);

  return {
    properties: parseExperimentalProperties(propsJson),
    safety: parseSafetyInfo(ghsJson),
    synonyms: synonymsJson ? parseSynonyms(synonymsJson) : [],
    description: descJson
      ? parseDescription(descJson)
      : "No description available.",
  };
};

/**
 * Merges hydrated metadata onto a molecule record without mutating it or clobbering
 * structure fields (such as an on-demand `sdf2d` fetched mid-hydration).
 */
export const mergeMoleculeMetadata = (
  molecule: MoleculeInfo,
  metadata: MoleculeMetadataFields,
): MoleculeInfo => ({
  ...molecule,
  properties: {
    ...molecule.properties,
    ...metadata.properties,
  },
  safety: metadata.safety,
  synonyms: metadata.synonyms,
  description: metadata.description,
});

/**
 * Fetches complete molecule data (structure followed by metadata) for a search term.
 */
export const fetchMoleculeData = async (
  term: string,
  signal?: AbortSignal,
): Promise<MoleculeInfo> => {
  const { molecule, cid } = await fetchMoleculeStructureData(term, signal);
  const metadata = await fetchMoleculeMetadataFields(cid, signal);
  return mergeMoleculeMetadata(molecule, metadata);
};
