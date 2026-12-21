// Read-only capability probe for the Code surface.
export interface CodeSurfaceStatus {
  available: boolean;
  readOnly: boolean;
  reason?: 'agent_round' | 'killed';
}
