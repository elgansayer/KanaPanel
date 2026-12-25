import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { GoogleAuthProvider, type AuthCredential } from 'firebase/auth';

/**
 * Google blocks its sign-in page inside web views, so the native sheet supplies the ID token and
 * the Firebase JavaScript SDK signs in with it.
 */
export async function getNativeGoogleCredential(): Promise<AuthCredential> {
  const { credential } = await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true });
  if (!credential?.idToken) throw new Error('Google sign-in did not finish. Please try again.');
  return GoogleAuthProvider.credential(credential.idToken);
}

/** Forgets the chosen account, so the next sign-in shows the account picker. */
export async function clearNativeGoogleSession(): Promise<void> {
  await FirebaseAuthentication.signOut().catch(() => {});
}
