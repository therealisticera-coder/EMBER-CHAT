import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType, OWNER_EMAIL } from '../firebase/config';
import type {
  GiftCatalogItem,
  GiftCategory,
  GiftRarity,
  StarPurchaseRequest,
  UserProfile,
} from '../types';
import { DEFAULT_GIFT_CATALOG } from '../utils/giftCatalog';
import { randomId, safeUrl } from '../utils/format';
import {
  sanitizeFileName,
  uploadWithProgress,
  validateImageFile,
  validateProofFile,
} from '../utils/storageUpload';
import { ensureDirectChat, sendChatMessage } from './chat';
import { createNotification } from './notifications';

export async function seedGiftCatalogIfAdmin(adminUid?: string) {
  const batch = writeBatch(db);
  for (const item of DEFAULT_GIFT_CATALOG) {
    batch.set(
      doc(db, 'giftsCatalog', item.id),
      {
        ...item,
        imageUrl: '',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: adminUid || 'owner',
      },
      { merge: false }
    );
  }
  await batch.commit();
}

export async function uploadGiftImage(
  giftId: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<string> {
  validateImageFile(file, {
    allowGif: true,
    maxBytes: 5 * 1024 * 1024,
    label: 'Gift image',
  });

  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in as the owner admin to upload gift images.');
  }

  const idToken = await user.getIdToken();
  const formData = new FormData();
  formData.append('giftId', giftId);
  formData.append('image', file);

  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/gifts/upload-image');
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);

    xhr.upload.onprogress = (evt) => {
      if (onProgress && evt.lengthComputable && evt.total > 0) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      let data: { imageUrl?: string; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        // non-JSON response (e.g. static hosting fallback)
      }

      if (xhr.status >= 200 && xhr.status < 300 && data.imageUrl && data.imageUrl.startsWith('https://')) {
        onProgress?.(100);
        resolve(data.imageUrl);
        return;
      }

      if (data.error) {
        reject(new Error(data.error));
        return;
      }
      if (xhr.status === 404) {
        reject(
          new Error(
            'Gift upload backend route (/api/gifts/upload-image) is unavailable on this host. If deployed on static Netlify, add the matching serverless function.'
          )
        );
        return;
      }
      reject(new Error(`Gift image upload failed (HTTP ${xhr.status}).`));
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading gift image. Please try again.'));
    };

    xhr.send(formData);
  });
}

