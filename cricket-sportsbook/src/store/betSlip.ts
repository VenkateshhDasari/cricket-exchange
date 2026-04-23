import { create } from "zustand";

export type BetSlipEntry = {
  marketId: number;
  marketTitle: string;
  selectionId: number;
  selectionName: string;
  side: "BACK" | "LAY";
  odds: number;
  stake: number; // in pounds (decimal)
  matchLabel: string;
};

type BetSlipState = {
  entry: BetSlipEntry | null;
  set: (e: BetSlipEntry) => void;
  update: (patch: Partial<BetSlipEntry>) => void;
  clear: () => void;
};

export const useBetSlip = create<BetSlipState>((set) => ({
  entry: null,
  set: (e) => set({ entry: e }),
  update: (patch) =>
    set((s) => (s.entry ? { entry: { ...s.entry, ...patch } } : s)),
  clear: () => set({ entry: null })
}));
