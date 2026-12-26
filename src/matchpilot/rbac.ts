export type EnterpriseRole =
  | "admin"
  | "cfo"
  | "controller"
  | "ap_manager"
  | "ap_clerk"
  | "auditor"
  | "viewer";

export type Permission =
  | "invoice:read"
  | "invoice:ingest"
  | "ocr:edit"
  | "match:rematch"
  | "exception:assign"
  | "exception:comment"
  | "exception:resolve"
  | "approval:tier_clerk"
  | "approval:tier_manager"
  | "approval:tier_cfo"
  | "payment:stage"
  | "vendor:manage"
  | "vendor:view_bank"
  | "policy:manage"
  | "integration:configure"
  | "audit:view"
  | "audit:export"
  | "copilot:query";

export interface RoleDefinition {
  role: EnterpriseRole;
  label: string;
  description: string;
  approval_ceiling_label: string;
  permissions: Permission[];
}

export interface SodRule {
  id: string;
  title: string;
  description: string;
  conflicting_permissions: [Permission, Permission];
  severity: "critical" | "high";
}

export interface SodConflict {
  rule_id: string;
  title: string;
  severity: "critical" | "high";
  reason: string;
}

export const PERMISSION_CATALOG: Array<{ key: Permission; group: string; label: string }> = [
  { key: "invoice:read", group: "Invoices & Matching", label: "View Invoices & Queue" },
  { key: "invoice:ingest", group: "Invoices & Matching", label: "Upload & Ingest Documents" },
  { key: "ocr:edit", group: "Invoices & Matching", label: "Correct OCR Extracted Fields" },
  { key: "match:rematch", group: "Invoices & Matching", label: "Bind PO & Re-run Match" },
  { key: "exception:assign", group: "Exceptions", label: "Assign Exception Owners" },
  { key: "exception:comment", group: "Exceptions", label: "Post Reviewer Comments" },
  { key: "exception:resolve", group: "Exceptions", label: "Escalate / Reject / Reopen" },
  { key: "approval:tier_clerk", group: "Approvals & Treasury", label: "Approve AP Clerk Tier" },
  { key: "approval:tier_manager", group: "Approvals & Treasury", label: "Approve Manager Tier" },
  { key: "approval:tier_cfo", group: "Approvals & Treasury", label: "Approve CFO Tier" },
  { key: "payment:stage", group: "Approvals & Treasury", label: "Stage / Hold Payment Release" },
  { key: "vendor:manage", group: "Vendors", label: "Manage Vendor Master & Rules" },
  { key: "vendor:view_bank", group: "Vendors", label: "Access Unmasked Bank Details" },
  { key: "policy:manage", group: "Governance", label: "Edit Tolerances & Delegation" },
  { key: "integration:configure", group: "Governance", label: "Configure ERP/Storage Adapters" },
  { key: "audit:view", group: "Governance", label: "View Audit Trail & AI Log" },
  { key: "audit:export", group: "Governance", label: "Export Audit & Invoice CSVs" },
  { key: "copilot:query", group: "Intelligence", label: "Query Finance Copilot" },
];

