export type WalletAccount = {
  currency: string;
  balance: number;
  held_balance: number;
};

export type WalletBalance = {
  account_id: number;
  balance: number;
  held_balance: number;
  currency: string;
  mga_balance: number;
  mga_held_balance: number;
  accounts?: WalletAccount[];
};

export type WalletTransaction = {
  id: string;
  type: string;
  direction: "credit" | "debit";
  amount: number;
  currency: string;
  status: string;
  description: string;
  created_at: string;
};

export type WalletTransactionDetail = WalletTransaction & {
  transaction_code: string;
  metadata: Record<string, unknown>;
  processed_at: string | null;
  entries: Array<{
    account_type: string;
    entry_type: "credit" | "debit";
    amount: number;
    balance_after: number;
  }>;
};

async function get<T>(
  path: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/v1/wallet/${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.detail || "Impossible de charger le portefeuille.");
  }
  return payload as T;
}

export function getWalletBalance(accessToken: string, signal?: AbortSignal) {
  return get<WalletBalance>("balance/", accessToken, signal);
}

export function getWalletTransactions(
  accessToken: string,
  currency?: string,
  signal?: AbortSignal,
) {
  const query = currency ? `?currency=${encodeURIComponent(currency)}` : "";
  return get<{ results: WalletTransaction[]; count: number }>(
    `transactions/${query}`,
    accessToken,
    signal,
  );
}

export function getWalletTransaction(
  accessToken: string,
  transactionId: string,
  signal?: AbortSignal,
) {
  return get<WalletTransactionDetail>(
    `transactions/${transactionId}/`,
    accessToken,
    signal,
  );
}
