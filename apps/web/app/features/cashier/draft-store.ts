import { useEffect, useState } from "react";
import { z } from "zod";
import type { CashierLine } from "./catalog";

const lineSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  unit: z.string(),
  qty: z.number().int().positive(),
  price: z.number().nonnegative(),
});
const draftSchema = z.object({
  id: z.string(),
  savedAt: z.number(),
  note: z.string(),
  lines: z.array(lineSchema).min(1),
});
export type CashierDraft = z.infer<typeof draftSchema>;

export function newDraft(items: CashierLine[], note: string): CashierDraft {
  return {
    id: crypto.randomUUID(),
    savedAt: Date.now(),
    note: note.trim(),
    lines: items.map(({ p, qty }) => ({
      id: p.id,
      name: p.name,
      unit: p.unit,
      qty,
      price: p.selling_price,
    })),
  };
}

function read(key: string) {
  return z
    .array(draftSchema)
    .parse(JSON.parse(localStorage.getItem(key) ?? "[]"));
}

export function useDrafts(userId: number) {
  const key = `atk:cashier:${userId}:saved-drafts`;
  const [drafts, setDrafts] = useState<CashierDraft[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    function reload() {
      try {
        setDrafts(read(key));
        setUnavailable(false);
      } catch {
        setUnavailable(true);
      }
    }
    function changed(event: StorageEvent) {
      if (!event.key || event.key === key) reload();
    }
    reload();
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [key]);

  // A second terminal tab may save or resume while this tab displays the list.
  async function update(transform: (drafts: CashierDraft[]) => CashierDraft[]) {
    await navigator.locks.request(key, () => {
      const next = transform(read(key));
      localStorage.setItem(key, JSON.stringify(next));
      setDrafts(next);
    });
  }
  return { drafts, unavailable, update };
}
