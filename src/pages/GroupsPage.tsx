import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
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
  Crown,
  LogOut,
  Paperclip,
  Pin,
  Plus,
  Send,
  Shield,
  Trash2,
  UserPlus,
  UsersRound,
  X,
} from 'lucide-react';
import { db } from '../firebase/config';
import { Avatar } from '../components/Avatar';
import { ChatAttachment } from '../components/ChatAttachment';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { QuickReactionTrigger, ReactionSummaryBar } from '../components/EmojiReactionPicker';
import { PollCard } from '../components/PollCard';
import { PollCreatorModal } from '../components/PollCreatorModal';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useUserProfilesByIds } from '../hooks/usePresence';
import {
  addMemberToGroup,
  createGroup,
  createGroupPoll,
  deleteGroup,
  removeMemberFromGroup,
  sendGroupMessage,
  setGroupMemberRole,
  toggleGroupMessagePin,
  toggleGroupMessageReaction,
  unsendGroupMessage,
  voteGroupPoll,
} from '../services/groupsChannels';
import { uploadChatAttachment } from '../services/chat';
import { clearGroupMessages } from '../services/history';
import type { Friendship, GroupMember, GroupMessage, GroupRecord } from '../types';
import { ATTACHMENT_ACCEPT } from '../utils/attachments';
import { extractErrorMessage, formatTime, safeUrl } from '../utils/format';