export async function createGiftCatalogItem(params: {
  id?: string;
  adminUid: string;
  name: string;
  category: GiftCategory;
  description: string;
  price: number;
  imageKey: string;
  imageUrl?: string;
  rarity: GiftRarity;
  isPremiumOnly: boolean;
  active: boolean;
}) {
  const price = Math.floor(Number(params.price));
  if (!params.name.trim()) throw new Error('Gift name is required.');
  if (!Number.isFinite(price) || price <= 0 || price > 1000000) {
    throw new Error('Gift price must be between 1 and 1,000,000 Stars.');
  }
  const id = params.id || randomId('gft');
  const cleanUrl = params.imageUrl?.trim() ? safeUrl(params.imageUrl.trim()) : '';
  if (params.imageUrl?.trim() && !cleanUrl) {
    throw new Error('Gift image URL must start with https:// or http://');
  }
  try {
    await setDoc(doc(db, 'giftsCatalog', id), {
      id,
      name: params.name.trim().slice(0, 60),
      category: params.category,
      description: params.description.trim().slice(0, 240) || 'Custom EMBER CHAT collectible gift.',
      price,
      imageKey: (params.imageKey || 'gift_box').slice(0, 64),
      imageUrl: cleanUrl,
      rarity: params.rarity,
      isPremiumOnly: params.isPremiumOnly,
      active: params.active,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: params.adminUid,
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `giftsCatalog/${id}`);
  }
}

export async function updateGiftCatalogItem(
  giftId: string,
  adminUid: string,
  updates: {
    name?: string;
    category?: GiftCategory;
    description?: string;
    price?: number;
    imageKey?: string;
    imageUrl?: string;
    rarity?: GiftRarity;
    isPremiumOnly?: boolean;
    active?: boolean;
  }
) {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
    updatedBy: adminUid,
  };
  if (updates.name !== undefined) payload.name = updates.name.trim().slice(0, 60);
  if (updates.category !== undefined) payload.category = updates.category;
  if (updates.description !== undefined) payload.description = updates.description.trim().slice(0, 240);
  if (updates.price !== undefined) {
    const price = Math.floor(Number(updates.price));
    if (!Number.isFinite(price) || price <= 0 || price > 1000000) {
      throw new Error('Gift price must be between 1 and 1,000,000 Stars.');
    }
    payload.price = price;
  }
  if (updates.imageKey !== undefined) payload.imageKey = updates.imageKey.slice(0, 64);
  if (updates.imageUrl !== undefined) payload.imageUrl = updates.imageUrl.trim() ? safeUrl(updates.imageUrl.trim()) : '';
  if (updates.rarity !== undefined) payload.rarity = updates.rarity;
  if (updates.isPremiumOnly !== undefined) payload.isPremiumOnly = updates.isPremiumOnly;
  if (updates.active !== undefined) payload.active = updates.active;

  try {
    await updateDoc(doc(db, 'giftsCatalog', giftId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `giftsCatalog/${giftId}`);
  }
}

export async function deleteGiftCatalogItem(giftId: string) {
  try {
    // Deletes only the catalog entry; historical userGifts and starTransactions stay intact.
    await deleteDoc(doc(db, 'giftsCatalog', giftId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `giftsCatalog/${giftId}`);
  }
}

export async function sendGiftTransaction(params: {
  sender: UserProfile;
  recipient: UserProfile;
  gift: GiftCatalogItem;
  message: string;
  isAnonymous: boolean;
}) {
  const giftTxId = randomId('gift');
  const debitTxId = randomId('txd');
  const creditTxId = randomId('txc');
  const note = params.message.trim().slice(0, 200);

  try {
    const result = await runTransaction(db, async (tx) => {
      const senderWalletRef = doc(db, 'wallets', params.sender.uid);
      const recipientWalletRef = doc(db, 'wallets', params.recipient.uid);
      const catalogRef = doc(db, 'giftsCatalog', params.gift.id);

      const catalogSnap = await tx.get(catalogRef);
      if (!catalogSnap.exists()) {
        throw new Error('This gift is no longer available in the catalog.');
      }
      const catalogData = catalogSnap.data();
      if (catalogData.active === false) {
        throw new Error('This gift is currently disabled and cannot be purchased.');
      }
      const catalogPrice = Number(catalogData.price);
      if (!Number.isFinite(catalogPrice) || catalogPrice <= 0) {
        throw new Error('Invalid gift price configured in database.');
      }
      if (catalogData.isPremiumOnly && !params.sender.isPremium) {
        throw new Error('This exclusive collectible requires EMBER PREMIUM.');
      }

      const senderWalletSnap = await tx.get(senderWalletRef);
      if (!senderWalletSnap.exists()) {
        throw new Error('Your Stars wallet is not ready yet.');
      }
      const currentBalance = Number(senderWalletSnap.data().starsBalance);
      const currentSent = Number(senderWalletSnap.data().totalSent || 0);
      if (currentBalance < catalogPrice) {
        throw new Error(`Insufficient Stars balance. You need ${catalogPrice.toLocaleString()} Stars.`);
      }

      const recipientWalletSnap = await tx.get(recipientWalletRef);
      const liveName = String(catalogData.name);
      const liveImageKey = String(catalogData.imageKey);
      const liveImageUrl = String(catalogData.imageUrl || '');

      // Debit sender wallet strictly by live Firestore catalog price
      tx.update(senderWalletRef, {
        starsBalance: currentBalance - catalogPrice,
        totalSent: currentSent + catalogPrice,
        updatedAt: serverTimestamp(),
      });

      // Increment recipient received counter without altering balance
      if (recipientWalletSnap.exists()) {
        tx.update(recipientWalletRef, {
          totalReceived: Number(recipientWalletSnap.data().totalReceived || 0) + 1,
          updatedAt: serverTimestamp(),
        });
      }

      // Create received gift record for profile showcase & leaderboard
      tx.set(doc(db, 'userGifts', giftTxId), {
        id: giftTxId,
        giftId: params.gift.id,
        giftName: liveName,
        imageKey: liveImageKey,
        imageUrl: liveImageUrl,
        price: catalogPrice,
        senderId: params.sender.uid,
        senderUsername: params.isAnonymous ? 'Anonymous' : params.sender.username,
        recipientId: params.recipient.uid,
        recipientUsername: params.recipient.username,
        message: note,
        isAnonymous: params.isAnonymous,
        createdAt: serverTimestamp(),
      });

      // Sender debit transaction
      tx.set(doc(db, 'starTransactions', debitTxId), {
        id: debitTxId,
        type: 'gift_sent',
        userId: params.sender.uid,
        counterpartyId: params.recipient.uid,
        giftId: params.gift.id,
        giftName: liveName,
        amount: catalogPrice,
        direction: 'debit',
        createdAt: serverTimestamp(),
      });

      // Recipient credit record (historical log)
      tx.set(doc(db, 'starTransactions', creditTxId), {
        id: creditTxId,
        type: 'gift_received',
        userId: params.recipient.uid,
        counterpartyId: params.sender.uid,
        giftId: params.gift.id,
        giftName: liveName,
        amount: catalogPrice,
        direction: 'credit',
        createdAt: serverTimestamp(),
      });

      // Increment recipient public gift counter
      tx.update(doc(db, 'users', params.recipient.uid), {
        giftsReceivedCount: increment(1),
        updatedAt: serverTimestamp(),
      });

      return { liveName, liveImageKey, liveImageUrl, catalogPrice };
    });

    // Notify recipient & drop gift bubble into DM
    await createNotification({
      recipientId: params.recipient.uid,
      actorId: params.sender.uid,
      actorName: params.isAnonymous ? 'Secret Admirer' : params.sender.displayName,
      actorUsername: params.isAnonymous ? 'anonymous' : params.sender.username,
      type: 'gift_received',
      title: `Gift Received: ${result.liveName}`,
      body: params.isAnonymous
        ? `Someone sent you ${result.liveName}!`
        : `@${params.sender.username} sent you ${result.liveName}${note ? ` — "${note}"` : ''}`,
      targetPath: 'profile',
    });

    if (params.sender.uid !== params.recipient.uid) {
      try {
        const chatId = await ensureDirectChat(params.sender, params.recipient);
        await sendChatMessage({
          chatId,
          sender: params.sender,
          peerId: params.recipient.uid,
          type: 'gift',
          text: note || `Sent ${result.liveName}`,
          giftPayload: {
            giftId: params.gift.id,
            giftName: result.liveName,
            imageKey: result.liveImageKey,
            imageUrl: result.liveImageUrl,
            price: result.catalogPrice,
          },
        });
      } catch {
        // gift transaction succeeded even if DM preview fails
      }
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Insufficient') ||
        err.message.includes('catalog') ||
        err.message.includes('disabled') ||
        err.message.includes('no longer available') ||
        err.message.includes('PREMIUM'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'userGifts');
  }
}

// --- STAR PURCHASE REQUESTS ---

export async function uploadStarProof(
  uid: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<string> {
  const mime = validateProofFile(file, 10 * 1024 * 1024);
  const safeName = sanitizeFileName(file.name, 80);
  const path = `starProofs/${uid}/${Date.now()}_${safeName}`;
  return uploadWithProgress(path, file, mime, onProgress);
}

export async function adjustUserStars(params: {
  adminUid: string;
  target: UserProfile;
  action: 'increase' | 'decrease';
  amount: number;
  reason?: string;
}): Promise<{ previousBalance: number; newBalance: number }> {
  const amount = Math.floor(Number(params.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
    throw new Error('Enter a whole number of Stars between 1 and 10,000,000.');
  }
  if (!params.adminUid) {
    throw new Error('Admin identity is missing. Please sign in again.');
  }

  const walletRef = doc(db, 'wallets', params.target.uid);
  const txId = randomId('tx_adm');
  const txRef = doc(db, 'starTransactions', txId);
  const cleanReason = (params.reason || '').trim().slice(0, 60);
  const label =
    cleanReason ||
    (params.action === 'increase' ? 'Admin Stars Added' : 'Admin Stars Deducted');

  try {
    return await runTransaction(db, async (tx) => {
      const walletSnap = await tx.get(walletRef);
      const previousBalance = walletSnap.exists()
        ? Math.max(0, Math.floor(Number(walletSnap.data().starsBalance || 0)))
        : 0;

      if (params.action === 'decrease') {
        if (previousBalance < amount) {
          throw new Error(
            `Cannot deduct ${amount.toLocaleString()} Stars. @${params.target.username} only has ${previousBalance.toLocaleString()} Stars.`
          );
        }
      }

      const newBalance =
        params.action === 'increase'
          ? previousBalance + amount
          : previousBalance - amount;

      if (newBalance < 0) {
        throw new Error('Stars balance cannot become negative.');
      }
      if (newBalance > 100000000) {
        throw new Error('Resulting balance exceeds the maximum allowed limit (100,000,000 Stars).');
      }

      if (walletSnap.exists()) {
        tx.update(walletRef, {
          starsBalance: newBalance,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(walletRef, {
          uid: params.target.uid,
          starsBalance: newBalance,
          totalSent: 0,
          totalReceived: 0,
          initialDemoGranted: false,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(txRef, {
        id: txId,
        type: 'admin_adjust',
        userId: params.target.uid,
        counterpartyId: params.adminUid,
        giftId: '',
        giftName: label,
        amount,
        direction: params.action === 'increase' ? 'credit' : 'debit',
        createdAt: serverTimestamp(),
      });

      return { previousBalance, newBalance };
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Cannot deduct') ||
        err.message.includes('negative') ||
        err.message.includes('exceeds the maximum'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `wallets/${params.target.uid}`);
  }
}

export async function submitStarPurchaseRequest(params: {
  user: UserProfile;
  requestedAmount: number;
  note: string;
  proofUrl?: string;
  proofFileName?: string;
}) {
  const amount = Math.floor(Number(params.requestedAmount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
    throw new Error('Enter a valid Star amount between 1 and 10,000,000.');
  }
  const reqId = randomId('sreq');
  const cleanProofUrl = params.proofUrl?.trim() ? safeUrl(params.proofUrl.trim()) : '';

  try {
    await setDoc(doc(db, 'starPurchaseRequests', reqId), {
      id: reqId,
      userId: params.user.uid,
      username: params.user.username.slice(0, 30),
      displayName: params.user.displayName.slice(0, 60),
      photoURL: params.user.photoURL ? safeUrl(params.user.photoURL) : '',
      requestedAmount: amount,
      approvedAmount: 0,
      note: params.note.trim().slice(0, 500),
      proofUrl: cleanProofUrl,
      proofFileName: (params.proofFileName || '').slice(0, 180),
      status: 'pending',
      reviewedBy: '',
      reviewNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      reviewedAt: null,
    });

    // Notify owner admin account via direct username lookup (no users list query)
    try {
      const ownerSnap = await getDoc(doc(db, 'usernames', 'teamember'));
      if (ownerSnap.exists()) {
        const ownerUid = String(ownerSnap.data()?.uid || '');
        if (ownerUid) {
          await createNotification({
            recipientId: ownerUid,
            actorId: params.user.uid,
            actorName: params.user.displayName,
            actorUsername: params.user.username,
            type: 'star_request',
            title: 'New Star Purchase Request',
            body: `@${params.user.username} requested ${amount.toLocaleString()} Stars.`,
            targetPath: 'admin',
          });
        }
      }
      // Fallback: ignore silently if owner handle differs (admin still sees live count)
      void OWNER_EMAIL;
    } catch {
      // non-fatal notification
    }

    return reqId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `starPurchaseRequests/${reqId}`);
  }
}

export async function approveStarPurchaseRequest(params: {
  request: StarPurchaseRequest;
  adminUid: string;
  creditAmount: number;
  reviewNote: string;
}) {
  const credit = Math.floor(Number(params.creditAmount));
  if (!Number.isFinite(credit) || credit <= 0 || credit > 10000000) {
    throw new Error('Credit amount must be a positive integer.');
  }
  const reqRef = doc(db, 'starPurchaseRequests', params.request.id);
  const walletRef = doc(db, 'wallets', params.request.userId);
  const txId = `txp_${params.request.id}`;
  const txRef = doc(db, 'starTransactions', txId);

  try {
    await runTransaction(db, async (tx) => {
      const [reqSnap, walletSnap] = await Promise.all([tx.get(reqRef), tx.get(walletRef)]);
      if (!reqSnap.exists()) {
        throw new Error('Purchase request no longer exists.');
      }
      if (reqSnap.data().status !== 'pending') {
        throw new Error('This request has already been reviewed.');
      }

      if (walletSnap.exists()) {
        tx.update(walletRef, {
          starsBalance: Number(walletSnap.data().starsBalance || 0) + credit,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(walletRef, {
          uid: params.request.userId,
          starsBalance: credit,
          totalSent: 0,
          totalReceived: 0,
          initialDemoGranted: false,
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(reqRef, {
        status: 'approved',
        approvedAmount: credit,
        reviewedBy: params.adminUid,
        reviewNote: params.reviewNote.trim().slice(0, 300),
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        id: txId,
        type: 'star_purchase',
        userId: params.request.userId,
        counterpartyId: params.adminUid,
        giftId: '',
        giftName:
          credit === params.request.requestedAmount
            ? 'Star Purchase Approved'
            : `Star Purchase Approved (${credit.toLocaleString()} credited)`,
        amount: credit,
        direction: 'credit',
        createdAt: serverTimestamp(),
      });
    });

    await createNotification({
      recipientId: params.request.userId,
      actorId: params.adminUid,
      actorName: 'TEAM EMBER',
      actorUsername: 'TEAMEMBER',
      type: 'star_approved',
      title: 'Star Purchase Approved',
      body: `${credit.toLocaleString()} Stars have been credited to your wallet.${
        params.reviewNote.trim() ? ` Note: ${params.reviewNote.trim()}` : ''
      }`,
      targetPath: 'stars',
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('already been reviewed') || err.message.includes('no longer exists'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `starPurchaseRequests/${params.request.id}`);
  }
}

export async function rejectStarPurchaseRequest(params: {
  request: StarPurchaseRequest;
  adminUid: string;
  reviewNote: string;
}) {
  const reqRef = doc(db, 'starPurchaseRequests', params.request.id);
  try {
    await runTransaction(db, async (tx) => {
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) throw new Error('Purchase request no longer exists.');
      if (reqSnap.data().status !== 'pending') {
        throw new Error('This request has already been reviewed.');
      }
      tx.update(reqRef, {
        status: 'rejected',
        reviewedBy: params.adminUid,
        reviewNote: params.reviewNote.trim().slice(0, 300),
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await createNotification({
      recipientId: params.request.userId,
      actorId: params.adminUid,
      actorName: 'TEAM EMBER',
      actorUsername: 'TEAMEMBER',
      type: 'star_rejected',
      title: 'Star Purchase Rejected',
      body: params.reviewNote.trim()
        ? `Your request for ${params.request.requestedAmount.toLocaleString()} Stars was declined: ${params.reviewNote.trim()}`
        : `Your request for ${params.request.requestedAmount.toLocaleString()} Stars was declined by @TEAMEMBER.`,
      targetPath: 'stars',
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('already been reviewed') || err.message.includes('no longer exists'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `starPurchaseRequests/${params.request.id}`);
  }
}
