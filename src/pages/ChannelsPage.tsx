import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BarChart2,
  Lock,
  Megaphone,
  Paperclip,
  Pin,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../firebase/config';
import { ChatAttachment } from '../components/ChatAttachment';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { QuickReactionTrigger, ReactionSummaryBar } from '../components/EmojiReactionPicker';
import { PollCard } from '../components/PollCard';
import { PollCreatorModal } from '../components/PollCreatorModal';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { uploadChatAttachment } from '../services/chat';
import {
  createChannel,
  createChannelPoll,
  deleteChannel,
  deleteChannelPost,
  joinChannel,
  leaveChannel,
  publishChannelPost,
  toggleChannelPostPin,
  toggleChannelPostReaction,
  voteChannelPoll,
} from '../services/groupsChannels';
import { clearChannelPosts } from '../services/history';
import type { ChannelPost, ChannelRecord, ChannelSubscriber } from '../types';
import { ATTACHMENT_ACCEPT } from '../utils/attachments';
import { extractErrorMessage, formatRelativeTime, safeUrl } from '../utils/format';

export function ChannelsPage() {
  const { profile, authReady } = useAuth();
  const { showToast } = useToast();
  const uid = profile?.uid || '';

  const [channels, setChannels] = useState<ChannelRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [posts, setPosts] = useState<ChannelPost[]>([]);
  const [subs, setSubs] = useState<ChannelSubscriber[]>([]);
  const [postText, setPostText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmClearPosts, setConfirmClearPosts] = useState(false);
  const [showPollModal, setShowPollModal] = useState(false);

  const [newName, setNewName] = useState('');
  const [newHandle, setNewHandle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);

  useEffect(() => {
    if (!authReady || !uid) return;
    const qPub = query(collection(db, 'channels'), where('isPrivate', '==', false), limit(50));
    const qMine = query(collection(db, 'channels'), where('creatorId', '==', uid), limit(30));
    let pub: ChannelRecord[] = [];
    let mine: ChannelRecord[] = [];
    const merge = () => {
      const m = new Map<string, ChannelRecord>();
      [...pub, ...mine].forEach((c) => m.set(c.id, c));
      setChannels(Array.from(m.values()));
    };
    const u1 = onSnapshot(qPub, (s) => { pub = s.docs.map((d) => d.data() as ChannelRecord); merge(); });
    const u2 = onSnapshot(qMine, (s) => { mine = s.docs.map((d) => d.data() as ChannelRecord); merge(); });
    return () => { u1(); u2(); };
  }, [authReady, uid]);

  useEffect(() => {
    if (!authReady || !uid || !selectedId) {
      setPosts([]);
      setSubs([]);
      return;
    }
    const u1 = onSnapshot(
      query(collection(db, 'channels', selectedId, 'posts'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => setPosts(snap.docs.map((d) => d.data() as ChannelPost))
    );
    const u2 = onSnapshot(collection(db, 'channels', selectedId, 'subscribers'), (snap) => {
      setSubs(snap.docs.map((d) => d.data() as ChannelSubscriber));
    });
    return () => { u1(); u2(); };
  }, [authReady, uid, selectedId]);

  const activeChannel = channels.find((c) => c.id === selectedId) || null;
  const mySub = subs.find((s) => s.uid === uid);
  const isAdmin =
    Boolean(activeChannel && activeChannel.creatorId === uid) ||
    mySub?.role === 'owner' ||
    mySub?.role === 'admin';

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      const cid = await createChannel({
        creator: profile,
        name: newName,
        username: newHandle,
        description: newDesc,
        isPrivate,
      });
      setShowCreate(false);
      setNewName('');
      setNewHandle('');
      setNewDesc('');
      setIsPrivate(false);
      setSelectedId(cid);
      showToast('Channel created!', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handlePublish = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile || !selectedId || !postText.trim()) return;
    try {
      await publishChannelPost({ channelId: selectedId, author: profile, text: postText });
      setPostText('');
      showToast('Post published.', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleChannelAttachment = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !profile || !selectedId) return;
    setUploading(true);
    setUploadProgress(0);
    try {
      const uploaded = await uploadChatAttachment({
        scope: 'channel',
        contextId: selectedId,
        file,
        onProgress: (pct) => setUploadProgress(pct),
      });
      await publishChannelPost({
        channelId: selectedId,
        author: profile,
        text: postText.trim(),
        type: uploaded.category,
        mediaUrl: uploaded.url,
        fileName: uploaded.fileName,
        fileSize: uploaded.fileSize,
        fileType: uploaded.fileType,
        mediaPublicId: uploaded.publicId,
        mediaResourceType: uploaded.resourceType,
      });
      setPostText('');
      showToast(`Attachment "${uploaded.fileName}" published.`, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  };

  return (
    <div className="h-[calc(100vh-3.25rem-3.75rem)] lg:h-screen flex bg-[#050711] overflow-hidden">
      <aside className={`${selectedId ? 'hidden md:flex' : 'flex'} flex-col w-full md:w-80 border-r border-white/8 bg-[#080c1d]`}>
        <div className="p-4 border-b border-white/8 flex items-center justify-between">
          <h1 className="text-xl font-bold text-white">Channels</h1>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="p-2 rounded-lg ember-gradient text-white"
            aria-label="Create channel"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {channels.length === 0 ? (
            <div className="text-center py-12 px-4 space-y-3">
              <Megaphone className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">No channels yet</p>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="px-4 py-2 rounded-xl ember-gradient text-xs font-semibold text-white"
              >
                Create Channel
              </button>
            </div>
          ) : (
            channels.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedId(c.id)}
                className={`w-full p-3 rounded-xl text-left flex items-center justify-between gap-2 transition-colors ${
                  selectedId === c.id ? 'bg-[#8B5CF6]/15 border border-[#8B5CF6]/30' : 'hover:bg-white/5 border border-transparent'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                    {c.name}
                    {c.isPrivate && <Lock className="w-3 h-3 text-zinc-400" />}
                  </p>
                  <p className="text-xs text-zinc-500 truncate">
                    @{c.username} · {c.subscriberCount} subscribers
                  </p>
                </div>
                <Megaphone className="w-4 h-4 text-[#8B5CF6] shrink-0" />
              </button>
            ))
          )}
        </div>
      </aside>

      <section className={`${selectedId ? 'flex' : 'hidden md:flex'} flex-1 flex-col min-w-0`}>
        {!activeChannel ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3 wallpaper-ember-grid">
            <Megaphone className="w-10 h-10 text-zinc-600" />
            <h2 className="text-xl font-semibold text-white">Broadcast to your audience</h2>
            <p className="text-sm text-zinc-400 max-w-sm">
              Launch public or private channels with unique usernames, pinned announcements, and post reactions.
            </p>
          </div>
        ) : (
          <>
            <header className="px-4 py-3 bg-[#080c1d] border-b border-white/8 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button type="button" onClick={() => setSelectedId(null)} className="md:hidden text-zinc-300">
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-white truncate">{activeChannel.name}</h2>
                  <p className="text-xs text-zinc-500 truncate">
                    @{activeChannel.username} · {activeChannel.subscriberCount} subscribers
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {!isAdmin && (
                  mySub ? (
                    <button
                      type="button"
                      onClick={() => void leaveChannel(activeChannel.id, uid)}
                      className="px-3.5 py-1.5 rounded-xl bg-white/8 text-xs font-medium text-zinc-200"
                    >
                      Leave
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void joinChannel(activeChannel.id, uid)}
                      className="px-3.5 py-1.5 rounded-xl ember-gradient text-xs font-semibold text-white"
                    >
                      Subscribe
                    </button>
                  )
                )}
                {isAdmin && posts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearPosts(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-xs text-rose-300 inline-flex items-center gap-1"
                    title="Clear all channel posts"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Clear Posts</span>
                  </button>
                )}
                {activeChannel.creatorId === uid && (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="p-2 rounded-lg text-zinc-400 hover:text-[#FF4D4D]"
                    title="Delete channel"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </header>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 wallpaper-obsidian">
              {activeChannel.description && (
                <p className="text-sm text-zinc-400 max-w-2xl">{activeChannel.description}</p>
              )}

              {isAdmin && (
                <form onSubmit={handlePublish} className="bg-[#0d132b] border border-white/10 rounded-2xl p-4 space-y-3 max-w-2xl">
                  <textarea
                    rows={3}
                    value={postText}
                    onChange={(e) => setPostText(e.target.value)}
                    placeholder="Write a broadcast update..."
                    maxLength={4000}
                    className="w-full bg-transparent text-sm text-white placeholder-zinc-500 resize-none focus:outline-none"
                  />
                  {uploading && uploadProgress !== null && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Uploading attachment...</span>
                        <span className="font-mono tabular-nums text-purple-400">{uploadProgress}%</span>
                      </div>
                      <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
                        <div className="h-full ember-gradient transition-all duration-150" style={{ width: `${uploadProgress}%` }} />
                      </div>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept={ATTACHMENT_ACCEPT}
                        onChange={handleChannelAttachment}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3 py-2 rounded-xl bg-white/5 hover:bg-purple-500/20 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 disabled:opacity-40"
                        title="Attach image, video, audio, PDF, or document"
                      >
                        <Paperclip className="w-3.5 h-3.5 text-purple-400" />
                        Attach
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowPollModal(true)}
                        className="px-3 py-2 rounded-xl bg-white/5 hover:bg-purple-500/20 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                      >
                        <BarChart2 className="w-3.5 h-3.5 text-purple-400" />
                        Create Poll
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={!postText.trim() || uploading}
                      className="px-4 py-2 rounded-xl ember-gradient text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Publish Post
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-3 max-w-2xl">
                {posts.length === 0 ? (
                  <p className="text-sm text-zinc-500">No posts published yet.</p>
                ) : (
                  posts.map((p) => {
                    const canDeletePost = isAdmin || p.authorId === uid;
                    return (
                      <article
                        key={p.id}
                        className="bg-[#0d132b] border border-white/8 rounded-2xl p-5 space-y-3"
                      >
                        <div className="flex items-center justify-between text-xs text-zinc-500">
                          <span className="font-medium text-zinc-300">{p.authorName}</span>
                          <span className="flex items-center gap-2">
                            {p.pinned && <Pin className="w-3 h-3 text-purple-400" />}
                            {formatRelativeTime(p.createdAt)}
                          </span>
                        </div>
                        {p.poll ? (
                          <PollCard
                            poll={p.poll}
                            parentDocPath={['channels', activeChannel.id, 'posts', p.id]}
                            currentUid={uid}
                            onVote={async (optionIds) => {
                              if (!profile) return;
                              await voteChannelPoll(activeChannel.id, p.id, profile, optionIds);
                            }}
                          />
                        ) : (p.type === 'image' || p.type === 'video' || p.type === 'voice' || p.type === 'document') && safeUrl(p.mediaUrl) ? (
                          <ChatAttachment
                            type={p.type}
                            mediaUrl={p.mediaUrl}
                            fileName={p.fileName}
                            fileSize={p.fileSize}
                            fileType={p.fileType}
                            resourceType={p.mediaResourceType}
                            caption={p.text}
                            isMine={false}
                          />
                        ) : (
                          <p className="text-sm text-zinc-100 whitespace-pre-wrap leading-relaxed">{p.text}</p>
                        )}
                        <ReactionSummaryBar
                          reactions={p.reactions}
                          currentUid={uid}
                          onToggle={(em) => void toggleChannelPostReaction(activeChannel.id, p, uid, em)}
                        />
                        <div className="flex items-center justify-between pt-2 border-t border-white/6 gap-2 flex-wrap">
                          <QuickReactionTrigger
                            quickEmojis={['🔥', '❤️', '👏', '😂']}
                            onReact={(em) => void toggleChannelPostReaction(activeChannel.id, p, uid, em)}
                            align="left"
                          />
                          <div className="flex items-center gap-3">
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => void toggleChannelPostPin(activeChannel.id, p)}
                                className="text-xs text-zinc-400 hover:text-purple-400"
                              >
                                {p.pinned ? 'Unpin' : 'Pin'}
                              </button>
                            )}
                            {canDeletePost && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await deleteChannelPost(activeChannel.id, p.id);
                                    showToast('Post deleted.', 'info');
                                  } catch (err) {
                                    showToast(extractErrorMessage(err), 'error');
                                  }
                                }}
                                className="text-xs text-zinc-400 hover:text-rose-400 inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3 h-3" /> Delete
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </div>
          </>
        )}
      </section>

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="w-full max-w-md bg-[#0f1632] border border-white/10 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Create Channel</h2>
              <button type="button" onClick={() => setShowCreate(false)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="text"
              required
              maxLength={80}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Channel name"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
            />
            <input
              type="text"
              required
              maxLength={24}
              value={newHandle}
              onChange={(e) => setNewHandle(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
              placeholder="unique_channel_handle"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
            />
            <textarea
              rows={3}
              maxLength={400}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Channel description..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white resize-none"
            />
            <label className="flex items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
                className="accent-[#8B5CF6]"
              />
              Private channel (visible only to you and invited admins)
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-xl bg-white/5 text-sm text-zinc-300">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl ember-gradient text-sm font-semibold text-white">
                Create Channel
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={confirmClearPosts}
        title="Clear all channel posts?"
        description="Permanently deletes all broadcast posts and their uploaded attachments from this channel. The channel and its subscribers remain intact."
        confirmLabel="Clear Posts"
        onCancel={() => setConfirmClearPosts(false)}
        onConfirm={async () => {
          setConfirmClearPosts(false);
          if (!activeChannel) return;
          try {
            const count = await clearChannelPosts(activeChannel.id);
            showToast(`Cleared ${count} post${count === 1 ? '' : 's'}.`, 'success');
          } catch (err) {
            showToast(extractErrorMessage(err), 'error');
          }
        }}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete channel?"
        description="This removes the channel and stops future broadcasts."
        confirmLabel="Delete channel"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setConfirmDelete(false);
          if (activeChannel) {
            try {
              await deleteChannel(activeChannel.id);
              setSelectedId(null);
              showToast('Channel deleted.', 'success');
            } catch (err) {
              showToast(extractErrorMessage(err), 'error');
            }
          }
        }}
      />

      <PollCreatorModal
        open={showPollModal && Boolean(activeChannel)}
        contextLabel="Channel Poll"
        onClose={() => setShowPollModal(false)}
        onSubmit={async (payload) => {
          if (!profile || !activeChannel) return;
          await createChannelPoll(activeChannel.id, profile, payload);
          showToast('Channel poll published!', 'success');
        }}
      />
    </div>
  );
}
