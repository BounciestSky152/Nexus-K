import type { RemotePlayCandidate } from '../shared/types';
import { clientMetadataReport, inputReport, NEUTRAL, rumbleReport, type FrameTiming, type PadState, type Rumble } from './remote-play-protocol';

// The Remote Play player: a WebRTC connection to the console with its four data channels, played in
// Nexus K's own video element. Protocol as in the MIT-licensed xbox-xcloud-player project.

/** 'waiting': connected, but the console's picture has not arrived yet. */
export type StreamStatus = 'starting' | 'connecting' | 'waiting' | 'playing' | 'ended';

/** The main process's side: Xbox's streaming service, which carries the offer and candidates. */
export interface StreamService {
  start(consoleId: string): Promise<string>;
  offer(session: string, sdp: string): Promise<string>;
  candidates(session: string, local: RemotePlayCandidate[]): Promise<RemotePlayCandidate[]>;
  stop(session: string): Promise<void>;
}

type Channel = 'input' | 'control' | 'message' | 'chat';
const CHANNELS: [Channel, RTCDataChannelInit][] = [['input', { ordered: true, protocol: '1.0' }], ['chat', { protocol: 'chatV1' }], ['control', { protocol: 'controlV1' }], ['message', { protocol: 'messageV1' }]];
const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:worldaz.relay.teams.microsoft.com:3478' }];
const INPUT_INTERVAL = 8;
const encoder = new TextEncoder(), decoder = new TextDecoder();

export class RemoteStream {
  private readonly picture = new MediaStream();
  private peer?: RTCPeerConnection;
  private session?: string;
  private readonly channels = new Map<Channel, RTCDataChannel>();
  private readonly timers: number[] = [];
  private readonly timings: FrameTiming[] = [];
  private readonly audio = new Audio();
  private video: HTMLVideoElement | null = null;
  private sequence = 0;
  private handshaken = false;
  private lastTiming = 0;
  private closed = false;
  private connected = false;
  private pictured = false;
  private answerVideo = '';
  private readonly cv = { prefix: crypto.randomUUID().replace(/-/g, ''), count: 0 };

  constructor(private readonly options: {
    service: StreamService;
    /** The controller state to send, or null while Nexus K has the controller. */
    input: () => PadState | null;
    status: (status: StreamStatus, error?: string) => void;
    rumble?: (rumble: Rumble) => void;
  }) {
    this.audio.autoplay = true;
  }

