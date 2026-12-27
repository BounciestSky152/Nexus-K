import { describe, expect, it } from 'vitest';
import { BUTTON, clientMetadataReport, inputReport, mergePads, NEUTRAL, padState, rumbleReport } from './remote-play-protocol';

const button = (pressed: boolean, value = pressed ? 1 : 0) => ({ pressed, value });

describe('Remote Play input reports', () => {
  it('reads a standard gamepad as Xbox buttons, sticks and triggers', () => {
    const buttons = Array.from({ length: 17 }, () => button(false));
    buttons[0] = button(true); buttons[4] = button(true); buttons[9] = button(true); buttons[12] = button(true); buttons[16] = button(true); buttons[7] = button(false, 0.5);
    expect(padState({ buttons, axes: [0.25, -1.5, 0, 0.75] })).toEqual({ buttons: BUTTON.a | BUTTON.lb | BUTTON.menu | BUTTON.up | BUTTON.guide, lx: 0.25, ly: -1, rx: 0, ry: 0.75, lt: 0, rt: 0.5 });
  });

  it('merges controllers and the touch controller into one', () => {
    expect(mergePads([{ ...NEUTRAL, buttons: BUTTON.a, lx: 0.2, rt: 0.3 }, { ...NEUTRAL, buttons: BUTTON.b, lx: -0.9, rt: 0.1 }]))
      .toEqual({ buttons: BUTTON.a | BUTTON.b, lx: -0.9, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0.3 });
  });

  it('starts with the client metadata report', () => {
    const view = new DataView(clientMetadataReport(0, 1234.5, 2));
    expect(view.byteLength).toBe(15);
    expect([view.getUint16(0, true), view.getUint32(2, true), view.getFloat64(6, true), view.getUint8(14)]).toEqual([8, 0, 1234.5, 2]);
  });

  it('writes gamepad frames: buttons, sticks with up positive, triggers and physicality', () => {
    const state = { buttons: BUTTON.a | BUTTON.lb, lx: 1, ly: -1, rx: -0.5, ry: 0, lt: 0.5, rt: 0 };
    const view = new DataView(inputReport(7, 99, [{ index: 0, state }]));
    expect(view.byteLength).toBe(14 + 1 + 23);
    expect([view.getUint16(0, true), view.getUint32(2, true), view.getFloat64(6, true), view.getUint8(14), view.getUint8(15)]).toEqual([2, 7, 99, 1, 0]);
    expect([view.getUint16(16, true), view.getInt16(18, true), view.getInt16(20, true), view.getInt16(22, true), view.getInt16(24, true), view.getUint16(26, true), view.getUint16(28, true)])
      .toEqual([BUTTON.a | BUTTON.lb, 32767, 32767, -16383, 0, 32767, 0]);
    expect(view.getUint32(30, true)).toBe(0x1000 | 0x100 | 0x10000 | 0xc0000 | 0x300000);
    expect(view.getUint32(34, true)).toBe(0);
  });

  it('puts frame timings before gamepad frames', () => {
    const timing = { serverDataKey: 4000000000, firstFramePacketArrivalTimeMs: 10.9, frameSubmittedTimeMs: 11, frameDecodedTimeMs: 12, frameRenderedTimeMs: 13 };
    const view = new DataView(inputReport(1, 50, [{ index: 0, state: NEUTRAL }], [timing]));
    expect(view.byteLength).toBe(14 + 1 + 28 + 1 + 23);
    expect(view.getUint16(0, true)).toBe(3);
    expect([view.getUint8(14), view.getUint32(15, true), view.getUint32(19, true), view.getUint32(35, true), view.getUint32(39, true), view.getUint8(43)]).toEqual([1, 4000000000, 10, 50, 50, 1]);
  });

  it('reads the console\'s rumble reports and ignores anything else', () => {
    const view = new DataView(new ArrayBuffer(13));
    view.setUint8(0, 128); view.setUint8(3, 0); view.setUint8(4, 100); view.setUint8(5, 50); view.setUint8(6, 0); view.setUint8(7, 25); view.setUint16(8, 300, true); view.setUint16(10, 20, true); view.setUint8(12, 1);
    expect(rumbleReport(view.buffer)).toEqual({ pad: 0, strong: 1, weak: 0.5, leftTrigger: 0, rightTrigger: 0.25, duration: 300, delay: 20, repeat: 1 });
    expect(rumbleReport(new ArrayBuffer(4))).toBeUndefined();
    expect(rumbleReport(new Uint8Array(13).buffer)).toBeUndefined();
  });
});

describe('Remote Play connection details', async () => {
  const { answerSummary } = await import('./remote-play-stream');
  it('summarises the console\'s answer for video', () => {
    const sdp = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\nm=video 9 UDP/TLS/RTP/SAVPF 102 103\r\na=sendonly\r\na=rtpmap:102 H264/90000\r\na=fmtp:102 packetization-mode=1;profile-level-id=4d001f\r\na=rtpmap:103 rtx/90000\r\n';
    expect(answerSummary(sdp)).toBe('sendonly · H264 4d001f, rtx');
    expect(answerSummary(sdp.replace('m=video 9', 'm=video 0'))).toBe('rejected · H264 4d001f, rtx');
    expect(answerSummary('v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n')).toBe('missing');
  });
});
