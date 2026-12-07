/** Exact retained roster aliases only; never use fuzzy names or shared Aircall IDs for ownership. */
export function canonicalClaimsDeskName(name: string | null | undefined) {
  const value = (name ?? "").trim().replace(/\s+/g, " ");
  if (/^(mj|mary joy) badua$/i.test(value)) return "Mary Joy Badua";
  if (/^carlito legarde(?: jr)?$/i.test(value)) return "Carlito Legarde Jr";
  return /^(geovanni|giovanni) cabrera$/i.test(value) ? "Giovanni Cabrera" : value;
}
