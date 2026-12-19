import { useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCcw,
  Video,
  VideoOff,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { useAuth } from '../contexts/AuthContext';
import { useCall } from '../contexts/CallContext';
import { formatDuration } from '../utils/format';

export function CallOverlay() {
  const { profile } = useAuth();
  const {
    activeCall,
    incomingCall,
    localStream,
    remoteStream,
    isMuted,
    isCameraOff,
    durationSeconds,
    connectionState,
    callError,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    toggleCamera,
    switchCamera,
  } = useCall();

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  if (!activeCall && !incomingCall) return null;

  // Incoming Call Screen
  if (incomingCall && !activeCall) {
    return (
      <div className="fixed inset-0 z-[70] bg-[#080808]/95 backdrop-blur-xl flex flex-col items-center justify-between p-10 text-center">
        <div className="text-xs font-medium tracking-widest uppercase text-[#FF6A00]">
          Incoming {incomingCall.type} call
        </div>

        <div className="relative flex flex-col items-center gap-6">
          <div className="relative">
            <span className="absolute inset-0 rounded-full border-2 border-[#FF6A00]/60 animate-call-ring" />
            <Avatar src={incomingCall.callerPhoto} name={incomingCall.callerName} size="xl" />
          </div>
          <div className="space-y-1">
            <h2 className="text-3xl font-bold text-white">{incomingCall.callerName}</h2>
            <p className="text-sm text-zinc-400">@{incomingCall.callerUsername}</p>
          </div>
        </div>

        <div className="flex items-center gap-8">
          <button
            type="button"
            onClick={() => void rejectCall()}
            className="w-16 h-16 rounded-full bg-[#FF3030] text-white flex items-center justify-center shadow-lg hover:opacity-90 transition-opacity"
            aria-label="Decline call"
          >
            <PhoneOff className="w-7 h-7" />
          </button>
          <button
            type="button"
            onClick={() => void acceptCall()}
            className="w-16 h-16 rounded-full ember-gradient ember-glow text-white flex items-center justify-center hover:opacity-90 transition-opacity"
            aria-label="Accept call"
          >
            {incomingCall.type === 'video' ? <Video className="w-7 h-7" /> : <Phone className="w-7 h-7" />}
          </button>
        </div>
      </div>
    );
  }

  if (!activeCall) return null;

  const isCaller = activeCall.callerId === profile?.uid;
  const peerName = isCaller ? activeCall.calleeName : activeCall.callerName;
  const peerUsername = isCaller ? activeCall.calleeUsername : activeCall.callerUsername;
  const peerPhoto = isCaller ? activeCall.calleePhoto : activeCall.callerPhoto;
  const isVideo = activeCall.type === 'video';

  return (
    <div className="fixed inset-0 z-[70] bg-[#080808] flex flex-col justify-between p-6 overflow-hidden">
      {/* Remote Video Background */}
      {isVideo && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 w-full h-full object-cover bg-[#0b0b0b]"
        />
      )}
      {isVideo && <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-transparent to-black/80 pointer-events-none" />}

      {/* Audio element for audio calls */}
      {!isVideo && <video ref={remoteVideoRef} autoPlay playsInline className="hidden" />}

      {/* Top Info */}
      <div className="relative z-10 flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold text-white">{peerName}</p>
          <p className="text-xs text-zinc-400 tabular-nums">
            {activeCall.status === 'ringing'
              ? 'Ringing...'
              : connectionState === 'connected'
              ? `Connected · ${formatDuration(durationSeconds)}`
              : connectionState === 'reconnecting'
              ? 'Reconnecting...'
              : connectionState === 'failed'
              ? 'Connection failed'
              : 'Connecting...'}
          </p>
          {callError && (
            <p className="text-xs text-[#FF5A5A] mt-1 max-w-xs">{callError}</p>
          )}
        </div>
        {isVideo && (
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="w-28 h-40 sm:w-36 sm:h-48 rounded-2xl object-cover border border-white/20 bg-[#111111] shadow-2xl"
          />
        )}
      </div>

      {/* Audio Center Avatar */}
      {!isVideo && (
        <div className="relative z-10 flex flex-col items-center gap-5">
          <div className="relative">
            {activeCall.status === 'ringing' && (
              <span className="absolute inset-0 rounded-full border-2 border-[#FF6A00]/60 animate-call-ring" />
            )}
            <Avatar src={peerPhoto} name={peerName} size="xl" />
          </div>
          <div className="text-center">
            <h2 className="text-2xl font-bold text-white">{peerName}</h2>
            <p className="text-sm text-zinc-400">@{peerUsername}</p>
          </div>
        </div>
      )}

      {/* Bottom Controls */}
      <div className="relative z-10 flex items-center justify-center gap-4 pb-safe">
        <button
          type="button"
          onClick={toggleMute}
          className={`w-13 h-13 rounded-full flex items-center justify-center transition-colors ${
            isMuted ? 'bg-white text-[#080808]' : 'bg-white/15 text-white hover:bg-white/25'
          }`}
          aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
        >
          {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        {isVideo && (
          <>
            <button
              type="button"
              onClick={toggleCamera}
              className={`w-13 h-13 rounded-full flex items-center justify-center transition-colors ${
                isCameraOff ? 'bg-white text-[#080808]' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
              aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
            >
              {isCameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => void switchCamera()}
              className="w-13 h-13 rounded-full bg-white/15 text-white hover:bg-white/25 flex items-center justify-center transition-colors"
              aria-label="Switch camera"
            >
              <RefreshCcw className="w-5 h-5" />
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => void endCall()}
          className="w-14 h-14 rounded-full bg-[#FF3030] text-white flex items-center justify-center shadow-lg hover:opacity-90 transition-opacity"
          aria-label="End call"
        >
          <PhoneOff className="w-6 h-6" />
        </button>
      </div>
    </div>
  );
}
