import type { RefObject } from 'react';
import type { Copy } from '../i18n';
import type { Account } from './api';
import { GoogleNewView } from './GoogleNewView';
import { PrivacyView } from './PrivacyView';
import { ProfileView } from './ProfileView';
import { SignInView } from './SignInView';
import { SignUpView } from './SignUpView';

export type AccountScreen = 'signin' | 'signup' | 'profile' | 'google-new' | 'privacy';

/** The open account screen (sign in, create, Google completion, profile or privacy). */
export default function AccountScreens({
  t,
  screen,
  account,
  notice: noticeKey,
  googleReady,
  pending = false,
  headingRef,
  onAccount,
  onOpen,
  onSubView,
}: {
  t: Copy['account'];
  screen: AccountScreen;
  account: Account | null;
  /** The notice key from the last screen change ('signed-out', a Google result...). */
  notice: string;
  googleReady: boolean;
  /** SCRUM-377: opened from an address before the account is known: nothing yet (no flash). */
  pending?: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onAccount: (account: Account | null) => void;
  onOpen: (next: AccountScreen | null, notice?: string) => void;
  /** SCRUM-249: the dress screen opened over a form (`close` cancels it) or closed. */
  onSubView?: (close: (() => void) | null) => void;
}) {
  const common = {
    t,
    headingRef,
    onPrivacy: () => onOpen('privacy'),
    onSubView,
  };
  const signedIn = (found: Account) => {
    onAccount(found);
    onOpen(null);
  };
  // Only known results become text; the address bar can never inject a message.
  const notices: Record<string, string> = {
    'google-unavailable': t.errors.googleUnavailable,
    'google-failed': t.errors.googleFailed,
    'google-cancelled': t.errors.googleFailed,
    'signed-out': t.signedOut,
    deleted: t.deleted,
  };
  const notice = notices[noticeKey] ?? '';
  if (pending) return null;
  if (screen === 'privacy') return <PrivacyView t={t} headingRef={headingRef} />;
  if (screen === 'signup') return <SignUpView {...common} onSignedIn={signedIn} />;
  if (screen === 'google-new') return <GoogleNewView {...common} onSignedIn={signedIn} />;
  if (screen === 'profile' && account)
    return (
      <ProfileView
        {...common}
        account={account}
        onAccount={onAccount}
        onSignedOut={(reason) => {
          onAccount(null);
          onOpen('signin', reason);
        }}
      />
    );
  return (
    <SignInView
      {...common}
      googleReady={googleReady}
      notice={notice}
      onCreate={() => onOpen('signup')}
      onSignedIn={signedIn}
    />
  );
}
