/* Bank accounts for guest bank transfers. */
import { db } from "./db.js";

// Fields a guest needs to make the transfer (never internal ones like id or label).
export const guestBankView = (a) => a && ({
  accountName: a.account_name, bankName: a.bank_name, bankAddress: a.bank_address, currency: a.currency,
  accountNumber: a.account_number, routingNumber: a.routing_number, iban: a.iban, swift: a.swift, instructions: a.instructions
});

export async function receivingAccount() {
  return db.one("SELECT * FROM bank_accounts WHERE is_default AND active LIMIT 1");
}

const ibanValid = (iban) => {
  const s = iban.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const digits = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0; for (const d of digits) rem = (rem * 10 + Number(d)) % 97;
  return rem === 1;
};

export function cleanBank(b = {}) {
  const s = (v, max = 120) => String(v ?? "").trim().slice(0, max);
  const a = {
    label: s(b.label, 80), account_name: s(b.account_name), bank_name: s(b.bank_name), bank_address: s(b.bank_address, 300),
    currency: s(b.currency, 3).toUpperCase() || "USD",
    account_number: s(b.account_number, 40).replace(/\s+/g, ""), routing_number: s(b.routing_number, 40).replace(/\s+/g, ""),
    iban: s(b.iban, 42).replace(/\s+/g, "").toUpperCase(), swift: s(b.swift, 11).replace(/\s+/g, "").toUpperCase(),
    instructions: s(b.instructions, 600), active: b.active !== false
  };
  if (!a.account_name || !a.bank_name) return { error: "Account holder name and bank name are required." };
  if (!a.account_number && !a.iban) return { error: "Enter an account number or an IBAN." };
  if (a.iban && !ibanValid(a.iban)) return { error: "That IBAN doesn't look right. Please check it." };
  if (a.swift && !/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(a.swift)) return { error: "SWIFT/BIC codes are 8 or 11 letters and numbers." };
  if (!/^[A-Z]{3}$/.test(a.currency)) return { error: "Currency must be a 3-letter code, e.g. USD." };
  if (a.account_number && !/^[A-Za-z0-9-]{4,40}$/.test(a.account_number)) return { error: "Account number can only contain letters, numbers and dashes." };
  if (!a.label) a.label = `${a.bank_name} ${a.currency}`;
  return { value: a };
}

// Last 4 characters only, for logs and notifications.
export const maskAccount = (a) => "••••" + String(a.iban || a.account_number || "").slice(-4);
