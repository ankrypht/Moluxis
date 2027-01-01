import { MoleculeInfo } from "../types";

/**
 * Computes a stable identity key for the active molecule across UI state,
 * viewer hooks, and modals (distinguishing PubChem CID, COD ID, and name).
 */
export function getMoleculeKey(
  moleculeData?: Pick<MoleculeInfo, "cid" | "codId" | "name"> | null,
): string | null {
  if (!moleculeData) return null;
  const cid = moleculeData.cid || "";
  const codId = moleculeData.codId || "";
  const name = moleculeData.name || "";
  if (!cid && !codId && !name) return null;
  return `${cid}:${codId}:${name}`;
}