  async connect(consoleId: string): Promise<void> {
    this.options.status('starting');
    const session = await this.options.service.start(consoleId);
    if (this.closed) { void this.options.service.stop(session).catch(() => undefined); return; }
    this.session = session;
    this.options.status('connecting');
    const peer = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.peer = peer;
    const local: RemotePlayCandidate[] = [];
    const gathered = new Promise<void>(resolve => {
      peer.addEventListener('icecandidate', event => {
        if (event.candidate) local.push({ candidate: event.candidate.candidate, sdpMid: event.candidate.sdpMid, sdpMLineIndex: event.candidate.sdpMLineIndex });
        else resolve();
      });
      window.setTimeout(resolve, 2500);
    });
    for (const [name, init] of CHANNELS) {
      const channel = peer.createDataChannel(name, init);
      channel.binaryType = 'arraybuffer';
      this.channels.set(name, channel);
    }
    this.channels.get('message')!.onopen = () => this.json('message', { type: 'Handshake', version: 'messageV1', id: crypto.randomUUID(), cv: this.nextCv() });
    this.channels.get('message')!.onmessage = event => this.onMessage(event.data);
    this.channels.get('input')!.onmessage = event => {
      const rumble = event.data instanceof ArrayBuffer ? rumbleReport(event.data) : undefined;
      if (rumble) this.options.rumble?.(rumble);
    };
    this.channels.get('control')!.onclose = () => this.end('Your console ended the stream.');
    peer.ontrack = event => {
      if (event.track.kind === 'audio') { this.audio.srcObject = new MediaStream([event.track]); void this.audio.play().catch(() => undefined); return; }
      this.picture.addTrack(event.track);
      const video = this.video;
      this.video = null;
      this.attach(video);
    };
    let lost: number | undefined;
    peer.onconnectionstatechange = () => {
      const state = peer.connectionState;
      window.clearTimeout(lost);
      if (state === 'connected') { this.connected = true; this.options.status(this.pictured ? 'playing' : 'waiting'); if (!this.pictured) this.watchStats(); }
      else if (state === 'failed') this.end('The connection to your console was lost.');
      else if (state === 'disconnected') lost = window.setTimeout(() => this.end('The connection to your console was lost.'), 10_000);
    };
    peer.addTransceiver('audio', { direction: 'sendrecv' });
    const video = peer.addTransceiver('video', { direction: 'recvonly' });
    // Xbox consoles stream H.264, so offer only H.264 (Main profile first), as Microsoft's own player does.
    try {
      const rank = (codec: { sdpFmtpLine?: string }) => { const profile = /profile-level-id=([0-9a-f]{2})/i.exec(codec.sdpFmtpLine ?? '')?.[1]?.toLowerCase(); return profile === '4d' ? 0 : profile === '42' ? 1 : 2; };
      const codecs = RTCRtpReceiver.getCapabilities('video')?.codecs ?? [];
      const h264 = codecs.filter(codec => codec.mimeType.toLowerCase() === 'video/h264' && rank(codec) < 2).sort((a, b) => rank(a) - rank(b));
      if (h264.length) video.setCodecPreferences([...h264, ...codecs.filter(codec => /^video\/(rtx|red|ulpfec)$/i.test(codec.mimeType))]);
    } catch { /* Keep the browser's own codec order. */ }
    const offer = await peer.createOffer();
    const sdp = (offer.sdp ?? '').replace('useinbandfec=1', 'useinbandfec=1; stereo=1');
    await peer.setLocalDescription({ type: 'offer', sdp });
    const answer = await this.options.service.offer(session, sdp);
    if (this.closed) return;
    this.answerVideo = answerSummary(answer);
    await peer.setRemoteDescription({ type: 'answer', sdp: answer });
    await gathered;
    if (this.closed) return;
    const remote = await this.options.service.candidates(session, local);
    if (this.closed) return;
    for (const item of remote) {
      if (item.candidate === 'a=end-of-candidates' || item.candidate.includes('UDP') && item.candidate.includes('tcptype')) continue;
      await peer.addIceCandidate({ candidate: item.candidate, sdpMid: item.sdpMid ?? undefined, sdpMLineIndex: item.sdpMLineIndex ?? undefined }).catch(() => undefined);
    }
  }

  /** Shows the stream in this video element (or none, while Remote Play's page is closed). */
  attach(video: HTMLVideoElement | null): void {
    if (this.video === video) return;
    if (this.video) this.video.srcObject = null;
    this.video = video;
    if (!video || this.closed) return;
    video.muted = true;
    video.srcObject = this.picture;
    void video.play().catch(() => undefined);
    this.watchFrames(video);
  }

