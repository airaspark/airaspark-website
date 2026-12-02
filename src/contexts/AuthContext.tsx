import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { onAuthStateChanged, type User as FirebaseUser } from "firebase/auth";
import { auth as firebaseAuth } from "@/firebase";
import { getUserProfile, upsertUserFromAuth } from "@/services/user.service";
import { setAuthPersistence, signOut } from "@/services/auth.service";
import { checkEmployeeSession, registerEmployeeSession } from "@/services/employee.service";
import { getRememberMePreference } from "@/utils/session";
import type { UserProfile, UserRole } from "@/types";

async function getAuthenticatedProfile(fbUser: FirebaseUser) {
  const [storedProfile, token] = await Promise.all([getUserProfile(fbUser.uid), fbUser.getIdTokenResult()]);
  const trustedRole = token.claims.aeisRole;
  const profile = !storedProfile && trustedRole === "staff"
    ? await upsertUserFromAuth(fbUser.uid, { email: fbUser.email, phone: fbUser.phoneNumber, displayName: fbUser.displayName, photoURL: fbUser.photoURL })
    : storedProfile;
  return profile && typeof trustedRole === "string" ? { ...profile, role: trustedRole as UserRole } : profile;
}

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  initialized: boolean;
  refreshProfile: () => Promise<void>;
  setUser: (user: UserProfile | null) => void;
  hasRole: (...roles: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [initialized, setInitialized] = useState(false);

  const refreshProfile = useCallback(async () => {
    const fbUser = firebaseAuth.currentUser;
    if (!fbUser) {
      setUser(null);
      return;
    }
    setUser(await getAuthenticatedProfile(fbUser));
  }, []);

  useEffect(() => {
    let mounted = true;

    async function init() {
      const rememberMe = getRememberMePreference();
      await setAuthPersistence(rememberMe);
    }

    init();

    const unsubscribe = onAuthStateChanged(firebaseAuth, async (fbUser) => {
      if (!mounted) return;

      setLoading(true);
      try {
        if (fbUser) {
          const profile = await getAuthenticatedProfile(fbUser);
          if (mounted) {
            setUser(profile);
          }
        } else {
          if (mounted) {
            setUser(null);
          }
        }
      } catch {
        if (mounted) setUser(null);
      } finally {
        if (mounted) {
          setLoading(false);
          setInitialized(true);
        }
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user || user.role === "customer" || user.role === "pending") return;
    let live = true;
    let timer: number | undefined;
    void registerEmployeeSession().then(() => {
      if (!live) return;
      timer = window.setInterval(() => {
        void checkEmployeeSession().then((active) => {
          if (live && active === false) void signOut();
        }).catch(() => { /* keep the session during transient network errors */ });
      }, 20000);
    }).catch((error) => {
      if (error instanceof Error && error.message.toLowerCase().includes("session was revoked")) void signOut();
      /* only linked active employees have AEIS sessions */
    });
    return () => { live = false; if (timer) window.clearInterval(timer); };
  }, [user?.uid, user?.role]);

  const hasRole = useCallback(
    (...roles: UserRole[]) => {
      if (!user) return false;
      return roles.includes(user.role);
    },
    [user]
  );

  const value = useMemo(
    () => ({
      user,
      loading,
      initialized,
      refreshProfile,
      setUser,
      hasRole,
    }),
    [user, loading, initialized, refreshProfile, hasRole]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuthContext must be used within AuthProvider");
  }
  return ctx;
}
