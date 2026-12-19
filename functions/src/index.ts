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

export const approveStarPurchaseRequest = onCall(async (request) => {
  await assertOwner(request.auth?.uid, request.auth?.token.email, request.auth?.token.email_verified);
  const requestId = String(request.data?.requestId || '');
  const creditAmount = Math.floor(Number(request.data?.creditAmount || 0));
  const reviewNote = String(request.data?.reviewNote || '').slice(0, 300);
  if (!requestId || creditAmount <= 0 || creditAmount > 10000000) {
    throw new HttpsError('invalid-argument', 'Invalid requestId or creditAmount.');
  }
  await db.runTransaction(async (tx) => {
    const reqRef = db.doc(`starPurchaseRequests/${requestId}`);
    const reqSnap = await tx.get(reqRef);
    if (!reqSnap.exists) throw new HttpsError('not-found', 'Purchase request not found.');
    const reqData = reqSnap.data()!;
    if (reqData.status !== 'pending') {
      throw new HttpsError('failed-precondition', 'This purchase request has already been processed.');
    }
    const targetUid = String(reqData.userId);
    const walletRef = db.doc(`wallets/${targetUid}`);
    const walletSnap = await tx.get(walletRef);
    if (!walletSnap.exists) {
      tx.set(walletRef, {
        uid: targetUid,
        starsBalance: creditAmount,
        totalSent: 0,
        totalReceived: 0,
        initialDemoGranted: false,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      tx.update(walletRef, {
        starsBalance: Number(walletSnap.data()!.starsBalance || 0) + creditAmount,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    tx.update(reqRef, {
      status: 'approved',
      approvedAmount: creditAmount,
      reviewedBy: request.auth!.uid,
      reviewNote,
      reviewedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    const txRef = db.doc(`starTransactions/txp_${requestId}`);
    tx.set(txRef, {
      id: `txp_${requestId}`,
      type: 'star_purchase',
      userId: targetUid,
      counterpartyId: request.auth!.uid,
      giftId: '',
      giftName: 'Star Purchase Approved',
      amount: creditAmount,
      direction: 'credit',
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { ok: true, requestId, creditAmount };
});

export const rejectStarPurchaseRequest = onCall(async (request) => {
  await assertOwner(request.auth?.uid, request.auth?.token.email, request.auth?.token.email_verified);
  const requestId = String(request.data?.requestId || '');
  const reviewNote = String(request.data?.reviewNote || '').slice(0, 300);
  if (!requestId) throw new HttpsError('invalid-argument', 'Missing requestId.');
  await db.runTransaction(async (tx) => {
    const reqRef = db.doc(`starPurchaseRequests/${requestId}`);
    const reqSnap = await tx.get(reqRef);
    if (!reqSnap.exists) throw new HttpsError('not-found', 'Purchase request not found.');
    if (reqSnap.data()!.status !== 'pending') {
      throw new HttpsError('failed-precondition', 'Request has already been reviewed.');
    }
    tx.update(reqRef, {
      status: 'rejected',
      reviewedBy: request.auth!.uid,
      reviewNote,
      reviewedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return { ok: true, requestId };
});

export const suspendUser = onCall(async (request) => {
  await assertOwner(request.auth?.uid, request.auth?.token.email, request.auth?.token.email_verified);
  const targetUid = String(request.data?.uid || '');
  const reason = String(request.data?.reason || '').slice(0, 240);
  if (!targetUid || targetUid === request.auth!.uid) {
    throw new HttpsError('invalid-argument', 'Cannot suspend this account.');
  }
  await db.doc(`users/${targetUid}`).update({
    isSuspended: true,
    online: false,
    suspendedAt: FieldValue.serverTimestamp(),
    suspensionReason: reason,
    updatedAt: FieldValue.serverTimestamp(),
  });
  await getAuth().updateUser(targetUid, { disabled: true });
  await getAuth().revokeRefreshTokens(targetUid);
  return { ok: true, uid: targetUid };
});

export const restoreUser = onCall(async (request) => {
  await assertOwner(request.auth?.uid, request.auth?.token.email, request.auth?.token.email_verified);
  const targetUid = String(request.data?.uid || '');
  if (!targetUid) throw new HttpsError('invalid-argument', 'Missing target uid.');
  await db.doc(`users/${targetUid}`).update({
    isSuspended: false,
    suspensionReason: '',
    updatedAt: FieldValue.serverTimestamp(),
  });
  await getAuth().updateUser(targetUid, { disabled: false });
  return { ok: true, uid: targetUid };
});

export const upsertGift = onCall(async (request) => {
  await assertOwner(request.auth?.uid, request.auth?.token.email, request.auth?.token.email_verified);
  const { id, name, category, description, price, imageKey, imageUrl, rarity, isPremiumOnly, active } = request.data || {};
  const giftId = String(id || '').trim();
  const cleanPrice = Math.floor(Number(price || 0));
  if (!giftId || !name || cleanPrice <= 0 || cleanPrice > 1000000) {
    throw new HttpsError('invalid-argument', 'Invalid gift fields.');
  }
  const ref = db.doc(`giftsCatalog/${giftId}`);
  const snap = await ref.get();
  await ref.set(
    {
      id: giftId,
      name: String(name).slice(0, 60),
      category: ['classic', 'luxury', 'chill_flames', 'exclusive'].includes(category) ? category : 'classic',
      description: String(description || '').slice(0, 240),
      price: cleanPrice,
      imageKey: String(imageKey || 'gift_box').slice(0, 64),
      imageUrl: String(imageUrl || '').slice(0, 2000),
      rarity: ['common', 'rare', 'epic', 'legendary'].includes(rarity) ? rarity : 'common',
      isPremiumOnly: Boolean(isPremiumOnly),
      active: active !== false,
      createdAt: snap.exists ? snap.data()!.createdAt : FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: request.auth!.uid,
    },
    { merge: true }
  );
  return { ok: true, id: giftId };
});

export const deleteGift = onCall(async (request) => {
  await assertOwner(request.auth?.uid, request.auth?.token.email, request.auth?.token.email_verified);
  const giftId = String(request.data?.id || '').trim();
  if (!giftId) throw new HttpsError('invalid-argument', 'Missing gift id.');
  await db.doc(`giftsCatalog/${giftId}`).delete();
  return { ok: true, id: giftId };
});