export const ROLE_DEFINITIONS: RoleDefinition[] = [
  {
    role: "admin",
    label: "Platform Admin",
    description: "Manages policies, integrations, and workspace configuration without staging treasury payments.",
    approval_ceiling_label: "No Payment Release",
    permissions: [
      "invoice:read",
      "policy:manage",
      "integration:configure",
      "audit:view",
      "audit:export",
      "copilot:query",
    ],
  },
  {
    role: "cfo",
    label: "CFO / Executive Approver",
    description: "Final executive approval for high-value invoices and delegation authority.",
    approval_ceiling_label: "Unlimited (CFO Tier)",
    permissions: [
      "invoice:read",
      "exception:comment",
      "exception:resolve",
      "approval:tier_cfo",
      "audit:view",
      "audit:export",
      "copilot:query",
    ],
  },
  {
    role: "controller",
    label: "Finance Controller",
    description: "Owns payment release staging, vendor compliance verification, and period governance.",
    approval_ceiling_label: "Payment Release Staging",
    permissions: [
      "invoice:read",
      "exception:assign",
      "exception:comment",
      "exception:resolve",
      "payment:stage",
      "vendor:view_bank",
      "policy:manage",
      "audit:view",
      "audit:export",
      "copilot:query",
    ],
  },
  {
    role: "ap_manager",
    label: "AP Manager",
    description: "Supervises exception queues, bulk non-critical approvals, and vendor master updates.",
    approval_ceiling_label: "Manager Tier",
    permissions: [
      "invoice:read",
      "exception:assign",
      "exception:comment",
      "exception:resolve",
      "approval:tier_manager",
      "vendor:manage",
      "audit:view",
      "copilot:query",
    ],
  },
  {
    role: "ap_clerk",
    label: "AP Clerk / Specialist",
    description: "Ingests documents, corrects low-confidence OCR fields, and clears routine clerk-tier matches.",
    approval_ceiling_label: "Clerk Tier",
    permissions: [
      "invoice:read",
      "invoice:ingest",
      "ocr:edit",
      "match:rematch",
      "exception:comment",
      "approval:tier_clerk",
      "copilot:query",
    ],
  },
  {
    role: "auditor",
    label: "Internal / External Auditor",
    description: "Read-only examination of invoices, audit trails, AI decision logs, and CSV exports.",
    approval_ceiling_label: "Read-Only",
    permissions: ["invoice:read", "audit:view", "audit:export", "copilot:query"],
  },
  {
    role: "viewer",
    label: "Finance Viewer",
    description: "Read-only dashboard and invoice visibility without edit, export, or approval rights.",
    approval_ceiling_label: "Read-Only",
    permissions: ["invoice:read", "copilot:query"],
  },
];

export const SOD_RULES: SodRule[] = [
  {
    id: "SOD-001",
    title: "Vendor Creation vs Payment Staging",
    description: "The same role must not create/modify vendor master records and authorize payment release staging.",
    conflicting_permissions: ["vendor:manage", "payment:stage"],
    severity: "critical",
  },
  {
    id: "SOD-002",
    title: "Invoice Ingestion vs Payment Staging",
    description: "Users who upload/edit invoice extraction values must not independently stage payments for release.",
    conflicting_permissions: ["invoice:ingest", "payment:stage"],
    severity: "critical",
  },
  {
    id: "SOD-003",
    title: "OCR Edit vs CFO Approval",
    description: "Users modifying OCR fields must not hold executive CFO-tier approval authority.",
    conflicting_permissions: ["ocr:edit", "approval:tier_cfo"],
    severity: "high",
  },
  {
    id: "SOD-004",
    title: "Bank Detail Access vs Vendor Creation",
    description: "Modifying vendor records and accessing unmasked bank details should remain separated where possible.",
    conflicting_permissions: ["vendor:manage", "vendor:view_bank"],
    severity: "high",
  },
];

export function hasPermission(role: EnterpriseRole, permission: Permission): boolean {
  const def = ROLE_DEFINITIONS.find((r) => r.role === role);
  return Boolean(def?.permissions.includes(permission));
}

export function checkSoDConflict(permissions: Permission[]): SodConflict[] {
  const set = new Set<Permission>(permissions);
  const conflicts: SodConflict[] = [];
  for (const rule of SOD_RULES) {
    const [a, b] = rule.conflicting_permissions;
    if (set.has(a) && set.has(b)) {
      conflicts.push({
        rule_id: rule.id,
        title: rule.title,
        severity: rule.severity,
        reason: `${a} combined with ${b} violates ${rule.id}: ${rule.description}`,
      });
    }
  }
  return conflicts;
}

export function evaluateMatrixSoD(): Array<{ role: EnterpriseRole; conflicts: SodConflict[] }> {
  return ROLE_DEFINITIONS.map((def) => ({
    role: def.role,
    conflicts: checkSoDConflict(def.permissions),
  }));
}
