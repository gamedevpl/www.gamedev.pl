import type { PlatformBuilderAvailability } from './submission-status.js';

// One daily counter; a null limit means no ceiling.
export interface DailyAllowance {
  used: number;
  limit: number | null;
}

// What GET /api/me/quota reports; read-only, resets at UTC midnight.
export interface CreatorQuota {
  submissions: DailyAllowance;
  // Suggestions approved into improvement rounds today.
  improvements: DailyAllowance;
  // Concept refine requests today.
  refines: DailyAllowance;
  // CreatorQA option tile requests today.
  optionImages: DailyAllowance;
  platformBuilder?: PlatformBuilderAvailability;
}
