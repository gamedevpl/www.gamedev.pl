// A game allowed to show the LANDING.html it publishes.
export interface LandingPageEntry {
  updatedAt: string;
  updatedBy: string;
}

// Custom landing allowlist, written only by the operator console.
export interface LandingPagesConfig {
  pages: Record<string, LandingPageEntry>;
  updatedAt?: string;
  updatedBy?: string;
}
