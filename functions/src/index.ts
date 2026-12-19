import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

initializeApp();
const db = getFirestore();
const OWNER_EMAIL = 'therealisticera@gmail.com';

async function assertOwner(uid?: string, email?: string, emailVerified?: boolean) {
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (email === OWNER_EMAIL && emailVerified) return;
  const adminDoc = await db.doc(`admins/${uid}`).get();
  if (!adminDoc.exists) {
    throw new HttpsError('permission-denied', 'Authorized @TEAMEMBER owner only.');
  }
}

export const assignOwnerClaim = onCall(async (request) => {
  await assertOwner(request.auth?.uid, request.auth?.token.email, request.auth?.token.email_verified);
  const targetUid = String(request.data?.uid || '');
  if (!targetUid) throw new HttpsError('invalid-argument', 'Missing target uid.');
  await getAuth().setCustomUserClaims(targetUid, { admin: true, owner: true });
  await db.doc(`admins/${targetUid}`).set({ grantedAt: FieldValue.serverTimestamp() });
  return { ok: true, uid: targetUid };
});

export const reviewBadgeRequest = onCall(async (request) => {
  await assertOwner(request.auth?.uid, request.auth?.token.email, request.auth?.token.email_verified);
  const { kind, targetUid, decision, reviewNote } = request.data || {};
  if (!['premium', 'verified'].includes(kind) || !['approved', 'rejected'].includes(decision) || !targetUid) {
    throw new HttpsError('invalid-argument', 'Invalid request payload.');
  }
  const col = kind === 'premium' ? 'premiumRequests' : 'verificationRequests';
  const batch = db.batch();
  batch.update(db.doc(`${col}/${targetUid}`), {
    status: decision,
    reviewedBy: request.auth!.uid,
    reviewNote: String(reviewNote || '').slice(0, 300),
    updatedAt: FieldValue.serverTimestamp(),
  });
  batch.update(db.doc(`users/${targetUid}`), {
    [kind === 'premium' ? 'isPremium' : 'isVerified']: decision === 'approved',
    updatedAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { ok: true };
});

export const grantDemoStars = onCall(async (request) => {
  await assertOwner(request.auth?.uid, request.auth?.token.email, request.auth?.token.email_verified);
  const targetUid = String(request.data?.uid || '');
  const amount = Math.floor(Number(request.data?.amount || 0));
  if (!targetUid || amount <= 0 || amount > 1000000) {
    throw new HttpsError('invalid-argument', 'Invalid uid or amount.');
  }
  await db.runTransaction(async (tx) => {
    const walletRef = db.doc(`wallets/${targetUid}`);
    const snap = await tx.get(walletRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Wallet not found.');
    tx.update(walletRef, {
      starsBalance: Number(snap.data()!.starsBalance) + amount,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return { ok: true };
});
