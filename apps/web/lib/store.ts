import { create } from 'zustand';

export interface SelectedSeat {
  id: string;
  label: string;
  priceCents: number;
}

interface SelectionState {
  selectedSeats: SelectedSeat[];
  justTakenSeatIds: string[];
  maxSeats: number;
  holdGroupId: string | null;
  holdExpiresAt: string | null;
  serverTime: string | null;

  toggleSeat: (seat: SelectedSeat) => boolean;
  removeSeats: (seatIds: string[]) => void;
  clearSelection: () => void;
  markJustTaken: (seatIds: string[]) => void;
  setHold: (holdGroupId: string | null, expiresAt: string | null, serverTime?: string | null) => void;
  clearHold: () => void;
}

export const useSelectionStore = create<SelectionState>((set, get) => ({
  selectedSeats: [],
  justTakenSeatIds: [],
  maxSeats: 6,
  holdGroupId: null,
  holdExpiresAt: null,
  serverTime: null,

  toggleSeat: (seat: SelectedSeat) => {
    const { selectedSeats, maxSeats } = get();
    const exists = selectedSeats.some((s) => s.id === seat.id);

    if (exists) {
      set({ selectedSeats: selectedSeats.filter((s) => s.id !== seat.id) });
      return true;
    }

    if (selectedSeats.length >= maxSeats) {
      return false; // Hold limit exceeded (max 6 seats)
    }

    set({ selectedSeats: [...selectedSeats, seat] });
    return true;
  },

  removeSeats: (seatIds: string[]) =>
    set((state) => ({
      selectedSeats: state.selectedSeats.filter((s) => !seatIds.includes(s.id)),
    })),

  clearSelection: () => set({ selectedSeats: [] }),

  markJustTaken: (seatIds: string[]) => {
    set({ justTakenSeatIds: seatIds });
    setTimeout(() => {
      set((state) => ({
        justTakenSeatIds: state.justTakenSeatIds.filter((id) => !seatIds.includes(id)),
      }));
    }, 1500);
  },

  setHold: (holdGroupId, holdExpiresAt, serverTime) =>
    set({
      holdGroupId,
      holdExpiresAt,
      serverTime: serverTime ?? new Date().toISOString(),
      selectedSeats: [], // Clear selection once placed on hold
    }),

  clearHold: () =>
    set({
      holdGroupId: null,
      holdExpiresAt: null,
      serverTime: null,
    }),
}));
