# EMBER CHAT Security Specification (Payload-First TDD)

## Core Data Invariants
1. **PII Isolation**: User email addresses and private preferences reside solely in `usersPrivate/{uid}`, readable/writable only by the owning user or an authorized owner admin.
2. **No Self-Elevation**: Regular users can NEVER set or alter `isPremium`, `isVerified`, `isSuspended`, or create documents in `admins/{uid}`.
3. **Demo Stars Integrity**: Regular users can create their `wallets/{uid}` exactly once with `starsBalance == 5000` (DEMO STARS). Subsequent balance changes by the owner may ONLY strictly decrease `starsBalance` with a matching increase in `totalSent`. Only an authorized admin can grant/mint demo credits.
4. **Separate Social Edges**: Follow edges (`follows/{id}`) and Friend edges (`friendships/{id}`, `friendRequests/{id}`) are stored and validated separately.
5. **Private Chat Boundaries**: Only participants listed in `chats/{chatId}.participants` may read or write messages in that DM. Unsend requires `senderId == request.auth.uid` (or admin).
6. **Group/Channel Authorization**: Group messages require active membership in `groups/{groupId}/members/{uid}`. Channel posts require `owner` or `admin` role in `channels/{channelId}/subscribers/{uid}`.
7. **Owner Admin Guard**: Admin access verifies `request.auth.token.email == 'therealisticera@gmail.com' && request.auth.token.email_verified == true` OR presence in server-only `admins/{request.auth.uid}`.

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Verify**: User updates `users/{uid}` with `{ isVerified: true }`.
2. **Self-Premium**: User updates `users/{uid}` with `{ isPremium: true }`.
3. **Balance Minting**: User updates `wallets/{uid}` with `{ starsBalance: 999999 }`.
4. **Initial Wallet Cheat**: User creates `wallets/{uid}` with `{ starsBalance: 500000 }`.
5. **PII Read**: User A attempts `get` on `usersPrivate/{userB}`.
6. **Admin Spoof**: User writes to `admins/{uid}`.
7. **Shadow Field Injection**: User creates `users/{uid}` with extra field `{ role: "owner" }`.
8. **Foreign Message Unsend**: User B sets `unsent: true` on a message where `senderId == userA`.
9. **Unauthorized Chat Read**: User C attempts to list `chats/{chatAB}/messages`.
10. **Fake Gift Price**: User A sends a `userGifts` doc with `price: 0` for a 500-star catalog gift.
11. **Status Request Auto-Approve**: User A updates `premiumRequests/{uidA}` with `{ status: "approved" }`.
12. **Timestamp Spoofing**: User A creates a message with `createdAt` set to a forged past date instead of `request.time`.
