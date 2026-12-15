const CALLS_URL = 'https://api.openai.com/v1/realtime/calls';
const FAKE_EVENT_GAP_MS = 50;
/** Mobile ICE often recovers from 'disconnected' on its own; give it this long. */
const DISCONNECT_GRACE_MS = 5000;

/** The e2e fake exists only in dev and emulator builds; a production build never honours it. */
const fakeAllowed = (): boolean => import.meta.env.DEV || !!import.meta.env.VITE_USE_EMULATORS;

export interface HelperConnection {
  close(): void;
  acknowledgeTool(callId: string): void;
}

export interface ConnectHelperOptions {
  clientSecret: string;
  onEvent(e: unknown): void;
  onClose(reason: 'ended' | 'error'): void;
}

interface FakeWindow {
  __MK_FAKE_REALTIME__?: unknown;
  __MK_FAKE_REALTIME_ACKS__?: string[];
}

export function helperSupported(): boolean {
  return typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

function connectFake(events: unknown[], opts: ConnectHelperOptions): HelperConnection {
  const w = window as unknown as FakeWindow;
  let closed = false;
  const timers: ReturnType<typeof setTimeout>[] = [];
  events.forEach((event, i) => {
    timers.push(
      setTimeout(() => {
        if (!closed) opts.onEvent(event);
      }, (i + 1) * FAKE_EVENT_GAP_MS),
    );
  });
  return {
    close() {
      if (closed) return;
      closed = true;
      timers.forEach(clearTimeout);
      opts.onClose('ended');
    },
    acknowledgeTool(callId) {
      (w.__MK_FAKE_REALTIME_ACKS__ ??= []).push(callId);
    },
  };
}

export async function connectHelper(opts: ConnectHelperOptions): Promise<HelperConnection> {
  const fake = fakeAllowed() ? (window as unknown as FakeWindow).__MK_FAKE_REALTIME__ : undefined;
  if (Array.isArray(fake)) return connectFake(fake, opts);

  let stream: MediaStream | null = null;
  let pc: RTCPeerConnection | null = null;
  let closed = false;
  let audioEl: HTMLAudioElement | null = null;

  const teardown = () => {
    stream?.getTracks().forEach((t) => t.stop());
    pc?.close();
    if (audioEl) audioEl.srcObject = null;
  };

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const peer = new RTCPeerConnection();
    pc = peer;

    const audio = document.createElement('audio');
    audio.autoplay = true;
    // iOS Safari plays inline only with the attribute, and may still need an explicit play()
    (audio as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
    audio.setAttribute('playsinline', '');
    audioEl = audio;
    peer.ontrack = (e) => {
      audio.srcObject = e.streams[0] ?? null;
      void audio.play()?.catch(() => {});
    };
    stream.getTracks().forEach((t) => peer.addTrack(t, stream as MediaStream));

    const dc = peer.createDataChannel('oai-events');
    const send = (msg: unknown) => {
      if (dc.readyState === 'open') dc.send(JSON.stringify(msg));
    };

    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (reason: 'ended' | 'error') => {
      if (closed) return;
      closed = true;
      clearTimeout(graceTimer);
      teardown();
      opts.onClose(reason);
    };

    dc.onopen = () => send({ type: 'response.create' });
    dc.onmessage = (m) => {
      if (closed) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(m.data));
      } catch {
        return;
      }
      opts.onEvent(parsed);
    };
    dc.onclose = () => finish('error');
    peer.onconnectionstatechange = () => {
      clearTimeout(graceTimer);
      if (peer.connectionState === 'failed') finish('error');
      else if (peer.connectionState === 'disconnected') {
        // a blip costs the kid one of the day's sessions, so wait for it to come back
        graceTimer = setTimeout(() => {
          if (peer.connectionState !== 'connected') finish('error');
        }, DISCONNECT_GRACE_MS);
      }
    };

    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    const res = await fetch(CALLS_URL, {
      method: 'POST',
      body: offer.sdp,
      headers: { Authorization: `Bearer ${opts.clientSecret}`, 'Content-Type': 'application/sdp' },
    });
    if (!res.ok) throw new Error(`Realtime connection failed (${res.status})`);
    await peer.setRemoteDescription({ type: 'answer', sdp: await res.text() });

    return {
      close() {
        finish('ended');
      },
      acknowledgeTool(callId) {
        send({
          type: 'conversation.item.create',
          item: { type: 'function_call_output', call_id: callId, output: JSON.stringify({ ok: true }) },
        });
        send({ type: 'response.create' });
      },
    };
  } catch (err) {
    closed = true;
    teardown();
    throw err;
  }
}
