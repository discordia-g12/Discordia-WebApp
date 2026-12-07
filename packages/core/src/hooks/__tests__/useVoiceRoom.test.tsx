import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useVoiceRoom, voiceDisconnectMessage, SPEAKING_HOLD_MS, toPublishPermissions } from '../useVoiceRoom';
import { createVoicePrefsStore, setVoicePlatform, type LiveKitModule } from '../../voice/platform';

const mockJoinVoiceChannel = vi.fn();
const mockLeaveVoiceChannel = vi.fn();

vi.mock('../../api/voice', () => ({
  joinVoiceChannel: (...args: unknown[]) => mockJoinVoiceChannel(...args),
  leaveVoiceChannel: (...args: unknown[]) => mockLeaveVoiceChannel(...args),
}));

class FakeParticipant {
  isSpeaking = false;
  isMicrophoneEnabled = false;
  setVolume = vi.fn();
  // Publicación de la cámara y de pantalla: { track, isMuted } o nada si no la publicó
  cameraPublication: { track: object; isMuted: boolean } | undefined;
  screenPublication: { track: object; isMuted: boolean } | undefined;
  screenAudioPublication: { track: object; isMuted: boolean } | undefined;
  getTrackPublication = vi.fn((source: string) => {
    if (source === 'camera') return this.cameraPublication;
    if (source === 'screen_share') return this.screenPublication;
    if (source === 'screen_share_audio') return this.screenAudioPublication;
    return undefined;
  });
  constructor(public identity: string) {}
}

class FakeLocalParticipant extends FakeParticipant {
  // Lo que LiveKit informa que puede publicar (canPublishSources con el enum numérico del protocolo)
  permissions: { canPublish: boolean; canPublishSources: number[] } | undefined;
  setMicrophoneEnabled = vi.fn(async (enabled: boolean) => {
    if (FakeRoom.micDenied) throw new Error('NotAllowedError');
    this.isMicrophoneEnabled = enabled;
  });
  publishTrack = vi.fn(async (track: { source?: string }) => {
    if (track.source === 'screen_share') {
      this.screenPublication = { track, isMuted: false };
    } else if (track.source === 'screen_share_audio') {
      this.screenAudioPublication = { track, isMuted: false };
    } else {
      this.cameraPublication = { track, isMuted: false };
    }
  });
  unpublishTrack = vi.fn(async (track: { stop: () => void; source?: string }) => {
    track.stop();
    if (track.source === 'screen_share' || this.screenPublication?.track === track) {
      this.screenPublication = undefined;
    } else if (track.source === 'screen_share_audio' || this.screenAudioPublication?.track === track) {
      this.screenAudioPublication = undefined;
    } else {
      this.cameraPublication = undefined;
    }
  });
}

class FakeRoom {
  static instances: FakeRoom[] = [];
  static micDenied = false;
  static cameraDenied = false;
  static screenDenied = false;

  state = 'disconnected';
  localParticipant = new FakeLocalParticipant('me');
  remoteParticipants = new Map<string, FakeParticipant>();
  listeners: Record<string, ((...args: unknown[]) => void)[]> = {};

  connect = vi.fn(async () => {
    this.state = 'connected';
  });
  disconnect = vi.fn(async () => {
    this.state = 'disconnected';
  });
  startAudio = vi.fn(async () => undefined);

  constructor() {
    FakeRoom.instances.push(this);
  }

  on(event: string, cb: (...args: unknown[]) => void) {
    (this.listeners[event] ||= []).push(cb);
    return this;
  }

  removeAllListeners() {
    this.listeners = {};
    return this;
  }

  emit(event: string, ...args: unknown[]) {
    (this.listeners[event] || []).forEach((cb) => cb(...args));
  }

  addRemote(identity: string) {
    const participant = new FakeParticipant(identity);
    participant.isMicrophoneEnabled = true;
    this.remoteParticipants.set(identity, participant);
    this.emit('participantConnected', participant);
    return participant;
  }
}

// livekit-client falso: la sala lo recibe de la plataforma (en la web, el import del paquete real)
const fakeLiveKit = {
  Room: vi.fn(function () {
    return new FakeRoom();
  }),
  RoomEvent: {
    TrackSubscribed: 'trackSubscribed',
    TrackUnsubscribed: 'trackUnsubscribed',
    ParticipantConnected: 'participantConnected',
    ParticipantDisconnected: 'participantDisconnected',
    ActiveSpeakersChanged: 'activeSpeakersChanged',
    TrackMuted: 'trackMuted',
    TrackUnmuted: 'trackUnmuted',
    TrackPublished: 'trackPublished',
    TrackUnpublished: 'trackUnpublished',
    LocalTrackPublished: 'localTrackPublished',
    LocalTrackUnpublished: 'localTrackUnpublished',
    ParticipantPermissionsChanged: 'participantPermissionsChanged',
    ConnectionStateChanged: 'connectionStateChanged',
    Disconnected: 'disconnected',
  },
  ConnectionState: {
    Disconnected: 'disconnected',
    Connecting: 'connecting',
    Connected: 'connected',
    Reconnecting: 'reconnecting',
    SignalReconnecting: 'signalReconnecting',
  },
  Track: {
    Kind: { Audio: 'audio', Video: 'video' },
    Source: {
      Camera: 'camera',
      Microphone: 'microphone',
      ScreenShare: 'screen_share',
      ScreenShareAudio: 'screen_share_audio',
    },
  },
  // En la web acá el navegador pide el permiso de cámara
  createLocalVideoTrack: vi.fn(async () => {
    if (FakeRoom.cameraDenied) throw new Error('NotAllowedError');
    return { kind: 'video', sid: 'local-cam', stop: vi.fn() };
  }),
  createLocalScreenTracks: vi.fn(async () => {
    if (FakeRoom.screenDenied) throw new Error('NotAllowedError');
    const mediaStreamTrack = new EventTarget();
    return [
      { kind: 'video', source: 'screen_share', sid: 'local-screen', mediaStreamTrack, stop: vi.fn() },
      { kind: 'audio', source: 'screen_share_audio', sid: 'local-screen-audio', stop: vi.fn() },
    ];
  }),
  // Los mismos valores que el enum de @livekit/protocol
  DisconnectReason: { UNKNOWN_REASON: 0, CLIENT_INITIATED: 1, DUPLICATE_IDENTITY: 2, PARTICIPANT_REMOVED: 4, ROOM_DELETED: 5 },
} as unknown as LiveKitModule;

