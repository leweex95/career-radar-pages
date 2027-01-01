export const MAX_IDS = 5000;
export function createDigest(generation, ids) {
  const unique = [...new Set(ids.filter(id => typeof id === "string" && id.length <= 256))];
  if (!generation || unique.length > MAX_IDS) return null;
  return { generation, ids: unique, pending: [] };
}
export function updateDigest(previous, generation, ids) {
  const next = createDigest(generation, ids);
  if (!next) return null;
  if (!previous || !Array.isArray(previous.ids) || !Array.isArray(previous.pending)) return next;
  if (previous.generation === generation) return previous;
  const old = new Set(previous.ids), pending = new Set(previous.pending);
  next.pending = next.ids.filter(id => !old.has(id) || pending.has(id));
  return next;
}
