/** Deterministic restaurant slug from dataset id + name, e.g. r059-grill-cafe-59. */
export function slugify(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function restaurantSlug(id, name) {
  return `${String(id).toLowerCase()}-${slugify(name)}`;
}
