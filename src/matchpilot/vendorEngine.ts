import type { QueueItem, VendorProfile } from "./models.js";

const CORPORATE_SUFFIXES = new Set([
  "inc",
  "incorporated",
  "llc",
  "ltd",
  "limited",
  "corp",
  "corporation",
  "co",
  "company",
  "group",
  "plc",
  "gmbh",
]);

const ABBREVIATIONS: Record<string, string> = {
  ind: "industrial",
  inds: "industrial",
  supp: "supplies",
  suppl: "supplies",
  supply: "supplies",
  mfg: "manufacturing",
  mfr: "manufacturing",
  elec: "electronics",
  electronic: "electronics",
  tech: "technologies",
  intl: "international",
  svc: "services",
  svcs: "services",
  dist: "distribution",
  eng: "engineering",
  sys: "systems",
};

export function normalizeVendorName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 0 && !CORPORATE_SUFFIXES.has(token))
    .map((token) => ABBREVIATIONS[token] ?? token)
    .join(" ")
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

/**
 * Returns similarity ratio between 0 and 1 using normalized Levenshtein + token overlap.
 */
export function vendorSimilarity(a: string, b: string): number {
  const na = normalizeVendorName(a);
  const nb = normalizeVendorName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;

  const maxLen = Math.max(na.length, nb.length);
  const levScore = 1 - levenshteinDistance(na, nb) / maxLen;

  const tokensA = new Set(na.split(" "));
  const tokensB = new Set(nb.split(" "));
  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap++;
  }
  const jaccard = overlap / (tokensA.size + tokensB.size - overlap);

  return Math.round(Math.max(levScore, jaccard) * 1000) / 1000;
}

export function maskSensitiveAccount(raw?: string | null): string {
  if (!raw) return "Not on file";
  const cleaned = raw.replace(/\s+/g, "").trim();
  if (!cleaned) return "Not on file";
  if (cleaned.startsWith("****")) return cleaned;
  const tail = cleaned.slice(-4);
  return `•••• ${tail}`;
}

export interface VendorScorecard extends VendorProfile {
  invoice_count: number;
  total_spend: number;
  exception_count: number;
  exception_rate: number;
  perfect_match_rate: number;
  avg_match_score: number;
  high_risk_count: number;
}

export function computeVendorScorecards(
  vendors: VendorProfile[],
  queue: QueueItem[]
): VendorScorecard[] {
  return vendors.map((vendor) => {
    const matchedItems = queue.filter((item) => {
      const sim = vendorSimilarity(item.invoice.vendor_name, vendor.name);
      return sim >= 0.8;
    });
    const count = matchedItems.length;
    const totalSpend = matchedItems.reduce((sum, i) => sum + (i.invoice.total || 0), 0);
    const excInvoices = matchedItems.filter((i) => i.match_result.exceptions.length > 0).length;
    const perfectInvoices = matchedItems.filter(
      (i) => i.match_result.status === "perfect_match"
    ).length;
    const avgScore =
      count > 0
        ? matchedItems.reduce((sum, i) => sum + i.match_result.overall_score, 0) / count
        : 100;
    const highRiskCount = matchedItems.filter(
      (i) => i.risk_assessment && i.risk_assessment.score >= 55
    ).length;

    return {
      ...vendor,
      invoice_count: count,
      total_spend: Math.round(totalSpend * 100) / 100,
      exception_count: excInvoices,
      exception_rate: count > 0 ? Math.round((excInvoices / count) * 1000) / 10 : 0,
      perfect_match_rate: count > 0 ? Math.round((perfectInvoices / count) * 1000) / 10 : 100,
      avg_match_score: Math.round(avgScore * 10) / 10,
      high_risk_count: highRiskCount,
    };
  });
}

export interface DuplicateVendorPair {
  vendor_a_id: string;
  vendor_a_name: string;
  vendor_b_id: string;
  vendor_b_name: string;
  similarity: number;
  reason: string;
}

export function detectDuplicateVendors(vendors: VendorProfile[]): DuplicateVendorPair[] {
  const pairs: DuplicateVendorPair[] = [];
  for (let i = 0; i < vendors.length; i++) {
    for (let j = i + 1; j < vendors.length; j++) {
      const a = vendors[i];
      const b = vendors[j];
      const sameTaxId =
        a.tax_id &&
        b.tax_id &&
        a.tax_id !== "Pending" &&
        b.tax_id !== "Pending" &&
        a.tax_id.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() ===
          b.tax_id.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
      const sim = vendorSimilarity(a.name, b.name);

      if (sameTaxId) {
        pairs.push({
          vendor_a_id: a.id,
          vendor_a_name: a.name,
          vendor_b_id: b.id,
          vendor_b_name: b.name,
          similarity: sim,
          reason: `Shared Tax ID (${a.tax_id})`,
        });
      } else if (sim >= 0.78) {
        pairs.push({
          vendor_a_id: a.id,
          vendor_a_name: a.name,
          vendor_b_id: b.id,
          vendor_b_name: b.name,
          similarity: sim,
          reason: `High name similarity (${Math.round(sim * 100)}%)`,
        });
      }
    }
  }
  return pairs;
}
