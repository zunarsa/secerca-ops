export type TransactionForm = { cash: string; qris: string; ovo: string; shopeePay: string; gopay: string; orderCount: string; note: string };
type Snapshot = Partial<TransactionForm> & { version: number };
export type TransactionDraft = { form: TransactionForm; expectedVersion: number | null; dirty: boolean };
export function emptyDraft(): TransactionDraft {
  return { form: { cash: "", qris: "", ovo: "", shopeePay: "", gopay: "", orderCount: "", note: "" }, expectedVersion: null, dirty: false };
}
export function refreshDraft(draft: TransactionDraft, snapshot: Snapshot | null): TransactionDraft {
  if (draft.dirty) return draft;
  return { form: { ...emptyDraft().form, ...Object.fromEntries(Object.entries(snapshot || {}).filter(([key]) => key !== "version").map(([key, value]) => [key, value ?? ""])) }, expectedVersion: snapshot?.version ?? null, dirty: false };
}
export function editDraft(draft: TransactionDraft, key: keyof TransactionForm, value: string): TransactionDraft {
  return { ...draft, form: { ...draft.form, [key]: value }, dirty: true };
}
