const numberFormatter = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/**
 * Formats a number as Indian Rupees, e.g. 1234 -> "₹1,234".
 * Catalogue prices are whole rupees, so we keep them clean.
 */
export function formatINR(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "₹0";
  const rounded = Math.round(amount);
  return `${rounded < 0 ? "-" : ""}₹${numberFormatter.format(Math.abs(rounded))}`;
}

export function formatRating(rating) {
  const n = Number(rating);
  if (!Number.isFinite(n)) return "—";
  return n.toFixed(1);
}

export function formatCount(count) {
  const n = Number(count);
  if (!Number.isFinite(n)) return "0";
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(n);
}

export function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function formatClock(date = new Date()) {
  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function formatMessageTime(timestamp) {
  if (!timestamp) return "";
  return formatClock(new Date(timestamp));
}

export function priceRangeLabel(priceRange) {
  const n = Math.max(1, Math.min(3, Number(priceRange) || 1));
  return "₹".repeat(n);
}
