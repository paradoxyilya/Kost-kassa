import type { ReceiptData, ShiftTotals } from "@kassa/shared";
export interface Me {
  user: { id: string; email: string; fullName: string; locale: string; phone?: string | null; twoFactorEnabled?: boolean; hasPassword?: boolean };
  organizations: { id: string; name: string; role?: string; isOwner?: boolean }[];
  organization: { id: string; name: string } | null;
  membership: { id: string; isOwner: boolean; permissions: string[]; position?: string | null; role?: { id: string; name: string } } | null;
}
export type LoginResult =
  | { twoFactorRequired: true; challengeToken: string }
  | {
      twoFactorRequired: false;
      accessToken: string;
      refreshToken: string;
      me: Me;
    };
export interface Shift {
  id: string;
  number: number;
  status: "OPEN" | "CLOSED";
  totals: ShiftTotals;
}
export interface Register {
  id: string;
  name: string;
  branch: { id: string; name: string };
  shift: Shift | null;
}
export interface Customer {
  id: string;
  fullName: string;
  bonusBalance: number;
  discountBp: number;
}
export interface Sale extends ReceiptData {
  id: string;
  registerId: string;
  items: (ReceiptData["items"][number] & { id: string; refunded: number })[];
}