  /** What the connection is doing, for when the console's picture does not arrive. No addresses. */
  async details(): Promise<string> {
    const state = (name: Channel) => this.channels.get(name)?.readyState ?? 'none';
    const lines = [`connection ${this.peer?.connectionState ?? 'none'} · message ${state('message')} · control ${state('control')} · input ${state('input')} · console handshake ${this.handshaken ? 'yes' : 'no'}`];
    try {
      const stats = await this.peer?.getStats();
      const codecs = new Map<string, string>(), candidates = new Map<string, string>();
      let video = 'video: nothing received', audio = '', route = '';
      stats?.forEach(report => {
        if (report.type === 'codec') codecs.set(report.id, `${String(report.mimeType).split('/')[1]}${/profile-level-id=(\w+)/.exec(report.sdpFmtpLine ?? '')?.[1] ? ` ${/profile-level-id=(\w+)/.exec(report.sdpFmtpLine)![1]}` : ''}`);
        if (report.type === 'local-candidate' || report.type === 'remote-candidate') candidates.set(report.id, `${report.candidateType}/${report.protocol}`);
      });
      stats?.forEach(report => {
        if (report.type === 'inbound-rtp' && report.kind === 'video') video = `video ${codecs.get(report.codecId) ?? 'unknown'} · packets ${report.packetsReceived ?? 0} (lost ${report.packetsLost ?? 0}) · frames ${report.framesReceived ?? 0} received, ${report.framesDecoded ?? 0} decoded, ${report.keyFramesDecoded ?? 0} key · ${report.frameWidth ?? 0}x${report.frameHeight ?? 0}`;
        if (report.type === 'inbound-rtp' && report.kind === 'audio') audio = `audio packets ${report.packetsReceived ?? 0}`;
        if (report.type === 'candidate-pair' && report.nominated && report.state === 'succeeded') route = `route ${candidates.get(report.localCandidateId) ?? '?'} to ${candidates.get(report.remoteCandidateId) ?? '?'}`;
      });
      lines.push([video, audio, route].filter(Boolean).join(' · '));
    } catch { lines.push('statistics unavailable'); }
    lines.push(`console's answer: video ${this.answerVideo || 'none'}`);
    return lines.join('\n');
  }

  setVolume(volume: number): void { this.audio.volume = Math.min(1, Math.max(0, volume)); }

  close(): void { this.end(); }

  private end(error?: string): void {
    if (this.closed) return;
    this.closed = true;
    this.timers.forEach(timer => window.clearInterval(timer));
    for (const channel of this.channels.values()) { channel.onclose = null; channel.close(); }
    this.peer?.close();
    this.picture.getTracks().forEach(track => track.stop());
    this.audio.srcObject = null;
    if (this.video) this.video.srcObject = null;
    if (this.session) void this.options.service.stop(this.session).catch(() => undefined);
    this.options.status('ended', error);
  }

  private onMessage(data: unknown): void {
    const raw = typeof data === 'string' ? data : data instanceof ArrayBuffer ? decoder.decode(data) : '';
    let message: { type?: unknown; id?: unknown; target?: unknown; cv?: unknown };
    try { message = JSON.parse(raw.split('\0').join('').trim()); } catch { return; }
    if (message.type === 'HandshakeAck') {
      if (this.handshaken) return;
      this.handshaken = true;
      this.startControl();
      this.startInput();
      this.configure();
    } else if ((message.type === 'Message' || message.type === 'TransactionStart') && typeof message.id === 'string') {
      // Nexus K shows no system dialogs of its own (it asks the console to draw them in the stream).
      this.json('message', { type: 'Unhandled', id: message.id, target: message.target, cv: this.nextCv(typeof message.cv === 'string' ? message.cv : undefined) });
    }
  }

  private configure(): void {
    const send = (target: string, content: unknown) => this.json('message', { type: 'Message', content: JSON.stringify(content), id: crypto.randomUUID(), target, cv: this.nextCv() });
    send('/streaming/systemUi/configuration', { version: [0, 2, 0], systemUis: [] });
    send('/streaming/properties/clientappinstallidchanged', { clientAppInstallId: crypto.randomUUID() });
    send('/streaming/characteristics/orientationchanged', { orientation: 0 });
    send('/streaming/characteristics/touchinputenabledchanged', { touchInputEnabled: false });
    send('/streaming/characteristics/clientdevicecapabilities', {});
    send('/streaming/characteristics/dimensionschanged', { horizontal: 1920, vertical: 1080, preferredWidth: 1920, preferredHeight: 1080, safeAreaLeft: 0, safeAreaTop: 0, safeAreaRight: 1920, safeAreaBottom: 1080, supportsCustomResolution: true });
  }

  private startControl(): void {
    const keyframe = () => this.json('control', { message: 'videoKeyframeRequested', ifrRequested: true });
    this.json('control', { message: 'authorizationRequest', accessKey: '4BDB3609-C1F1-4195-9B37-FEFF45DA8B8E' });
    this.json('control', { message: 'gamepadChanged', gamepadIndex: 0, wasAdded: false });
    window.setTimeout(() => this.json('control', { message: 'gamepadChanged', gamepadIndex: 0, wasAdded: true }), 500);
    window.setTimeout(keyframe, 1000);
    this.timers.push(window.setInterval(keyframe, 5000));
  }

