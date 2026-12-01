import { exec, execFile } from 'child_process';
import { promisify } from 'util';
import { HardwareInfo, HardwareEncoder } from '../../../shared/types';

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

export class GpuDetectionService {
  private cachedInfo: HardwareInfo | null = null;

  async detectHardware(forceRefresh = false): Promise<HardwareInfo> {
    if (this.cachedInfo && !forceRefresh) {
      return this.cachedInfo;
    }

    let gpuName = 'CPU Software Rendering';
    let gpuMemoryMb = 0;
    let gpuDriverVersion = '';
    let hasGpu = false;
    let utilizationPercent = 0;

    // 1. Try detecting NVIDIA GPU via nvidia-smi
    try {
      const { stdout } = await execAsync(
        'nvidia-smi --query-gpu=name,memory.total,driver_version,utilization.gpu --format=csv,noheader,nounits'
      );
      if (stdout && stdout.trim()) {
        const parts = stdout.trim().split(',').map((s) => s.trim());
        if (parts.length >= 3) {
          gpuName = parts[0];
          gpuMemoryMb = parseInt(parts[1], 10) || 0;
          gpuDriverVersion = parts[2];
          utilizationPercent = parseInt(parts[3], 10) || 0;
          hasGpu = true;
        }
      }
    } catch {
      // nvidia-smi failed or not present, fallback to checking other GPUs
    }

    // 2. Query FFmpeg available encoders
    const availableEncoders: HardwareEncoder[] = [];
    let ffmpegEncodersText = '';
    try {
      const { stdout } = await execAsync('ffmpeg -encoders');
      ffmpegEncodersText = stdout;
    } catch (err) {
      console.error('Failed to query ffmpeg encoders:', err);
    }

    // Helper to check if an encoder actually works by performing a 1-frame probe
    const probeEncoder = async (encoderName: string): Promise<boolean> => {
      if (!ffmpegEncodersText.includes(encoderName)) return false;
      try {
        await execAsync(
          `ffmpeg -v error -f lavfi -i testsrc=duration=1:size=640x360:rate=30 -c:v ${encoderName} -frames:v 1 -f null -`
        );
        return true;
      } catch {
        return false;
      }
    };

    // Test NVENC
    const supportsH264Nvenc = await probeEncoder('h264_nvenc');
    const supportsHevcNvenc = await probeEncoder('hevc_nvenc');
    const supportsAv1Nvenc = await probeEncoder('av1_nvenc');

    if (supportsH264Nvenc) {
      availableEncoders.push({
        id: 'h264_nvenc',
        name: 'NVIDIA NVENC H.264',
        type: 'nvidia_nvenc',
        codec: 'h264',
        available: true,
        priority: 10,
      });
      hasGpu = true;
    }
    if (supportsHevcNvenc) {
      availableEncoders.push({
        id: 'hevc_nvenc',
        name: 'NVIDIA NVENC HEVC (H.265)',
        type: 'nvidia_nvenc',
        codec: 'hevc',
        available: true,
        priority: 9,
      });
      hasGpu = true;
    }
    if (supportsAv1Nvenc) {
      availableEncoders.push({
        id: 'av1_nvenc',
        name: 'NVIDIA NVENC AV1',
        type: 'nvidia_nvenc',
        codec: 'av1',
        available: true,
        priority: 8,
      });
      hasGpu = true;
    }

    // Test Intel Quick Sync
    const supportsH264Qsv = await probeEncoder('h264_qsv');
    const supportsHevcQsv = await probeEncoder('hevc_qsv');
    if (supportsH264Qsv) {
      availableEncoders.push({
        id: 'h264_qsv',
        name: 'Intel Quick Sync H.264',
        type: 'intel_qsv',
        codec: 'h264',
        available: true,
        priority: 7,
      });
      hasGpu = true;
      if (gpuName.includes('CPU Software')) gpuName = 'Intel Iris / UHD Graphics';
    }
    if (supportsHevcQsv) {
      availableEncoders.push({
        id: 'hevc_qsv',
        name: 'Intel Quick Sync HEVC',
        type: 'intel_qsv',
        codec: 'hevc',
        available: true,
        priority: 6,
      });
    }

    // Test AMD AMF
    const supportsH264Amf = await probeEncoder('h264_amf');
    const supportsHevcAmf = await probeEncoder('hevc_amf');
    if (supportsH264Amf) {
      availableEncoders.push({
        id: 'h264_amf',
        name: 'AMD AMF H.264',
        type: 'amd_amf',
        codec: 'h264',
        available: true,
        priority: 5,
      });
      hasGpu = true;
      if (gpuName.includes('CPU Software')) gpuName = 'AMD Radeon Graphics';
    }
    if (supportsHevcAmf) {
      availableEncoders.push({
        id: 'hevc_amf',
        name: 'AMD AMF HEVC',
        type: 'amd_amf',
        codec: 'hevc',
        available: true,
        priority: 4,
      });
    }

    // Always provide CPU fallbacks
    const hasX264 = ffmpegEncodersText.includes('libx264');
    const hasX265 = ffmpegEncodersText.includes('libx265');
    if (hasX264) {
      availableEncoders.push({
        id: 'libx264',
        name: 'CPU Software (libx264)',
        type: 'cpu',
        codec: 'h264',
        available: true,
        priority: 1,
      });
    }
    if (hasX265) {
      availableEncoders.push({
        id: 'libx265',
        name: 'CPU Software (libx265)',
        type: 'cpu',
        codec: 'hevc',
        available: true,
        priority: 2,
      });
    }

    // Determine primary encoder
    let primaryEncoderType: HardwareInfo['primaryEncoderType'] = 'cpu';
    if (supportsH264Nvenc || supportsHevcNvenc || supportsAv1Nvenc) {
      primaryEncoderType = 'nvidia_nvenc';
    } else if (supportsH264Qsv || supportsHevcQsv) {
      primaryEncoderType = 'intel_qsv';
    } else if (supportsH264Amf || supportsHevcAmf) {
      primaryEncoderType = 'amd_amf';
    }

    this.cachedInfo = {
      hasGpu,
      gpuName,
      gpuMemoryMb,
      gpuDriverVersion,
      primaryEncoderType,
      availableEncoders,
      supportsH264Nvenc,
      supportsHevcNvenc,
      supportsAv1Nvenc,
      supportsQsv: supportsH264Qsv || supportsHevcQsv,
      supportsAmf: supportsH264Amf || supportsHevcAmf,
      utilizationPercent,
    };

    return this.cachedInfo;
  }
}
