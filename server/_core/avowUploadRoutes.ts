const UUID = "[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
const base = `/api/avowprint/documents/${UUID}/uploads`;
const create = new RegExp(`^${base}$`);
const session = new RegExp(`^${base}/${UUID}$`);
const chunk = new RegExp(`^${base}/${UUID}/chunks/(?:0|[1-9]\\d?)$`);
const commit = new RegExp(`^${base}/${UUID}/commit$`);

/** Admission classification only. Never grants resource/owner authorization.
 * No broad Avow prefix or arbitrary PUT/DELETE exception is permitted. */
export function isAvowUploadTransportRoute(method: string, rawPath: string): boolean {
  if (rawPath.includes("%") || rawPath.includes("\\") || rawPath.split("/").some(part => part === "." || part === "..")) return false;
  const path = rawPath.split("?")[0].toLowerCase().replace(/\/$/, "");
  switch (method.toUpperCase()) {
    case "POST": return create.test(path) || commit.test(path);
    case "GET": return session.test(path);
    case "PUT": return chunk.test(path);
    case "DELETE": return session.test(path);
    default: return false;
  }
}