  /** The first frame of the console's picture: the stream is playing. */
  private showPicture(): void {
    if (this.pictured) return;
    this.pictured = true;
    if (this.connected && !this.closed) this.options.status('playing');
  }

  /** While the picture has not arrived, checks for decoded frames (the page may be showing something else). */
  private watchStats(): void {
    const timer = window.setInterval(() => {
      if (this.closed || this.pictured) { window.clearInterval(timer); return; }
      void this.peer?.getStats().then(stats => stats.forEach(report => {
        if (report.type === 'inbound-rtp' && report.kind === 'video' && report.framesDecoded > 0) this.showPicture();
      })).catch(() => undefined);
    }, 1000);
    this.timers.push(timer);
  }

  private startInput(): void {
    this.send('input', clientMetadataReport(this.sequence, performance.now(), 0));
    this.timers.push(window.setInterval(() => {
      const channel = this.channels.get('input');
      if (!channel || channel.readyState !== 'open' || channel.bufferedAmount > 65_536) return;
      const timings = this.timings.splice(0, 29);
      this.send('input', inputReport(++this.sequence, performance.now(), [{ index: 0, state: this.options.input() ?? NEUTRAL }], timings));
    }, INPUT_INTERVAL));
  }

  private watchFrames(video: HTMLVideoElement): void {
    const frame = (_now: number, info: VideoFrameCallbackMetadata) => {
      if (this.closed || this.video !== video) return;
      video.requestVideoFrameCallback(frame);
      this.showPicture();
      if (performance.now() - this.lastTiming < 30_000) return;
      this.lastTiming = performance.now();
      const received = info.receiveTime ?? info.expectedDisplayTime;
      this.timings.push({ serverDataKey: info.rtpTimestamp ?? 0, firstFramePacketArrivalTimeMs: received, frameSubmittedTimeMs: received, frameDecodedTimeMs: info.expectedDisplayTime, frameRenderedTimeMs: performance.now() });
    };
    video.requestVideoFrameCallback?.(frame);
  }

  private json(channel: Channel, value: unknown): void {
    const bytes = encoder.encode(JSON.stringify(value));
    this.send(channel, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  }

  private send(name: Channel, data: ArrayBuffer): void {
    const channel = this.channels.get(name);
    if (channel?.readyState === 'open') channel.send(data);
  }

  private nextCv(previous?: string): string {
    if (previous) {
      const parts = previous.split('.'), last = Number(parts[parts.length - 1]);
      if (Number.isFinite(last)) { parts[parts.length - 1] = String(last + 1); return parts.join('.'); }
    }
    return `${this.cv.prefix}.${++this.cv.count}`;
  }
}

/** The console's answer for video, for the connection details: direction and codecs, or rejected. */
export function answerSummary(sdp: string): string {
  const section = sdp.split(/\r?\n(?=m=)/).find(part => part.startsWith('m=video'));
  if (!section) return 'missing';
  const lines = section.split(/\r?\n/);
  const [, port, , ...types] = lines[0].trim().split(' ');
  const codecs = types.map(type => {
    const name = lines.find(line => line.startsWith(`a=rtpmap:${type} `))?.split(' ')[1]?.split('/')[0] ?? type;
    const profile = /profile-level-id=(\w+)/.exec(lines.find(line => line.startsWith(`a=fmtp:${type} `)) ?? '')?.[1];
    return profile ? `${name} ${profile}` : name;
  });
  const direction = lines.find(line => /^a=(sendonly|recvonly|sendrecv|inactive)$/.test(line.trim()))?.trim().slice(2) ?? 'unknown';
  return `${port === '0' ? 'rejected' : direction} · ${[...new Set(codecs)].join(', ') || 'no codecs'}`;
}
