import { describe, it, expect } from 'vitest';
import { GpuDetectionService } from '../src/main/services/hardware/gpu-detection.service';

describe('GPU Detection and Hardware Acceleration', () => {
  const service = new GpuDetectionService();

  it('detects available system hardware and encoders', async () => {
    const info = await service.detectHardware();

    expect(info).toBeDefined();
    expect(info.availableEncoders).toBeInstanceOf(Array);
    expect(info.availableEncoders.length).toBeGreaterThan(0);

    // Verify CPU encoders are always present as rock-solid fallbacks
    const hasCpuFallback = info.availableEncoders.some(
      (enc) => enc.id === 'libx264' || enc.type === 'cpu'
    );
    expect(hasCpuFallback).toBe(true);
  });

  it('correctly sets priorities where hardware encoders precede CPU', async () => {
    const info = await service.detectHardware();

    const cpuEncoder = info.availableEncoders.find((e) => e.type === 'cpu');
    const nvencEncoder = info.availableEncoders.find((e) => e.type === 'nvidia_nvenc');

    if (nvencEncoder && cpuEncoder) {
      expect(nvencEncoder.priority).toBeGreaterThan(cpuEncoder.priority);
      expect(info.supportsH264Nvenc).toBe(true);
      expect(info.primaryEncoderType).toBe('nvidia_nvenc');
    }
  });
});
