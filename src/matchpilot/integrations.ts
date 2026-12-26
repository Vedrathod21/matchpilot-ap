export type IntegrationCategory =
  | "erp"
  | "storage"
  | "email"
  | "esign"
  | "payments"
  | "tax";

export type IntegrationStatus = "not_configured" | "configured_unverified" | "error";

export type SyncDirection = "inbound" | "outbound" | "bidirectional";

export interface IntegrationAdapter {
  id: string;
  name: string;
  category: IntegrationCategory;
  description: string;
  capabilities: string[];
  required_env_vars: string[];
  sync_direction: SyncDirection;
  endpoint_url: string;
  company_code: string;
  enabled: boolean;
  status: IntegrationStatus;
  last_checked_at: string | null;
  last_message: string;
}

export function createDefaultIntegrations(): IntegrationAdapter[] {
  const baseMessage =
    "Adapter specification ready. No live credentials configured — external calls are disabled.";
  return [
    {
      id: "sap-s4hana",
      name: "SAP S/4HANA",
      category: "erp",
      description: "Purchase orders, goods receipts (MIGO), service entry sheets, and FI voucher staging.",
      capabilities: ["PO Sync", "Goods Receipt Sync", "Vendor Master", "Voucher Export"],
      required_env_vars: ["SAP_BASE_URL", "SAP_CLIENT_ID", "SAP_CLIENT_SECRET"],
      sync_direction: "bidirectional",
      endpoint_url: "",
      company_code: "",
      enabled: false,
      status: "not_configured",
      last_checked_at: null,
      last_message: baseMessage,
    },
    {
      id: "oracle-netsuite",
      name: "Oracle NetSuite",
      category: "erp",
      description: "RESTlet/SuiteTalk integration for vendor bills, POs, item receipts, and subsidiary codes.",
      capabilities: ["PO Sync", "Item Receipts", "Vendor Bills", "Multi-Subsidiary"],
      required_env_vars: ["NETSUITE_ACCOUNT_ID", "NETSUITE_CONSUMER_KEY", "NETSUITE_TOKEN_ID"],
      sync_direction: "bidirectional",
      endpoint_url: "",
      company_code: "",
      enabled: false,
      status: "not_configured",
      last_checked_at: null,
      last_message: baseMessage,
    },
    {
      id: "dynamics-365",
      name: "Microsoft Dynamics 365",
      category: "erp",
      description: "Finance & Operations OData connector for PO lines, product receipts, and vendor ledgers.",
      capabilities: ["PO Sync", "Product Receipts", "Vendor Ledger"],
      required_env_vars: ["D365_TENANT_ID", "D365_CLIENT_ID", "D365_RESOURCE_URL"],
      sync_direction: "bidirectional",
      endpoint_url: "",
      company_code: "",
      enabled: false,
      status: "not_configured",
      last_checked_at: null,
      last_message: baseMessage,
    },
    {
      id: "quickbooks-online",
      name: "QuickBooks Online",
      category: "erp",
      description: "SMB bills, vendors, purchase orders, and chart-of-accounts sync via Intuit OAuth 2.0.",
      capabilities: ["Vendor Sync", "PO Sync", "Bill Staging"],
      required_env_vars: ["QBO_CLIENT_ID", "QBO_CLIENT_SECRET", "QBO_REALM_ID"],
      sync_direction: "bidirectional",
      endpoint_url: "",
      company_code: "",
      enabled: false,
      status: "not_configured",
      last_checked_at: null,
      last_message: baseMessage,
    },
    {
      id: "xero",
      name: "Xero Accounting",
      category: "erp",
      description: "Draft bills, contacts, tax rates, and purchase orders sync via Xero OAuth 2.0.",
      capabilities: ["Contact Sync", "Draft Bills", "PO Sync"],
      required_env_vars: ["XERO_CLIENT_ID", "XERO_CLIENT_SECRET"],
      sync_direction: "bidirectional",
      endpoint_url: "",
      company_code: "",
      enabled: false,
      status: "not_configured",
      last_checked_at: null,
      last_message: baseMessage,
    },
    {
      id: "zoho-books",
      name: "Zoho Books",
      category: "erp",
      description: "Vendor master, purchase orders, bills, and GST/VAT tax mapping for SMB finance teams.",
      capabilities: ["Vendor Sync", "Bill Staging", "Tax Mapping"],
      required_env_vars: ["ZOHO_CLIENT_ID", "ZOHO_CLIENT_SECRET", "ZOHO_ORG_ID"],
      sync_direction: "bidirectional",
      endpoint_url: "",
      company_code: "",
      enabled: false,
      status: "not_configured",
      last_checked_at: null,
      last_message: baseMessage,
    },
    {
      id: "google-drive",
      name: "Google Drive",
      category: "storage",
      description: "Watched invoice drop folder and long-term archival of verified source PDFs.",
      capabilities: ["Inbound Drop Folder", "Archival Storage"],
      required_env_vars: ["GOOGLE_OAUTH_CLIENT_ID", "GDRIVE_FOLDER_ID"],
      sync_direction: "inbound",
      endpoint_url: "",
      company_code: "",
      enabled: false,
      status: "not_configured",
      last_checked_at: null,
      last_message: baseMessage,
    },
    {
      id: "onedrive",
      name: "Microsoft OneDrive / SharePoint",
      category: "storage",
      description: "Microsoft Graph API archival and monitored shared document library.",
      capabilities: ["Inbound Watch", "Document Archive"],
      required_env_vars: ["MS_TENANT_ID", "MS_CLIENT_ID", "ONEDRIVE_DRIVE_ID"],
      sync_direction: "inbound",
      endpoint_url: "",
      company_code: "",
      enabled: false,
      status: "not_configured",
      last_checked_at: null,
      last_message: baseMessage,
    },
    {
      id: "email-intake",
      name: "AP Email Intake (IMAP / SMTP)",
      category: "email",
      description: "Polls ap@company mailboxes for PDF/image invoice attachments and sends approval notifications.",
      capabilities: ["Attachment Polling", "Approval Notifications"],
      required_env_vars: ["AP_IMAP_HOST", "AP_SMTP_HOST", "AP_MAIL_CREDENTIALS"],
      sync_direction: "bidirectional",
      endpoint_url: "",
      company_code: "",
      enabled: false,
      status: "not_configured",
      last_checked_at: null,
      last_message: baseMessage,
    },
    {
      id: "esignature",
      name: "E-Signature (Contracts & MSAs)",
      category: "esign",
      description: "Imports executed vendor MSAs, W-9 acknowledgments, and ceiling amendments.",
      capabilities: ["Signed MSA Import", "Contract Status"],
      required_env_vars: ["ESIGN_API_BASE_URL", "ESIGN_API_KEY"],
      sync_direction: "inbound",
      endpoint_url: "",
      company_code: "",
      enabled: false,
      status: "not_configured",
      last_checked_at: null,
      last_message: baseMessage,
    },
    {
      id: "payment-gateway",
      name: "Treasury / Payment Gateway (ACH / Wire)",
      category: "payments",
      description: "Executes explicitly authorized payment batches only. Currently disabled — staging only.",
      capabilities: ["ACH / Wire Export", "Remittance Sync"],
      required_env_vars: ["PAYMENT_PROVIDER_URL", "PAYMENT_API_KEY", "TREASURY_SIGNING_KEY"],
      sync_direction: "outbound",
      endpoint_url: "",
      company_code: "",
      enabled: false,
      status: "not_configured",
      last_checked_at: null,
      last_message: "Payments are strictly staged locally. No external bank rails are connected.",
    },
    {
      id: "tax-verification",
      name: "Tax & E-Invoice Verification",
      category: "tax",
      description: "Validates VAT/GST/TIN registrations and e-invoice signatures against official registries.",
      capabilities: ["TIN/VAT Check", "E-Invoice Validation"],
      required_env_vars: ["TAX_API_URL", "TAX_API_KEY"],
      sync_direction: "inbound",
      endpoint_url: "",
      company_code: "",
      enabled: false,
      status: "not_configured",
      last_checked_at: null,
      last_message: baseMessage,
    },
  ];
}

export function validateAdapterEndpoint(rawUrl: string): { valid: boolean; normalized: string; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { valid: true, normalized: "" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalized: "", error: "Endpoint URL must be a valid HTTPS URL." };
  }
  if (parsed.protocol !== "https:") {
    return {
      valid: false,
      normalized: "",
      error: "Only https:// endpoints are permitted for external integrations.",
    };
  }
  return { valid: true, normalized: parsed.toString().replace(/\/+$/, "") };
}

export function checkEnvPresence(requiredVars: string[], env: NodeJS.ProcessEnv = process.env): {
  present: string[];
  missing: string[];
} {
  const present: string[] = [];
  const missing: string[] = [];
  for (const name of requiredVars) {
    if (typeof env[name] === "string" && env[name]!.trim().length > 0) {
      present.push(name);
    } else {
      missing.push(name);
    }
  }
  return { present, missing };
}
