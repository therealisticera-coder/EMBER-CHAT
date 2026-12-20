import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  Archive,
  ArrowLeft,
  Check,
  CheckCheck,
  CheckSquare,
  CornerUpLeft,
  Edit2,
  Eraser,
  Forward,
  History,
  MessageCircle,
  Mic,
  MoreVertical,
  Paperclip,
  Phone,
  Pin,
  Plus,
  Search,
  Send,
  Smile,
  Square,
  Trash2,
  Undo2,
  Video,
  X,
} from 'lucide-react';
import { db } from '../firebase/config';
import { Avatar, UserBadges } from '../components/Avatar';
import { ChatAttachment } from '../components/ChatAttachment';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GiftVisual } from '../components/GiftVisual';
import { useAuth } from '../contexts/AuthContext';
import { useCall } from '../contexts/CallContext';
import { useToast } from '../contexts/ToastContext';
import { useNow, usePresenceMap, useUserProfilesByIds } from '../hooks/usePresence';
import {
  clearChatHistoryForUser,
  deleteEntireConversationForUser,
  deleteMessageForMe,
  deleteMultipleMessagesForMe,
  editChatMessage,
  ensureDirectChat,
  markMessagesRead,
  sendChatMessage,
  setChatMetaFlag,
  toggleMessageReaction,
  togglePinMessage,
  unsendMessageForEveryone,
  uploadChatAttachment,
} from '../services/chat';
import type {
  CallRecord,
  ChatMessage,
  ChatMeta,
  DirectChat,
  Friendship,
  UserProfile,
  WallpaperId,
} from '../types';
import { ATTACHMENT_ACCEPT } from '../utils/attachments';
import {
  extractErrorMessage,
  formatDuration,
  formatRelativeTime,
  formatTime,
  safeUrl,
  tsToMs,
} from '../utils/format';
import {
  canViewPresence,
  formatLastSeenStatus,
  isPresenceActive,
} from '../utils/presence';

const QUICK_EMOJIS = ['🔥', '❤️', '😂', '👍', '😮', '🎉', '✨', '💯', '🚀', '😎', '🙏', '💎'];
const REACTIONS = ['🔥', '❤️', '😂', '👍', '😮'];

const WALLPAPERS: { id: WallpaperId; label: string; cls: string }[] = [
  { id: 'ember-grid', label: 'Ember Grid', cls: 'wallpaper-ember-grid' },
  { id: 'obsidian', label: 'Pure Obsidian', cls: 'wallpaper-obsidian' },
  { id: 'carbon', label: 'Carbon Dots', cls: 'wallpaper-carbon' },
  { id: 'crimson-mist', label: 'Crimson Mist', cls: 'wallpaper-crimson-mist' },
];

interface ChatsPageProps {
  initialChatId?: string | null;
  initialPeerUid?: string | null;
  onClearInitial?: () => void;
  onViewProfile?: (user: UserProfile) => void;
}

