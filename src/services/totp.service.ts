import { multiFactor, TotpMultiFactorGenerator, type TotpSecret } from "firebase/auth";
import { auth } from "@/firebase";

export interface TotpSetup { secret: TotpSecret; secretKey: string; uri: string }
export async function beginTotpEnrollment(): Promise<TotpSetup> {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in before setting up an authenticator.");
  const session = await multiFactor(user).getSession();
  const secret = await TotpMultiFactorGenerator.generateSecret(session);
  return { secret, secretKey: secret.secretKey, uri: secret.generateQrCodeUrl(user.email || user.uid, "AiraSpark™") };
}
export async function confirmTotpEnrollment(setup: TotpSetup, code: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error("Your sign-in session ended. Sign in again.");
  const assertion = TotpMultiFactorGenerator.assertionForEnrollment(setup.secret, code.trim());
  await multiFactor(user).enroll(assertion, "AiraSpark™ Authenticator");
}
export async function listTotpFactors() {
  const user = auth.currentUser;
  if (!user) return [];
  return multiFactor(user).enrolledFactors.filter((factor) => factor.factorId === TotpMultiFactorGenerator.FACTOR_ID);
}
export async function disableTotpFactor(uid: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in before changing authenticator settings.");
  await multiFactor(user).unenroll(uid);
}
