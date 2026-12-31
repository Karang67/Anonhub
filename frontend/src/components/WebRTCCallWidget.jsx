/**
 * @file WebRTCCallWidget.jsx
 * @description Real-time persistent WebRTC Video Call & Screen Sharing widget styled with Tailwind CSS v4.
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  Video, VideoOff, Mic, MicOff, Tv, PhoneOff,
  RefreshCw, Maximize2, Minimize2, ShieldAlert
} from 'lucide-react';
import { globalCallSession } from '../services/callSession';
import { useFeatureAccess } from '../context/FeatureAccessContext';

const canShareScreen = () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getDisplayMedia);

function getInitials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? (parts[0][0] + parts[1][0]).toUpperCase() : name.slice(0, 2).toUpperCase();
}

const AVATAR_COLORS = ['#7c4dff', '#f50057', '#00bcd4', '#4caf50', '#ff5722', '#2196f3', '#e91e63', '#009688'];

function getAvatarColor(name) {
  if (!name) return AVATAR_COLORS[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export default function WebRTCCallWidget({ projectName, socket, username }) {
  const { isFeatureVisible } = useFeatureAccess();
  const [callState, setCallState] = useState(() => globalCallSession.getState());
  const [maximizedTileId, setMaximizedTileId] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const localVideoRef = useRef(null);
  const localCardRef = useRef(null);

  useEffect(() => {
    if (socket) globalCallSession.attachSocket(socket);
    const unsubscribe = globalCallSession.subscribe((newState) => setCallState({ ...newState }));
    return () => unsubscribe();
  }, [socket]);

  useEffect(() => {
    if (!localVideoRef.current) return;
    const stream = callState.screenSharing && callState.screenStream ? callState.screenStream : callState.localStream;
    if (stream && localVideoRef.current.srcObject !== stream) {
      localVideoRef.current.srcObject = stream;
      localVideoRef.current.play().catch(() => {});
    }
  }, [callState.localStream, callState.screenStream, callState.screenSharing]);

  useEffect(() => {
    if (!projectName) return;
    const persisted = globalCallSession.getPersistedCallState(projectName);
    if (persisted && persisted.active && !callState.inCall) {
      handleJoinCall(false);
    }
  }, [projectName]);

  const handleJoinCall = async (preferScreen = false) => {
    setErrorMsg('');
    if (preferScreen && !canShareScreen()) {
      setErrorMsg('Screen sharing is not supported on this mobile browser.');
      return;
    }
    try {
      await globalCallSession.startCall({ roomName: projectName, username: username || 'Participant', socket, preferScreen });
    } catch (err) {
      console.error('Call join error:', err);
      setErrorMsg(preferScreen ? 'Could not start screen sharing.' : 'Could not access microphone or camera. Please check permissions.');
    }
  };

  const handleLeaveCall = () => {
    globalCallSession.endCall();
    setMaximizedTileId(null);
  };

  const toggleMaximize = (tileId, cardNode) => {
    if (maximizedTileId === tileId) {
      setMaximizedTileId(null);
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    } else {
      setMaximizedTileId(tileId);
      if (cardNode && cardNode.requestFullscreen) {
        cardNode.requestFullscreen().catch(() => {});
      }
    }
  };

  const { inCall, connectionStatus, micMuted, videoMuted, screenSharing, facingMode, peers, remoteStreams } = callState;
  const allowScreen = canShareScreen() && isFeatureVisible('chat.screen_share') && isFeatureVisible('call.screen_share');

  const toolBtn = (active = false, danger = false) =>
    `inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border transition ${
      danger
        ? 'border-rose-500/40 bg-rose-600 text-white hover:bg-rose-500'
        : active
          ? 'border-rose-400/50 bg-rose-500/25 text-rose-300'
          : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
    }`;

  return (
    <div className="flex w-full flex-col gap-2">
      {errorMsg && (
        <div className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-400">
          <ShieldAlert size={14} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!inCall ? (
        <div className="flex w-full flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => handleJoinCall(false)}
            className="inline-flex min-w-[125px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border-none bg-gradient-to-br from-violet-600 to-indigo-600 px-3 py-2.5 text-xs font-semibold text-white shadow transition hover:opacity-90"
            title="Start or Join Voice & Video Call"
          >
            <Video size={15} />
            <span>Join Call</span>
          </button>

          {allowScreen && (
            <button
              type="button"
              onClick={() => handleJoinCall(true)}
              className="inline-flex min-w-[125px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border-none bg-gradient-to-br from-sky-500 to-sky-600 px-3 py-2.5 text-xs font-semibold text-white shadow transition hover:opacity-90"
              title="Join Call sharing your screen"
            >
              <Tv size={15} />
              <span>Share Screen</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-slate-950 p-2.5 text-white shadow-lg">
          <div className="flex items-center justify-between px-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
              <span>{peers.length + 1} In Call</span>
            </div>
            {connectionStatus === 'reconnecting' && (
              <span className="text-[11px] font-semibold text-amber-400">Reconnecting...</span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2">
            {/* Local Video Tile */}
            <div
              ref={localCardRef}
              className={`relative aspect-video overflow-hidden rounded-xl border border-white/10 bg-slate-900 ${
                maximizedTileId === 'local' ? 'fixed inset-0 z-[99999] aspect-auto h-dvh w-screen rounded-none' : ''
              }`}
            >
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={`h-full w-full ${screenSharing ? 'object-contain' : 'object-cover'} ${
                  !screenSharing && facingMode === 'user' ? '-scale-x-100' : ''
                } ${videoMuted && !screenSharing ? 'hidden' : 'block'}`}
              />

              {screenSharing && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); toggleMaximize('local', localCardRef.current); }}
                  className="absolute top-2 right-2 z-10 inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/20 bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur"
                >
                  {maximizedTileId === 'local' ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                  <span>{maximizedTileId === 'local' ? 'Minimize' : 'Maximize'}</span>
                </button>
              )}

              {videoMuted && !screenSharing && (
                <div className="flex h-full w-full items-center justify-center">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-full text-sm font-bold text-white"
                    style={{ background: getAvatarColor(username) }}
                  >
                    {getInitials(username)}
                  </div>
                </div>
              )}

              <div className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur">
                <span className={micMuted ? 'text-rose-400' : 'text-emerald-400'}>
                  {micMuted ? <MicOff size={10} /> : <Mic size={10} />}
                </span>
                <span>{username || 'You'} {screenSharing ? '(Screen)' : ''}</span>
              </div>
            </div>

            {peers.map((peer) => (
              <RemoteVideoCard
                key={peer.socketId}
                peer={peer}
                stream={remoteStreams.get(peer.socketId)}
                isMaximized={maximizedTileId === peer.socketId}
                onToggleMaximize={(cardNode) => toggleMaximize(peer.socketId, cardNode)}
              />
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button type="button" onClick={() => globalCallSession.toggleMic()} className={toolBtn(micMuted)} title={micMuted ? 'Unmute Mic' : 'Mute Mic'}>
              {micMuted ? <MicOff size={16} /> : <Mic size={16} />}
            </button>

            {isFeatureVisible('chat.video_call') && isFeatureVisible('call.video') && (
              <>
                <button type="button" onClick={() => globalCallSession.toggleVideo()} className={toolBtn(videoMuted)} title={videoMuted ? 'Turn Video On' : 'Turn Video Off'}>
                  {videoMuted ? <VideoOff size={16} /> : <Video size={16} />}
                </button>
                <button type="button" onClick={() => globalCallSession.switchCamera()} className={toolBtn(false)} title={`Switch Camera (${facingMode === 'user' ? 'Front' : 'Back'})`}>
                  <RefreshCw size={16} />
                </button>
              </>
            )}

            {allowScreen && (
              <button type="button" onClick={() => globalCallSession.toggleScreenShare()} className={toolBtn(screenSharing)} title={screenSharing ? 'Stop Sharing' : 'Share Screen'}>
                <Tv size={16} />
              </button>
            )}

            <button
              type="button"
              onClick={() => toggleMaximize(maximizedTileId || 'local', localCardRef.current)}
              className={toolBtn(Boolean(maximizedTileId))}
              title={maximizedTileId ? 'Minimize Screen' : 'Maximize Screen'}
            >
              {maximizedTileId ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>

            <button type="button" onClick={handleLeaveCall} className={toolBtn(false, true)} title="Leave Call">
              <PhoneOff size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function RemoteVideoCard({ peer, stream, isMaximized, onToggleMaximize }) {
  const cardRef = useRef(null);
  const videoRef = useRef(null);
  const [hasVideoTrack, setHasVideoTrack] = useState(false);

  useEffect(() => {
    if (!videoRef.current || !stream) return;
    videoRef.current.srcObject = stream;
    videoRef.current.play().catch(() => {});

    const checkTracks = () => {
      const vTracks = stream.getVideoTracks();
      setHasVideoTrack(vTracks.length > 0 && vTracks[0].enabled);
    };

    checkTracks();
    stream.onaddtrack = checkTracks;
    stream.onremovetrack = checkTracks;
  }, [stream]);

  return (
    <div
      ref={cardRef}
      className={`relative aspect-video overflow-hidden rounded-xl border border-white/10 bg-slate-900 ${
        isMaximized ? 'fixed inset-0 z-[99999] aspect-auto h-dvh w-screen rounded-none' : ''
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className={`h-full w-full object-contain ${hasVideoTrack ? 'block' : 'hidden'}`}
      />

      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onToggleMaximize(cardRef.current); }}
        className="absolute top-2 right-2 z-10 inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/20 bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur"
      >
        {isMaximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
        <span>{isMaximized ? 'Minimize' : 'Maximize'}</span>
      </button>

      {!hasVideoTrack && (
        <div className="flex h-full w-full items-center justify-center">
          <div
            className="flex h-12 w-12 items-center justify-center rounded-full text-sm font-bold text-white"
            style={{ background: getAvatarColor(peer.username) }}
          >
            {getInitials(peer.username)}
          </div>
        </div>
      )}

      <div className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur">
        <span className={peer.micMuted ? 'text-rose-400' : 'text-emerald-400'}>
          {peer.micMuted ? <MicOff size={10} /> : <Mic size={10} />}
        </span>
        <span>{peer.username || 'Participant'}</span>
      </div>
    </div>
  );
}