export function ChatsPage({ initialChatId, initialPeerUid, onClearInitial, onViewProfile }: ChatsPageProps) {
  const { profile, authReady, isAdmin } = useAuth();
  const { startCall } = useCall();
  const { showToast } = useToast();
  const uid = profile?.uid || '';
  const nowMs = useNow(30_000);

  const [chats, setChats] = useState<DirectChat[]>([]);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [metas, setMetas] = useState<Record<string, ChatMeta>>({});
  const [peerMetas, setPeerMetas] = useState<Record<string, ChatMeta>>({});
  const [calls, setCalls] = useState<CallRecord[]>([]);

  const [selectedChatId, setSelectedChatId] = useState<string | null>(initialChatId || null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatSearch, setChatSearch] = useState('');
  const [msgSearch, setMsgSearch] = useState('');
  const [showMsgSearch, setShowMsgSearch] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [showNewChat, setShowNewChat] = useState(false);
  const [showCallHistory, setShowCallHistory] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<ChatMessage | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [activeMsgMenu, setActiveMsgMenu] = useState<string | null>(null);

  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const typingTimerRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Sync external initialChatId
  useEffect(() => {
    if (initialChatId) {
      setSelectedChatId(initialChatId);
      onClearInitial?.();
    }
  }, [initialChatId, onClearInitial]);

  // Friends list (used with existing chat peers; avoids enumerating unrelated users)
  useEffect(() => {
    if (!authReady || !uid) return;
    return onSnapshot(
      query(collection(db, 'friendships'), where('members', 'array-contains', uid), limit(100)),
      (snap) => {
        setFriendships(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Friendship, 'id'>) })));
      },
      () => {}
    );
  }, [authReady, uid]);

  // Direct chats list
  useEffect(() => {
    if (!authReady || !uid) return;
    const q = query(
      collection(db, 'chats'),
      where('participants', 'array-contains', uid),
      limit(50)
    );
    return onSnapshot(q, (snap) => {
      const list = snap.docs
        .map((d) => d.data() as DirectChat)
        .sort((a, b) => tsToMs(b.lastMessageAt) - tsToMs(a.lastMessageAt));
      setChats(list);
    });
  }, [authReady, uid]);

  // Call history
  useEffect(() => {
    if (!authReady || !uid) return;
    const qCaller = query(collection(db, 'calls'), where('callerId', '==', uid), limit(20));
    const qCallee = query(collection(db, 'calls'), where('calleeId', '==', uid), limit(20));
    let out: CallRecord[] = [];
    let inc: CallRecord[] = [];
    const merge = () => {
      const map = new Map<string, CallRecord>();
      [...out, ...inc].forEach((c) => map.set(c.id, c));
      setCalls(Array.from(map.values()).sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt)));
    };
    const u1 = onSnapshot(qCaller, (s) => { out = s.docs.map((d) => d.data() as CallRecord); merge(); }, () => {});
    const u2 = onSnapshot(qCallee, (s) => { inc = s.docs.map((d) => d.data() as CallRecord); merge(); }, () => {});
    return () => { u1(); u2(); };
  }, [authReady, uid]);

  // Per-chat meta listeners for visible chats
  useEffect(() => {
    if (!authReady || !uid || chats.length === 0) return;
    const unsubs = chats.slice(0, 25).map((chat) => {
      const peerId = chat.participants.find((p) => p !== uid) || '';
      const uMe = onSnapshot(doc(db, 'chats', chat.id, 'meta', uid), (snap) => {
        if (snap.exists()) {
          setMetas((prev) => ({ ...prev, [chat.id]: snap.data() as ChatMeta }));
        }
      }, () => {});
      const uPeer = peerId
        ? onSnapshot(doc(db, 'chats', chat.id, 'meta', peerId), (snap) => {
            if (snap.exists()) {
              setPeerMetas((prev) => ({ ...prev, [chat.id]: snap.data() as ChatMeta }));
            }
          }, () => {})
        : () => {};
      return () => { uMe(); uPeer(); };
    });
    return () => unsubs.forEach((u) => u());
  }, [authReady, uid, chats.map((c) => c.id).join(',')]);

  // Active chat messages
  useEffect(() => {
    if (!authReady || !uid || !selectedChatId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'chats', selectedChatId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(200)
    );
    return onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => d.data() as ChatMessage);
      setMessages(list);
      void markMessagesRead(selectedChatId, list, uid);
    }, (err) => {
      console.error('Messages listener error:', err);
    });
  }, [authReady, uid, selectedChatId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedChatId]);

  const friendIds = useMemo(
    () => new Set(friendships.map((f) => (f.uidA === uid ? f.uidB : f.uidA))),
    [friendships, uid]
  );

  const knownPeerUids = useMemo(() => {
    const ids = new Set<string>();
    chats.forEach((c) => {
      const p = c.participants.find((id) => id !== uid);
      if (p) ids.add(p);
    });
    friendIds.forEach((id) => ids.add(id));
    if (initialPeerUid && initialPeerUid !== uid) ids.add(initialPeerUid);
    return Array.from(ids);
  }, [chats, friendIds, initialPeerUid, uid]);

  const userMap = useUserProfilesByIds(knownPeerUids, authReady && Boolean(uid));
  const presenceMap = usePresenceMap(knownPeerUids, authReady && Boolean(uid));
  const knownPeers = useMemo(() => Array.from(userMap.values()), [userMap]);

  const selectedChat = chats.find((c) => c.id === selectedChatId) || null;
  const activePeerId =
    selectedChat?.participants.find((p) => p !== uid) || initialPeerUid || '';
  const activePeer = userMap.get(activePeerId) || null;
  const activePeerPresence = activePeerId ? presenceMap[activePeerId] : null;
  const activePeerCanView = canViewPresence({
    viewerUid: uid,
    isAdmin,
    targetUid: activePeerId,
    presence: activePeerPresence,
    isFriend: friendIds.has(activePeerId),
  });
  const activePeerStatusText = activePeerCanView
    ? formatLastSeenStatus(activePeerPresence, nowMs)
    : '';
  const activeMeta = selectedChatId ? metas[selectedChatId] : undefined;
  const activePeerMeta = selectedChatId ? peerMetas[selectedChatId] : undefined;

  const visibleChats = useMemo(() => {
    return chats
      .filter((c) => {
        const m = metas[c.id];
        if (m?.hiddenFromList) return false;
        if (showArchived ? !m?.archived : Boolean(m?.archived)) return false;
        if (!chatSearch.trim()) return true;
        const pId = c.participants.find((p) => p !== uid) || '';
        const peer = userMap.get(pId);
        const q = chatSearch.trim().toLowerCase().replace(/^@/, '');
        return (
          peer?.displayName.toLowerCase().includes(q) ||
          peer?.usernameLower.includes(q) ||
          c.lastMessageText.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const pinA = metas[a.id]?.pinned ? 1 : 0;
        const pinB = metas[b.id]?.pinned ? 1 : 0;
        if (pinA !== pinB) return pinB - pinA;
        return tsToMs(b.lastMessageAt) - tsToMs(a.lastMessageAt);
      });
  }, [chats, metas, showArchived, chatSearch, uid, userMap]);

  const visibleMessages = useMemo(() => {
    const cutoff = activeMeta?.clearedAtMs || 0;
    return messages.filter((m) => {
      if (m.deletedFor?.includes(uid)) return false;
      if (cutoff > 0 && tsToMs(m.createdAt) <= cutoff) return false;
      if (msgSearch.trim()) {
        return m.text.toLowerCase().includes(msgSearch.trim().toLowerCase());
      }
      return true;
    });
  }, [messages, activeMeta?.clearedAtMs, uid, msgSearch]);

  const pinnedMessages = useMemo(
    () => visibleMessages.filter((m) => m.pinned && !m.unsent),
    [visibleMessages]
  );

  const wallpaperCls =
    WALLPAPERS.find((w) => w.id === (activeMeta?.wallpaper || 'ember-grid'))?.cls ||
    'wallpaper-ember-grid';

  const handleTypingChange = (val: string) => {
    setDraft(val);
    if (!selectedChatId || !uid) return;
    if (!typingTimerRef.current) {
      void setChatMetaFlag(selectedChatId, uid, { isTyping: true });
    } else {
      window.clearTimeout(typingTimerRef.current);
    }
    typingTimerRef.current = window.setTimeout(() => {
      typingTimerRef.current = null;
      void setChatMetaFlag(selectedChatId, uid, { isTyping: false });
    }, 1800);
  };

  const handleSend = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!profile || !selectedChatId || !activePeerId) return;
    const text = draft.trim();
    if (!text) return;

    try {
      if (editingMsg) {
        await editChatMessage(selectedChatId, editingMsg.id, text);
        setEditingMsg(null);
        setDraft('');
        showToast('Message edited.', 'success');
        return;
      }
      const isOnlyEmoji = text.length <= 8 && !/[a-zA-Z0-9]/.test(text);
      setDraft('');
      setShowEmojiPicker(false);
      await sendChatMessage({
        chatId: selectedChatId,
        sender: profile,
        peerId: activePeerId,
        type: isOnlyEmoji ? 'emoji' : 'text',
        text,
        replyTo,
      });
      setReplyTo(null);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !profile || !selectedChatId || !activePeerId) return;
    e.target.value = '';
    setUploading(true);
    setUploadProgress(0);
    try {
      const uploaded = await uploadChatAttachment({
        scope: 'dm',
        contextId: selectedChatId,
        file,
        onProgress: (pct) => setUploadProgress(pct),
      });

      await sendChatMessage({
        chatId: selectedChatId,
        sender: profile,
        peerId: activePeerId,
        type: uploaded.category,
        text: draft.trim(),
        mediaUrl: uploaded.url,
        fileName: uploaded.fileName,
        fileSize: uploaded.fileSize,
        fileType: uploaded.fileType,
        mediaPublicId: uploaded.publicId,
        mediaResourceType: uploaded.resourceType,
      });
      setDraft('');
      showToast(
        uploaded.category === 'document'
          ? 'Document sent.'
          : uploaded.category === 'voice'
          ? 'Audio sent.'
          : uploaded.category === 'video'
          ? 'Video sent.'
          : 'Image sent.',
        'success'
      );
    } catch (err) {
      showToast(`Upload failed: ${extractErrorMessage(err)}`, 'error');
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  };

  const handleVoiceToggle = async () => {
    if (!profile || !selectedChatId || !activePeerId) return;
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordedChunksRef.current = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, { type: 'audio/webm' });
        const file = new File([blob], `voice_${Date.now()}.webm`, { type: 'audio/webm' });
        setUploading(true);
        setUploadProgress(0);
        try {
          const uploaded = await uploadChatAttachment({
            scope: 'dm',
            contextId: selectedChatId,
            file,
            onProgress: (pct) => setUploadProgress(pct),
          });
          await sendChatMessage({
            chatId: selectedChatId,
            sender: profile,
            peerId: activePeerId,
            type: 'voice',
            text: 'Voice note',
            mediaUrl: uploaded.url,
            fileName: uploaded.fileName,
            fileSize: uploaded.fileSize,
            fileType: uploaded.fileType,
            mediaPublicId: uploaded.publicId,
            mediaResourceType: uploaded.resourceType,
          });
        } catch (err) {
          showToast(`Voice upload failed: ${extractErrorMessage(err)}`, 'error');
        } finally {
          setUploading(false);
          setUploadProgress(null);
        }
      };
      mr.start();
      mediaRecorderRef.current = mr;
      setRecording(true);
    } catch {
      showToast('Microphone permission denied.', 'error');
    }
  };

  const handleStartNewChat = async (peer: UserProfile) => {
    if (!profile) return;
    try {
      const id = await ensureDirectChat(profile, peer);
      setSelectedChatId(id);
      setShowNewChat(false);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleForwardTo = async (peer: UserProfile) => {
    if (!profile || !forwardingMsg) return;
    try {
      const targetChatId = await ensureDirectChat(profile, peer);
      await sendChatMessage({
        chatId: targetChatId,
        sender: profile,
        peerId: peer.uid,
        type: forwardingMsg.type === 'gift' ? 'text' : forwardingMsg.type,
        text: forwardingMsg.text || forwardingMsg.fileName || 'Forwarded message',
        mediaUrl: forwardingMsg.mediaUrl,
        fileName: forwardingMsg.fileName,
        fileSize: forwardingMsg.fileSize,
        fileType: forwardingMsg.fileType,
        mediaPublicId: forwardingMsg.mediaPublicId,
        mediaResourceType: forwardingMsg.mediaResourceType,
        forwardedFrom: activePeer?.username || 'member',
      });
      setForwardingMsg(null);
      showToast(`Forwarded to @${peer.username}`, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const toggleSelectMsg = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedIds(new Set(visibleMessages.map((m) => m.id)));
  };

  const handleDeleteSelected = () => {
    if (!selectedChatId || selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    setConfirmState({
      title: `Delete ${ids.length} message${ids.length === 1 ? '' : 's'} for you?`,
      description: 'Selected messages will be permanently hidden from your chat history.',
      confirmLabel: 'Delete for me',
      onConfirm: async () => {
        setConfirmState(null);
        try {
          await deleteMultipleMessagesForMe(selectedChatId, ids, uid);
          setSelectedIds(new Set());
          setSelectMode(false);
          showToast(`Deleted ${ids.length} message(s) for you.`, 'success');
        } catch (err) {
          showToast(extractErrorMessage(err), 'error');
        }
      },
    });
  };

  const handleClearChat = () => {
    if (!selectedChatId) return;
    setShowMenu(false);
    setConfirmState({
      title: 'Clear entire chat history?',
      description:
        'Clear chat removes all message history for your account while keeping this conversation in your chat list.',
      confirmLabel: 'Clear chat',
      onConfirm: async () => {
        setConfirmState(null);
        try {
          await clearChatHistoryForUser(selectedChatId, uid);
          showToast('Chat history cleared.', 'success');
        } catch (err) {
          showToast(extractErrorMessage(err), 'error');
        }
      },
    });
  };

  const handleDeleteConversation = () => {
    if (!selectedChatId) return;
    setShowMenu(false);
    setConfirmState({
      title: 'Delete entire conversation?',
      description:
        'Delete chat removes this conversation from your chat list and clears its history for your account. Other participants keep their copy unless individual sent messages are unsent.',
      confirmLabel: 'Delete conversation',
      onConfirm: async () => {
        setConfirmState(null);
        try {
          await deleteEntireConversationForUser(selectedChatId, uid);
          setSelectedChatId(null);
          showToast('Conversation deleted from your chat list.', 'success');
        } catch (err) {
          showToast(extractErrorMessage(err), 'error');
        }
      },
    });
  };

  return (
    <div className="h-[calc(100vh-3.25rem-3.75rem)] lg:h-screen flex bg-[#080808] overflow-hidden">
      {/* Conversations List Pane */}
      <aside
        className={`${
          selectedChatId ? 'hidden md:flex' : 'flex'
        } flex-col w-full md:w-80 lg:w-96 shrink-0 border-r border-white/8 bg-[#0b0b0b]`}
      >
        <div className="p-4 border-b border-white/8 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-xl font-bold text-white">Chats</h1>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowCallHistory((v) => !v)}
                className={`p-2 rounded-lg transition-colors ${
                  showCallHistory ? 'bg-[#FF6A00]/20 text-[#FF6A00]' : 'text-zinc-400 hover:text-white hover:bg-white/5'
                }`}
                title="Call history"
                aria-label="Call history"
              >
                <History className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className={`p-2 rounded-lg transition-colors ${
                  showArchived ? 'bg-[#FF6A00]/20 text-[#FF6A00]' : 'text-zinc-400 hover:text-white hover:bg-white/5'
                }`}
                title={showArchived ? 'Show active chats' : 'Show archived chats'}
                aria-label="Archived chats"
              >
                <Archive className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowNewChat(true)}
                className="p-2 rounded-lg ember-gradient text-white hover:opacity-90"
                title="New conversation"
                aria-label="New conversation"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={chatSearch}
              onChange={(e) => setChatSearch(e.target.value)}
              placeholder="Search conversations..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#141414] border border-white/8 text-sm text-white placeholder-zinc-500 focus:border-[#FF6A00]"
            />
          </div>
          {showArchived && (
            <p className="text-xs text-[#FF6A00] font-medium">Viewing archived conversations</p>
          )}
        </div>

        {/* Call History Drawer */}
        {showCallHistory ? (
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            <div className="flex items-center justify-between px-1 pb-1">
              <span className="text-xs font-semibold text-zinc-300">Recent Calls</span>
              <button
                type="button"
                onClick={() => setShowCallHistory(false)}
                className="text-xs text-[#FF6A00] hover:underline"
              >
                Back to chats
              </button>
            </div>
            {calls.length === 0 ? (
              <p className="text-xs text-zinc-500 text-center py-8">No call history yet.</p>
            ) : (
              calls.map((c) => {
                const isCaller = c.callerId === uid;
                const name = isCaller ? c.calleeName : c.callerName;
                return (
                  <div key={c.id} className="bg-[#121212] border border-white/8 rounded-xl p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{name}</p>
                      <p className="text-xs text-zinc-500 capitalize">
                        {isCaller ? 'Outgoing' : 'Incoming'} {c.type} · {c.status}
                        {c.durationSeconds > 0 ? ` · ${formatDuration(c.durationSeconds)}` : ''}
                      </p>
                    </div>
                    {c.type === 'video' ? (
                      <Video className="w-4 h-4 text-[#FF6A00] shrink-0" />
                    ) : (
                      <Phone className="w-4 h-4 text-zinc-400 shrink-0" />
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {visibleChats.length === 0 ? (
              <div className="text-center py-12 px-4 space-y-3">
                <MessageCircle className="w-8 h-8 text-zinc-600 mx-auto" />
                <p className="text-sm text-zinc-300">
                  {showArchived ? 'No archived chats' : 'No conversations yet'}
                </p>
                {!showArchived && (
                  <button
                    type="button"
                    onClick={() => setShowNewChat(true)}
                    className="px-4 py-2 rounded-xl ember-gradient text-xs font-semibold text-white"
                  >
                    Start a Chat
                  </button>
                )}
              </div>
            ) : (
              visibleChats.map((c) => {
                const peerId = c.participants.find((p) => p !== uid) || '';
                const peer = userMap.get(peerId);
                const peerPresence = peerId ? presenceMap[peerId] : null;
                const peerCanView = canViewPresence({
                  viewerUid: uid,
                  isAdmin,
                  targetUid: peerId,
                  presence: peerPresence,
                  isFriend: friendIds.has(peerId),
                });
                const meta = metas[c.id];
                const isSelected = c.id === selectedChatId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedChatId(c.id);
                      setSelectMode(false);
                      setSelectedIds(new Set());
                      setShowMenu(false);
                    }}
                    className={`w-full flex items-center gap-3 p-3 rounded-xl text-left transition-colors ${
                      isSelected ? 'bg-[#FF6A00]/14 border border-[#FF6A00]/30' : 'hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    <Avatar
                      src={peer?.photoURL}
                      name={peer?.displayName || 'Member'}
                      size="md"
                      online={peerCanView && isPresenceActive(peerPresence, nowMs)}
                      showOnline={peerCanView}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-sm font-semibold text-white truncate">
                            {peer?.displayName || 'Member'}
                          </span>
                          <UserBadges isVerified={peer?.isVerified} isPremium={peer?.isPremium} />
                          {meta?.pinned && <Pin className="w-3 h-3 text-[#FF6A00] shrink-0" />}
                        </div>
                        <span className="text-[11px] text-zinc-500 shrink-0 tabular-nums">
                          {formatRelativeTime(c.lastMessageAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-xs text-zinc-400 truncate">
                          {peerMetas[c.id]?.isTyping ? (
                            <span className="text-[#FF6A00]">Typing...</span>
                          ) : (
                            c.lastMessageText || 'Say hello!'
                          )}
                        </p>
                        {(meta?.unreadCount || 0) > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full ember-gradient text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
                            {meta?.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}
      </aside>

      {/* Active Conversation Pane */}
      <section className={`${selectedChatId ? 'flex' : 'hidden md:flex'} flex-1 flex-col min-w-0`}>
        {!selectedChat || !selectedChatId ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3 wallpaper-ember-grid">
            <div className="w-14 h-14 rounded-2xl bg-[#FF6A00]/15 text-[#FF6A00] flex items-center justify-center">
              <MessageCircle className="w-7 h-7" />
            </div>
            <h2 className="text-xl font-semibold text-white">Select a conversation</h2>
            <p className="text-sm text-zinc-400 max-w-sm">
              Choose a thread on the left or start a new private chat with audio/video calling and real-time sync.
            </p>
            <button
              type="button"
              onClick={() => setShowNewChat(true)}
              className="px-5 py-2.5 rounded-xl ember-gradient text-sm font-semibold text-white"
            >
              New Conversation
            </button>
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <header className="h-16 px-4 bg-[#0b0b0b] border-b border-white/8 flex items-center justify-between gap-3 relative z-20">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedChatId(null)}
                  className="md:hidden p-2 -ml-2 text-zinc-300 hover:text-white"
                  aria-label="Back to chats"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                {activePeer && onViewProfile ? (
                  <button
                    type="button"
                    onClick={() => onViewProfile(activePeer)}
                    className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A00]"
                    aria-label={`Open @${activePeer.username}'s profile`}
                  >
                    <Avatar
                      src={activePeer.photoURL}
                      name={activePeer.displayName || 'Member'}
                      size="sm"
                      online={activePeerCanView && isPresenceActive(activePeerPresence, nowMs)}
                      showOnline={activePeerCanView}
                    />
                  </button>
                ) : (
                  <Avatar
                    src={activePeer?.photoURL}
                    name={activePeer?.displayName || 'Member'}
                    size="sm"
                    online={activePeerCanView && isPresenceActive(activePeerPresence, nowMs)}
                    showOnline={activePeerCanView}
                  />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="text-sm font-semibold text-white truncate">
                      {activePeer?.displayName || 'Member'}
                    </span>
                    <UserBadges isVerified={activePeer?.isVerified} isPremium={activePeer?.isPremium} />
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-zinc-400 min-w-0">
                    {activePeer?.username && (
                      <button
                        type="button"
                        onClick={() => onViewProfile?.(activePeer)}
                        className="text-[#FF6A00] hover:underline truncate shrink-0 max-w-[160px]"
                        title={`View @${activePeer.username}'s profile`}
                      >
                        @{activePeer.username}
                      </button>
                    )}
                    {(activePeerMeta?.isTyping || activePeerStatusText) && (
                      <>
                        {activePeer?.username && <span aria-hidden="true" className="text-zinc-600 shrink-0">·</span>}
                        <span className="truncate">
                          {activePeerMeta?.isTyping ? 'Typing...' : activePeerStatusText}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1">
                {activePeer && (
                  <>
                    <button
                      type="button"
                      onClick={() => void startCall(activePeer, 'audio')}
                      className="p-2 rounded-lg text-zinc-300 hover:text-[#FF6A00] hover:bg-white/5"
                      title="Audio call"
                      aria-label="Start audio call"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void startCall(activePeer, 'video')}
                      className="p-2 rounded-lg text-zinc-300 hover:text-[#FF6A00] hover:bg-white/5"
                      title="Video call"
                      aria-label="Start video call"
                    >
                      <Video className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowMsgSearch((v) => !v)}
                  className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/5"
                  title="Search messages"
                  aria-label="Search messages"
                >
                  <Search className="w-4 h-4" />
                </button>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowMenu((v) => !v)}
                    className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/5"
                    aria-label="Chat options"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                  {showMenu && (
                    <div className="absolute right-0 mt-2 w-60 bg-[#141414] border border-white/10 rounded-xl shadow-2xl p-1.5 space-y-0.5 text-sm z-30">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectMode((v) => !v);
                          setSelectedIds(new Set());
                          setShowMenu(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-zinc-200 hover:bg-white/5 text-left"
                      >
                        <CheckSquare className="w-4 h-4 text-[#FF6A00]" />
                        {selectMode ? 'Exit select mode' : 'Select messages'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void setChatMetaFlag(selectedChatId, uid, { pinned: !activeMeta?.pinned });
                          setShowMenu(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-zinc-200 hover:bg-white/5 text-left"
                      >
                        <Pin className="w-4 h-4 text-zinc-400" />
                        {activeMeta?.pinned ? 'Unpin conversation' : 'Pin conversation'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void setChatMetaFlag(selectedChatId, uid, { archived: !activeMeta?.archived });
                          setShowMenu(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-zinc-200 hover:bg-white/5 text-left"
                      >
                        <Archive className="w-4 h-4 text-zinc-400" />
                        {activeMeta?.archived ? 'Unarchive chat' : 'Archive chat'}
                      </button>
                      <div className="px-3 py-1.5 border-t border-white/8 mt-1">
                        <p className="text-[11px] text-zinc-500 mb-1.5">Wallpaper</p>
                        <div className="grid grid-cols-2 gap-1">
                          {WALLPAPERS.map((w) => (
                            <button
                              key={w.id}
                              type="button"
                              onClick={() => {
                                void setChatMetaFlag(selectedChatId, uid, { wallpaper: w.id });
                                setShowMenu(false);
                              }}
                              className={`text-[11px] px-2 py-1 rounded border text-left ${
                                (activeMeta?.wallpaper || 'ember-grid') === w.id
                                  ? 'border-[#FF6A00] text-white'
                                  : 'border-white/10 text-zinc-400'
                              }`}
                            >
                              {w.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="border-t border-white/8 pt-1 mt-1 space-y-0.5">
                        <button
                          type="button"
                          onClick={handleClearChat}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-amber-400 hover:bg-white/5 text-left"
                        >
                          <Eraser className="w-4 h-4" />
                          Clear chat history
                        </button>
                        <button
                          type="button"
                          onClick={handleDeleteConversation}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[#FF4D4D] hover:bg-[#FF3030]/10 text-left"
                        >
                          <Trash2 className="w-4 h-4" />
                          Delete entire chat
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </header>

            {/* Message Search Bar */}
            {showMsgSearch && (
              <div className="px-4 py-2 bg-[#101010] border-b border-white/8 flex items-center gap-2">
                <Search className="w-4 h-4 text-zinc-500" />
                <input
                  type="search"
                  autoFocus
                  value={msgSearch}
                  onChange={(e) => setMsgSearch(e.target.value)}
                  placeholder="Search inside this conversation..."
                  className="flex-1 bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => { setMsgSearch(''); setShowMsgSearch(false); }}
                  className="text-zinc-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Multi-select Deletion Toolbar */}
            {selectMode && (
              <div className="px-4 py-2.5 bg-[#1a110c] border-b border-[#FF6A00]/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-white font-medium tabular-nums">
                  {selectedIds.size} selected
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    className="px-3 py-1 rounded-lg bg-white/10 text-white hover:bg-white/15"
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    disabled={selectedIds.size === 0}
                    onClick={handleDeleteSelected}
                    className="px-3 py-1 rounded-lg bg-[#FF3030] text-white font-semibold disabled:opacity-40"
                  >
                    Delete selected
                  </button>
                  <button
                    type="button"
                    onClick={() => { setSelectMode(false); setSelectedIds(new Set()); }}
                    className="px-2 py-1 text-zinc-400 hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Pinned Message Banner */}
            {pinnedMessages.length > 0 && !selectMode && (
              <div className="px-4 py-2 bg-[#111111] border-b border-white/8 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Pin className="w-3.5 h-3.5 text-[#FF6A00] shrink-0" />
                  <span className="text-zinc-300 truncate">
                    Pinned: {pinnedMessages[pinnedMessages.length - 1].text || 'Attachment'}
                  </span>
                </div>
              </div>
            )}

            {/* Messages Canvas */}
            <div className={`flex-1 overflow-y-auto p-4 space-y-3 ${wallpaperCls}`}>
              {visibleMessages.length === 0 ? (
                <div className="text-center py-12 text-xs text-zinc-500">
                  {msgSearch ? 'No messages match your search.' : 'No messages yet. Say hello to start the conversation.'}
                </div>
              ) : (
                visibleMessages.map((m) => {
                  const isMine = m.senderId === uid;
                  const isRead = m.readBy?.includes(activePeerId);
                  const isSelected = selectedIds.has(m.id);
                  const reactionEntries = Object.values(m.reactions || {});

                  return (
                    <div
                      key={m.id}
                      className={`group flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}
                    >
                      {selectMode && (
                        <button
                          type="button"
                          onClick={() => toggleSelectMsg(m.id)}
                          className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 mb-2 ${
                            isSelected ? 'bg-[#FF6A00] border-[#FF6A00] text-white' : 'border-white/25'
                          }`}
                          aria-label="Select message"
                        >
                          {isSelected && <Check className="w-3.5 h-3.5" />}
                        </button>
                      )}

                      <div className={`relative max-w-[78%] sm:max-w-[66%] space-y-1 ${isMine ? 'items-end' : 'items-start'}`}>
                        <div
                          onClick={() => selectMode && toggleSelectMsg(m.id)}
                          className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed border ${
                            m.unsent
                              ? 'bg-[#121212]/70 border-white/8 text-zinc-500 italic'
                              : isMine
                              ? 'bg-gradient-to-br from-[#FF6A00] to-[#d84315] border-[#FF6A00]/40 text-white'
                              : 'bg-[#161616] border-white/8 text-zinc-100'
                          }`}
                        >
                          {m.forwardedFrom && !m.unsent && (
                            <p className="text-[11px] opacity-75 mb-1 flex items-center gap-1">
                              <Forward className="w-3 h-3" /> Forwarded from @{m.forwardedFrom}
                            </p>
                          )}

                          {m.replyToId && !m.unsent && (
                            <div className="mb-1.5 px-2.5 py-1.5 rounded-lg bg-black/25 text-xs opacity-90 truncate">
                              {m.replyToText || 'Message'}
                            </div>
                          )}

                          {m.unsent ? (
                            <span>Message unsent</span>
                          ) : m.type === 'gift' && m.giftPayload ? (
                            <div className="flex flex-col items-center gap-2 py-1 min-w-[160px] animate-gift-pop">
                              <GiftVisual
                                imageKey={m.giftPayload.imageKey || 'gift_box'}
                                imageUrl={m.giftPayload.imageUrl}
                                name={m.giftPayload.giftName || 'Gift'}
                                className="w-28 h-28 rounded-xl"
                              />
                              <p className="font-semibold text-sm">{m.giftPayload.giftName}</p>
                              <p className="text-xs opacity-85">{m.text}</p>
                            </div>
                          ) : (m.type === 'image' || m.type === 'video' || m.type === 'voice' || m.type === 'document') && safeUrl(m.mediaUrl) ? (
                            <ChatAttachment
                              type={m.type}
                              mediaUrl={m.mediaUrl}
                              fileName={m.fileName}
                              fileSize={m.fileSize}
                              fileType={m.fileType}
                              resourceType={m.mediaResourceType}
                              caption={m.text}
                              isMine={isMine}
                            />
                          ) : (
                            <p className={m.type === 'emoji' ? 'text-3xl leading-snug' : 'whitespace-pre-wrap break-words'}>
                              {m.text}
                            </p>
                          )}

                          <div className={`flex items-center justify-end gap-1 mt-1 text-[10px] tabular-nums ${isMine ? 'text-white/75' : 'text-zinc-500'}`}>
                            {m.pinned && <Pin className="w-2.5 h-2.5" />}
                            {m.edited && !m.unsent && <span>edited</span>}
                            <span>{formatTime(m.createdAt)}</span>
                            {isMine && (
                              isRead ? (
                                <CheckCheck className="w-3.5 h-3.5 text-white" />
                              ) : (
                                <Check className="w-3.5 h-3.5 opacity-80" />
                              )
                            )}
                          </div>
                        </div>

                        {/* Reactions */}
                        {reactionEntries.length > 0 && (
                          <div className="flex flex-wrap gap-1 px-1">
                            {Array.from(new Set(reactionEntries)).map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => void toggleMessageReaction(selectedChatId, m, uid, emoji)}
                                className="px-1.5 py-0.5 rounded-md bg-[#181818] border border-white/10 text-xs"
                              >
                                {emoji} {reactionEntries.filter((x) => x === emoji).length}
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Hover Actions */}
                        {!selectMode && !m.unsent && (
                          <div className={`flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity ${isMine ? 'justify-end' : 'justify-start'}`}>
                            {REACTIONS.slice(0, 3).map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => void toggleMessageReaction(selectedChatId, m, uid, em)}
                                className="w-6 h-6 rounded-md bg-[#151515] hover:bg-white/10 text-xs flex items-center justify-center"
                                aria-label={`React ${em}`}
                              >
                                {em}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setReplyTo(m)}
                              className="p-1 rounded-md bg-[#151515] hover:bg-white/10 text-zinc-400 hover:text-white"
                              title="Reply"
                            >
                              <CornerUpLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveMsgMenu(activeMsgMenu === m.id ? null : m.id)}
                              className="p-1 rounded-md bg-[#151515] hover:bg-white/10 text-zinc-400 hover:text-white"
                              title="More actions"
                            >
                              <MoreVertical className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}

                        {activeMsgMenu === m.id && (
                          <div className="absolute z-30 top-full mt-1 right-0 w-44 bg-[#141414] border border-white/10 rounded-xl shadow-2xl p-1 text-xs space-y-0.5">
                            <button
                              type="button"
                              onClick={() => { setForwardingMsg(m); setActiveMsgMenu(null); }}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-zinc-200 hover:bg-white/5"
                            >
                              <Forward className="w-3.5 h-3.5" /> Forward
                            </button>
                            <button
                              type="button"
                              onClick={() => { void togglePinMessage(selectedChatId, m); setActiveMsgMenu(null); }}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-zinc-200 hover:bg-white/5"
                            >
                              <Pin className="w-3.5 h-3.5" /> {m.pinned ? 'Unpin' : 'Pin'}
                            </button>
                            {isMine && m.type === 'text' && (
                              <button
                                type="button"
                                onClick={() => { setEditingMsg(m); setDraft(m.text); setActiveMsgMenu(null); }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-zinc-200 hover:bg-white/5"
                              >
                                <Edit2 className="w-3.5 h-3.5" /> Edit
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                void deleteMessageForMe(selectedChatId, m.id, uid);
                                setActiveMsgMenu(null);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-amber-400 hover:bg-white/5"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete for me
                            </button>
                            {isMine && (
                              <button
                                type="button"
                                onClick={() => {
                                  void unsendMessageForEveryone(selectedChatId, m.id);
                                  setActiveMsgMenu(null);
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[#FF4D4D] hover:bg-[#FF3030]/10"
                              >
                                <Undo2 className="w-3.5 h-3.5" /> Unsend for everyone
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {/* Reply / Edit Context Bar */}
            {(replyTo || editingMsg) && (
              <div className="px-4 py-2 bg-[#121212] border-t border-white/8 flex items-center justify-between gap-3 text-xs">
                <span className="text-zinc-300 truncate">
                  {editingMsg ? `Editing: ${editingMsg.text}` : `Replying to: ${replyTo?.text || 'Attachment'}`}
                </span>
                <button
                  type="button"
                  onClick={() => { setReplyTo(null); setEditingMsg(null); setDraft(''); }}
                  className="text-zinc-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Emoji Picker */}
            {showEmojiPicker && (
              <div className="px-4 py-2 bg-[#121212] border-t border-white/8 flex flex-wrap gap-2">
                {QUICK_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setDraft((d) => d + em)}
                    className="w-8 h-8 rounded-lg hover:bg-white/10 text-lg flex items-center justify-center"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}

            {/* Composer Upload Progress */}
            {uploading && uploadProgress !== null && (
              <div className="px-4 py-2 bg-[#121212] border-t border-white/8 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Uploading attachment...</span>
                  <span className="font-mono tabular-nums text-[#FF6A00]">{uploadProgress}%</span>
                </div>
                <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full ember-gradient transition-all duration-150"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Composer */}
            <form onSubmit={handleSend} className="p-3 bg-[#0b0b0b] border-t border-white/8 flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept={ATTACHMENT_ACCEPT}
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="p-2.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 disabled:opacity-40"
                title="Attach image, video, audio, PDF, or document"
                aria-label="Attach file"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowEmojiPicker((v) => !v)}
                className="p-2.5 rounded-xl text-zinc-400 hover:text-[#FF6A00] hover:bg-white/5"
                aria-label="Emoji picker"
              >
                <Smile className="w-4 h-4" />
              </button>
              <input
                type="text"
                value={draft}
                onChange={(e) => handleTypingChange(e.target.value)}
                placeholder={uploading ? `Uploading${uploadProgress !== null ? ` ${uploadProgress}%` : ''}...` : 'Write a message...'}
                maxLength={4000}
                className="flex-1 px-4 py-2.5 rounded-xl bg-[#151515] border border-white/8 text-sm text-white placeholder-zinc-500 focus:border-[#FF6A00]"
              />
              {draft.trim() ? (
                <button
                  type="submit"
                  className="p-2.5 rounded-xl ember-gradient text-white hover:opacity-90"
                  aria-label="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleVoiceToggle()}
                  className={`p-2.5 rounded-xl transition-colors ${
                    recording ? 'bg-[#FF3030] text-white' : 'text-zinc-400 hover:text-white hover:bg-white/5'
                  }`}
                  title={recording ? 'Stop recording' : 'Record voice message'}
                  aria-label={recording ? 'Stop recording' : 'Record voice message'}
                >
                  {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              )}
            </form>
          </>
        )}
      </section>

      {/* New Chat Modal */}
      {showNewChat && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#121212] border border-white/10 rounded-2xl p-5 space-y-4 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">New Conversation</h2>
              <button type="button" onClick={() => setShowNewChat(false)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto space-y-2 flex-1">
              {knownPeers.filter((u) => u.uid !== uid && !u.isSuspended).length === 0 ? (
                <p className="text-sm text-zinc-400 text-center py-8">No contacts available yet.</p>
              ) : (
                knownPeers
                  .filter((u) => u.uid !== uid && !u.isSuspended)
                  .map((u) => {
                    const p = presenceMap[u.uid];
                    const canShow = canViewPresence({
                      viewerUid: uid,
                      isAdmin,
                      targetUid: u.uid,
                      presence: p,
                      isFriend: friendIds.has(u.uid),
                    });
                    return (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => void handleStartNewChat(u)}
                        className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 text-left"
                      >
                        <Avatar
                          src={u.photoURL}
                          name={u.displayName}
                          size="sm"
                          online={canShow && isPresenceActive(p, nowMs)}
                          showOnline={canShow}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-white truncate">{u.displayName}</p>
                          <p className="text-xs text-zinc-500">@{u.username}</p>
                        </div>
                      </button>
                    );
                  })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Forward Modal */}
      {forwardingMsg && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#121212] border border-white/10 rounded-2xl p-5 space-y-4 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Forward Message</h2>
              <button type="button" onClick={() => setForwardingMsg(null)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto space-y-2 flex-1">
              {knownPeers
                .filter((u) => u.uid !== uid && !u.isSuspended)
                .map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => void handleForwardTo(u)}
                    className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 text-left"
                  >
                    <Avatar src={u.photoURL} name={u.displayName} size="sm" />
                    <div>
                      <p className="text-sm font-medium text-white">{u.displayName}</p>
                      <p className="text-xs text-zinc-500">@{u.username}</p>
                    </div>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          if (confirmState) void confirmState.onConfirm();
        }}
      />
    </div>
  );
}
