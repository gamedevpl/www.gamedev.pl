// A finished build waiting for platform checks; its files are staged.
export interface GateHoldStatus {
  // `ready` means checks run again and the files can be sent.
  state: 'paused' | 'daily_cap' | 'ready';
  since: string;
  // Lane to resend on; absent when this viewer may not.
  mode?: 'preview' | 'publish';
  // Only for `daily_cap`; nobody knows when a pause ends.
  resetsAt?: string;
}
