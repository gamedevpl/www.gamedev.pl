import { useContext, useState, type ReactNode } from 'react';
import { ReviewSlotContext, SetReviewSlotContext } from './studioReviewSlotContext.js';

export function StudioReviewSlotProvider({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <SetReviewSlotContext.Provider value={setSlot}>
      <ReviewSlotContext.Provider value={slot}>{children}</ReviewSlotContext.Provider>
    </SetReviewSlotContext.Provider>
  );
}

export function StudioReviewSlot() {
  const setSlot = useContext(SetReviewSlotContext);
  return setSlot ? <div ref={setSlot} className="studio-review-slot" /> : null;
}
