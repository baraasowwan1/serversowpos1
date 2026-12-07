/**
 * Products Routes — مسارات إدارة المنتجات (مقيدة بـ storeId)
 */
import { Router, Response } from "express";
import { Product, Sale } from "../models/index";
import { authMiddleware, AuthRequest, scopeToStore } from "../middleware/auth";
import { requirePermission, ownerOnly } from "../middleware/roleGuard";
import { logAudit } from "./audit";

const router = Router();
router.use(authMiddleware);

function errRes(res: Response, req: AuthRequest, status: number, code: string, message: string) {
  return res.status(status).json({ success: false, code, message, requestId: req.requestId });
}

// ── GET / — جميع منتجات المتجر ────────────────────────────────────────────────
router.get("/", requirePermission("products:read"), async (req: AuthRequest, res: Response) => {
  try {
    const scope = scopeToStore(req);
    const { q, category, limit: limitQ, active } = req.query as { q?: string; category?: string; limit?: string; active?: string };
    const filter: Record<string, unknown> = { storeId: scope.storeId };
    // Default: only active (non-deleted) products
    if (active === "false") {
      filter["isActive"] = false;
    } else {
      filter["isActive"] = { $ne: false }; // includes true and undefined (legacy)
    }
    if (category && category !== "الكل") filter["category"] = category;
    if (q) filter["$or"] = [
      { nameAr: { $regex: q, $options: "i" } },
      { barcode: q },
      { barcodes: q },
      { sku: { $regex: q, $options: "i" } },
    ];
    const limit = Math.min(parseInt(limitQ || "5000"), 5000);
    const products = await Product.find(filter).sort({ category: 1, nameAr: 1 }).limit(limit).lean();
    res.json(products);
  } catch {
    return errRes(res, req, 500, "FETCH_ERROR", "خطأ في جلب المنتجات");
  }
});

// ── POST / — إضافة منتج ────────────────────────────────────────────────────────
router.post("/", requirePermission("products:create"), async (req: AuthRequest, res: Response) => {
  try {
    const scope = scopeToStore(req);
    const { nameAr, sellPrice, barcode } = req.body;
    if (!nameAr || !nameAr.trim()) return errRes(res, req, 400, "MISSING_NAME", "اسم المنتج مطلوب");
    if (sellPrice == null || isNaN(Number(sellPrice))) return errRes(res, req, 400, "INVALID_PRICE", "سعر البيع غير صالح");
    // Barcode uniqueness check
    if (barcode) {
      const conflict = await Product.findOne({ storeId: scope.storeId, $or: [{ barcode }, { barcodes: barcode }], isActive: { $ne: false } });
      if (conflict) return errRes(res, req, 409, "BARCODE_EXISTS", `الباركود مستخدم بالفعل للمنتج: ${conflict.nameAr}`);
    }
    const product = await Product.create({
      ...req.body,
      storeId: scope.storeId,
      isActive: true,
      createdBy: req.userId || undefined,
    });
    logAudit({ req, action: "إضافة منتج", category: "product", target: nameAr });
    res.status(201).json({ success: true, data: product });
  } catch (err: unknown) {
    const e = err as { code?: number; keyPattern?: object };
    if (e.code === 11000) return errRes(res, req, 409, "DUPLICATE", "منتج بهذا الباركود موجود مسبقاً");
    return errRes(res, req, 500, "CREATE_ERROR", "خطأ في إضافة المنتج");
  }
});

// ── PUT /:id — تعديل منتج ──────────────────────────────────────────────────────
router.put("/:id", requirePermission("products:update"), async (req: AuthRequest, res: Response) => {
  try {
    const scope = scopeToStore(req);
    const id = req.params["id"];
    // Barcode uniqueness if changing barcode
    const { barcode } = req.body;
    if (barcode) {
      const conflict = await Product.findOne({
        storeId: scope.storeId, _id: { $ne: id },
        $or: [{ barcode }, { barcodes: barcode }],
        isActive: { $ne: false },
      });
      if (conflict) return errRes(res, req, 409, "BARCODE_EXISTS", `الباركود مستخدم للمنتج: ${conflict.nameAr}`);
    }
    const product = await Product.findOneAndUpdate(
      { _id: id, storeId: scope.storeId },
      { ...req.body, updatedBy: req.userId || undefined },
      { new: true }
    );
    if (!product) return errRes(res, req, 404, "NOT_FOUND", "المنتج غير موجود");
    res.json({ success: true, data: product });
  } catch {
    return errRes(res, req, 500, "UPDATE_ERROR", "خطأ في تعديل المنتج");
  }
});