export function GroupsPage() {
  const { profile, authReady } = useAuth();
  const { showToast } = useToast();
  const uid = profile?.uid || '';

  const [groups, setGroups] = useState<GroupRecord[]>([]);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [messages, setMessages] = useState<GroupMessage[]>([]);

  const [draft, setDraft] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [selectedNewMembers, setSelectedNewMembers] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmClearMsgs, setConfirmClearMsgs] = useState(false);
  const [showPollModal, setShowPollModal] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!authReady || !uid) return;
    const u1 = onSnapshot(
      query(collection(db, 'groups'), where('memberIds', 'array-contains', uid), limit(50)),
      (snap) => setGroups(snap.docs.map((d) => d.data() as GroupRecord))
    );
    const u2 = onSnapshot(
      query(collection(db, 'friendships'), where('members', 'array-contains', uid), limit(100)),
      (snap) => setFriendships(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Friendship, 'id'>) }))),
      () => {}
    );
    return () => { u1(); u2(); };
  }, [authReady, uid]);

  const friendUids = useMemo(
    () => friendships.map((f) => (f.uidA === uid ? f.uidB : f.uidA)).filter(Boolean),
    [friendships, uid]
  );
  const memberAndSenderUids = useMemo(
    () => [
      ...friendUids,
      ...members.map((m) => m.uid),
      ...messages.map((m) => m.senderId),
    ],
    [friendUids, members, messages]
  );
  const contactMap = useUserProfilesByIds(memberAndSenderUids, authReady && Boolean(uid));
  const allUsers = useMemo(
    () => friendUids.map((id) => contactMap.get(id)).filter((u): u is NonNullable<typeof u> => Boolean(u)),
    [friendUids, contactMap]
  );

  useEffect(() => {
    if (!authReady || !uid || !selectedId) {
      setMembers([]);
      setMessages([]);
      return;
    }
    const u1 = onSnapshot(collection(db, 'groups', selectedId, 'members'), (snap) => {
      setMembers(snap.docs.map((d) => d.data() as GroupMember));
    });
    const u2 = onSnapshot(
      query(collection(db, 'groups', selectedId, 'messages'), orderBy('createdAt', 'asc'), limit(150)),
      (snap) => setMessages(snap.docs.map((d) => d.data() as GroupMessage))
    );
    return () => { u1(); u2(); };
  }, [authReady, uid, selectedId]);

  const activeGroup = groups.find((g) => g.id === selectedId) || null;
  const myRole = members.find((m) => m.uid === uid)?.role;
  const isGroupAdmin = myRole === 'owner' || myRole === 'admin';

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile || !newName.trim()) return;
    try {
      const initialMembers = allUsers.filter((u) => selectedNewMembers.has(u.uid));
      const gid = await createGroup({
        creator: profile,
        name: newName,
        description: newDesc,
        initialMembers,
      });
      setNewName('');
      setNewDesc('');
      setSelectedNewMembers(new Set());
      setShowCreate(false);
      setSelectedId(gid);
      showToast('Group created!', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile || !selectedId || !draft.trim()) return;
    const text = draft;
    setDraft('');
    try {
      await sendGroupMessage({ groupId: selectedId, sender: profile, text });
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !profile || !selectedId) return;
    e.target.value = '';
    setUploading(true);
    setUploadProgress(0);
    try {
      const uploaded = await uploadChatAttachment({
        scope: 'group',
        contextId: selectedId,
        file,
        onProgress: (pct) => setUploadProgress(pct),
      });
      await sendGroupMessage({
        groupId: selectedId,
        sender: profile,
        text: draft.trim(),
        type: uploaded.category,
        mediaUrl: uploaded.url,
        fileName: uploaded.fileName,
        fileSize: uploaded.fileSize,
        fileType: uploaded.fileType,
        mediaPublicId: uploaded.publicId,
        mediaResourceType: uploaded.resourceType,
      });
      setDraft('');
      showToast('Attachment sent.', 'success');
    } catch (err) {
      showToast(`Upload failed: ${extractErrorMessage(err)}`, 'error');
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  };

  return (
    <div className="h-[calc(100vh-3.25rem-3.75rem)] lg:h-screen flex bg-[#050711] overflow-hidden">
      {/* Group List */}
      <aside className={`${selectedId ? 'hidden md:flex' : 'flex'} flex-col w-full md:w-80 border-r border-white/8 bg-[#080c1d]`}>
        <div className="p-4 border-b border-white/8 flex items-center justify-between">
          <h1 className="text-xl font-bold text-white">Groups</h1>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="p-2 rounded-lg ember-gradient text-white"
            aria-label="Create group"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {groups.length === 0 ? (
            <div className="text-center py-12 px-4 space-y-3">
              <UsersRound className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">No groups yet</p>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="px-4 py-2 rounded-xl ember-gradient text-xs font-semibold text-white"
              >
                Create Group
              </button>
            </div>
          ) : (
            groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => { setSelectedId(g.id); setShowMembers(false); }}
                className={`w-full p-3 rounded-xl text-left flex items-center gap-3 transition-colors ${
                  selectedId === g.id ? 'bg-[#8B5CF6]/15 border border-[#8B5CF6]/30' : 'hover:bg-white/5 border border-transparent'
                }`}
              >
                <Avatar name={g.name} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white truncate">{g.name}</p>
                  <p className="text-xs text-zinc-500 truncate">{g.memberCount} members · {g.lastMessageText}</p>
                </div>
              </button>
            ))
          )}
        </div>
      </aside>

      {/* Active Group Room */}
      <section className={`${selectedId ? 'flex' : 'hidden md:flex'} flex-1 flex-col min-w-0`}>
        {!activeGroup ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3 wallpaper-ember-grid">
            <UsersRound className="w-10 h-10 text-zinc-600" />
            <h2 className="text-xl font-semibold text-white">Select or create a group</h2>
            <p className="text-sm text-zinc-400 max-w-sm">
              Host multi-member chats with admin roles, mentions (@username), reactions, and pinned messages.
            </p>
          </div>
        ) : (
          <>
            <header className="h-16 px-4 bg-[#080c1d] border-b border-white/8 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button type="button" onClick={() => setSelectedId(null)} className="md:hidden text-zinc-300">
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <Avatar name={activeGroup.name} size="sm" />
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-white truncate">{activeGroup.name}</h2>
                  <p className="text-xs text-zinc-500 truncate">{members.length} members</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowMembers((v) => !v)}
                  className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/12 text-xs font-medium text-white"
                >
                  Members
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await removeMemberFromGroup(activeGroup.id, uid);
                      setSelectedId(null);
                      showToast('Left group.', 'info');
                    } catch (err) {
                      showToast(extractErrorMessage(err), 'error');
                    }
                  }}
                  className="p-2 rounded-lg text-zinc-400 hover:text-amber-400"
                  title="Leave group"
                >
                  <LogOut className="w-4 h-4" />
                </button>
                {isGroupAdmin && messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearMsgs(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-xs text-rose-300 inline-flex items-center gap-1"
                    title="Clear group message history"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Clear</span>
                  </button>
                )}
                {activeGroup.creatorId === uid && (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="p-2 rounded-lg text-zinc-400 hover:text-[#FF4D4D]"
                    title="Delete group"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </header>

            <div className="flex-1 flex min-h-0">
              <div className="flex-1 flex flex-col min-w-0">
                <div className="flex-1 overflow-y-auto p-4 space-y-3 wallpaper-carbon">
                  {messages.filter((m) => !m.unsent).map((m) => {
                    const isMine = m.senderId === uid;
                    const canDeleteMsg = isMine || isGroupAdmin;
                    return (
                      <div key={m.id} className={`group flex flex-col gap-1 ${isMine ? 'items-end' : 'items-start'}`}>
                        <div
                          className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm border ${
                            isMine ? 'bg-[#8B5CF6] border-[#8B5CF6]/40 text-white' : 'bg-[#141d3f] border-white/8 text-zinc-100'
                          }`}
                        >
                          {!isMine && (
                            <p className="text-[11px] font-semibold text-[#8B5CF6] mb-0.5">
                              {contactMap.get(m.senderId)?.displayName || m.senderName}{' '}
                              <span className="text-zinc-500 font-normal">
                                @{contactMap.get(m.senderId)?.username || m.senderUsername}
                              </span>
                            </p>
                          )}
                          {m.type === 'poll' && m.poll ? (
                            <PollCard
                              poll={m.poll}
                              parentDocPath={['groups', activeGroup.id, 'messages', m.id]}
                              currentUid={uid}
                              onOrange={isMine}
                              onVote={async (optionIds) => {
                                if (!profile) return;
                                await voteGroupPoll(activeGroup.id, m.id, profile, optionIds);
                              }}
                            />
                          ) : (m.type === 'image' || m.type === 'video' || m.type === 'voice' || m.type === 'document') && safeUrl(m.mediaUrl) ? (
                            <ChatAttachment
                              type={m.type}
                              mediaUrl={m.mediaUrl || ''}
                              fileName={m.fileName}
                              fileSize={m.fileSize}
                              fileType={m.fileType}
                              resourceType={m.mediaResourceType}
                              caption={m.text}
                              isMine={isMine}
                            />
                          ) : (
                            <p className="whitespace-pre-wrap break-words">{m.text}</p>
                          )}
                          <div className="flex items-center justify-between gap-3 mt-1">
                            <div className="flex items-center gap-1">
                              {isGroupAdmin && (
                                <button
                                  type="button"
                                  onClick={() => void toggleGroupMessagePin(activeGroup.id, m)}
                                  className="text-xs opacity-75 hover:opacity-100"
                                  title="Pin message"
                                >
                                  <Pin className="w-3 h-3" />
                                </button>
                              )}
                              {canDeleteMsg && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await unsendGroupMessage(activeGroup.id, m.id);
                                      showToast('Message deleted.', 'info');
                                    } catch (err) {
                                      showToast(extractErrorMessage(err), 'error');
                                    }
                                  }}
                                  className="text-xs opacity-75 hover:opacity-100 hover:text-rose-300"
                                  title="Unsend / delete message for everyone"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            <span className="text-[10px] opacity-70 tabular-nums">{formatTime(m.createdAt)}</span>
                          </div>
                        </div>
                        <ReactionSummaryBar
                          reactions={m.reactions}
                          currentUid={uid}
                          onToggle={(em) => void toggleGroupMessageReaction(activeGroup.id, m, uid, em)}
                        />
                        <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                          <QuickReactionTrigger
                            quickEmojis={['🔥', '👍', '❤️', '😂']}
                            onReact={(em) => void toggleGroupMessageReaction(activeGroup.id, m, uid, em)}
                            align={isMine ? 'right' : 'left'}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {uploading && uploadProgress !== null && (
                  <div className="px-4 py-2 bg-[#0f1632] border-t border-white/8 space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Uploading attachment...</span>
                      <span className="font-mono tabular-nums text-[#8B5CF6]">{uploadProgress}%</span>
                    </div>
                    <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full ember-gradient transition-all duration-150"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                <form onSubmit={handleSend} className="p-3 bg-[#080c1d] border-t border-white/8 flex items-center gap-2">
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
                    className="p-2.5 rounded-xl bg-[#121b3b] hover:bg-white/10 border border-white/8 text-zinc-300 hover:text-[#8B5CF6] transition-colors disabled:opacity-40"
                    title="Attach image, video, audio, PDF, or document"
                    aria-label="Attach file"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPollModal(true)}
                    className="p-2.5 rounded-xl bg-[#121b3b] hover:bg-white/10 border border-white/8 text-zinc-300 hover:text-[#8B5CF6] transition-colors"
                    title="Create poll"
                    aria-label="Create poll"
                  >
                    <BarChart2 className="w-4 h-4" />
                  </button>
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={
                      uploading
                        ? `Uploading${uploadProgress !== null ? ` ${uploadProgress}%` : ''}...`
                        : 'Message group (use @username to mention)...'
                    }
                    className="flex-1 px-4 py-2.5 rounded-xl bg-[#121b3b] border border-white/8 text-sm text-white"
                  />
                  <button type="submit" className="p-2.5 rounded-xl ember-gradient text-white">
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>

              {showMembers && (
                <aside className="w-64 shrink-0 border-l border-white/8 bg-[#080c1d] p-3 overflow-y-auto space-y-3">
                  <h3 className="text-xs font-semibold text-zinc-300">Members ({members.length})</h3>
                  <div className="space-y-2">
                    {members.map((mem) => (
                      <div key={mem.uid} className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="text-white font-medium truncate flex items-center gap-1">
                            {mem.displayName}
                            {mem.role === 'owner' && <Crown className="w-3 h-3 text-[#8B5CF6]" />}
                            {mem.role === 'admin' && <Shield className="w-3 h-3 text-[#3B9EFF]" />}
                          </p>
                          <p className="text-zinc-500">@{contactMap.get(mem.uid)?.username || mem.username}</p>
                        </div>
                        {isGroupAdmin && mem.role !== 'owner' && mem.uid !== uid && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                void setGroupMemberRole(activeGroup.id, mem.uid, mem.role === 'admin' ? 'member' : 'admin')
                              }
                              className="text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-zinc-300"
                            >
                              {mem.role === 'admin' ? 'Demote' : 'Admin'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeMemberFromGroup(activeGroup.id, mem.uid)}
                              className="text-[#FF4D4D] p-1"
                              title="Remove"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  {isGroupAdmin && (
                    <div className="pt-2 border-t border-white/8 space-y-1.5">
                      <p className="text-[11px] text-zinc-500 flex items-center gap-1">
                        <UserPlus className="w-3 h-3" /> Add member
                      </p>
                      {allUsers
                        .filter((u) => !u.isSuspended && !members.some((m) => m.uid === u.uid))
                        .slice(0, 8)
                        .map((u) => (
                          <button
                            key={u.uid}
                            type="button"
                            onClick={() =>
                              profile && void addMemberToGroup(activeGroup.id, profile, u, activeGroup.name)
                            }
                            className="w-full text-left text-xs px-2 py-1.5 rounded-lg hover:bg-white/5 text-zinc-300 truncate"
                          >
                            + @{u.username}
                          </button>
                        ))}
                    </div>
                  )}
                </aside>
              )}
            </div>
          </>
        )}
      </section>

      {/* Create Group Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="w-full max-w-md bg-[#0f1632] border border-white/10 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Create Group</h2>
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
              placeholder="Group name"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
            />
            <textarea
              rows={2}
              maxLength={300}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Description (optional)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white resize-none"
            />
            <div className="max-h-40 overflow-y-auto space-y-1">
              <p className="text-xs text-zinc-400">Select initial members</p>
              {allUsers.filter((u) => u.uid !== uid && !u.isSuspended).map((u) => (
                <label key={u.uid} className="flex items-center gap-2 p-2 rounded-lg hover:bg-white/5 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedNewMembers.has(u.uid)}
                    onChange={() => {
                      setSelectedNewMembers((prev) => {
                        const n = new Set(prev);
                        if (n.has(u.uid)) n.delete(u.uid);
                        else n.add(u.uid);
                        return n;
                      });
                    }}
                    className="accent-[#8B5CF6]"
                  />
                  {u.displayName} (@{u.username})
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-xl bg-white/5 text-sm text-zinc-300">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl ember-gradient text-sm font-semibold text-white">
                Create Group
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={confirmClearMsgs}
        title="Clear all group messages?"
        description="Permanently deletes all messages and uploaded attachments in this group for all members. The group itself and its member list remain intact."
        confirmLabel="Clear Messages"
        onCancel={() => setConfirmClearMsgs(false)}
        onConfirm={async () => {
          setConfirmClearMsgs(false);
          if (!activeGroup) return;
          try {
            const count = await clearGroupMessages(activeGroup.id);
            showToast(`Cleared ${count} message${count === 1 ? '' : 's'}.`, 'success');
          } catch (err) {
            showToast(extractErrorMessage(err), 'error');
          }
        }}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete group?"
        description="This permanently removes the group for all members."
        confirmLabel="Delete group"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setConfirmDelete(false);
          if (activeGroup) {
            try {
              await deleteGroup(activeGroup.id);
              setSelectedId(null);
              showToast('Group deleted.', 'success');
            } catch (err) {
              showToast(extractErrorMessage(err), 'error');
            }
          }
        }}
      />

      <PollCreatorModal
        open={showPollModal && Boolean(activeGroup)}
        contextLabel="Group Poll"
        onClose={() => setShowPollModal(false)}
        onSubmit={async (payload) => {
          if (!profile || !activeGroup) return;
          await createGroupPoll(activeGroup.id, profile, payload);
          showToast('Poll created!', 'success');
        }}
      />
    </div>
  );
}