/** Plataforma como la web: startAudio al conectar y preferencias en localStorage. */
function registerWebLikePlatform() {
  setVoicePlatform({
    livekit: () => fakeLiveKit,
    afterConnect: (room) => room.startAudio().catch(() => undefined),
    prefs: createVoicePrefsStore(localStorage),
  });
}

describe('useVoiceRoom', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    FakeRoom.instances = [];
    FakeRoom.micDenied = false;
    FakeRoom.cameraDenied = false;
    FakeRoom.screenDenied = false;
    localStorage.clear();
    registerWebLikePlatform();
    mockJoinVoiceChannel.mockResolvedValue({ token: 'lk-token', url: 'ws://livekit.test' });
    mockLeaveVoiceChannel.mockResolvedValue(undefined);
  });

  it('se une al canal: pide el token, conecta a LiveKit y activa el micrófono', async () => {
    const { result } = renderHook(() => useVoiceRoom());

    let joinResult;
    await act(async () => {
      joinResult = await result.current.join('chan-1');
    });

    expect(mockJoinVoiceChannel).toHaveBeenCalledWith('chan-1');
    const room = FakeRoom.instances[0];
    expect(room.connect).toHaveBeenCalledWith('ws://livekit.test', 'lk-token');
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(true);
    expect(joinResult).toEqual({ microphoneAvailable: true });
    expect(result.current.channelId).toBe('chan-1');
    expect(result.current.connectionState).toBe('connected');
    expect(result.current.participants).toEqual([
      { id: 'me', isLocal: true, isSpeaking: false, isMuted: false, videoTrack: null, screenShareTrack: null },
    ]);
  });

  it('no vuelve a unirse si ya está en ese canal', async () => {
    const { result } = renderHook(() => useVoiceRoom());

    await act(async () => {
      await Promise.all([result.current.join('chan-1'), result.current.join('chan-1')]);
    });

    expect(mockJoinVoiceChannel).toHaveBeenCalledTimes(1);
    expect(FakeRoom.instances).toHaveLength(1);
  });

  it('al cambiar de canal cierra la sala anterior', async () => {
    const { result } = renderHook(() => useVoiceRoom());

    await act(async () => {
      await result.current.join('chan-1');
    });
    await act(async () => {
      await result.current.join('chan-2');
    });

    expect(FakeRoom.instances[0].disconnect).toHaveBeenCalled();
    expect(FakeRoom.instances).toHaveLength(2);
    expect(result.current.channelId).toBe('chan-2');
  });

  it('si el backend rechaza el join, vuelve a desconectado y propaga el error', async () => {
    mockJoinVoiceChannel.mockRejectedValue(new Error('403'));
    const { result } = renderHook(() => useVoiceRoom());

    await act(async () => {
      await expect(result.current.join('chan-1')).rejects.toThrow('403');
    });

    expect(result.current.channelId).toBeNull();
    expect(result.current.connectionState).toBe('disconnected');
    expect(FakeRoom.instances).toHaveLength(0);
  });

  it('si no hay permiso de micrófono queda conectado pero silenciado', async () => {
    FakeRoom.micDenied = true;
    const { result } = renderHook(() => useVoiceRoom());

    let joinResult;
    await act(async () => {
      joinResult = await result.current.join('chan-1');
    });

    expect(joinResult).toEqual({ microphoneAvailable: false });
    expect(result.current.connectionState).toBe('connected');
    expect(result.current.isMuted).toBe(true);
  });

  it('respeta el mute elegido antes de conectarse', async () => {
    const { result } = renderHook(() => useVoiceRoom());

    act(() => {
      result.current.toggleMute();
    });
    await act(async () => {
      await result.current.join('chan-1');
    });

    expect(FakeRoom.instances[0].localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(false);
    expect(result.current.isMuted).toBe(true);
  });

  it('agrega participantes remotos cuando entran a la sala', async () => {
    const { result } = renderHook(() => useVoiceRoom());
    await act(async () => {
      await result.current.join('chan-1');
    });

    act(() => {
      FakeRoom.instances[0].addRemote('auth0|otro');
    });

    expect(result.current.participants.map((p) => p.id)).toEqual(['me', 'auth0|otro']);
  });

  it('deafen silencia a todos y al micrófono; al desactivarlo restaura el estado previo', async () => {
    const { result } = renderHook(() => useVoiceRoom());
    await act(async () => {
      await result.current.join('chan-1');
    });
    const remote = FakeRoom.instances[0].addRemote('auth0|otro');

    await act(async () => {
      result.current.toggleDeafen();
    });
    expect(result.current.isDeafened).toBe(true);
    expect(result.current.isMuted).toBe(true);
    expect(remote.setVolume).toHaveBeenLastCalledWith(0);

    await act(async () => {
      result.current.toggleDeafen();
    });
    expect(result.current.isDeafened).toBe(false);
    expect(result.current.isMuted).toBe(false);
    expect(remote.setVolume).toHaveBeenLastCalledWith(1);
  });

  it('silenciar localmente solo afecta a ese participante', async () => {
    const { result } = renderHook(() => useVoiceRoom());
    await act(async () => {
      await result.current.join('chan-1');
    });
    const remote = FakeRoom.instances[0].addRemote('auth0|otro');

    act(() => {
      result.current.toggleLocalMute('auth0|otro');
    });

    expect(remote.setVolume).toHaveBeenLastCalledWith(0);
    expect(result.current.locallyMutedUsers).toEqual({ 'auth0|otro': true });
  });

  it('un participante silenciado para mí no aparece como hablando', async () => {
    const { result } = renderHook(() => useVoiceRoom());
    await act(async () => {
      await result.current.join('chan-1');
    });
    const remote = FakeRoom.instances[0].addRemote('auth0|otro');
    remote.isSpeaking = true;
    act(() => FakeRoom.instances[0].emit('activeSpeakersChanged'));
    expect(result.current.participants.find((p) => p.id === 'auth0|otro')?.isSpeaking).toBe(true);

    act(() => result.current.toggleLocalMute('auth0|otro'));
    expect(result.current.participants.find((p) => p.id === 'auth0|otro')?.isSpeaking).toBe(false);

    // Sigue hablando para LiveKit, pero para mí no
    act(() => FakeRoom.instances[0].emit('activeSpeakersChanged'));
    expect(result.current.participants.find((p) => p.id === 'auth0|otro')?.isSpeaking).toBe(false);

    act(() => result.current.toggleLocalMute('auth0|otro'));
    expect(result.current.participants.find((p) => p.id === 'auth0|otro')?.isSpeaking).toBe(true);
  });

  it('ensordecido, nadie aparece como hablando', async () => {
    const { result } = renderHook(() => useVoiceRoom());
    await act(async () => {
      await result.current.join('chan-1');
    });
    const remote = FakeRoom.instances[0].addRemote('auth0|otro');
    remote.isSpeaking = true;
    act(() => FakeRoom.instances[0].emit('activeSpeakersChanged'));
    expect(result.current.participants.find((p) => p.id === 'auth0|otro')?.isSpeaking).toBe(true);

    await act(async () => {
      result.current.toggleDeafen();
    });
    expect(result.current.participants.find((p) => p.id === 'auth0|otro')?.isSpeaking).toBe(false);

    await act(async () => {
      result.current.toggleDeafen();
    });
    expect(result.current.participants.find((p) => p.id === 'auth0|otro')?.isSpeaking).toBe(true);
  });

  describe('retención del indicador de quién habla', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    const setup = async () => {
      vi.useFakeTimers();
      const { result } = renderHook(() => useVoiceRoom());
      await act(async () => {
        await result.current.join('chan-1');
      });
      let remote!: FakeParticipant;
      act(() => {
        remote = FakeRoom.instances[0].addRemote('auth0|otro');
      });
      const other = () => result.current.participants.find((p) => p.id === 'auth0|otro')!;
      const speak = (speaking: boolean) =>
        act(() => {
          remote.isSpeaking = speaking;
          FakeRoom.instances[0].emit('activeSpeakersChanged');
        });
      return { result, remote, other, speak };
    };

    it('se mantiene en las pausas cortas entre palabras', async () => {
      const { other, speak } = await setup();
      speak(true);
      expect(other().isSpeaking).toBe(true);

      // Pausa corta: LiveKit lo desmarca, pero el indicador sigue
      speak(false);
      act(() => vi.advanceTimersByTime(SPEAKING_HOLD_MS / 2));
      expect(other().isSpeaking).toBe(true);

      // Vuelve a hablar antes de que venza: sigue sin cortes
      speak(true);
      speak(false);
      act(() => vi.advanceTimersByTime(SPEAKING_HOLD_MS / 2));
      expect(other().isSpeaking).toBe(true);
    });

    it('se apaga después del tiempo de retención sin hablar', async () => {
      const { other, speak } = await setup();
      speak(true);
      speak(false);
      act(() => vi.advanceTimersByTime(SPEAKING_HOLD_MS + 10));
      expect(other().isSpeaking).toBe(false);
    });

    it('se corta al instante si apaga el micrófono', async () => {
      const { other, remote, speak } = await setup();
      speak(true);
      act(() => {
        remote.isMicrophoneEnabled = false;
        FakeRoom.instances[0].emit('trackMuted');
      });
      expect(other().isSpeaking).toBe(false);
    });

    it('se corta al instante si lo silenciás para vos', async () => {
      const { result, other, speak } = await setup();
      speak(true);
      act(() => result.current.toggleLocalMute('auth0|otro'));
      expect(other().isSpeaking).toBe(false);
    });
  });

  it('silenciado para mí con el micrófono apagado: cuando lo prende, su audio llega en 0', async () => {
    const { result } = renderHook(() => useVoiceRoom());
    await act(async () => {
      await result.current.join('chan-1');
    });
    let remote!: FakeParticipant;
    act(() => {
      remote = FakeRoom.instances[0].addRemote('auth0|otro');
      remote.isMicrophoneEnabled = false;
    });

    act(() => result.current.toggleLocalMute('auth0|otro'));
    remote.setVolume.mockClear();

    // Prende el micrófono: LiveKit publica un track nuevo y avisa (publicado / desmuteado)
    act(() => {
      remote.isMicrophoneEnabled = true;
      FakeRoom.instances[0].emit('trackPublished');
      FakeRoom.instances[0].emit('trackUnmuted');
    });

    expect(remote.setVolume).toHaveBeenCalled();
    expect(remote.setVolume).not.toHaveBeenCalledWith(1);
    expect(remote.setVolume).toHaveBeenLastCalledWith(0);
  });

  it('al dejar de silenciarlo para mí vuelve a volumen 1', async () => {
    const { result } = renderHook(() => useVoiceRoom());
    await act(async () => {
      await result.current.join('chan-1');
    });
    let remote!: FakeParticipant;
    act(() => {
      remote = FakeRoom.instances[0].addRemote('auth0|otro');
    });
    act(() => result.current.toggleLocalMute('auth0|otro'));
    act(() => result.current.toggleLocalMute('auth0|otro'));
    act(() => FakeRoom.instances[0].emit('trackUnmuted'));
    expect(remote.setVolume).toHaveBeenLastCalledWith(1);
  });

  it('silenciado para mí sigue silenciado después de ensordecerme y dejar de estarlo', async () => {
    const { result } = renderHook(() => useVoiceRoom());
    await act(async () => {
      await result.current.join('chan-1');
    });
    let remote!: FakeParticipant;
    act(() => {
      remote = FakeRoom.instances[0].addRemote('auth0|otro');
    });
    act(() => result.current.toggleLocalMute('auth0|otro'));
    await act(async () => {
      result.current.toggleDeafen();
    });
    await act(async () => {
      result.current.toggleDeafen();
    });
    expect(remote.setVolume).toHaveBeenLastCalledWith(0);
    expect(remote.setVolume).not.toHaveBeenLastCalledWith(1);
  });

  describe('permisos de voz del rol', () => {
    const noSpeakNoVideo = { canSpeak: false, canVideo: false, canScreenShare: false };

    it('sin permiso para hablar no prende el micrófono, se muestra silenciado y no se puede activar', async () => {
      mockJoinVoiceChannel.mockResolvedValue({ token: 't', url: 'ws://lk', permissions: noSpeakNoVideo });
      const { result } = renderHook(() => useVoiceRoom());
      await act(async () => {
        await result.current.join('chan-1');
      });

      const local = FakeRoom.instances[0].localParticipant;
      expect(local.setMicrophoneEnabled).not.toHaveBeenCalled();
      expect(result.current.canSpeak).toBe(false);
      expect(result.current.isMuted).toBe(true);

      act(() => result.current.toggleMute());
      expect(local.setMicrophoneEnabled).not.toHaveBeenCalled();
    });

    it('sin permiso de video la cámara no se prende', async () => {
      mockJoinVoiceChannel.mockResolvedValue({ token: 't', url: 'ws://lk', permissions: noSpeakNoVideo });
      const { result } = renderHook(() => useVoiceRoom());
      await act(async () => {
        await result.current.join('chan-1');
      });

      let ok: boolean | undefined;
      await act(async () => {
        ok = await result.current.toggleCamera();
      });
      expect(ok).toBe(false);
      expect(result.current.canVideo).toBe(false);
      expect(fakeLiveKit.createLocalVideoTrack).not.toHaveBeenCalled();
    });

    it('al salir vuelve a poder todo, y sin permisos en la respuesta (voice-service anterior) se puede todo', async () => {
      mockJoinVoiceChannel.mockResolvedValue({ token: 't', url: 'ws://lk', permissions: noSpeakNoVideo });
      const { result } = renderHook(() => useVoiceRoom());
      await act(async () => {
        await result.current.join('chan-1');
      });
      await act(async () => {
        await result.current.leave();
      });
      expect(result.current.canSpeak).toBe(true);
      expect(result.current.canVideo).toBe(true);

      mockJoinVoiceChannel.mockResolvedValue({ token: 't', url: 'ws://lk' });
      await act(async () => {
        await result.current.join('chan-2');
      });
      expect(result.current.canSpeak).toBe(true);
      expect(FakeRoom.instances[1].localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(true);
    });
  });

  describe('cámara', () => {
    const join = async (result: { current: ReturnType<typeof useVoiceRoom> }) => {
      await act(async () => {
        await result.current.join('chan-1');
      });
    };
    const me = (result: { current: ReturnType<typeof useVoiceRoom> }) =>
      result.current.participants.find((p) => p.isLocal)!;

    it('arranca apagada y se prende y apaga sin tocar el micrófono', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);
      expect(result.current.isCameraOn).toBe(false);
      expect(me(result).videoTrack).toBeNull();

      let ok: boolean | undefined;
      await act(async () => {
        ok = await result.current.toggleCamera();
      });
      expect(ok).toBe(true);
      expect(result.current.isCameraOn).toBe(true);
      expect(me(result).videoTrack).toMatchObject({ kind: 'video', sid: 'local-cam' });

      await act(async () => {
        await result.current.toggleCamera();
      });
      expect(result.current.isCameraOn).toBe(false);
      expect(me(result).videoTrack).toBeNull();
      // CA 2: apagar la cámara no corta el audio
      expect(me(result).isMuted).toBe(false);
    });

    it('si no hay permiso de cámara sigue apagada y devuelve false', async () => {
      FakeRoom.cameraDenied = true;
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);

      let ok: boolean | undefined;
      await act(async () => {
        ok = await result.current.toggleCamera();
      });
      expect(ok).toBe(false);
      expect(result.current.isCameraOn).toBe(false);
    });

    it('respeta el permiso de cámara de la plataforma (Android)', async () => {
      setVoicePlatform({ livekit: () => fakeLiveKit, requestCameraPermission: async () => false });
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);

      let ok: boolean | undefined;
      await act(async () => {
        ok = await result.current.toggleCamera();
      });
      expect(ok).toBe(false);
      expect(fakeLiveKit.createLocalVideoTrack).not.toHaveBeenCalled();
    });

    it('no hace nada fuera de una llamada', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      let ok: boolean | undefined;
      await act(async () => {
        ok = await result.current.toggleCamera();
      });
      expect(ok).toBe(false);
      expect(result.current.isCameraOn).toBe(false);
    });

    it('muestra la cámara de otro participante y la oculta si la apaga', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);
      let remote!: FakeParticipant;
      act(() => {
        remote = FakeRoom.instances[0].addRemote('auth0|otro');
      });
      const other = () => result.current.participants.find((p) => p.id === 'auth0|otro')!;
      expect(other().videoTrack).toBeNull();

      remote.cameraPublication = { track: { kind: 'video', sid: 'remote-cam' }, isMuted: false };
      act(() => FakeRoom.instances[0].emit('trackSubscribed', { kind: 'video' }, {}, remote));
      expect(other().videoTrack).toEqual({ kind: 'video', sid: 'remote-cam' });

      remote.cameraPublication = { track: { kind: 'video', sid: 'remote-cam' }, isMuted: true };
      act(() => FakeRoom.instances[0].emit('trackMuted'));
      expect(other().videoTrack).toBeNull();
    });

    it('al salir de la llamada la cámara queda apagada', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);
      await act(async () => {
        await result.current.toggleCamera();
      });
      await act(async () => {
        await result.current.leave();
      });
      expect(result.current.isCameraOn).toBe(false);
    });

    it('al dejar de recibir una cámara no la trata como audio', async () => {
      const stopRemoteAudio = vi.fn();
      setVoicePlatform({ livekit: () => fakeLiveKit, stopRemoteAudio });
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);
      let remote!: FakeParticipant;
      act(() => {
        remote = FakeRoom.instances[0].addRemote('auth0|otro');
      });

      act(() => FakeRoom.instances[0].emit('trackUnsubscribed', { kind: 'video' }, {}, remote));
      expect(stopRemoteAudio).not.toHaveBeenCalled();

      const audio = { kind: 'audio' };
      act(() => FakeRoom.instances[0].emit('trackUnsubscribed', audio, {}, remote));
      expect(stopRemoteAudio).toHaveBeenCalledWith(audio);
    });

    it('al cambiar de canal la cámara queda apagada', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);
      await act(async () => {
        await result.current.toggleCamera();
      });
      expect(result.current.isCameraOn).toBe(true);

      await act(async () => {
        await result.current.join('chan-2');
      });
      expect(result.current.isCameraOn).toBe(false);

      // Un solo toque la prende en la sala nueva
      await act(async () => {
        await result.current.toggleCamera();
      });
      expect(FakeRoom.instances[1].localParticipant.publishTrack).toHaveBeenCalledTimes(1);
      expect(result.current.isCameraOn).toBe(true);
    });

    it('si se cuelga mientras se pide el permiso, la cámara no queda prendida', async () => {
      let grant!: (ok: boolean) => void;
      setVoicePlatform({
        livekit: () => fakeLiveKit,
        requestCameraPermission: () => new Promise<boolean>((resolve) => (grant = resolve)),
      });
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);

      let pending!: Promise<boolean>;
      act(() => {
        pending = result.current.toggleCamera();
      });
      await act(async () => {
        await result.current.leave();
      });
      let ok: boolean | undefined;
      await act(async () => {
        grant(true);
        ok = await pending;
      });

      expect(ok).toBe(true);
      expect(result.current.isCameraOn).toBe(false);
      expect(fakeLiveKit.createLocalVideoTrack).not.toHaveBeenCalled();
    });

    it('si se cuelga mientras el navegador pide el permiso, apaga la cámara en vez de publicarla', async () => {
      const track = { kind: 'video', sid: 'local-cam', stop: vi.fn() };
      let grant!: () => void;
      vi.mocked(fakeLiveKit.createLocalVideoTrack).mockImplementationOnce(
        () => new Promise((resolve) => (grant = () => resolve(track as never)))
      );
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);

      let pending!: Promise<boolean>;
      act(() => {
        pending = result.current.toggleCamera();
      });
      await act(async () => {
        await result.current.leave();
      });
      await act(async () => {
        grant();
        await pending;
      });

      expect(track.stop).toHaveBeenCalled();
      expect(FakeRoom.instances[0].localParticipant.publishTrack).not.toHaveBeenCalled();
      expect(result.current.isCameraOn).toBe(false);
    });

    it('apagarla despublica el track y libera la cámara', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);
      await act(async () => {
        await result.current.toggleCamera();
      });
      const track = me(result).videoTrack as unknown as { stop: () => void };

      await act(async () => {
        await result.current.toggleCamera();
      });

      expect(FakeRoom.instances[0].localParticipant.unpublishTrack).toHaveBeenCalledWith(track);
      expect(track.stop).toHaveBeenCalled();
    });

    it('un doble toque no cambia la cámara dos veces', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);

      await act(async () => {
        await Promise.all([result.current.toggleCamera(), result.current.toggleCamera()]);
      });

      expect(FakeRoom.instances[0].localParticipant.publishTrack).toHaveBeenCalledTimes(1);
      expect(result.current.isCameraOn).toBe(true);

      // Terminado el primero, el siguiente toque sí la apaga
      await act(async () => {
        await result.current.toggleCamera();
      });
      expect(result.current.isCameraOn).toBe(false);
    });

    it('la sala usa adaptiveStream y dynacast', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);
      expect(fakeLiveKit.Room).toHaveBeenCalledWith({ adaptiveStream: true, dynacast: true });
    });
  });

  describe('compartir pantalla', () => {
    const join = async (result: { current: ReturnType<typeof useVoiceRoom> }) => {
      await act(async () => {
        await result.current.join('chan-1');
      });
    };
    const me = (result: { current: ReturnType<typeof useVoiceRoom> }) =>
      result.current.participants.find((p) => p.isLocal)!;

    it('inicia y detiene compartir pantalla sin cortar el micrófono ni la cámara', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);
      await act(async () => {
        await result.current.toggleCamera();
      });
      expect(result.current.isScreenShareOn).toBe(false);
      expect(me(result).screenShareTrack).toBeNull();

      let ok: boolean | undefined;
      await act(async () => {
        ok = await result.current.toggleScreenShare();
      });
      expect(ok).toBe(true);
      expect(result.current.isScreenShareOn).toBe(true);
      expect(me(result).screenShareTrack).toMatchObject({ kind: 'video', sid: 'local-screen' });
      expect(me(result).videoTrack).toMatchObject({ kind: 'video', sid: 'local-cam' });
      expect(me(result).isMuted).toBe(false);

      await act(async () => {
        await result.current.toggleScreenShare();
      });
      expect(result.current.isScreenShareOn).toBe(false);
      expect(me(result).screenShareTrack).toBeNull();
      expect(me(result).videoTrack).toMatchObject({ kind: 'video', sid: 'local-cam' });
      expect(me(result).isMuted).toBe(false);
    });

    it('sin permiso SCREEN_SHARE no comparte pantalla y no llama a createLocalScreenTracks', async () => {
      mockJoinVoiceChannel.mockResolvedValue({
        token: 't',
        url: 'ws://lk',
        permissions: { canSpeak: true, canVideo: true, canScreenShare: false },
      });
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);

      let ok: boolean | undefined;
      await act(async () => {
        ok = await result.current.toggleScreenShare();
      });
      expect(ok).toBe(false);
      expect(result.current.canScreenShare).toBe(false);
      expect(fakeLiveKit.createLocalScreenTracks).not.toHaveBeenCalled();
    });

    it('si el usuario cancela o rechaza el selector nativo, sigue apagado y devuelve false', async () => {
      FakeRoom.screenDenied = true;
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);

      let ok: boolean | undefined;
      await act(async () => {
        ok = await result.current.toggleScreenShare();
      });
      expect(ok).toBe(false);
      expect(result.current.isScreenShareOn).toBe(false);
    });

    it('si se detiene desde la barra nativa del navegador (ended / localTrackUnpublished), actualiza el estado', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);

      await act(async () => {
        await result.current.toggleScreenShare();
      });
      expect(result.current.isScreenShareOn).toBe(true);

      const videoTrack = me(result).screenShareTrack as unknown as {
        mediaStreamTrack: EventTarget;
        stop: ReturnType<typeof vi.fn>;
      };
      await act(async () => {
        videoTrack.mediaStreamTrack.dispatchEvent(new Event('ended'));
      });

      expect(result.current.isScreenShareOn).toBe(false);
      expect(me(result).screenShareTrack).toBeNull();
      expect(videoTrack.stop).toHaveBeenCalled();
    });

    it('muestra la pantalla compartida de otro participante y la oculta al dejar de transmitir', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);
      let remote!: FakeParticipant;
      act(() => {
        remote = FakeRoom.instances[0].addRemote('auth0|otro');
      });
      const other = () => result.current.participants.find((p) => p.id === 'auth0|otro')!;
      expect(other().screenShareTrack).toBeNull();

      remote.screenPublication = { track: { kind: 'video', sid: 'remote-screen' }, isMuted: false };
      act(() => FakeRoom.instances[0].emit('trackSubscribed', { kind: 'video' }, {}, remote));
      expect(other().screenShareTrack).toEqual({ kind: 'video', sid: 'remote-screen' });

      remote.screenPublication = undefined;
      act(() => FakeRoom.instances[0].emit('trackUnpublished'));
      expect(other().screenShareTrack).toBeNull();
    });

    it('al salir o cambiar de canal vuelve a quedar apagada', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      await join(result);
      await act(async () => {
        await result.current.toggleScreenShare();
      });
      expect(result.current.isScreenShareOn).toBe(true);

      await act(async () => {
        await result.current.join('chan-2');
      });
      expect(result.current.isScreenShareOn).toBe(false);

      await act(async () => {
        await result.current.toggleScreenShare();
      });
      expect(result.current.isScreenShareOn).toBe(true);

      await act(async () => {
        await result.current.leave();
      });
      expect(result.current.isScreenShareOn).toBe(false);
    });
  });

  it('leave cierra la sala y avisa al backend', async () => {
    const { result } = renderHook(() => useVoiceRoom());
    await act(async () => {
      await result.current.join('chan-1');
    });

    await act(async () => {
      await result.current.leave();
    });

    expect(FakeRoom.instances[0].disconnect).toHaveBeenCalled();
    expect(mockLeaveVoiceChannel).toHaveBeenCalled();
    expect(result.current.channelId).toBeNull();
    expect(result.current.connectionState).toBe('disconnected');
    expect(result.current.participants).toEqual([]);
  });

  it('si LiveKit corta la conexión, limpia el estado y avisa al backend', async () => {
    const { result } = renderHook(() => useVoiceRoom());
    await act(async () => {
      await result.current.join('chan-1');
    });

    await act(async () => {
      FakeRoom.instances[0].emit('disconnected');
    });

    expect(result.current.channelId).toBeNull();
    expect(mockLeaveVoiceChannel).toHaveBeenCalled();
  });

  it('avisa con onUnexpectedDisconnect solo si el corte no lo pidió el usuario', async () => {
    const onUnexpectedDisconnect = vi.fn();
    const { result } = renderHook(() => useVoiceRoom({ onUnexpectedDisconnect }));

    await act(async () => {
      await result.current.join('chan-1');
    });
    await act(async () => {
      await result.current.leave();
    });
    expect(onUnexpectedDisconnect).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.join('chan-2');
    });
    await act(async () => {
      FakeRoom.instances[1].emit('disconnected');
    });
    expect(onUnexpectedDisconnect).toHaveBeenCalledTimes(1);
  });

  it.each([
    [4, 'removed'], // PARTICIPANT_REMOVED: lo sacaron del canal
    [5, 'removed'], // ROOM_DELETED
    [2, 'duplicate'], // DUPLICATE_IDENTITY: entró desde otro dispositivo
    [0, 'lost'],
    [undefined, 'lost'],
  ] as const)('el motivo %s de LiveKit llega como %s', async (lkReason, reason) => {
    const onUnexpectedDisconnect = vi.fn();
    const { result } = renderHook(() => useVoiceRoom({ onUnexpectedDisconnect }));
    await act(async () => {
      await result.current.join('chan-1');
    });

    await act(async () => {
      FakeRoom.instances[0].emit('disconnected', lkReason);
    });

    expect(onUnexpectedDisconnect).toHaveBeenCalledWith(reason);
    expect(result.current.channelId).toBeNull();
  });

  it('cada motivo tiene su aviso', () => {
    expect(voiceDisconnectMessage('removed')).toBe('Te sacaron del canal de voz');
    expect(voiceDisconnectMessage('duplicate')).toBe('Entraste al canal de voz desde otro dispositivo');
    expect(voiceDisconnectMessage('lost')).toBe('Se perdió la conexión con el canal de voz');
  });

  it('al desmontar cierra la sala y avisa al backend', async () => {
    const { result, unmount } = renderHook(() => useVoiceRoom());
    await act(async () => {
      await result.current.join('chan-1');
    });

    unmount();

    expect(FakeRoom.instances[0].disconnect).toHaveBeenCalled();
    expect(mockLeaveVoiceChannel).toHaveBeenCalled();
  });

  describe('preferencias de audio', () => {
    it('guarda mute y deafen en localStorage', () => {
      const { result } = renderHook(() => useVoiceRoom());

      act(() => {
        result.current.toggleDeafen();
      });

      expect(JSON.parse(localStorage.getItem('discordia_voice_prefs')!)).toEqual({
        muted: true,
        deafened: true,
        mutedBeforeDeafen: false,
      });
    });

    it('arranca con la preferencia guardada y la aplica al conectarse', async () => {
      localStorage.setItem(
        'discordia_voice_prefs',
        JSON.stringify({ muted: true, deafened: false, mutedBeforeDeafen: false })
      );
      const { result } = renderHook(() => useVoiceRoom());

      expect(result.current.isMuted).toBe(true);
      await act(async () => {
        await result.current.join('chan-1');
      });
      expect(FakeRoom.instances[0].localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(false);
    });

    it('al desensordecer restaura el micrófono guardado antes del deafen', () => {
      localStorage.setItem(
        'discordia_voice_prefs',
        JSON.stringify({ muted: true, deafened: true, mutedBeforeDeafen: false })
      );
      const { result } = renderHook(() => useVoiceRoom());

      act(() => {
        result.current.toggleDeafen();
      });

      expect(result.current.isDeafened).toBe(false);
      expect(result.current.isMuted).toBe(false);
    });

    it('no guarda el mute forzado por falta de permiso de micrófono', async () => {
      FakeRoom.micDenied = true;
      const { result } = renderHook(() => useVoiceRoom());

      await act(async () => {
        await result.current.join('chan-1');
      });

      expect(result.current.isMuted).toBe(true);
      expect(localStorage.getItem('discordia_voice_prefs')).toBeNull();
    });

    it('ignora datos corruptos en localStorage', () => {
      localStorage.setItem('discordia_voice_prefs', '{no es json');
      const { result } = renderHook(() => useVoiceRoom());

      expect(result.current.isMuted).toBe(false);
      expect(result.current.isDeafened).toBe(false);
    });
  });

  describe('sala propia (llamada privada)', () => {
    const callCredentials = {
      token: 'call-token',
      url: 'ws://livekit.call',
      permissions: { canSpeak: true, canVideo: false, canScreenShare: false },
    };
    const callOptions = () => ({
      credentials: vi.fn(async () => callCredentials),
      onLeave: vi.fn(async () => undefined),
    });

    it('entra con sus credenciales, sin pasar por el canal, y no se muestra como canal', async () => {
      const opts = callOptions();
      const { result } = renderHook(() => useVoiceRoom());

      await act(async () => {
        await result.current.join('call-c1', opts);
      });

      expect(opts.credentials).toHaveBeenCalledTimes(1);
      expect(mockJoinVoiceChannel).not.toHaveBeenCalled();
      expect(FakeRoom.instances[0].connect).toHaveBeenCalledWith('ws://livekit.call', 'call-token');
      expect(result.current.roomId).toBe('call-c1');
      expect(result.current.channelId).toBeNull();
      expect(result.current.canVideo).toBe(false);
      expect(result.current.connectionState).toBe('connected');
    });

    it('sin opts sigue siendo un canal: roomId y channelId son el mismo', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      await act(async () => {
        await result.current.join('chan-1');
      });
      expect(result.current.roomId).toBe('chan-1');
      expect(result.current.channelId).toBe('chan-1');
    });

    it('leave avisa por onLeave y no llama a leaveVoiceChannel', async () => {
      const opts = callOptions();
      const { result } = renderHook(() => useVoiceRoom());
      await act(async () => {
        await result.current.join('call-c1', opts);
      });

      await act(async () => {
        await result.current.leave();
      });

      expect(opts.onLeave).toHaveBeenCalledTimes(1);
      expect(opts.onLeave).toHaveBeenCalledWith(undefined);
      expect(mockLeaveVoiceChannel).not.toHaveBeenCalled();
      expect(result.current.roomId).toBeNull();
    });

    it('entrar a la llamada cierra el canal de voz y avisa al backend que salió del canal', async () => {
      const { result } = renderHook(() => useVoiceRoom());
      await act(async () => {
        await result.current.join('chan-1');
      });

      await act(async () => {
        await result.current.join('call-c1', callOptions());
      });

      expect(FakeRoom.instances[0].disconnect).toHaveBeenCalled();
      expect(mockLeaveVoiceChannel).toHaveBeenCalledTimes(1);
      expect(FakeRoom.instances).toHaveLength(2);
      expect(result.current.roomId).toBe('call-c1');
    });

    it('entrar a un canal corta la llamada (onLeave) y no saca del canal nuevo', async () => {
      const opts = callOptions();
      const { result } = renderHook(() => useVoiceRoom());
      await act(async () => {
        await result.current.join('call-c1', opts);
      });

      await act(async () => {
        await result.current.join('chan-1');
      });

      expect(opts.onLeave).toHaveBeenCalledTimes(1);
      expect(mockLeaveVoiceChannel).not.toHaveBeenCalled();
      expect(result.current.channelId).toBe('chan-1');
    });

    it('si la sala se cierra sola (ROOM_DELETED) avisa por onLeave con el motivo, no como "te sacaron del canal"', async () => {
      const onUnexpectedDisconnect = vi.fn();
      const opts = callOptions();
      const { result } = renderHook(() => useVoiceRoom({ onUnexpectedDisconnect }));
      await act(async () => {
        await result.current.join('call-c1', opts);
      });

      await act(async () => {
        FakeRoom.instances[0].emit('disconnected', 5);
      });

      expect(opts.onLeave).toHaveBeenCalledWith('removed');
      expect(onUnexpectedDisconnect).not.toHaveBeenCalled();
      expect(mockLeaveVoiceChannel).not.toHaveBeenCalled();
      expect(result.current.roomId).toBeNull();
    });

    it('si fallan las credenciales vuelve a desconectado sin avisar la salida', async () => {
      const opts = { ...callOptions(), credentials: vi.fn(async () => Promise.reject(new Error('503'))) };
      const { result } = renderHook(() => useVoiceRoom());

      await act(async () => {
        await expect(result.current.join('call-c1', opts)).rejects.toThrow('503');
      });

      expect(result.current.roomId).toBeNull();
      expect(opts.onLeave).not.toHaveBeenCalled();
      expect(FakeRoom.instances).toHaveLength(0);
    });

    it('al desmontar avisa por onLeave', async () => {
      const opts = callOptions();
      const { result, unmount } = renderHook(() => useVoiceRoom());
      await act(async () => {
        await result.current.join('call-c1', opts);
      });

      unmount();

      expect(opts.onLeave).toHaveBeenCalledTimes(1);
      expect(mockLeaveVoiceChannel).not.toHaveBeenCalled();
    });
  });

  describe('plataforma mobile', () => {
    function registerMobileLikePlatform(overrides: Partial<Parameters<typeof setVoicePlatform>[0]> = {}) {
      const platform = {
        livekit: () => fakeLiveKit,
        startAudioSession: vi.fn(async () => undefined),
        stopAudioSession: vi.fn(async () => undefined),
        requestMicrophonePermission: vi.fn(async () => true),
        ...overrides,
      };
      setVoicePlatform(platform);
      return platform;
    }

    it('abre la sesión de audio antes de conectar y la cierra al salir', async () => {
      const platform = registerMobileLikePlatform();
      const { result } = renderHook(() => useVoiceRoom());

      await act(async () => {
        await result.current.join('chan-1');
      });
      expect(platform.startAudioSession).toHaveBeenCalledTimes(1);
      expect(FakeRoom.instances[0].startAudio).not.toHaveBeenCalled();

      await act(async () => {
        await result.current.leave();
      });
      expect(platform.stopAudioSession).toHaveBeenCalledTimes(1);
    });

    it('sin permiso de micrófono (Android) entra silenciado sin intentar abrirlo', async () => {
      registerMobileLikePlatform({ requestMicrophonePermission: vi.fn(async () => false) });
      const { result } = renderHook(() => useVoiceRoom());

      let joinResult;
      await act(async () => {
        joinResult = await result.current.join('chan-1');
      });

      expect(joinResult).toEqual({ microphoneAvailable: false });
      expect(FakeRoom.instances[0].localParticipant.setMicrophoneEnabled).not.toHaveBeenCalled();
      expect(result.current.isMuted).toBe(true);
      expect(result.current.connectionState).toBe('connected');
    });

    it('sin soporte de voz (Expo Go) el join falla sin pedir token', async () => {
      registerMobileLikePlatform({ isSupported: () => false, unsupportedMessage: 'Sin voz en Expo Go' });
      const { result } = renderHook(() => useVoiceRoom());

      await act(async () => {
        await expect(result.current.join('chan-1')).rejects.toThrow('Sin voz en Expo Go');
      });
      expect(mockJoinVoiceChannel).not.toHaveBeenCalled();
      expect(result.current.channelId).toBeNull();
    });
  });
  describe('permisos que cambian con la llamada en curso', () => {
    const CAMERA = 1;
    const MICROPHONE = 2;
    const SCREEN_SHARE = 3;
    const ALL = [MICROPHONE, CAMERA, SCREEN_SHARE, 4];

    const joinRoom = async () => {
      const hook = renderHook(() => useVoiceRoom());
      await act(async () => {
        await hook.result.current.join('chan-1');
      });
      return { ...hook, room: FakeRoom.instances[0] };
    };

    /** Lo que pasa en LiveKit cuando el backend cambia los permisos: se actualizan y avisa la sala. */
    const changePermissions = (
      room: FakeRoom,
      permissions: { canPublish: boolean; canPublishSources: number[] },
      unpublish?: 'camera' | 'screen'
    ) => {
      act(() => {
        room.localParticipant.permissions = permissions;
        if (unpublish === 'camera') room.localParticipant.cameraPublication = undefined;
        if (unpublish === 'screen') {
          room.localParticipant.screenPublication = undefined;
          room.localParticipant.screenAudioPublication = undefined;
        }
        room.emit('participantPermissionsChanged', undefined, room.localParticipant);
      });
    };

    it('si le quitan el video con la cámara prendida, la cámara queda apagada en la interfaz', async () => {
      const { result, room } = await joinRoom();
      await act(async () => {
        await result.current.toggleCamera();
      });
      expect(result.current.isCameraOn).toBe(true);

      changePermissions(room, { canPublish: true, canPublishSources: [MICROPHONE, SCREEN_SHARE, 4] }, 'camera');

      expect(result.current.isCameraOn).toBe(false);
      expect(result.current.canVideo).toBe(false);
      expect(result.current.canSpeak).toBe(true);
      expect(result.current.participants[0].videoTrack).toBeNull();
    });

    it('si LiveKit despublica la cámara, la interfaz la muestra apagada aunque no llegue el aviso de permisos', async () => {
      const { result, room } = await joinRoom();
      await act(async () => {
        await result.current.toggleCamera();
      });

      act(() => {
        room.localParticipant.cameraPublication = undefined;
        room.emit('localTrackUnpublished');
      });

      expect(result.current.isCameraOn).toBe(false);
    });

    it('al devolverle el permiso puede volver a prender la cámara sin reconectar', async () => {
      const { result, room } = await joinRoom();
      changePermissions(room, { canPublish: true, canPublishSources: [MICROPHONE] });
      expect(result.current.canVideo).toBe(false);

      changePermissions(room, { canPublish: true, canPublishSources: ALL });
      expect(result.current.canVideo).toBe(true);
      expect(room.connect).toHaveBeenCalledTimes(1);

      let ok: boolean | undefined;
      await act(async () => {
        ok = await result.current.toggleCamera();
      });
      expect(ok).toBe(true);
      expect(result.current.isCameraOn).toBe(true);
    });

    it('si le quitan compartir pantalla mientras transmite, queda apagado', async () => {
      const { result, room } = await joinRoom();
      await act(async () => {
        await result.current.toggleScreenShare();
      });
      expect(result.current.isScreenShareOn).toBe(true);

      changePermissions(room, { canPublish: true, canPublishSources: [MICROPHONE, CAMERA] }, 'screen');

      expect(result.current.isScreenShareOn).toBe(false);
      expect(result.current.canScreenShare).toBe(false);
      expect(result.current.canVideo).toBe(true);
    });

    it('sin ningún permiso de publicación queda solo escuchando: micrófono apagado y botones deshabilitados', async () => {
      const { result, room } = await joinRoom();
      room.localParticipant.setMicrophoneEnabled.mockClear();

      changePermissions(room, { canPublish: false, canPublishSources: [] });

      expect(result.current.canSpeak).toBe(false);
      expect(result.current.canVideo).toBe(false);
      expect(result.current.canScreenShare).toBe(false);
      expect(result.current.isMuted).toBe(true);
      expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(false);
    });

    it('al recuperar el permiso de hablar, el micrófono vuelve a como lo tenía el usuario', async () => {
      const { result, room } = await joinRoom();
      changePermissions(room, { canPublish: false, canPublishSources: [] });
      room.localParticipant.setMicrophoneEnabled.mockClear();

      changePermissions(room, { canPublish: true, canPublishSources: ALL });

      expect(result.current.canSpeak).toBe(true);
      expect(result.current.isMuted).toBe(false);
      expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(true);
    });

    it('si el usuario estaba silenciado, recuperar el permiso no le abre el micrófono', async () => {
      const { result, room } = await joinRoom();
      act(() => result.current.toggleMute());
      changePermissions(room, { canPublish: false, canPublishSources: [] });
      room.localParticipant.setMicrophoneEnabled.mockClear();

      changePermissions(room, { canPublish: true, canPublishSources: ALL });

      expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(false);
      expect(result.current.isMuted).toBe(true);
    });

    it('ignora los cambios de permisos de otros participantes', async () => {
      const { result, room } = await joinRoom();
      const other = room.addRemote('other');

      act(() => {
        room.localParticipant.permissions = { canPublish: false, canPublishSources: [] };
        room.emit('participantPermissionsChanged', undefined, other);
      });

      expect(result.current.canSpeak).toBe(true);
      expect(result.current.canVideo).toBe(true);
    });

    it('sin permisos informados por LiveKit deja lo que había', async () => {
      const { result, room } = await joinRoom();

      act(() => {
        room.localParticipant.permissions = undefined;
        room.emit('participantPermissionsChanged', undefined, room.localParticipant);
      });

      expect(result.current.canVideo).toBe(true);
    });

    describe('toPublishPermissions', () => {
      it('sin permisos devuelve null', () => {
        expect(toPublishPermissions(undefined)).toBeNull();
      });

      it('sin canPublish no puede nada', () => {
        expect(toPublishPermissions({ canPublish: false, canPublishSources: [MICROPHONE] })).toEqual({
          canSpeak: false,
          canVideo: false,
          canScreenShare: false,
        });
      });

      it('con canPublish y sin lista de fuentes puede todo, como lo interpreta LiveKit', () => {
        expect(toPublishPermissions({ canPublish: true, canPublishSources: [] })).toEqual({
          canSpeak: true,
          canVideo: true,
          canScreenShare: true,
        });
      });

      it('con lista, solo lo que trae', () => {
        expect(toPublishPermissions({ canPublish: true, canPublishSources: [CAMERA] })).toEqual({
          canSpeak: false,
          canVideo: true,
          canScreenShare: false,
        });
      });
    });
  });
});
