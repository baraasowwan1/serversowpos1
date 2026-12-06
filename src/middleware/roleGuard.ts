/**
 * Role Guard Middleware — حماية المسارات حسب دور المستخدم
 * Enforces role-based access on the backend — not just hidden buttons in the frontend.
 */
import { Response, NextFunction } from "express";
import { AuthRequest } from "./auth";

import { canPerform } from '../shared/permissions';

/**
 * Guard a route with a required operation.
 * Super admins are allowed everything.
 * Owners are allowed everything for their store.
 */
export function requirePermission(operation: string) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    // Super admin can do anything
    if (req.isSuperAdmin) { next(); return; }

    const role = req.userRole || "cashier";
    if (!canPerform(role, operation)) {
      res.status(403).json({
        success: false,
        code: "FORBIDDEN",
        message: `ليس لديك صلاحية لتنفيذ هذه العملية (${operation})`,
        requestId: req.requestId,
      });
      return;
    }
    next();
  };
}

/**
 * Only owners and super admins can access the route.
 */
export function ownerOnly(req: AuthRequest, res: Response, next: NextFunction): void {
  if (req.isSuperAdmin) { next(); return; }
  if (req.userRole === "owner" || req.userRole === "manager") { next(); return; }
  res.status(403).json({
    success: false,
    code: "OWNER_ONLY",
    message: "هذا المسار مخصص لمالك المتجر أو المدير فقط",
    requestId: req.requestId,
  });
}
