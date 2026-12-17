import { LIPSYNC } from "../../contract/types";
import type { AudioPlayback, AudioPort } from "../../contract/types";

type Band = { readonly from: number; readonly to: number };

export const rmsOf = (samples: Float32Array): number =>
  samples.length === 0 ? 0 : Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);

export const bandEnergy = (decibels: Float32Array, sampleRate: number, band: Band): number => {
  const binHz = sampleRate / (decibels.length * 2);
  return decibels.reduce((sum, decibel, bin) => {
    const hz = bin * binHz;
    return hz >= band.from && hz <= band.to ? sum + 10 ** (decibel / 10) : sum;
  }, 0);
};

export const createWebAudioPort = (): AudioPort => {
  const context: { current: AudioContext | null } = { current: null };

  const contextOf = (): AudioContext => {
    const audioContext = context.current ?? new AudioContext();
    context.current = audioContext;
    return audioContext;
  };

  const play = async (wav: Uint8Array, volume: number): Promise<AudioPlayback> => {
    const audioContext = contextOf();
    const buffer = await audioContext.decodeAudioData(wav.slice().buffer);
    const source = new AudioBufferSourceNode(audioContext, { buffer });
    const gain = new GainNode(audioContext, { gain: volume });
    const analyser = new AnalyserNode(audioContext, {
      fftSize: LIPSYNC.fftSize,
      smoothingTimeConstant: LIPSYNC.smoothingTimeConstant,
    });
    source.connect(gain);
    gain.connect(analyser);
    analyser.connect(audioContext.destination);
    source.start();
    const waveform = new Float32Array(analyser.fftSize);
    const spectrum = new Float32Array(analyser.frequencyBinCount);
    return {
      durationSec: buffer.duration,
      read: () => {
        analyser.getFloatTimeDomainData(waveform);
        analyser.getFloatFrequencyData(spectrum);
        return {
          rms: rmsOf(waveform),
          lowEnergy: bandEnergy(spectrum, audioContext.sampleRate, LIPSYNC.lowBandHz),
          highEnergy: bandEnergy(spectrum, audioContext.sampleRate, LIPSYNC.highBandHz),
        };
      },
      stop: () => {
        source.stop();
        source.disconnect();
        gain.disconnect();
        analyser.disconnect();
      },
    };
  };

  return { start: (wav, volume) => play(wav, volume).catch(() => null) };
};
