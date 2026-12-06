'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Room, RoomEvent, Track, RemoteTrack } from 'livekit-client';
import type { ActiveCallState } from './call-provider';
import { findCallSpeaker, microphoneFailure } from '@/lib/calls/audio-devices';
import { ReportModal } from '@/components/safety/report-modal';
import { CallSafetyModal } from '@/components/safety/call-safety-modal';
import {
  Phone,
  PhoneOff,
  Mic,
  MicOff,
  Video,
  VideoOff,
  ShieldAlert,
  AlertTriangle,
  Loader2,
  Clock,
  Radio,
  Volume2,
} from 'lucide-react';
import { toast } from 'sonner';

const AVATARS: Record<string, string> = {
  fox: '??', wolf: '??', cat: '??', panda: '??',
  owl: '??', dragon: '??', unicorn: '??', alien: '??',
  robot: '??', ghost: '??', ninja: '??', astronaut: '?????',
};

interface CallModalProps {
  call: ActiveCallState;
  onAccept: () => Promise<void>;
  onDecline: () => Promise<void>;
  onEnd: () => Promise<void>;
  onToggleVideo: (enabled: boolean) => Promise<void>;
}

export function CallModal({
  call,
  onAccept,
  onDecline,
  onEnd,
  onToggleVideo,
}: CallModalProps) {
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const [micBusy, setMicBusy] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [roomReady, setRoomReady] = useState(false);
  const [remoteConnected, setRemoteConnected] = useState(false);
  const [speakerActive, setSpeakerActive] = useState(false);
  const [outputBusy, setOutputBusy] = useState(false);
  const [audioOutputLabel, setAudioOutputLabel] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showCallSafetyPrompt, setShowCallSafetyPrompt] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [livekitError, setLivekitError] = useState<string | null>(null);

  // Video opt-in
  const myVideoOptIn = call.isCaller ? call.videoEnabledCaller : call.videoEnabledReceiver;
  const partnerVideoOptIn = call.isCaller ? call.videoEnabledReceiver : call.videoEnabledCaller;
  const bothVideoEnabled = call.videoEnabledCaller && call.videoEnabledReceiver;

  // LiveKit refs
  const roomRef = useRef<Room | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const audioContainerRef = useRef<HTMLDivElement>(null);

  // 30s Ringing Timeout for Outgoing Calls
  useEffect(() => {
    if (call.status !== 'ringing_outgoing') return;

    const timer = setTimeout(async () => {
      try {
        await fetch(`/api/calls/${call.callId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'missed' }),
        });
      } catch {}
      toast.info('No answer');
      onEnd();
    }, 30000);

    return () => clearTimeout(timer);
  }, [call.status, call.callId, onEnd]);

  // Duration Timer for Active Calls
  useEffect(() => {
    if (call.status !== 'active') return;
    const interval = setInterval(() => {
      setDuration((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [call.status]);

  // Connect to the configured media room, then publish the microphone.
  useEffect(() => {
    if (call.status !== 'active') return;

    const controller = new AbortController();
    let room: Room | null = null;
    const remoteAudio = new Map<RemoteTrack, HTMLMediaElement>();
    const audioContainer = audioContainerRef.current;
    const isCurrent = () => !controller.signal.aborted;

    async function connectRoom() {
      setConnecting(true);
      setRoomReady(false);
      setRemoteConnected(false);
      setIsMuted(true);
      setMicBusy(false);
      setMicError(null);
      setAudioBlocked(false);
      setSpeakerActive(false);
      setAudioOutputLabel(null);
      setOutputBusy(false);
      setLivekitError(null);

      try {
        const tokenRes = await fetch('/api/calls/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: call.chatId, call_id: call.callId }),
          signal: controller.signal,
        });
        const tokenData = await tokenRes.json();
        if (!isCurrent()) return;
        if (!tokenRes.ok || !tokenData.livekit_url || !tokenData.token) {
          setLivekitError(tokenData.error || 'The audio service could not authorize this call.');
          return;
        }

        const nextRoom = new Room({ adaptiveStream: true, dynacast: true });
        room = nextRoom;
        roomRef.current = nextRoom;

        const syncParticipants = () => {
          if (isCurrent()) setRemoteConnected(nextRoom.remoteParticipants.size > 0);
        };
        nextRoom.on(RoomEvent.ParticipantConnected, syncParticipants);
        nextRoom.on(RoomEvent.ParticipantDisconnected, syncParticipants);
        nextRoom.on(RoomEvent.AudioPlaybackStatusChanged, () => {
          if (isCurrent()) setAudioBlocked(!nextRoom.canPlaybackAudio);
        });
        nextRoom.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
          if (!isCurrent()) return;
          if (track.kind === Track.Kind.Audio && audioContainer && !remoteAudio.has(track)) {
            const element = track.attach();
            remoteAudio.set(track, element);
            audioContainer.appendChild(element);
          } else if (track.kind === Track.Kind.Video && remoteVideoRef.current) {
            track.attach(remoteVideoRef.current);
          }
        });
        nextRoom.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
          track.detach();
          remoteAudio.get(track)?.remove();
          remoteAudio.delete(track);
        });
        nextRoom.on(RoomEvent.Reconnecting, () => {
          if (isCurrent()) setConnecting(true);
        });
        nextRoom.on(RoomEvent.Reconnected, () => {
          if (!isCurrent()) return;
          setConnecting(false);
          setRoomReady(true);
          setAudioBlocked(!nextRoom.canPlaybackAudio);
          syncParticipants();
        });
        nextRoom.on(RoomEvent.Disconnected, () => {
          if (!isCurrent()) return;
          setConnecting(false);
          setRoomReady(false);
          setRemoteConnected(false);
          setLivekitError('Audio disconnected. Reconnect audio to continue.');
        });

        await nextRoom.connect(tokenData.livekit_url, tokenData.token);
        if (!isCurrent()) {
          await nextRoom.disconnect();
          return;
        }
        setConnecting(false);
        setRoomReady(true);
        setAudioBlocked(!nextRoom.canPlaybackAudio);
        syncParticipants();

        setMicBusy(true);
        try {
          const publication = await nextRoom.localParticipant.setMicrophoneEnabled(true);
          if (!publication) throw new Error('No microphone was published');
          if (isCurrent()) setIsMuted(false);
        } catch (error) {
          if (isCurrent()) setMicError(microphoneFailure(error));
        } finally {
          if (isCurrent()) setMicBusy(false);
        }
      } catch (error) {
        if (!isCurrent()) return;
        console.error('LiveKit connection error:', error);
        setLivekitError('Could not connect to the audio service. Try reconnecting.');
      } finally {
        if (isCurrent()) setConnecting(false);
      }
    }

    void connectRoom();
    return () => {
      controller.abort();
      if (roomRef.current === room) roomRef.current = null;
      for (const [track, element] of remoteAudio) {
        track.detach(element);
        element.remove();
      }
      if (room) void room.disconnect();
    };
  }, [call.status, call.chatId, call.callId, attempt]);

  async function handleToggleMic() {
    const room = roomRef.current;
    if (!room || !roomReady || connecting || micBusy) return;
    const enable = isMuted;
    setMicBusy(true);
    setMicError(null);
    // The tap can also unblock incoming audio on browsers that require an explicit gesture.
    if (!room.canPlaybackAudio) void room.startAudio().catch(() => setAudioBlocked(true));
    try {
      const publication = await room.localParticipant.setMicrophoneEnabled(enable);
      if (enable && !publication) throw new Error('No microphone was published');
      if (roomRef.current === room) setIsMuted(!enable);
    } catch (error) {
      if (roomRef.current === room) setMicError(
        enable ? microphoneFailure(error) : 'The microphone could not be muted. Try again or end the call.'
      );
    } finally {
      if (roomRef.current === room) setMicBusy(false);
    }
  }

  async function handleEnableAudio() {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.startAudio();
      if (roomRef.current === room) setAudioBlocked(!room.canPlaybackAudio);
    } catch {
      if (roomRef.current === room) setAudioBlocked(true);
    }
  }

  async function handleAudioOutput() {
    const room = roomRef.current;
    if (!room || !roomReady || connecting || outputBusy) return;
    const devices = navigator.mediaDevices as (MediaDevices & {
      selectAudioOutput?: () => Promise<MediaDeviceInfo>;
    }) | undefined;
    if (!devices || !('setSinkId' in HTMLMediaElement.prototype)) {
      toast.info('This browser controls speaker routing. Use your device’s media output controls or disconnect your headset.');
      return;
    }
    setOutputBusy(true);
    try {
      if (speakerActive) {
        await room.switchActiveDevice('audiooutput', 'default');
        if (roomRef.current === room) {
          setSpeakerActive(false);
          setAudioOutputLabel(null);
        }
      } else if (devices.selectAudioOutput) {
        // Must be called directly from the button gesture, before other asynchronous work.
        const output = await devices.selectAudioOutput();
        await room.switchActiveDevice('audiooutput', output.deviceId);
        if (roomRef.current === room) {
          setSpeakerActive(Boolean(findCallSpeaker([output])));
          setAudioOutputLabel(output.label || 'Selected output');
        }
      } else {
        const speaker = findCallSpeaker(await devices.enumerateDevices());
        if (!speaker) {
          toast.info('No selectable loudspeaker was exposed. Use your device’s media output controls.');
          return;
        }
        await room.switchActiveDevice('audiooutput', speaker.deviceId);
        if (roomRef.current === room) {
          setSpeakerActive(true);
          setAudioOutputLabel(speaker.label);
        }
      }
    } catch {
      toast.info('Audio output didn’t change. Check your device’s media output controls.');
    } finally {
      if (roomRef.current === room) setOutputBusy(false);
    }
  }

  // Camera activation still requires mutual opt-in; run again once media connects.
  useEffect(() => {
    const room = roomRef.current;
    if (call.status !== 'active' || !roomReady || !room) return;
    let cancelled = false;

    async function syncVideo(activeRoom: Room) {
      try {
        const publication = await activeRoom.localParticipant.setCameraEnabled(bothVideoEnabled);
        if (cancelled || roomRef.current !== activeRoom) return;
        if (bothVideoEnabled) {
          if (publication?.videoTrack && localVideoRef.current) {
            publication.videoTrack.attach(localVideoRef.current);
          }
          for (const peer of activeRoom.remoteParticipants.values()) {
            const remote = peer.getTrackPublication(Track.Source.Camera)?.videoTrack;
            if (remote && remoteVideoRef.current) remote.attach(remoteVideoRef.current);
          }
        } else if (localVideoRef.current) {
          localVideoRef.current.srcObject = null;
        }
      } catch {
        if (!cancelled) toast.error('Camera could not be changed. The voice call can continue.');
      }
    }

    void syncVideo(room);
    return () => { cancelled = true; };
  }, [bothVideoEnabled, call.status, roomReady]);

  function formatDuration(sec: number) {
    const mins = Math.floor(sec / 60);
    const secs = sec % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }

  const avatarEmoji = AVATARS[call.otherUserAvatar || ''] || '??';

  // 1. Ringing Incoming Screen
  if (call.status === 'ringing_incoming') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-4 antialiased selection:bg-[var(--color-primary)] selection:text-[var(--color-primary-foreground)]">
        <div className="w-full max-w-sm rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] p-8 shadow-2xl text-center space-y-6">
          <div className="space-y-1.5 font-sans">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs normal-case tracking-normal bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 font-medium">
              <Radio className="w-3 h-3 text-emerald-500" />
              Incoming {call.type === 'video' ? 'video' : 'voice'} call
            </span>
            <h2 className="text-lg font-medium text-[var(--color-text)] font-sans">
              {call.otherUserName}
            </h2>
          </div>

          <div className="mx-auto w-20 h-20 rounded-xl bg-[var(--color-surface-raised)] border border-[var(--color-border)] flex items-center justify-center text-4xl select-none shadow-sm">
            {avatarEmoji}
          </div>

          <p className="text-xs font-sans text-[var(--color-muted)] leading-relaxed">
            Start with voice. Video stays off until you both choose to enable it.
          </p>

          <div className="flex items-center justify-center gap-6 pt-2 font-sans">
            <button
              type="button"
              onClick={onDecline}
              className="flex flex-col items-center gap-1.5 group"
            >
              <div className="w-12 h-12 rounded-lg bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-md transition-colors active:scale-95">
                <PhoneOff className="h-5 w-5" />
              </div>
              <span className="text-xs text-[var(--color-muted)] group-hover:text-red-500">
                Decline
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!localStorage.getItem('anon_has_seen_call_safety_tips')) {
                  setShowCallSafetyPrompt(true);
                } else {
                  onAccept();
                }
              }}
              className="flex flex-col items-center gap-1.5 group"
            >
              <div className="w-12 h-12 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shadow-md transition-colors active:scale-95">
                <Phone className="h-5 w-5" />
              </div>
              <span className="text-xs text-[var(--color-muted)] group-hover:text-emerald-500">
                Connect
              </span>
            </button>
          </div>

          {showCallSafetyPrompt && (
            <CallSafetyModal
              forceOpen={showCallSafetyPrompt}
              onConfirm={() => {
                setShowCallSafetyPrompt(false);
                onAccept();
              }}
              onCancel={() => setShowCallSafetyPrompt(false)}
            />
          )}
        </div>
      </div>
    );
  }

  // 2. Ringing Outgoing Screen
  if (call.status === 'ringing_outgoing') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-4 antialiased selection:bg-[var(--color-primary)] selection:text-[var(--color-primary-foreground)]">
        <div className="w-full max-w-sm rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] p-8 shadow-2xl text-center space-y-6">
          <div className="space-y-1.5 font-sans">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs normal-case tracking-normal bg-[var(--color-surface-raised)] border border-[var(--color-border)] text-[var(--color-primary)] font-medium">
              <Radio className="w-3 h-3 text-[var(--color-primary)]" />
              Calling.
            </span>
            <h2 className="text-lg font-medium text-[var(--color-text)] font-sans">
              {call.otherUserName}
            </h2>
          </div>

          <div className="mx-auto w-20 h-20 rounded-xl bg-[var(--color-surface-raised)] border border-[var(--color-border)] flex items-center justify-center text-4xl select-none shadow-sm">
            {avatarEmoji}
          </div>

          <p className="text-xs font-sans text-[var(--color-muted)]">
            Awaiting peer answer � 30s auto-cancel
          </p>

          <div className="flex justify-center pt-2 font-sans">
            <button
              type="button"
              onClick={onEnd}
              className="flex flex-col items-center gap-1.5 group"
            >
              <div className="w-12 h-12 rounded-lg bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-md transition-colors active:scale-95">
                <PhoneOff className="h-5 w-5" />
              </div>
              <span className="text-xs text-[var(--color-muted)] group-hover:text-red-500">
                Cancel call
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Active Call Screen
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-xs p-2 sm:p-4 antialiased selection:bg-[var(--color-primary)] selection:text-[var(--color-primary-foreground)]">
      <div ref={audioContainerRef} className="hidden" />

      <div className="w-full max-w-xl h-[85vh] sm:h-[80vh] flex flex-col rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-2xl overflow-hidden relative">
        {/* Safety Warning Banner */}
        <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2.5 text-center text-xs font-sans text-amber-500 flex items-center justify-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>Keep it anonymous. Never share personal identity, contacts, or money.</span>
        </div>

        {livekitError && (
          <div className="bg-[var(--color-surface-raised)] border-b border-[var(--color-border)] px-4 py-2 text-center text-xs font-sans text-[var(--color-muted)]">
            <p role="alert">{livekitError}</p>
            {!connecting && !roomReady && (
              <button type="button" className="mt-2 underline" onClick={() => setAttempt((value) => value + 1)}>
                Reconnect audio
              </button>
            )}
          </div>
        )}
        {micError && (
          <p role="alert" className="px-4 py-2 text-center text-xs text-amber-500">{micError}</p>
        )}
        {roomReady && audioBlocked && (
          <button
            type="button"
            onClick={() => void handleEnableAudio()}
            className="px-4 py-3 text-center text-sm font-medium bg-emerald-500/15 text-emerald-500"
          >
            Tap to hear call audio
          </button>
        )}

        {/* Top Header: Partner info & Call Duration */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-[var(--color-border)] bg-[var(--color-surface-raised)]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center justify-center text-base select-none">
              {avatarEmoji}
            </div>
            <div>
              <p className="text-xs font-semibold text-[var(--color-text)]">
                {call.otherUserName}
              </p>
              <p role="status" className="text-xs font-sans text-[var(--color-muted)]">
                {connecting ? 'Connecting audio…' : !roomReady ? 'Audio not connected' :
                  !remoteConnected ? 'Waiting for the other person’s audio connection' : 'Audio connected'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-sans text-[var(--color-muted)] bg-[var(--color-surface)] px-2.5 py-1 rounded border border-[var(--color-border)]">
            <Clock className="h-3 w-3 text-[var(--color-muted)]" />
            <span>{formatDuration(duration)}</span>
          </div>
        </div>

        {/* Main Center Video / Avatar Area */}
        <div className="flex-1 relative flex items-center justify-center bg-[var(--color-bg)] overflow-hidden">
          {bothVideoEnabled ? (
            <div className="relative w-full h-full flex items-center justify-center bg-black">
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="w-full h-full object-cover"
              />

              {/* Local Video Stream PIP */}
              <div className="absolute top-4 right-4 w-28 h-40 rounded-lg overflow-hidden border border-[var(--color-border)] bg-[var(--color-surface)] shadow-lg">
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover -scale-x-100"
                />
                <span className="absolute bottom-1 left-2 text-xs font-sans bg-black/70 px-1 rounded text-white">
                  You
                </span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center space-y-4 p-6 text-center">
              <div className="w-24 h-24 rounded-xl bg-[var(--color-surface-raised)] border border-[var(--color-border)] flex items-center justify-center text-5xl shadow-sm select-none">
                {avatarEmoji}
              </div>

              <div className="space-y-1 max-w-xs font-sans">
                <p className="text-sm font-semibold text-[var(--color-text)] font-sans">
                  Voice call
                </p>
                <p className="text-xs text-[var(--color-muted)] leading-relaxed">
                  {myVideoOptIn && !partnerVideoOptIn
                    ? 'Your camera is armed. Waiting for partner camera opt-in.'
                    : !myVideoOptIn && partnerVideoOptIn
                    ? 'Peer requested mutual camera feed. Enable camera to accept.'
                    : 'Video requires both participants to opt in.'}
                </p>
              </div>

              {myVideoOptIn && !partnerVideoOptIn && (
                <div className="flex items-center gap-2 px-3 py-1 rounded-md bg-[var(--color-surface-raised)] border border-[var(--color-border)] text-[var(--color-primary)] font-sans text-xs">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Waiting for the other person to enable video.</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Control Bar */}
        <div className="p-4 bg-[var(--color-surface-raised)] border-t border-[var(--color-border)] flex items-center justify-between">
          {/* Report Button */}
          <button
            type="button"
            onClick={() => setShowReportModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-sans text-xs text-amber-500 hover:bg-amber-500/10 transition-colors"
            title="Report this user"
            aria-label="Report"
          >
            <ShieldAlert className="h-4 w-4" />
            <span className="hidden sm:inline">Report Peer</span>
          </button>

          {/* Central Media Controls */}
          <div className="flex items-center gap-3">
            {/* Mic Toggle */}
            <button
              type="button"
              onClick={() => void handleToggleMic()}
              disabled={!roomReady || connecting || micBusy}
              className={`w-11 h-11 rounded-lg flex items-center justify-center transition-colors disabled:opacity-40 ${
                isMuted
                  ? 'bg-red-500/10 text-red-500 border border-red-500/30'
                  : 'bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-bg)]'
              }`}
              title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => void handleAudioOutput()}
              disabled={!roomReady || connecting || outputBusy}
              aria-label={speakerActive ? 'Use system default audio output' : 'Select loudspeaker or audio output'}
              aria-pressed={speakerActive}
              title={speakerActive ? 'Use system default audio' : audioOutputLabel || 'Loudspeaker / audio output'}
              className={`w-11 h-11 rounded-lg flex items-center justify-center border transition-colors disabled:opacity-40 ${
                audioOutputLabel ? 'border-emerald-500/40 text-emerald-500' :
                  'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text)]'
              }`}
            >
              <Volume2 className="h-4 w-4" />
            </button>

            {/* Video Toggle */}
            <button
              type="button"
              onClick={() => onToggleVideo(!myVideoOptIn)}
              className={`w-11 h-11 rounded-lg flex items-center justify-center transition-colors ${
                myVideoOptIn
                  ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)] shadow-sm'
                  : 'bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-bg)]'
              }`}
              title={
                myVideoOptIn
                  ? 'Turn camera off'
                  : 'Turn camera on (both users must opt in)'
              }
              aria-label="Toggle Video"
            >
              {myVideoOptIn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
            </button>

            {/* End Call Button */}
            <button
              type="button"
              onClick={onEnd}
              className="w-11 h-11 rounded-lg bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-sm transition-colors active:scale-95"
              title="Terminate call"
              aria-label="End Call"
            >
              <PhoneOff className="h-4 w-4" />
            </button>
          </div>

          <div className="w-16 hidden sm:block" />
        </div>
      </div>

      {showReportModal && (
        <ReportModal
          isOpen={showReportModal}
          onClose={() => setShowReportModal(false)}
          targetUserId={call.otherUserId}
          targetUserName={call.otherUserName}
        />
      )}
    </div>
  );
}

