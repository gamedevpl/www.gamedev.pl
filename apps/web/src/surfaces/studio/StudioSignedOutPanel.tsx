import { AuthModal } from '../../AuthModal.js';
import { StudioEntryHub } from './StudioEntryHub.js';

export function StudioSignedOutPanel({
  authOpen,
  setAuthOpen,
  onNavigate,
}: {
  authOpen: boolean;
  setAuthOpen: (open: boolean) => void;
  onNavigate?: (path: string) => void;
}) {
  return (
    <section className="studio-panel">
      <StudioEntryHub
        mode="signedOut"
        onSignIn={() => setAuthOpen(true)}
        onCreateGame={() => onNavigate?.('/create')}
        onConnectCli={() => onNavigate?.('/connect')}
        onBackHome={() => onNavigate?.('/')}
      />
      <AuthModal isOpen={authOpen} onClose={() => setAuthOpen(false)} />
    </section>
  );
}
