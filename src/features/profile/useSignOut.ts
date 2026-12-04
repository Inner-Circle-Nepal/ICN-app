import { useCallback, useState } from "react";
import { useRouter } from "expo-router";
import { useAuth } from "@clerk/expo";
import type { ConfirmRequest } from "@/components/ConfirmSheet";
import { releasePushToken } from "@/features/profile/PushAccountLink";
import { canReachSite } from "@/lib/api/reachability";

/**
 * Sign out, with the confirmation sheet. Render
 * `<ConfirmSheet request={confirm} onClose={closeConfirm} />` and call `ask`.
 *
 * The phone stops getting the reader's follow alerts first, while there is
 * still a session to prove who is asking. Never offline: the session would
 * end only on the phone (Clerk keeps it) and the phone would stay linked to
 * the reader's alerts. Lands on the You tab.
 */
export function useSignOut() {
  const router = useRouter();
  const { signOut, getToken } = useAuth();
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = useCallback(() => {
    setError(null);
    setConfirm({
      title: "Sign out?",
      message:
        "You can read everything without an account. You will need to sign in again to join a Chautari conversation.",
      cancelLabel: "Stay signed in",
      confirmLabel: "Sign out",
      onConfirm: async () => {
        setLeaving(true);
        setConfirm(null);
        if (!(await canReachSite())) {
          setLeaving(false);
          setError(
            "Can't connect. Signing out needs the internet, so this phone stops getting your alerts. Try again when you're online.",
          );
          return;
        }
        return releasePushToken(getToken)
          .then(() => signOut())
          .then(
            () => {
              setLeaving(false);
              router.replace("/you");
            },
            () => {
              setLeaving(false);
              setError("Could not sign out. Please try again.");
            },
          );
      },
    });
  }, [getToken, signOut, router]);

  return {
    ask,
    confirm,
    closeConfirm: useCallback(() => setConfirm(null), []),
    leaving,
    error,
    clearError: useCallback(() => setError(null), []),
  };
}
