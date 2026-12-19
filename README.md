# EMBER CHAT — by TEAM EMBER

A futuristic dark social messaging platform built with **React**, **TypeScript**, **Tailwind CSS**, **Firebase Authentication**, **Cloud Firestore**, **Firebase Storage**, **WebRTC**, and **Netlify** deployment configs.

## Features Included
- **Authentication**: Google Sign-In, Email/Password sign-up/login, password reset, email verification gate, unique `@username` onboarding, protected routes, and account deletion.
- **Profiles**: Display name, unique handle, bio, profile picture, online/last-seen status, follower/following/friend counters, received gifts showcase, custom profile themes, and public channels.
- **Separate Social Graph**: Follow/unfollow (with private follow request approval) completely separated from friend requests, friendships, friend removal, blocking, and reporting.
- **Real-Time Messaging**: Text, emoji, image, video, voice note, document uploads, replies, forwarding, edits, reactions, pinning, read receipts, typing indicators, wallpapers, call history, and all 7 deletion options (delete for me, unsend for all, clear chat, delete conversation, multi-select delete, select all delete, one-click clear history).
- **Stars & Gifts (DEMO STARS)**: 3-column dark marketplace featuring 12 collectible gifts, atomic Firestore transactions checked against catalog prices, leaderboard, and immutable transaction history. No real-money payments.
- **WebRTC Calling**: One-to-one audio and video calling with Firestore signaling, incoming/outgoing screens, mute/camera toggles, switch camera, duration timer, missed call alerts, and call history.
- **Groups & Channels**: Multi-member groups with owner/admin roles, mentions, pins, and reactions; public/private broadcast channels with unique usernames and subscriber counts.
- **EMBER PREMIUM & EMBER VERIFIED**: Separate dedicated request pages contacting `@TEAMEMBER`. Verification is strictly an independent TEAM EMBER badge.
- **Owner Admin Console**: Protected by verified Firestore admin rules (`therealisticera@gmail.com` or `admins/{uid}` document). Manage users, suspend/restore, approve/reject Premium & Verified requests, review reports, sync the 12-gift catalog, grant DEMO STARS, and moderate groups/channels.

## External Configuration Notes
1. **Email/Password Auth**: Google Sign-In is enabled automatically. To allow Email/Password logins, enable **Email/Password** in Firebase Console → Authentication → Sign-in method.
2. **Firebase Storage**: Deploy `storage.rules` and ensure Storage is initialized in Firebase Console for chat image/video/voice/document uploads.
3. **WebRTC TURN Server**: Public Google STUN servers are configured by default. For strict corporate/NAT networks, set `VITE_TURN_URL`, `VITE_TURN_USERNAME`, and `VITE_TURN_CREDENTIAL` in `.env` (or Netlify environment variables).
4. **Cloud Functions (Optional Production Hardening)**: Source code lives in `functions/src/index.ts`. Deploy on a Firebase Blaze project with `firebase deploy --only functions`.
5. **Initial Gift Catalog**: Sign in as the authorized owner account, open **Admin Console → Gifts**, and click **Sync / Publish Official 12-Gift Catalog**.

## Netlify Deployment
1. Push the project to GitHub and import into Netlify.
2. Build command: `npm run build` · Publish directory: `dist`.
3. `netlify.toml` and `public/_redirects` handle SPA routing automatically.