// ── PATCH /:id/stock — تعديل المخزون (إضافة / طرح / تعيين) ────────────────────
router.patch("/:id/stock", requirePermission("inventory:update"), async (req: AuthRequest, res: Response) => {
  try {
    const scope = scopeToStore(req);
    const id = req.params["id"];
    const { qty, type } = req.body as { qty?: number; type?: "add" | "set" | "remove" };
    const quantity = Number(qty);
    if (isNaN(quantity)) return errRes(res, req, 400, "INVALID_QTY", "الكمية غير صالحة");

    const product = await Product.findOne({ _id: id, storeId: scope.storeId });
    if (!product) return errRes(res, req, 404, "NOT_FOUND", "المنتج غير موجود");

    let newStock: number;
    if (type === "set") {
      newStock = quantity;
    } else if (type === "remove") {
      newStock = Math.max(0, (product.stock ?? 0) - quantity);
    } else {
      // "add" أو افتراضي
      newStock = (product.stock ?? 0) + quantity;
    }

    product.stock = newStock;
    product.updatedBy = req.userId || undefined;
    await product.save();

    logAudit({ req, action: "تعديل مخزون", category: "inventory", target: product.nameAr, details: { type, qty: quantity, newStock } });
    res.json({ success: true, data: { stock: newStock, productId: id } });
  } catch {
    return errRes(res, req, 500, "STOCK_ERROR", "خطأ في تعديل المخزون");
  }
});

// ── DELETE /:id — حذف ناعم دائماً (soft delete — لا حذف فعلي لأي منتج) ─────────
router.delete("/:id", ownerOnly, async (req: AuthRequest, res: Response) => {
  try {
    const scope = scopeToStore(req);
    const id = req.params["id"];
    const product = await Product.findOneAndUpdate(
      { _id: id, storeId: scope.storeId, isActive: { $ne: false } },
      { isActive: false, deletedBy: req.userId || "", deletedAt: new Date() },
      { new: true }
    );
    if (!product) return errRes(res, req, 404, "NOT_FOUND", "المنتج غير موجود أو محذوف مسبقاً");
    logAudit({ req, action: "حذف منتج", category: "product", target: product.nameAr });
    res.json({ success: true, message: "تم حذف المنتج" });
  } catch {
    return errRes(res, req, 500, "DELETE_ERROR", "خطأ في حذف المنتج");
  }
});

// ── GET /barcode/:code ─────────────────────────────────────────────────────────
router.get("/barcode/:code", requirePermission("products:read"), async (req: AuthRequest, res: Response) => {
  try {
    const scope = scopeToStore(req);
    const code = req.params["code"];
    const product = await Product.findOne({
      storeId: scope.storeId,
      isActive: { $ne: false },
      $or: [{ barcode: code }, { barcodes: code }],
    });
    if (!product) return errRes(res, req, 404, "NOT_FOUND", "المنتج غير موجود");
    res.json({ success: true, data: product });
  } catch {
    return errRes(res, req, 500, "FETCH_ERROR", "خطأ في البحث بالباركود");
  }
});

// ── POST /:id/barcodes — إضافة باركود مرتبط ──────────────────────────────────
router.post("/:id/barcodes", requirePermission("products:update"), async (req: AuthRequest, res: Response) => {
  try {
    const scope = scopeToStore(req);
    const { barcode } = req.body as { barcode: string };
    if (!barcode) return errRes(res, req, 400, "MISSING_BARCODE", "الباركود مطلوب");
    const conflict = await Product.findOne({
      storeId: scope.storeId,
      _id: { $ne: req.params["id"] },
      $or: [{ barcode }, { barcodes: barcode }],
    });
    if (conflict) return errRes(res, req, 409, "BARCODE_EXISTS", `الباركود مستخدم للمنتج: ${conflict.nameAr}`);
    const product = await Product.findOneAndUpdate(
      { _id: req.params["id"], storeId: scope.storeId },
      { $addToSet: { barcodes: barcode } },
      { new: true }
    );
    if (!product) return errRes(res, req, 404, "NOT_FOUND", "المنتج غير موجود");
    res.json({ success: true, data: product });
  } catch {
    return errRes(res, req, 500, "BARCODE_ERROR", "خطأ في إضافة الباركود");
  }
});

// ── DELETE /:id/barcodes/:barcode — حذف باركود مرتبط ─────────────────────────
router.delete("/:id/barcodes/:barcode", requirePermission("products:update"), async (req: AuthRequest, res: Response) => {
  try {
    const scope = scopeToStore(req);
    const product = await Product.findOneAndUpdate(
      { _id: req.params["id"], storeId: scope.storeId },
      { $pull: { barcodes: req.params["barcode"] } },
      { new: true }
    );
    if (!product) return errRes(res, req, 404, "NOT_FOUND", "المنتج غير موجود");
    res.json({ success: true, data: product });
  } catch {
    return errRes(res, req, 500, "BARCODE_ERROR", "خطأ في حذف الباركود");
  }
});

