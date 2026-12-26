import express, { type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildDemoData,
  buildDemoSummary,
  renderHtmlDashboard,
  runDemoScenarios,
  type DemoScenario,
} from "./demo.js";
import {
  MatchPilotAP,
  createGoodsReceipt,
  createInvoice,
  createPurchaseOrder,
  type GoodsReceipt,
  type Invoice,
  type PurchaseOrder,
} from "./src/matchpilot/index.js";

const PORT = Number(process.env.PORT ?? 3000);
const HOST = "0.0.0.0";

const app = express();
app.use(express.json({ limit: "2mb" }));

let copilot = new MatchPilotAP();
let demoScenarios: DemoScenario[] = [];

function initializeDemo(): void {
  copilot = new MatchPilotAP();
  buildDemoData(copilot);
  demoScenarios = runDemoScenarios(copilot);
}

initializeDemo();

const currentDir = dirname(fileURLToPath(import.meta.url));
const localStatic = join(currentDir, "static");
const staticDir = existsSync(localStatic) ? localStatic : join(currentDir, "..", "static");
app.use("/static", express.static(staticDir));

app.get("/", (_req: Request, res: Response) => {
  res.type("html").send(renderHtmlDashboard(demoScenarios));
});

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    product: "MATCHPILOT AP",
    brand: "Cloud Dynasty",
    version: "1.0.0",
  });
});

app.get("/api/status", (_req: Request, res: Response) => {
  res.json(copilot.getStatusSummary());
});

app.get("/api/demo/summary", (_req: Request, res: Response) => {
  res.json(buildDemoSummary(demoScenarios));
});

app.get("/api/demo/scenarios", (_req: Request, res: Response) => {
  res.json(demoScenarios);
});

app.get("/api/pos", (_req: Request, res: Response) => {
  res.json(copilot.listPos());
});

app.post("/api/pos", (req: Request, res: Response) => {
  const body = req.body as Partial<PurchaseOrder> | null;
  if (!body || !body.po_number || !body.vendor_name || !body.order_date) {
    res.status(400).json({
      error: "Missing required fields: po_number, vendor_name, order_date",
    });
    return;
  }
  const po = createPurchaseOrder({
    ...body,
    po_number: String(body.po_number),
    vendor_name: String(body.vendor_name),
    order_date: String(body.order_date),
  });
  copilot.registerPo(po);
  res.status(201).json(po);
});

app.get("/api/receipts", (_req: Request, res: Response) => {
  res.json(copilot.listReceipts());
});

app.post("/api/receipts", (req: Request, res: Response) => {
  const body = req.body as Partial<GoodsReceipt> | null;
  if (
    !body ||
    !body.receipt_number ||
    !body.po_number ||
    !body.receipt_date ||
    !body.vendor_name
  ) {
    res.status(400).json({
      error: "Missing required fields: receipt_number, po_number, receipt_date, vendor_name",
    });
    return;
  }
  const receipt = createGoodsReceipt({
    ...body,
    receipt_number: String(body.receipt_number),
    po_number: String(body.po_number),
    receipt_date: String(body.receipt_date),
    vendor_name: String(body.vendor_name),
  });
  copilot.registerReceipt(receipt);
  res.status(201).json(receipt);
});

app.get("/api/invoices", (_req: Request, res: Response) => {
  res.json(copilot.listInvoices());
});

app.post("/api/process-invoice", (req: Request, res: Response) => {
  const body = req.body as Partial<Invoice> | null;
  if (!body || !body.invoice_number || !body.vendor_name || !body.invoice_date) {
    res.status(400).json({
      error: "Missing required fields: invoice_number, vendor_name, invoice_date",
    });
    return;
  }
  const invoice = createInvoice({
    ...body,
    invoice_number: String(body.invoice_number),
    vendor_name: String(body.vendor_name),
    invoice_date: String(body.invoice_date),
  });
  const result = copilot.processInvoiceObject(invoice);
  res.json({
    ...result,
    explanation: result.match_result ? copilot.explain(result.match_result) : "",
    action_plan: result.match_result ? copilot.actionPlan(result.match_result) : [],
  });
});

app.post("/api/process-text", (req: Request, res: Response) => {
  const body = req.body as {
    text?: unknown;
    source_file?: unknown;
    ocr_confidence?: unknown;
  } | null;

  if (!body || typeof body.text !== "string" || body.text.trim().length === 0) {
    res.status(400).json({ error: "Missing required field: text (non-empty string)" });
    return;
  }

  const sourceFile = typeof body.source_file === "string" ? body.source_file : null;
  const ocrConfidence =
    typeof body.ocr_confidence === "number" && Number.isFinite(body.ocr_confidence)
      ? Math.max(0, Math.min(1, body.ocr_confidence))
      : undefined;

  const result = copilot.processText(body.text, sourceFile, ocrConfidence);
  res.json({
    ...result,
    explanation: result.match_result ? copilot.explain(result.match_result) : "",
    action_plan: result.match_result ? copilot.actionPlan(result.match_result) : [],
  });
});

app.post("/api/reset-demo", (_req: Request, res: Response) => {
  initializeDemo();
  res.json({
    status: "reset",
    summary: copilot.getStatusSummary(),
  });
});

app.listen(PORT, HOST, () => {
  console.log(`MATCHPILOT AP server running on http://${HOST}:${PORT}`);
});
