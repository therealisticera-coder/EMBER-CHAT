import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { buildIceServers, db } from '../firebase/config';
import type { CallRecord, UserProfile } from '../types';
import { randomId } from '../utils/format';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { createNotification } from '../services/notifications';
import { playNotificationChime } from '../utils/audio';

export type CallConnectionState =
  | 'idle'
  | 'calling'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed';

interface CallContextValue {
  activeCall: CallRecord | null;
  incomingCall: CallRecord | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isCameraOff: boolean;
  durationSeconds: number;
  connectionState: CallConnectionState;
  callError: string;
  startCall: (peer: UserProfile, type: 'audio' | 'video') => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMute: () => void;
  toggleCamera: () => void;
  switchCamera: () => Promise<void>;
}

const CallContext = createContext<CallContextValue | null>(null);

export function CallProvider({ children }: { children: ReactNode }) {
  const { profile, authReady } = useAuth();
  const { showToast } = useToast();

  const [activeCall, setActiveCall] = useState<CallRecord | null>(null);
  const [incomingCall, setIncomingCall] = useState<CallRecord | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [connectionState, setConnectionState] = useState<CallConnectionState>('idle');
  const [callError, setCallError] = useState('');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const activeCallUnsubRef = useRef<(() => void) | null>(null);
  const candUnsubsRef = useRef<(() => void)[]>([]);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const timerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const flushPendingCandidates = useCallback(async (pc: RTCPeerConnection) => {
    if (!pc.currentRemoteDescription) return;
    const queued = [...pendingCandidatesRef.current];
    pendingCandidatesRef.current = [];
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore stale candidates
      }
    }
  }, []);

  const cleanupMedia = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    candUnsubsRef.current.forEach((u) => u());
    candUnsubsRef.current = [];
    pendingCandidatesRef.current = [];
    if (activeCallUnsubRef.current) {
      activeCallUnsubRef.current();
      activeCallUnsubRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setLocalStream(null);
    setRemoteStream(null);
    setIsMuted(false);
    setIsCameraOff(false);
    setDurationSeconds(0);
    setConnectionState('idle');
    setCallError('');
  }, []);

  const attachConnectionMonitors = useCallback((pc: RTCPeerConnection, isCaller: boolean) => {
    const updateFromStates = () => {
      const conn = pc.connectionState;
      const ice = pc.iceConnectionState;

      if (conn === 'connected' || ice === 'connected' || ice === 'completed') {
        if (reconnectTimerRef.current) {
          window.clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        setConnectionState('connected');
        setCallError('');
      } else if (conn === 'connecting' || ice === 'checking') {
        setConnectionState('connecting');
      } else if (conn === 'disconnected' || ice === 'disconnected') {
        setConnectionState('reconnecting');
        if (isCaller && !reconnectTimerRef.current) {
          reconnectTimerRef.current = window.setTimeout(() => {
            reconnectTimerRef.current = null;
            try {
              pc.restartIce?.();
            } catch {
              // ignore if unsupported
            }
          }, 2000);
        }
      } else if (conn === 'failed' || ice === 'failed') {
        setConnectionState('failed');
        setCallError(
          'Peer-to-peer connection failed. Strict networks/firewalls may require a configured TURN relay server.'
        );
      }
    };

    pc.onconnectionstatechange = updateFromStates;
    pc.oniceconnectionstatechange = updateFromStates;
  }, []);

  // Listen for incoming ringing calls
  useEffect(() => {
    if (!authReady || !profile?.uid) return;
    const q = query(
      collection(db, 'calls'),
      where('calleeId', '==', profile.uid),
      where('status', '==', 'ringing'),
      limit(5)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty && !activeCall) {
          const call = snap.docs[0].data() as CallRecord;
          setIncomingCall(call);
          playNotificationChime(true);
        } else if (snap.empty) {
          setIncomingCall(null);
        }
      },
      () => {}
    );
    return unsub;
  }, [authReady, profile?.uid, activeCall]);

  // Call duration timer runs ONLY when WebRTC reports an actual connected media path
  useEffect(() => {
    if (activeCall?.status === 'accepted' && connectionState === 'connected') {
      if (!timerRef.current) {
        timerRef.current = window.setInterval(() => {
          setDurationSeconds((s) => s + 1);
        }, 1000);
      }
    } else if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, [activeCall?.status, connectionState]);

  const startCall = useCallback(
    async (peer: UserProfile, type: 'audio' | 'video') => {
      if (!profile) return;
      if (!navigator.mediaDevices?.getUserMedia) {
        showToast('Your browser does not support audio/video calling.', 'error');
        return;
      }
      cleanupMedia();
      setConnectionState('calling');
      const callId = randomId('call');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: type === 'video' ? { facingMode } : false,
        });
        localStreamRef.current = stream;
        setLocalStream(stream);

        const pc = new RTCPeerConnection({ iceServers: buildIceServers() });
        pcRef.current = pc;
        attachConnectionMonitors(pc, true);

        const remote = new MediaStream();
        setRemoteStream(remote);

        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        pc.ontrack = (event) => {
          const incomingStream = event.streams[0];
          if (incomingStream) {
            incomingStream.getTracks().forEach((track) => {
              if (!remote.getTracks().some((t) => t.id === track.id)) {
                remote.addTrack(track);
              }
            });
          } else {
            remote.addTrack(event.track);
          }
          setRemoteStream(new MediaStream(remote.getTracks()));
        };

        let callDocReady = false;
        const bufferedOfferCandidates: RTCIceCandidateInit[] = [];
        pc.onicecandidate = (event) => {
          if (event.candidate) {
            const json = event.candidate.toJSON();
            if (callDocReady) {
              void addDoc(collection(db, 'calls', callId, 'offerCandidates'), json).catch(() => {});
            } else {
              bufferedOfferCandidates.push(json);
            }
          }
        };

        const offerDesc = await pc.createOffer();
        await pc.setLocalDescription(offerDesc);

        const callData = {
          id: callId,
          callerId: profile.uid,
          callerName: profile.displayName,
          callerUsername: profile.username,
          callerPhoto: profile.photoURL || '',
          calleeId: peer.uid,
          calleeName: peer.displayName,
          calleeUsername: peer.username,
          calleePhoto: peer.photoURL || '',
          type,
          status: 'ringing' as const,
          offer: { type: offerDesc.type, sdp: offerDesc.sdp || '' },
          answer: null,
          durationSeconds: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        await setDoc(doc(db, 'calls', callId), callData);
        callDocReady = true;
        while (bufferedOfferCandidates.length > 0) {
          const nextCand = bufferedOfferCandidates.shift();
          if (nextCand) {
            void addDoc(collection(db, 'calls', callId, 'offerCandidates'), nextCand).catch(() => {});
          }
        }
        setActiveCall({ ...callData, createdAt: null, updatedAt: null });

        await createNotification({
          recipientId: peer.uid,
          actorId: profile.uid,
          actorName: profile.displayName,
          actorUsername: profile.username,
          type: 'incoming_call',
          title: `Incoming ${type} call`,
          body: `${profile.displayName} is calling you.`,
          targetPath: 'chats',
        });

        activeCallUnsubRef.current = onSnapshot(doc(db, 'calls', callId), async (snap) => {
          if (!snap.exists()) return;
          const data = snap.data() as CallRecord;
          setActiveCall(data);
          if (data.status === 'accepted' && !pc.currentRemoteDescription && data.answer?.sdp) {
            setConnectionState((prev) => (prev === 'connected' ? 'connected' : 'connecting'));
            await pc.setRemoteDescription(
              new RTCSessionDescription({ type: 'answer', sdp: data.answer.sdp })
            );
            await flushPendingCandidates(pc);
          }
          if (['rejected', 'ended', 'missed'].includes(data.status)) {
            if (data.status === 'rejected') showToast(`${peer.displayName} declined the call.`, 'info');
            cleanupMedia();
            setActiveCall(null);
          }
        });

        const candUnsub = onSnapshot(collection(db, 'calls', callId, 'answerCandidates'), (snap) => {
          snap.docChanges().forEach((change) => {
            if (change.type === 'added') {
              const cand = change.doc.data() as RTCIceCandidateInit;
              if (pc.currentRemoteDescription) {
                void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
              } else {
                pendingCandidatesRef.current.push(cand);
              }
            }
          });
        });
        candUnsubsRef.current.push(candUnsub);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.name === 'NotAllowedError'
              ? 'Microphone/camera permission denied. Allow media access in your browser to place calls.'
              : err.name === 'NotFoundError'
              ? 'No microphone or camera device was detected.'
              : err.message
            : 'Failed to start call.';
        setCallError(msg);
        showToast(msg, 'error');
        cleanupMedia();
        setActiveCall(null);
      }
    },
    [profile, cleanupMedia, facingMode, showToast, attachConnectionMonitors, flushPendingCandidates]
  );

  const acceptCall = useCallback(async () => {
    if (!incomingCall) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast('Your browser does not support audio/video calling.', 'error');
      return;
    }
    const call = incomingCall;
    setIncomingCall(null);
    cleanupMedia();
    setConnectionState('connecting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: call.type === 'video' ? { facingMode } : false,
      });
      localStreamRef.current = stream;
      setLocalStream(stream);

      const pc = new RTCPeerConnection({ iceServers: buildIceServers() });
      pcRef.current = pc;
      attachConnectionMonitors(pc, false);

      const remote = new MediaStream();
      setRemoteStream(remote);

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      pc.ontrack = (event) => {
        const incomingStream = event.streams[0];
        if (incomingStream) {
          incomingStream.getTracks().forEach((track) => {
            if (!remote.getTracks().some((t) => t.id === track.id)) {
              remote.addTrack(track);
            }
          });
        } else {
          remote.addTrack(event.track);
        }
        setRemoteStream(new MediaStream(remote.getTracks()));
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addDoc(collection(db, 'calls', call.id, 'answerCandidates'), event.candidate.toJSON());
        }
      };

      // Subscribe to caller ICE candidates immediately (buffered until remoteDescription is set)
      const candUnsub = onSnapshot(collection(db, 'calls', call.id, 'offerCandidates'), (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const cand = change.doc.data() as RTCIceCandidateInit;
            if (pc.currentRemoteDescription) {
              void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
            } else {
              pendingCandidatesRef.current.push(cand);
            }
          }
        });
      });
      candUnsubsRef.current.push(candUnsub);

      if (call.offer?.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: call.offer.sdp }));
        await flushPendingCandidates(pc);
      }
      const answerDesc = await pc.createAnswer();
      await pc.setLocalDescription(answerDesc);

      await updateDoc(doc(db, 'calls', call.id), {
        status: 'accepted',
        answer: { type: answerDesc.type, sdp: answerDesc.sdp || '' },
        updatedAt: serverTimestamp(),
      });

      setActiveCall({ ...call, status: 'accepted' });

      activeCallUnsubRef.current = onSnapshot(doc(db, 'calls', call.id), (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as CallRecord;
        setActiveCall(data);
        if (['ended', 'rejected', 'missed'].includes(data.status)) {
          cleanupMedia();
          setActiveCall(null);
        }
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Camera/microphone permission is required to answer this call.'
          : err instanceof Error && err.name === 'NotFoundError'
          ? 'No microphone or camera device was detected.'
          : 'Could not connect WebRTC call.';
      setCallError(msg);
      showToast(msg, 'error');
      await updateDoc(doc(db, 'calls', call.id), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      cleanupMedia();
      setActiveCall(null);
    }
  }, [incomingCall, cleanupMedia, facingMode, showToast, attachConnectionMonitors, flushPendingCandidates]);

  const rejectCall = useCallback(async () => {
    if (!incomingCall) return;
    const call = incomingCall;
    setIncomingCall(null);
    await updateDoc(doc(db, 'calls', call.id), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }, [incomingCall]);

  const endCall = useCallback(async () => {
    const call = activeCall;
    const elapsed = durationSeconds;
    cleanupMedia();
    setActiveCall(null);
    if (call) {
      const newStatus = call.status === 'ringing' ? 'missed' : 'ended';
      await updateDoc(doc(db, 'calls', call.id), {
        status: newStatus,
        durationSeconds: elapsed,
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      if (newStatus === 'missed' && profile && call.callerId === profile.uid) {
        await createNotification({
          recipientId: call.calleeId,
          actorId: profile.uid,
          actorName: profile.displayName,
          actorUsername: profile.username,
          type: 'missed_call',
          title: `Missed ${call.type} call`,
          body: `You missed a ${call.type} call from ${profile.displayName}.`,
          targetPath: 'chats',
        });
      }
    }
  }, [activeCall, durationSeconds, cleanupMedia, profile]);

  const toggleMute = useCallback(() => {
    if (!localStreamRef.current) return;
    const next = !isMuted;
    localStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setIsMuted(next);
  }, [isMuted]);

  const toggleCamera = useCallback(() => {
    if (!localStreamRef.current) return;
    const next = !isCameraOff;
    localStreamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setIsCameraOff(next);
  }, [isCameraOff]);

  const switchCamera = useCallback(async () => {
    if (!localStreamRef.current || activeCall?.type !== 'video') return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
      });
      const newTrack = newStream.getVideoTracks()[0];
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) await sender.replaceTrack(newTrack);
      const oldTrack = localStreamRef.current.getVideoTracks()[0];
      if (oldTrack) {
        localStreamRef.current.removeTrack(oldTrack);
        oldTrack.stop();
      }
      localStreamRef.current.addTrack(newTrack);
      setFacingMode(nextFacing);
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
    } catch {
      showToast('Camera switching is not supported on this device.', 'info');
    }
  }, [facingMode, activeCall?.type, showToast]);

  return (
    <CallContext.Provider
      value={{
        activeCall,
        incomingCall,
        localStream,
        remoteStream,
        isMuted,
        isCameraOff,
        durationSeconds,
        connectionState,
        callError,
        startCall,
        acceptCall,
        rejectCall,
        endCall,
        toggleMute,
        toggleCamera,
        switchCamera,
      }}
    >
      {children}
    </CallContext.Provider>
  );
}

export function useCall() {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall must be used inside CallProvider');
  return ctx;
}
