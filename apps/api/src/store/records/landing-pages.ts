// One approved landing; sha256 names the stored object.
export interface LandingPageEntry {
  sha256: string;
  bytes: number;
  updatedAt: string;
  updatedBy: string;
}

// Custom landing allowlist, written only by the operator console.
export interface LandingPagesConfig {
  pages: Record<string, LandingPageEntry>;
  updatedAt?: string;
  updatedBy?: string;
}
