import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider, OWNER_EMAIL, testConnection } from '../firebase/config';
import type { UserPrivate, UserProfile, Wallet } from '../types';
import { USERNAME_REGEX } from '../utils/format';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  privateSettings: UserPrivate | null;
  wallet: Wallet | null;
  authReady: boolean;
  isAdmin: boolean;
  needsOnboarding: boolean;
  needsEmailVerification: boolean;
  signInWithGoogle: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string, displayName: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshUser: () => Promise<void>;
  completeOnboarding: (username: string, displayName: string, bio: string) => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [privateSettings, setPrivateSettings] = useState<UserPrivate | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [hasAdminDoc, setHasAdminDoc] = useState(false);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    void testConnection();
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setPrivateSettings(null);
        setWallet(null);
        setHasAdminDoc(false);
        setProfileLoaded(true);
      } else {
        setProfileLoaded(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const uid = firebaseUser?.uid;
  const emailVerified = firebaseUser?.emailVerified ?? false;

  // Check admin allowlist document + email match
  useEffect(() => {
    if (!authReady || !uid) {
      setHasAdminDoc(false);
      return;
    }
    let active = true;
    getDoc(doc(db, 'admins', uid))
      .then((snap) => {
        if (active) setHasAdminDoc(snap.exists());
      })
      .catch(() => {
        if (active) setHasAdminDoc(false);
      });
    return () => {
      active = false;
    };
  }, [authReady, uid]);

  // Subscribe to profile, private settings, and wallet
  useEffect(() => {
    if (!authReady || !uid) return;

    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        setProfile(snap.exists() ? (snap.data() as UserProfile) : null);
        setProfileLoaded(true);
      },
      (err) => {
        console.error('Profile listener error:', err);
        setProfileLoaded(true);
      }
    );

    const unsubPrivate = onSnapshot(
      doc(db, 'usersPrivate', uid),
      (snap) => {
        setPrivateSettings(snap.exists() ? (snap.data() as UserPrivate) : null);
      },
      () => {
        setPrivateSettings(null);
      }
    );

    const unsubWallet = onSnapshot(
      doc(db, 'wallets', uid),
      (snap) => {
        setWallet(snap.exists() ? (snap.data() as Wallet) : null);
      },
      () => {
        setWallet(null);
      }
    );

    return () => {
      unsubProfile();
      unsubPrivate();
      unsubWallet();
    };
  }, [authReady, uid]);

  // Presence: set online on mount and offline on unload
  useEffect(() => {
    if (!uid || !emailVerified || !profile) return;
    updateDoc(doc(db, 'users', uid), {
      online: true,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    const handleOffline = () => {
      updateDoc(doc(db, 'users', uid), {
        online: false,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    };

    window.addEventListener('beforeunload', handleOffline);
    return () => {
      window.removeEventListener('beforeunload', handleOffline);
    };
  }, [uid, emailVerified, profile?.uid]);

  const isAdmin =
    Boolean(firebaseUser?.emailVerified) &&
    (firebaseUser?.email === OWNER_EMAIL || hasAdminDoc);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const signInEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const signUpEmail = useCallback(async (email: string, password: string, displayName: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 60) });
    }
    await sendEmailVerification(cred.user);
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const resendVerification = useCallback(async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      setFirebaseUser({ ...auth.currentUser } as User);
    }
  }, []);

  const completeOnboarding = useCallback(
    async (rawUsername: string, rawDisplayName: string, rawBio: string) => {
      const user = auth.currentUser;
      if (!user) throw new Error('You must be signed in.');
      const username = rawUsername.trim().replace(/^@/, '');
      const usernameLower = username.toLowerCase();
      const displayName = rawDisplayName.trim().slice(0, 60);
      const bio = rawBio.trim().slice(0, 300);

      if (!USERNAME_REGEX.test(username)) {
        throw new Error('Username must be 3–24 characters using letters, numbers, or underscores.');
      }
      if (!displayName) {
        throw new Error('Display name is required.');
      }

      const usernameRef = doc(db, 'usernames', usernameLower);
      const existingHandle = await getDoc(usernameRef);
      if (existingHandle.exists() && existingHandle.data()?.uid !== user.uid) {
        throw new Error(`@${username} is already taken. Choose another handle.`);
      }

      const batch = writeBatch(db);
      const photoURL =
        user.photoURL && (user.photoURL.startsWith('https://') || user.photoURL.startsWith('http://'))
          ? user.photoURL
          : '';

      batch.set(usernameRef, {
        uid: user.uid,
        username,
        createdAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', user.uid), {
        uid: user.uid,
        username,
        usernameLower,
        displayName,
        bio,
        photoURL,
        theme: 'ember',
        profilePrivacy: 'public',
        lastSeenPrivacy: 'everyone',
        messagePrivacy: 'everyone',
        online: true,
        isPremium: false,
        isVerified: false,
        isSuspended: false,
        followersCount: 0,
        followingCount: 0,
        friendsCount: 0,
        giftsReceivedCount: 0,
        lastSeen: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'usersPrivate', user.uid), {
        uid: user.uid,
        email: (user.email || '').slice(0, 254),
        notificationSound: true,
        pushNotifications: true,
        readReceipts: true,
        profileVisitorsPrivacy: false,
        chatWallpaper: 'ember-grid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'wallets', user.uid), {
        uid: user.uid,
        starsBalance: 0,
        totalSent: 0,
        totalReceived: 0,
        initialDemoGranted: false,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
    },
    []
  );

  const logout = useCallback(async () => {
    if (auth.currentUser && profile) {
      await updateDoc(doc(db, 'users', auth.currentUser.uid), {
        online: false,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    await signOut(auth);
  }, [profile]);

  const deleteAccount = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    const myUid = user.uid;

    // 1. Clean up follow relationships and decrement affected peer counts safely
    try {
      const [outFollows, inFollows] = await Promise.all([
        getDocs(query(collection(db, 'follows'), where('followerId', '==', myUid))),
        getDocs(query(collection(db, 'follows'), where('targetId', '==', myUid))),
      ]);

      for (const fDoc of outFollows.docs) {
        const data = fDoc.data();
        const targetId = String(data.targetId || '');
        const wasActive = data.status === 'active';
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(fDoc.ref);
          if (!snap.exists()) return;
          if (wasActive && targetId) {
            const peerRef = doc(db, 'users', targetId);
            const peerSnap = await tx.get(peerRef);
            if (peerSnap.exists()) {
              const cur = Math.max(0, Number(peerSnap.data().followersCount || 0));
              if (cur > 0) {
                tx.update(peerRef, { followersCount: cur - 1, updatedAt: serverTimestamp() });
              }
            }
          }
          tx.delete(fDoc.ref);
        }).catch(() => {});
      }

      for (const fDoc of inFollows.docs) {
        const data = fDoc.data();
        const followerId = String(data.followerId || '');
        const wasActive = data.status === 'active';
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(fDoc.ref);
          if (!snap.exists()) return;
          if (wasActive && followerId) {
            const peerRef = doc(db, 'users', followerId);
            const peerSnap = await tx.get(peerRef);
            if (peerSnap.exists()) {
              const cur = Math.max(0, Number(peerSnap.data().followingCount || 0));
              if (cur > 0) {
                tx.update(peerRef, { followingCount: cur - 1, updatedAt: serverTimestamp() });
              }
            }
          }
          tx.delete(fDoc.ref);
        }).catch(() => {});
      }
    } catch {
      // continue cleanup
    }

    // 2. Clean up mutual friendships and decrement peer friendsCount safely
    try {
      const frSnap = await getDocs(query(collection(db, 'friendships'), where('members', 'array-contains', myUid)));
      for (const frDoc of frSnap.docs) {
        const members = (frDoc.data().members as string[]) || [];
        const peerUid = members.find((m) => m !== myUid);
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(frDoc.ref);
          if (!snap.exists()) return;
          if (peerUid) {
            const peerRef = doc(db, 'users', peerUid);
            const peerSnap = await tx.get(peerRef);
            if (peerSnap.exists()) {
              const cur = Math.max(0, Number(peerSnap.data().friendsCount || 0));
              if (cur > 0) {
                tx.update(peerRef, { friendsCount: cur - 1, updatedAt: serverTimestamp() });
              }
            }
          }
          tx.delete(frDoc.ref);
        }).catch(() => {});
      }
    } catch {
      // continue cleanup
    }

    // 3. Clean up friend requests & blocks
    try {
      const [frOut, frIn, blkOut, blkIn] = await Promise.all([
        getDocs(query(collection(db, 'friendRequests'), where('fromUid', '==', myUid))),
        getDocs(query(collection(db, 'friendRequests'), where('toUid', '==', myUid))),
        getDocs(query(collection(db, 'blocks'), where('blockerId', '==', myUid))),
        getDocs(query(collection(db, 'blocks'), where('blockedId', '==', myUid))),
      ]);
      const deletes = [...frOut.docs, ...frIn.docs, ...blkOut.docs, ...blkIn.docs];
      await Promise.all(deletes.map((d) => deleteDoc(d.ref).catch(() => {})));
    } catch {
      // continue cleanup
    }

    // 4. Delete username claim, private settings, and public user profile
    if (profile) {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'usernames', profile.usernameLower));
      batch.delete(doc(db, 'usersPrivate', myUid));
      batch.delete(doc(db, 'users', myUid));
      await batch.commit().catch(() => {});
    }
    await deleteUser(user);
  }, [profile]);

  // Ensure wallet doc exists if an older profile missed it (always starts at 0 Stars)
  useEffect(() => {
    if (!uid || !emailVerified || !profile || wallet !== null) return;
    const ensure = async () => {
      const wSnap = await getDoc(doc(db, 'wallets', uid));
      if (!wSnap.exists()) {
        await setDoc(doc(db, 'wallets', uid), {
          uid,
          starsBalance: 0,
          totalSent: 0,
          totalReceived: 0,
          initialDemoGranted: false,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    };
    void ensure();
  }, [uid, emailVerified, profile, wallet]);

  const needsEmailVerification = Boolean(firebaseUser && !firebaseUser.emailVerified);
  const needsOnboarding = Boolean(firebaseUser && firebaseUser.emailVerified && profileLoaded && !profile);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        privateSettings,
        wallet,
        authReady: authReady && (!firebaseUser || profileLoaded),
        isAdmin,
        needsOnboarding,
        needsEmailVerification,
        signInWithGoogle,
        signInEmail,
        signUpEmail,
        resetPassword,
        resendVerification,
        refreshUser,
        completeOnboarding,
        logout,
        deleteAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