// ── POST /bulk-import — استيراد جماعي ─────────────────────────────────────────
router.post("/bulk-import", ownerOnly, async (req: AuthRequest, res: Response) => {
  try {
    const scope = scopeToStore(req);
    const storeId = scope.storeId;
    interface ImportRow {
      nameAr?: string; nameEn?: string; barcode?: string; sku?: string;
      category?: string; costPrice?: number; sellPrice?: number;
      stock?: number; minStock?: number; unit?: string;
      taxRate?: number; brand?: string;
    }
    const { products: rows, updateExisting = true } = req.body as { products: ImportRow[]; updateExisting?: boolean };
    if (!Array.isArray(rows) || rows.length === 0) return errRes(res, req, 400, "EMPTY_IMPORT", "لا توجد بيانات للاستيراد");
    if (rows.length > 10000) return errRes(res, req, 400, "TOO_MANY_ROWS", "الحد الأقصى 10,000 منتج في الاستيراد الواحد");

    // Validate the entire batch before opening a transaction. Omitted values stay omitted.
    const normalized = rows.map(row => {
      if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("INVALID_PRODUCT");
      const patch: Record<string, string | number> = {};
      for (const field of ["nameAr", "nameEn", "barcode", "sku", "category", "unit", "brand"] as const) {
        const value = row[field];
        if (value !== undefined) {
          if (typeof value !== "string" || value.length > 500) throw new Error("INVALID_PRODUCT_TEXT");
          patch[field] = value.trim();
        }
      }
      if (!patch.nameAr) throw new Error("PRODUCT_NAME_REQUIRED");
      for (const field of ["costPrice", "sellPrice", "stock", "minStock", "taxRate"] as const) {
        const value = row[field];
        if (value !== undefined) {
          if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > (field === "taxRate" ? 100 : 1e9)) throw new Error("INVALID_NUMBER");
          patch[field] = value;
        }
      }
      if (patch.sellPrice === undefined) throw new Error("PRODUCT_PRICE_REQUIRED");
      return patch;
    });
    let added = 0, updated = 0, skipped = 0;
    const errors: string[] = [];
    const session = await Product.startSession();
    try {
      await session.withTransaction(async () => {
        added = 0; updated = 0; skipped = 0;
        const existing = await Product.find({ storeId, isActive: { $ne: false } }).session(session).lean();
        const indexes: Record<string, Map<string, Set<string>>> = { barcode: new Map(), sku: new Map(), nameAr: new Map() };
        for (const product of existing) for (const field of ["barcode", "sku", "nameAr"] as const) {
          if (!product[field]) continue;
          const ids = indexes[field].get(product[field]) || new Set<string>();
          ids.add(String(product._id)); indexes[field].set(product[field], ids);
        }
        const touched = new Set<string>();
        const fileKeys = new Set<string>();
        const operations = [];
        for (const patch of normalized) {
          const field = patch.barcode ? "barcode" : patch.sku ? "sku" : "nameAr";
          const key = field + ":" + patch[field];
          if (fileKeys.has(key)) throw new Error("DUPLICATE_IMPORT_PRODUCT");
          fileKeys.add(key);
          const matches = indexes[field].get(String(patch[field]));
          if (matches && matches.size > 1) throw new Error("AMBIGUOUS_IMPORT_PRODUCT");
          const id = matches?.values().next().value;
          if (id && touched.has(id)) throw new Error("DUPLICATE_IMPORT_PRODUCT");
          if (id) {
            touched.add(id);
            if (!updateExisting) { skipped++; continue; }
            operations.push({ updateOne: { filter: { _id: id, storeId }, update: { $set: patch } } });
            updated++;
          } else {
            // Null explicitly records an unknown purchase cost rather than inventing zero.
            operations.push({ insertOne: { document: { ...patch, storeId, costPrice: patch.costPrice ?? null, isActive: true, createdBy: req.userId || undefined } } });
            added++;
          }
        }
        if (operations.length) await Product.bulkWrite(operations, { session, ordered: true });
      });
    } finally { await session.endSession(); }

    logAudit({ req, action: "استيراد منتجات", category: "product", details: { added, updated, skipped } });
    res.json({ success: true, data: { added, updated, skipped, errors: errors.slice(0, 20) } });
  } catch {
    return errRes(res, req, 500, "IMPORT_ERROR", "خطأ في الاستيراد الجماعي");
  }
});

export default router;
