import { AccountSettingsModal } from './AccountSettingsModal.js';
import { useAuth } from './AuthContext.js';
import { EditProfileModal } from './EditProfileModal.js';
import { StudioCreatorProfileProvider } from './studioCreatorProfile.js';
import { isStudioV3Enabled } from './surfaces/studio/useStudioV3Flag.js';

export function CreatorProfileEditDialog({
  isOpen,
  onClose,
  onSaved,
  onHandleChanged,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  onHandleChanged: (nextHandle: string) => void;
}) {
  const { user } = useAuth();
  if (isStudioV3Enabled(user)) {
    return (
      <AccountSettingsModal
        isOpen={isOpen}
        initialSection="profile"
        onClose={onClose}
        onProfileSaved={onSaved}
        onHandleChanged={onHandleChanged}
      />
    );
  }
  return (
    <StudioCreatorProfileProvider>
      <EditProfileModal isOpen={isOpen} onClose={onClose} onSaved={onSaved} onHandleChanged={onHandleChanged} />
    </StudioCreatorProfileProvider>
  );
}
