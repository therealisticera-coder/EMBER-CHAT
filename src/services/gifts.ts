import {
  doc,
  increment,
  runTransaction,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import type { GiftCatalogItem, UserProfile } from '../types';
import { DEFAULT_GIFT_CATALOG } from '../utils/giftCatalog';
import { randomId } from '../utils/format';
import { ensureDirectChat, sendChatMessage } from './chat';
import { createNotification } from './notifications';

export async function seedGiftCatalogIfAdmin() {
  const batch = writeBatch(db);
  for (const item of DEFAULT_GIFT_CATALOG) {
    batch.set(doc(db, 'giftsCatalog', item.id), {
      ...item,
      active: true,
      createdAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

export async function sendGiftTransaction(params: {
  sender: UserProfile;
  recipient: UserProfile;
  gift: GiftCatalogItem | (Omit<GiftCatalogItem, 'createdAt' | 'active'>);
  message: string;
  isAnonymous: boolean;
}) {
  const giftTxId = randomId('gift');
  const debitTxId = randomId('txd');
  const creditTxId = randomId('txc');
  const note = params.message.trim().slice(0, 200);

  try {
    await runTransaction(db, async (tx) => {
      const senderWalletRef = doc(db, 'wallets', params.sender.uid);
      const recipientWalletRef = doc(db, 'wallets', params.recipient.uid);
      const catalogRef = doc(db, 'giftsCatalog', params.gift.id);

      const catalogSnap = await tx.get(catalogRef);
      if (!catalogSnap.exists()) {
        throw new Error('This gift catalog item has not been initialized in Firestore yet. Ask @TEAMEMBER to publish the catalog from the Admin Dashboard.');
      }
      const catalogPrice = Number(catalogSnap.data().price);
      if (catalogSnap.data().isPremiumOnly && !params.sender.isPremium) {
        throw new Error('This exclusive collectible requires EMBER PREMIUM.');
      }

      const senderWalletSnap = await tx.get(senderWalletRef);
      if (!senderWalletSnap.exists()) {
        throw new Error('Your DEMO STARS wallet is not ready yet.');
      }
      const currentBalance = Number(senderWalletSnap.data().starsBalance);
      const currentSent = Number(senderWalletSnap.data().totalSent || 0);
      if (currentBalance < catalogPrice) {
        throw new Error(`Insufficient DEMO STARS balance. You need ${catalogPrice} stars.`);
      }

      const recipientWalletSnap = await tx.get(recipientWalletRef);

      // Debit sender wallet strictly by catalog price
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
        giftName: String(catalogSnap.data().name),
        imageKey: String(catalogSnap.data().imageKey),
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
        giftName: String(catalogSnap.data().name),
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
        giftName: String(catalogSnap.data().name),
        amount: catalogPrice,
        direction: 'credit',
        createdAt: serverTimestamp(),
      });

      // Increment recipient public gift counter
      tx.update(doc(db, 'users', params.recipient.uid), {
        giftsReceivedCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    });

    // Notify recipient & drop gift bubble into DM
    await createNotification({
      recipientId: params.recipient.uid,
      actorId: params.sender.uid,
      actorName: params.isAnonymous ? 'Secret Admirer' : params.sender.displayName,
      actorUsername: params.isAnonymous ? 'anonymous' : params.sender.username,
      type: 'gift_received',
      title: `Gift Received: ${params.gift.name}`,
      body: params.isAnonymous
        ? `Someone sent you ${params.gift.name}!`
        : `@${params.sender.username} sent you ${params.gift.name}${note ? ` — "${note}"` : ''}`,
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
          text: note || `Sent ${params.gift.name}`,
          giftPayload: {
            giftId: params.gift.id,
            giftName: params.gift.name,
            imageKey: params.gift.imageKey,
            price: params.gift.price,
          },
        });
      } catch {
        // gift transaction succeeded even if DM preview fails
      }
    }
  } catch (err) {
    if (err instanceof Error && (err.message.includes('Insufficient') || err.message.includes('catalog') || err.message.includes('PREMIUM'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'userGifts');
  }
}
