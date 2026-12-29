import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ BrowserWindow: class {} }));
import { hostVoiceState } from './XboxVoiceHost';
import { voiceState } from '../main/xbox-voice-host';

describe('party audio host state', () => {
  it('passes on the audio device lists and choices while connected, and main accepts them', () => {
    const state = { connected: true, muted: false, audioBlocked: false, inputDevices: ['USB Microphone'], outputDevices: ['Speakers', 'Headset'], outputDevice: 'Headset' };
    expect(hostVoiceState(state, [])).toMatchObject({ inputDevices: ['USB Microphone'], outputDevices: ['Speakers', 'Headset'], outputDevice: 'Headset' });
    expect(voiceState(hostVoiceState(state, []))).toMatchObject({ inputDevices: ['USB Microphone'], outputDevice: 'Headset' });
    expect(hostVoiceState({ ...state, connected: false }, [])).not.toHaveProperty('outputDevices');
  });
  it('passes on who is talking, your microphone included, so the radial visualizers move', () => {
    const state = hostVoiceState({ connected: true, muted: false, audioBlocked: false, levels: { self: 3, '2535400000000001': 1 }, bands: { self: '012345678900', '2535400000000001': '000111222333' } }, new Set(['2535400000000002']));
    expect(state).toEqual({ connected: true, muted: false, audioBlocked: false, mutedMembers: ['2535400000000002'], levels: { self: 3, '2535400000000001': 1 }, bands: { self: '012345678900', '2535400000000001': '000111222333' } });
    // The launcher's check of what the host sends keeps the levels.
    expect(voiceState(state)).toMatchObject({ levels: { self: 3 }, bands: { self: '012345678900' } });
  });

  it('sends no levels once the party audio is gone, and cleans up errors', () => {
    expect(hostVoiceState({ connected: false, muted: true, audioBlocked: false, error: 'Lost\nconnection', levels: { self: 2 } }, [])).toEqual({ connected: false, muted: true, audioBlocked: false, mutedMembers: [], error: 'Lost connection' });
  });
});
