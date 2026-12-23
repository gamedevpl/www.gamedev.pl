import { createContext, useContext, type Dispatch, type SetStateAction } from 'react';

// Where the stage puts its question once play stops: the side panel.
export const ReviewSlotContext = createContext<HTMLElement | null>(null);
export const SetReviewSlotContext = createContext<Dispatch<SetStateAction<HTMLElement | null>> | null>(null);

export const useReviewSlot = () => useContext(ReviewSlotContext);
