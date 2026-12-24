// Account-security notices: always delivered, never muted by marketing opt-outs.
export const SECURITY_EVENTS = [
  'transfer_offered',
  'transfer_accepted',
  'transfer_completed',
  'game_deleted',
  'game_unpublished',
  'account_deletion_scheduled',
  'credential_created',
  'passkey_added',
  'editor_added',
] as const;

export type SecurityEvent = (typeof SECURITY_EVENTS)[number];

export interface SecurityNoticeEvent {
  uid: string;
  event: SecurityEvent;
  // Makes the notification id unique per occurrence.
  key: string;
  title: string;
  link: string;
  when?: string;
}

// Human-readable UTC time for copy that names a deadline.
export function securityNoticeTime(iso: string): string {
  return `${iso.slice(0, 16).replace('T', ' ')} UTC`;
}
