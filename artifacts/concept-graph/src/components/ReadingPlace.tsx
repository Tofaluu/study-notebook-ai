import { createContext, useContext } from 'react';
import type { Place } from '@/lib/trail';

/** Tells the workspace where a page is being left, just before another opens from it. */
const LeaveContext = createContext<(place: Place) => void>(() => {});
export const LeaveProvider = LeaveContext.Provider;
export const useLeavePlace = () => useContext(LeaveContext);

/** The place to mark on one page. A new object each time the page moves or changes width, so it scrolls back into view. */
const PlaceContext = createContext<{ place: Place } | undefined>(undefined);
export const PlaceProvider = PlaceContext.Provider;
export const useMarkedPlace = () => useContext(PlaceContext);
