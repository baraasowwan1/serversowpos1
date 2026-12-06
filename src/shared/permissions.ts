type Role = "owner" | "manager" | "cashier" | "inventory" | "accountant";

// Operations allowed per role
const ROLE_PERMISSIONS: Record<Role, string[]> = {
  owner:     ["*"],
  manager:   [
    "sales:read","sales:create","sales:void",
    "products:read","products:create","products:update",
    "customers:read","customers:create","customers:update",
    "inventory:read","inventory:adjust",
    "reports:read","expenses:read","expenses:create",
    "purchases:read","purchases:create",
    "users:read","settings:read",
    "promotions:read","promotions:create","promotions:update",
    "coupons:read","coupons:create",
    "returns:read","returns:create",
    "branches:read",
  ],
  cashier:   [
    "sales:read","sales:create",
    "products:read",
    "customers:read","customers:create",
    "promotions:read","coupons:read",
    "gift-cards:read","gift-cards:redeem",
  ],
  inventory: [
    "products:read","products:create","products:update",
    "inventory:read","inventory:adjust",
    "suppliers:read","purchases:read","purchases:create",
    "purchase-orders:read","purchase-orders:create","purchase-orders:update",
  ],
  accountant:[
    "sales:read","reports:read","expenses:read","expenses:create",
    "purchases:read","returns:read","customers:read",
  ],
};

export function canPerform(role: string, operation: string): boolean {
  const perms = ROLE_PERMISSIONS[role as Role];
  if (!perms) return false;
  if (perms[0] === "*") return true;
  return perms.includes(operation);
}


