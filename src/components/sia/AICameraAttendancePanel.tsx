import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Video,
  VideoOff,
  CheckCircle2,
  AlertTriangle,
  CalendarDays,
  Clock,
  FileText,
  X,
  BarChart3,
  Printer,
  FileSpreadsheet,
  ScanFace,
  Volume2,
  VolumeX,
  Zap,
  Camera,
} from 'lucide-react';
import {
  AutoFaceDetector,
  LiveFaceAnalysis,
  MultiFaceDrawItem,
  drawMultiFaceOverlay,
  playCaptureChime,
} from '../../utils/autoFaceDetector';
import {
  safeImageSrc,
  sanitizeTextInput,
} from '../../utils/security';
import {
  AttendanceRecord,
  AttendanceStatus,
  MonthlyAttendanceRecap,
  StudentRosterItem,
  loadAllAttendanceRecords,
  saveAllAttendanceRecords,
  loadStudentRoster,
  computeMonthlyRecaps,
  formatMonthLabel,
  formatShortMonthLabel,
} from '../../data/attendanceData';
import {
  printBorderedReport,
  exportBorderedExcel,
  exportBorderedPdf,
} from '../../utils/reportExport';

export { computeMonthlyRecaps, formatMonthLabel };
export type { AttendanceRecord, AttendanceStatus, MonthlyAttendanceRecap };

interface EnrolledCandidate {
  id: string;
  nis: string;
  fullName: string;
  className: string;
  photoDataUrl: string;
}

interface FaceTrack {
  trackId: number;
  cx: number;
  cy: number;
  matchStatus: 'scanning' | 'matching' | 'matched' | 'unmatched';
  student: EnrolledCandidate | null;
  confidence: number | null;
  lockStart: number | null;
  retryAfter: number;
  lastSeen: number;
  unmatchedMessage?: string;
}

interface AutoCroppedEntry {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  attendanceDate: string;
  timeWib: string;
  status: AttendanceStatus;
  confidence: number;
  croppedFaceUrl: string;
  backendPhotoUrl?: string | null;
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getNowTimeString(): string {
  const now = new Date();
  return [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

function captureFullFrameFromVideo(
  video: HTMLVideoElement,
  maxWidth = 640,
  quality = 0.82
): string | null {
  if (!video || !video.videoWidth || !video.videoHeight) return null;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const scale = vw > maxWidth ? maxWidth / vw : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(vw * scale));
  canvas.height = Math.max(1, Math.round(vh * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // Unmirrored full frame so orientation matches backend reference photos
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality);
}

function getStatusBadgeClass(status: AttendanceStatus): string {
  switch (status) {
    case 'Hadir':
      return 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    case 'Terlambat':
      return 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
    case 'Sakit':
      return 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800';
    case 'Izin':
      return 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
    case 'Alpa':
      return 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
  }
}

interface AICameraAttendancePanelProps {
  studentId?: string;
  studentName?: string;
  classNameLabel?: string;
  nisn?: string;
  onStatsChange?: (stats: { monthLabel: string; attendancePercentage: number }) => void;
}

export const AICameraAttendancePanel: React.FC<AICameraAttendancePanelProps> = ({
  studentId = 'std-001',
  studentName = 'Ahmad Fauzi Alamsyah',
  classNameLabel = 'XI TKJ 1',
  nisn = '0072819283',
  onStatsChange,
}) => {
  const [allRecords, setAllRecords] = useState<AttendanceRecord[]>(() => loadAllAttendanceRecords());
  const [roster, setRoster] = useState<StudentRosterItem[]>(() => loadStudentRoster());

  const enrolledCandidates = useMemo<EnrolledCandidate[]>(() => {
    return roster
      .filter((s) => s.status === 'Aktif' && typeof s.facePhotoUrl === 'string' && s.facePhotoUrl.trim().length > 0)
      .map((s) => ({
        id: s.id,
        nis: s.nis,
        fullName: s.fullName,
        className: s.className,
        photoDataUrl: s.facePhotoUrl!,
      }))
      .slice(0, 12);
  }, [roster]);

  const totalEnrolledCount = useMemo(
    () => roster.filter((s) => s.status === 'Aktif' && Boolean(s.facePhotoUrl)).length,
    [roster]
  );

  const studentRecords = useMemo(
    () => allRecords.filter((r) => r.studentId === studentId),
    [allRecords, studentId]
  );

  const monthlyRecaps = useMemo(() => computeMonthlyRecaps(studentRecords), [studentRecords]);

  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const initial = computeMonthlyRecaps(
      loadAllAttendanceRecords().filter((r) => r.studentId === studentId)
    );
    const currentYm = getTodayDateString().slice(0, 7);
    if (initial.some((r) => r.periodMonth === currentYm)) return currentYm;
    return initial[0]?.periodMonth ?? currentYm;
  });

  // Kamera Video Live Multi-Wajah & Auto Crop 1 Detik Tanpa Delay
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<AutoFaceDetector | null>(null);
  const tracksRef = useRef<FaceTrack[]>([]);
  const nextTrackIdRef = useRef<number>(1);
  const allRecordsRef = useRef<AttendanceRecord[]>(allRecords);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [liveAnalysis, setLiveAnalysis] = useState<LiveFaceAnalysis | null>(null);
  const [lockProgress, setLockProgress] = useState(0);
  const [recentCrops, setRecentCrops] = useState<AutoCroppedEntry[]>([]);

  const enrolledCandidatesRef = useRef<EnrolledCandidate[]>(enrolledCandidates);
  const matchingInFlightRef = useRef<Set<number>>(new Set());
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const [aiServerReady, setAiServerReady] = useState<boolean | null>(null);

  // Mode Pengajuan Izin / Sakit
  const [leaveStatus, setLeaveStatus] = useState<'Sakit' | 'Izin'>('Sakit');
  const [leaveNote, setLeaveNote] = useState('');

  // Status UI umum
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const todayRecord = useMemo(
    () =>
      studentRecords.find((r) => r.attendanceDate === getTodayDateString()) ?? null,
    [studentRecords]
  );

  useEffect(() => {
    allRecordsRef.current = allRecords;
  }, [allRecords]);

  useEffect(() => {
    enrolledCandidatesRef.current = enrolledCandidates;
  }, [enrolledCandidates]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const syncRoster = () => setRoster(loadStudentRoster());
    window.addEventListener('storage', syncRoster);
    return () => window.removeEventListener('storage', syncRoster);
  }, []);

  useEffect(() => {
    fetch('/api/sia/ai-status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.aiReady === 'boolean') {
          setAiServerReady(data.aiReady);
        }
      })
      .catch(() => setAiServerReady(null));
  }, []);

  const selectedRecap = useMemo<MonthlyAttendanceRecap>(() => {
    return (
      monthlyRecaps.find((m) => m.periodMonth === selectedMonth) ?? {
        periodMonth: selectedMonth,
        totalDays: 0,
        totalHadir: 0,
        totalTerlambat: 0,
        totalSakit: 0,
        totalIzin: 0,
        totalAlpa: 0,
        totalAiVerified: 0,
        avgAiConfidence: null,
        attendancePercentage: 0,
      }
    );
  }, [monthlyRecaps, selectedMonth]);

  const monthLogs = useMemo(
    () =>
      studentRecords
        .filter((r) => (r.attendanceMonth || r.attendanceDate.slice(0, 7)) === selectedMonth)
        .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate)),
    [studentRecords, selectedMonth]
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>(monthlyRecaps.map((m) => m.periodMonth));
    set.add(getTodayDateString().slice(0, 7));
    set.add(selectedMonth);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [monthlyRecaps, selectedMonth]);

  // Simpan ke localStorage & beritahu parent banner
  useEffect(() => {
    saveAllAttendanceRecords(allRecords);
    const latest = monthlyRecaps[0];
    if (latest && onStatsChange) {
      onStatsChange({
        monthLabel: formatMonthLabel(latest.periodMonth),
        attendancePercentage: latest.attendancePercentage,
      });
    }
  }, [allRecords, monthlyRecaps, onStatsChange]);

  // Matikan stream kamera saat unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [cameraActive]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    tracksRef.current = [];
    setLockProgress(0);
    setLiveAnalysis(null);
    setCameraActive(false);
  };

  // Simpan presensi otomatis 1x di awal hari per siswa setelah wajah cocok dengan foto backend
  const autoSaveMatchedAttendance = (
    target: EnrolledCandidate,
    croppedFaceUrl: string,
    confidence: number,
    summaryText: string,
    serverDate?: string,
    serverTime?: string
  ): AutoCroppedEntry | null => {
    const today = serverDate || getTodayDateString();
    if (
      allRecordsRef.current.some(
        (item) => item.studentId === target.id && item.attendanceDate === today
      )
    ) {
      return null;
    }

    const month = today.slice(0, 7);
    const nowTime = serverTime || getNowTimeString();
    const status: AttendanceStatus = nowTime > '07:00:00' ? 'Terlambat' : 'Hadir';
    const isLate = status === 'Terlambat';
    const safeConfidence = Math.round(Math.max(0, Math.min(100, confidence)) * 10) / 10;

    const summary =
      summaryText ||
      `Cocok 1:1 foto backend • ${target.fullName} (${target.className}) — ${safeConfidence.toFixed(1)}%`;

    const newRecord: AttendanceRecord = {
      id: `att-${target.id}-${today}`,
      studentId: target.id,
      attendanceDate: today,
      attendanceMonth: month,
      checkInTime: nowTime,
      status,
      attendanceMethod: 'Kamera AI',
      aiVerified: true,
      aiConfidence: safeConfidence,
      aiSummary: summary,
      snapshotDataUrl: croppedFaceUrl,
      location: 'Kampus SMK YAPEK Gombong',
      notes: `Pencocokan AI vs Foto Backend (${safeConfidence.toFixed(1)}%) • ${
        isLate
          ? `Melewati 07:00 WIB (${nowTime.slice(0, 5)} WIB)`
          : `Tepat waktu (${nowTime.slice(0, 5)} WIB)`
      }`,
    };

    allRecordsRef.current = [newRecord, ...allRecordsRef.current].sort((a, b) =>
      b.attendanceDate.localeCompare(a.attendanceDate)
    );

    setAllRecords((prev) => {
      if (prev.some((item) => item.studentId === target.id && item.attendanceDate === today)) {
        return prev;
      }
      return [newRecord, ...prev].sort((a, b) =>
        b.attendanceDate.localeCompare(a.attendanceDate)
      );
    });

    setSelectedMonth(month);

    const entry: AutoCroppedEntry = {
      id: `${target.id}-${today}-${Date.now()}`,
      studentId: target.id,
      studentName: target.fullName,
      className: target.className,
      attendanceDate: today,
      timeWib: nowTime,
      status,
      confidence: safeConfidence,
      croppedFaceUrl,
      backendPhotoUrl: target.photoDataUrl,
    };

    setRecentCrops((prev) => [entry, ...prev.filter((e) => e.studentId !== target.id)].slice(0, 12));
    return entry;
  };

  // Cocokkan potongan wajah live (tidak di-mirror) terhadap foto referensi backend via AI server
  const verifyTrackAgainstBackend = async (
    track: FaceTrack,
    croppedFaceUrl: string
  ): Promise<void> => {
    const candidates = enrolledCandidatesRef.current;
    if (candidates.length === 0) {
      track.matchStatus = 'unmatched';
      track.unmatchedMessage = 'Belum ada foto backend terdaftar';
      track.retryAfter = Date.now() + 3000;
      return;
    }

    track.matchStatus = 'matching';
    matchingInFlightRef.current.add(track.trackId);

    try {
      const response = await fetch('/api/sia/detect-face-match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'match',
          autoMode: true,
          probeImageDataUrl: croppedFaceUrl,
          candidates: candidates.map((c) => ({
            id: c.id,
            nis: c.nis,
            fullName: c.fullName,
            className: c.className,
            photoDataUrl: c.photoDataUrl,
          })),
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload?.success || !payload.result) {
        track.matchStatus = 'unmatched';
        track.unmatchedMessage = payload?.error || 'Verifikasi AI gagal';
        track.retryAfter = Date.now() + 3000;
        if (soundEnabledRef.current) playCaptureChime('warn');
        setNotice({
          type: 'error',
          text: payload?.error || 'Gagal mencocokkan wajah dengan foto backend.',
        });
        return;
      }

      const res = payload.result;
      if (res.matched && res.matchedStudentId) {
        const matchedCandidate = candidates.find((c) => c.id === res.matchedStudentId);
        if (!matchedCandidate) {
          track.matchStatus = 'unmatched';
          track.unmatchedMessage = 'ID siswa tidak ditemukan di daftar';
          track.retryAfter = Date.now() + 2500;
          return;
        }

        track.matchStatus = 'matched';
        track.student = matchedCandidate;
        track.confidence = Number(res.confidence) || 0;
        track.unmatchedMessage = undefined;

        const saved = autoSaveMatchedAttendance(
          matchedCandidate,
          croppedFaceUrl,
          track.confidence,
          res.summary,
          res.serverDateWib,
          res.serverTimeWib
        );
        if (saved) {
          if (soundEnabledRef.current) playCaptureChime('success');
          setNotice({
            type: 'success',
            text: `Wajah cocok dengan foto backend: ${saved.studentName} (${saved.className}) • Skor ${saved.confidence.toFixed(1)}% • Tersimpan pukul ${saved.timeWib.slice(0, 5)} WIB.`,
          });
        } else {
          const today = res.serverDateWib || getTodayDateString();
          const existing = allRecordsRef.current.find(
            (r) => r.studentId === matchedCandidate.id && r.attendanceDate === today
          );
          setNotice({
            type: 'success',
            text: `Deteksi nama: ${matchedCandidate.fullName} (${matchedCandidate.className}) — cocok ${track.confidence.toFixed(1)}% • sudah direkap 1x hari ini (${existing?.status || 'Hadir'}), data tidak disimpan ulang.`,
          });
        }
      } else {
        track.matchStatus = 'unmatched';
        track.student = null;
        track.confidence = Number(res.confidence) || null;
        track.unmatchedMessage = res.summary || 'Wajah tidak cocok dengan foto backend';
        track.retryAfter = Date.now() + 2500;
        if (soundEnabledRef.current) playCaptureChime('warn');
      }
    } catch {
      track.matchStatus = 'unmatched';
      track.unmatchedMessage = 'Koneksi server AI gagal';
      track.retryAfter = Date.now() + 3000;
      if (soundEnabledRef.current) playCaptureChime('warn');
    } finally {
      matchingInFlightRef.current.delete(track.trackId);
    }
  };

  // Loop deteksi multi-wajah real-time pada video live (mencocokkan ketat terhadap foto backend)
  useEffect(() => {
    if (!cameraActive) {
      if (overlayCanvasRef.current) {
        const ctx = overlayCanvasRef.current.getContext('2d');
        ctx?.clearRect(0, 0, overlayCanvasRef.current.width, overlayCanvasRef.current.height);
      }
      tracksRef.current = [];
      matchingInFlightRef.current.clear();
      setLockProgress(0);
      return;
    }

    if (!detectorRef.current) {
      detectorRef.current = new AutoFaceDetector();
    }
    detectorRef.current.resetMotionHistory();

    let cancelled = false;
    let timerId: number | undefined;
    const LOCK_DURATION_MS = 1000; // kunci tepat 1 detik per wajah lalu cocokkan ke foto backend

    const tick = async () => {
      if (cancelled) return;
      const video = videoRef.current;
      const overlay = overlayCanvasRef.current;

      if (!video || !detectorRef.current) {
        timerId = window.setTimeout(tick, 120);
        return;
      }

      if (overlay && video.videoWidth > 0 && video.videoHeight > 0) {
        if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
          overlay.width = video.videoWidth;
          overlay.height = video.videoHeight;
        }
      }

      const analysis = await detectorRef.current.analyzeFrame(video);
      if (cancelled) return;

      setLiveAnalysis(analysis);

      const now = Date.now();
      const today = getTodayDateString();
      const candidatesCount = enrolledCandidatesRef.current.length;
      const faces =
        analysis.detectedFaces && analysis.detectedFaces.length > 0
          ? analysis.detectedFaces
          : analysis.boundingBox
            ? [{ boundingBox: analysis.boundingBox, centered: analysis.centered, ready: analysis.readyForCapture }]
            : [];

      // Bersihkan track lama yang tidak terlihat > 1100ms
      tracksRef.current = tracksRef.current.filter((t) => now - t.lastSeen < 1100);

      const usedTrackIds = new Set<number>();
      const drawItems: MultiFaceDrawItem[] = [];
      let maxLockProgress = 0;

      // Pass 1: pasangkan setiap wajah ke track terdekat yang masih aktif
      const matchedTracks: Array<FaceTrack | null> = faces.map((face) => {
        const cx = face.boundingBox.x + face.boundingBox.width / 2;
        const cy = face.boundingBox.y + face.boundingBox.height / 2;

        let bestTrack: FaceTrack | null = null;
        let bestDist = 0.24;

        for (const t of tracksRef.current) {
          if (usedTrackIds.has(t.trackId)) continue;
          const dist = Math.hypot(cx - t.cx, cy - t.cy);
          if (dist < bestDist) {
            bestDist = dist;
            bestTrack = t;
          }
        }

        if (bestTrack) {
          usedTrackIds.add(bestTrack.trackId);
          bestTrack.cx = cx;
          bestTrack.cy = cy;
          bestTrack.lastSeen = now;
        }
        return bestTrack;
      });

      // Pass 2: buat track baru atau perbarui status pencocokan backend
      for (let i = 0; i < faces.length; i++) {
        const face = faces[i];
        let track = matchedTracks[i];

        if (!track) {
          const cx = face.boundingBox.x + face.boundingBox.width / 2;
          const cy = face.boundingBox.y + face.boundingBox.height / 2;
          track = {
            trackId: nextTrackIdRef.current++,
            cx,
            cy,
            matchStatus: 'scanning',
            student: null,
            confidence: null,
            lockStart: null,
            retryAfter: 0,
            lastSeen: now,
          };
          tracksRef.current.push(track);
          usedTrackIds.add(track.trackId);
        }

        // Belum ada foto referensi di backend: jangan pernah menebak nama siswa
        if (candidatesCount === 0) {
          track.lockStart = null;
          drawItems.push({
            boundingBox: face.boundingBox,
            progress: 0,
            label: {
              title: 'Belum ada foto backend',
              subtitle: 'Daftar wajah di Admin → Presensi',
              tone: 'warn',
            },
          });
          continue;
        }

        // Sudah cocok dengan foto backend
        if (track.matchStatus === 'matched' && track.student) {
          const existingToday = allRecordsRef.current.find(
            (r) => r.studentId === track!.student!.id && r.attendanceDate === today
          );
          const scoreLabel = track.confidence !== null ? ` • ${track.confidence.toFixed(0)}%` : '';
          const timeLabel = existingToday?.checkInTime
            ? ` ${existingToday.checkInTime.slice(0, 5)} WIB`
            : '';
          drawItems.push({
            boundingBox: face.boundingBox,
            progress: 1,
            label: {
              title: track.student.fullName,
              subtitle: existingToday
                ? `Sudah direkap • ${existingToday.status}${timeLabel}${scoreLabel}`
                : `Cocok foto backend${scoreLabel}`,
              tone: 'matched',
            },
          });
          continue;
        }

        // Sedang dibandingkan oleh AI server terhadap foto backend
        if (track.matchStatus === 'matching' || matchingInFlightRef.current.has(track.trackId)) {
          drawItems.push({
            boundingBox: face.boundingBox,
            progress: 1,
            label: {
              title: 'Mencocokkan wajah...',
              subtitle: `Bandingkan vs ${candidatesCount} foto backend`,
              tone: 'locking',
            },
          });
          continue;
        }

        // Sedang masa jeda singkat setelah wajah tidak cocok
        if (track.matchStatus === 'unmatched' && now < track.retryAfter) {
          const waitSec = Math.max(1, Math.ceil((track.retryAfter - now) / 1000));
          drawItems.push({
            boundingBox: face.boundingBox,
            progress: 0,
            label: {
              title: 'Tidak cocok / belum terdaftar',
              subtitle: `Coba ulang dalam ${waitSec} dtk`,
              tone: 'warn',
            },
          });
          continue;
        }

        // Kunci tepat 1 detik lalu ambil frame penuh tanpa crop & tanpa mirror untuk dicocokkan ke foto backend
        if (face.ready) {
          if (track.lockStart === null) {
            track.lockStart = now;
          }
          const progress = Math.min(1, (now - track.lockStart) / LOCK_DURATION_MS);
          if (progress > maxLockProgress) maxLockProgress = progress;

          if (progress >= 1) {
            // Frame penuh tanpa crop & non-mirror agar orientasi kiri-kanan identik dengan foto referensi backend
            const frameDataUrl = captureFullFrameFromVideo(video, 640, 0.82);
            track.lockStart = null;

            if (frameDataUrl) {
              void verifyTrackAgainstBackend(track, frameDataUrl);
              drawItems.push({
                boundingBox: face.boundingBox,
                progress: 1,
                label: {
                  title: 'Mencocokkan wajah...',
                  subtitle: `Bandingkan vs ${candidatesCount} foto backend`,
                  tone: 'locking',
                },
              });
              continue;
            }
          }

          drawItems.push({
            boundingBox: face.boundingBox,
            progress,
            label: {
              title: 'Mengunci wajah...',
              subtitle: `Verifikasi foto backend • ${Math.round(progress * 100)}%`,
              tone: 'locking',
            },
          });
        } else {
          track.lockStart = null;
          drawItems.push({
            boundingBox: face.boundingBox,
            progress: 0,
            label: {
              title: 'Memindai wajah...',
              subtitle:
                analysis.lightingQuality === 'Kurang'
                  ? 'Perbaiki cahaya wajah'
                  : 'Tahan 1 detik menghadap depan',
              tone: 'idle',
            },
          });
        }
      }

      setLockProgress(maxLockProgress);

      if (overlay) {
        drawMultiFaceOverlay(overlay, drawItems, true);
      }

      timerId = window.setTimeout(tick, 130);
    };

    timerId = window.setTimeout(tick, 180);
    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [cameraActive]);

  const startCamera = async () => {
    setCameraError(null);
    setNotice(null);
    setRoster(loadStudentRoster());

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Browser ini tidak mendukung akses video kamera langsung. Gunakan browser modern seperti Chrome, Edge, atau Safari.'
      );
      return;
    }

    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      tracksRef.current = [];
      setCameraActive(true);
    } catch {
      setCameraError(
        'Izin kamera ditolak atau perangkat kamera tidak ditemukan. Izinkan akses kamera untuk memulai presensi video otomatis.'
      );
    }
  };

  const handleSubmitLeave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNote = sanitizeTextInput(leaveNote.trim(), 240);
    if (!cleanNote) {
      setNotice({ type: 'error', text: 'Mohon isi alasan keterangan izin atau sakit.' });
      return;
    }

    const today = getTodayDateString();
    const month = today.slice(0, 7);

    const newRecord: AttendanceRecord = {
      id: `att-${studentId}-${today}`,
      studentId,
      attendanceDate: today,
      attendanceMonth: month,
      checkInTime: null,
      status: leaveStatus,
      attendanceMethod: 'Surat Izin',
      aiVerified: false,
      aiConfidence: null,
      aiSummary: null,
      snapshotDataUrl: null,
      location: 'Rumah',
      notes: cleanNote,
    };

    setAllRecords((prev) => {
      const filtered = prev.filter(
        (item) => !(item.studentId === studentId && item.attendanceDate === today)
      );
      return [newRecord, ...filtered].sort((a, b) =>
        b.attendanceDate.localeCompare(a.attendanceDate)
      );
    });

    setLeaveNote('');
    setSelectedMonth(month);
    setNotice({
      type: 'success',
      text: `Pengajuan ${leaveStatus} untuk tanggal ${today} berhasil dicatat dan diakumulasikan ke rekap ${formatMonthLabel(month)}.`,
    });
  };

  const buildMonthlyReport = () => ({
    title: `REKAP PRESENSI SISWA - ${studentName.toUpperCase()}`,
    subtitle: `NISN: ${nisn} • Kelas: ${classNameLabel} • Periode: ${formatMonthLabel(selectedMonth)}`,
    fileName: `rekap_presensi_${selectedMonth}_${nisn}`,
    headers: ['No', 'Tanggal', 'Jam Masuk', 'Status', 'Metode', 'Verifikasi AI', 'Skor AI (%)', 'Ringkasan / Catatan'],
    rows: monthLogs.map((log, idx) => [
      idx + 1,
      log.attendanceDate,
      log.checkInTime ? `${log.checkInTime.slice(0, 5)} WIB` : '-',
      log.status,
      log.attendanceMethod,
      log.aiVerified ? 'Ya' : 'Tidak',
      log.aiConfidence !== null ? log.aiConfidence.toFixed(1) : '-',
      log.aiSummary || log.notes || '-',
    ]),
    centerColumns: [0, 1, 2, 3, 4, 5, 6],
    orientation: 'landscape' as const,
    filterInfo: `Periode: ${formatMonthLabel(selectedMonth)} • Kelas: ${classNameLabel}`,
    summaryItems: [
      { label: 'Hadir', value: selectedRecap.totalHadir },
      { label: 'Terlambat', value: selectedRecap.totalTerlambat },
      { label: 'Sakit', value: selectedRecap.totalSakit },
      { label: 'Izin', value: selectedRecap.totalIzin },
      { label: 'Alpa', value: selectedRecap.totalAlpa },
      { label: 'Terverifikasi AI', value: selectedRecap.totalAiVerified },
      { label: '% Kehadiran', value: `${selectedRecap.attendancePercentage.toFixed(1)}%` },
    ],
  });

  const chartMonths = [...monthlyRecaps].sort((a, b) => a.periodMonth.localeCompare(b.periodMonth));

  return (
    <div className="space-y-6">
      {notice && (
        <div
          className={`p-4 rounded-2xl border text-xs font-semibold flex items-start justify-between gap-3 ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="opacity-70 hover:opacity-100"
            aria-label="Tutup pemberitahuan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Bagian 1: Kamera AI & Form Izin */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#0F4374] text-amber-400 flex items-center justify-center shadow-sm">
                <ScanFace className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                  <span>Presensi Video Otomatis AI</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 inline-flex items-center gap-1">
                    <Zap className="w-3 h-3" />
                    <span>LIVE VIDEO</span>
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Mendeteksi beberapa wajah siswa sekaligus dari video live — tangkapan frame penuh (tanpa crop) &amp; rekap 1x dalam 1 detik (batas 07:00 WIB).
                </p>
              </div>
            </div>

            {todayRecord ? (
              <span
                className={`px-3 py-1 rounded-full text-[11px] font-bold border ${getStatusBadgeClass(
                  todayRecord.status
                )}`}
              >
                Hari Ini: {todayRecord.status}
              </span>
            ) : (
              <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                Belum Presensi Hari Ini
              </span>
            )}
          </div>

          {/* Info Pencocokan Ketat vs Foto Backend & Kontrol Suara */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-200">
              <Camera className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span className="font-bold">Cocokkan 1:1 Frame Penuh vs Foto Backend</span>
              <span className="text-slate-400">•</span>
              <span className="font-semibold text-slate-500 dark:text-slate-400">
                {enrolledCandidates.length} foto wajah backend siap dicocokkan
                {totalEnrolledCount > 12 ? ` (dari ${totalEnrolledCount} tersimpan)` : ''}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                Rekap 1x / Siswa
              </span>
            </div>

            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Aktifkan atau bisukan suara deteksi"
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-600" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
              <span>{soundEnabled ? 'Suara Aktif' : 'Senyap'}</span>
            </button>
          </div>

          {enrolledCandidates.length === 0 && (
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5 text-amber-600" />
              <span>
                Belum ada foto referensi wajah di Backend Admin. Daftarkan wajah siswa terlebih dahulu di menu <strong>Admin CMS → Presensi → Deteksi AI Wajah → Daftar Foto Wajah Siswa</strong> agar pencocokan akurat dan tidak salah orang.
              </span>
            </div>
          )}

          {aiServerReady === false && (
            <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>
                Layanan AI pencocokan wajah di server belum aktif (<code>GEMINI_API_KEY</code> belum diatur). Sistem tidak akan mencatat nama acak untuk mencegah salah presensi.
              </span>
            </div>
          )}

          <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-video border border-slate-200 dark:border-slate-800 flex items-center justify-center">
            {cameraActive ? (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
                <canvas
                  ref={overlayCanvasRef}
                  className="absolute inset-0 w-full h-full pointer-events-none"
                />

                {/* HUD Status Video Live Multi-Wajah */}
                <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold backdrop-blur-md border inline-flex items-center gap-1.5 ${
                      liveAnalysis?.readyForCapture
                        ? 'bg-emerald-600/85 border-emerald-300/60 text-white'
                        : liveAnalysis?.faceDetected
                          ? 'bg-sky-600/80 border-sky-300/60 text-white'
                          : 'bg-slate-900/75 border-white/20 text-slate-100'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                    <span>
                      {liveAnalysis?.faceDetected
                        ? `${liveAnalysis.faceCount} wajah terdeteksi • Simpan cepat 1 detik`
                        : liveAnalysis?.statusMessage || 'Arahkan satu atau beberapa wajah ke video...'}
                    </span>
                  </span>

                  {liveAnalysis && (
                    <div className="flex items-center gap-1.5 text-[10px] font-bold text-white">
                      <span className="px-2 py-1 rounded-full bg-slate-900/75 backdrop-blur-md border border-white/15">
                        Wajah: {liveAnalysis.faceCount}
                      </span>
                      <span className="px-2 py-1 rounded-full bg-slate-900/75 backdrop-blur-md border border-white/15">
                        Cahaya: {liveAnalysis.lightingQuality}
                      </span>
                    </div>
                  )}
                </div>

                {lockProgress > 0 && lockProgress < 1 && (
                  <div className="absolute bottom-3 left-4 right-4 space-y-1 pointer-events-none">
                    <div className="flex items-center justify-between text-[10px] font-black text-emerald-300 drop-shadow">
                      <span>MENYIMPAN OTOMATIS (1 DETIK)...</span>
                      <span>{Math.round(lockProgress * 100)}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-900/70 overflow-hidden border border-white/15">
                      <div
                        className="h-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-100"
                        style={{ width: `${Math.round(lockProgress * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="text-center px-6 space-y-2 text-slate-300">
                <VideoOff className="w-10 h-10 mx-auto text-slate-500" />
                <p className="text-sm font-bold text-white">Video Presensi Belum Aktif</p>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  Klik <strong>Mulai Video Presensi</strong> — kamera langsung memindai wajah dalam frame penuh (tanpa <em>crop</em>) dan mencocokkannya dengan foto backend secara otomatis.
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!cameraActive ? (
              <button
                type="button"
                onClick={startCamera}
                className="px-5 py-2.5 rounded-xl bg-[#0F4374] hover:bg-blue-900 text-white text-xs font-bold flex items-center gap-2 shadow-sm transition-all"
              >
                <Video className="w-4 h-4 text-amber-400" />
                <span>Mulai Video Presensi</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-2 shadow-sm transition-all"
              >
                <VideoOff className="w-4 h-4" />
                <span>Hentikan Video</span>
              </button>
            )}
          </div>

          {cameraError && (
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{cameraError}</span>
            </div>
          )}

          {/* Galeri Ringkas Hasil Tangkapan Frame Penuh & Perbandingan Foto Backend */}
          {(recentCrops.length > 0 || todayRecord?.snapshotDataUrl) && (
            <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Hasil Tangkapan Kamera Cocok Foto Backend</span>
                </div>
                <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  Frame Penuh vs Foto Referensi
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(recentCrops.length > 0
                  ? recentCrops
                  : todayRecord?.snapshotDataUrl
                    ? [
                        {
                          id: todayRecord.id,
                          studentId,
                          studentName,
                          className: classNameLabel,
                          attendanceDate: todayRecord.attendanceDate,
                          timeWib: todayRecord.checkInTime || '00:00:00',
                          status: todayRecord.status,
                          confidence: todayRecord.aiConfidence ?? 95,
                          croppedFaceUrl: todayRecord.snapshotDataUrl,
                          backendPhotoUrl:
                            roster.find((s) => s.id === studentId)?.facePhotoUrl || null,
                        },
                      ]
                    : []
                ).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-800/80"
                  >
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <img
                        src={safeImageSrc(item.croppedFaceUrl)}
                        alt={`Foto live ${item.studentName}`}
                        title="Tangkapan kamera penuh (tanpa crop, non-mirror)"
                        className="w-16 h-12 rounded-xl object-cover border-2 border-emerald-400"
                      />
                      {item.backendPhotoUrl && (
                        <img
                          src={safeImageSrc(item.backendPhotoUrl)}
                          alt={`Foto backend ${item.studentName}`}
                          title="Foto referensi backend"
                          className="w-14 h-14 rounded-xl object-cover border-2 border-[#0F4374]"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5 text-xs">
                      <div className="font-extrabold text-slate-900 dark:text-white truncate">
                        {item.studentName}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                        {item.className} • {item.attendanceDate}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${getStatusBadgeClass(
                            item.status
                          )}`}
                        >
                          {item.status} {item.timeWib.slice(0, 5)} WIB
                        </span>
                        <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          Cocok {item.confidence.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <FileText className="w-4 h-4 text-amber-500" />
              <span>Pengajuan Izin / Sakit</span>
            </h3>
            <form onSubmit={handleSubmitLeave} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Status Ketidakhadiran
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['Sakit', 'Izin'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setLeaveStatus(opt)}
                      className={`py-2 rounded-xl text-xs font-bold border transition-all ${
                        leaveStatus === opt
                          ? 'bg-[#0F4374] text-white border-[#0F4374]'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Keterangan / Alasan
                </label>
                <textarea
                  rows={3}
                  maxLength={240}
                  value={leaveNote}
                  onChange={(e) => setLeaveNote(e.target.value)}
                  placeholder="Contoh: Istirahat karena demam (surat dokter menyusul)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs focus:ring-2 focus:ring-[#0F4374] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-black shadow-sm transition-all"
              >
                Catat {leaveStatus} Hari Ini
              </button>
            </form>
          </div>

          <div className="p-5 rounded-3xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 space-y-2 text-xs">
            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#0F4374] dark:text-sky-400" />
              <span>Tersinkron ke Rekap Admin</span>
            </div>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              Setiap kehadiran otomatis diakumulasikan ke periode bulan (<code>YYYY-MM</code>) dan tampil pada rekap <strong>Per Kelas</strong> &amp; <strong>Per Siswa</strong> di panel Backend Admin. Koreksi atau penghapusan data hanya dilakukan oleh Admin/Wali Kelas.
            </p>
          </div>
        </div>
      </div>

      {/* Bagian 2: Rekap Akumulasi Bulanan (Read-Only Tanpa Menu Aksi) */}
      <div className="p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Rekap Akumulasi Kehadiran Bulanan
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Riwayat presensi siswa bersifat baca-saja tanpa menu aksi ubah/hapus.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              aria-label="Pilih periode bulan"
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-800 dark:text-slate-200"
            >
              {availableMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => printBorderedReport(buildMonthlyReport())}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak</span>
            </button>
            <button
              type="button"
              onClick={() => exportBorderedExcel(buildMonthlyReport())}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel (.xls)</span>
            </button>
            <button
              type="button"
              onClick={() => exportBorderedPdf(buildMonthlyReport())}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-center">
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
            <div className="text-2xl font-black text-emerald-700 dark:text-emerald-300">
              {selectedRecap.totalHadir}
            </div>
            <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-200">Hadir</div>
          </div>
          <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800">
            <div className="text-2xl font-black text-amber-700 dark:text-amber-300">
              {selectedRecap.totalTerlambat}
            </div>
            <div className="text-[11px] font-bold text-amber-800 dark:text-amber-200">Terlambat</div>
          </div>
          <div className="p-3.5 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800">
            <div className="text-2xl font-black text-sky-700 dark:text-sky-300">
              {selectedRecap.totalSakit}
            </div>
            <div className="text-[11px] font-bold text-sky-800 dark:text-sky-200">Sakit</div>
          </div>
          <div className="p-3.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800">
            <div className="text-2xl font-black text-indigo-700 dark:text-indigo-300">
              {selectedRecap.totalIzin}
            </div>
            <div className="text-[11px] font-bold text-indigo-800 dark:text-indigo-200">Izin</div>
          </div>
          <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800">
            <div className="text-2xl font-black text-rose-700 dark:text-rose-300">
              {selectedRecap.totalAlpa}
            </div>
            <div className="text-[11px] font-bold text-rose-800 dark:text-rose-200">Alpa</div>
          </div>
          <div className="p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <div className="text-2xl font-black text-slate-900 dark:text-white">
              {selectedRecap.totalAiVerified}
            </div>
            <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
              Terverifikasi AI
            </div>
          </div>
          <div className="p-3.5 rounded-2xl bg-[#0F4374] text-white border border-[#0F4374]">
            <div className="text-2xl font-black text-amber-300">
              {selectedRecap.attendancePercentage.toFixed(1)}%
            </div>
            <div className="text-[11px] font-bold text-sky-100">% Kehadiran</div>
          </div>
        </div>

        {chartMonths.length > 0 && (
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-[#0F4374] dark:text-sky-400" />
                <span>Tren Akumulasi Kehadiran Antar Bulan</span>
              </span>
              {selectedRecap.avgAiConfidence !== null && (
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Rata-rata skor AI {formatShortMonthLabel(selectedMonth)}:{' '}
                  <strong>{selectedRecap.avgAiConfidence.toFixed(1)}%</strong>
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3 items-end pt-2">
              {chartMonths.map((item) => {
                const isSelected = item.periodMonth === selectedMonth;
                const barHeight = Math.max(12, Math.round(item.attendancePercentage));
                return (
                  <button
                    key={item.periodMonth}
                    type="button"
                    onClick={() => setSelectedMonth(item.periodMonth)}
                    className={`p-3 rounded-xl border text-center transition-all ${
                      isSelected
                        ? 'bg-white dark:bg-slate-900 border-[#0F4374] shadow-sm'
                        : 'bg-white/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="h-20 flex items-end justify-center mb-2">
                      <div
                        className={`w-10 rounded-t-lg transition-all ${
                          isSelected ? 'bg-[#0F4374]' : 'bg-emerald-500/80'
                        }`}
                        style={{ height: `${barHeight}%` }}
                      />
                    </div>
                    <div className="text-xs font-black text-slate-900 dark:text-white">
                      {item.attendancePercentage.toFixed(1)}%
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      {formatShortMonthLabel(item.periodMonth)} ({item.totalDays} hr)
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Tabel Riwayat Harian (Tanpa Menu Aksi di Frontend) */}
        <div className="space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Riwayat Kehadiran Harian — {formatMonthLabel(selectedMonth)}
          </h4>
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 uppercase text-[10px] font-bold">
                <tr>
                  <th className="py-3 px-3 border border-slate-200 dark:border-slate-700 text-center w-10">No</th>
                  <th className="py-3 px-3 border border-slate-200 dark:border-slate-700 text-center w-14">Wajah</th>
                  <th className="py-3 px-4 border border-slate-200 dark:border-slate-700">Tanggal</th>
                  <th className="py-3 px-3 border border-slate-200 dark:border-slate-700">Jam Masuk</th>
                  <th className="py-3 px-3 border border-slate-200 dark:border-slate-700 text-center">Status</th>
                  <th className="py-3 px-3 border border-slate-200 dark:border-slate-700">Metode</th>
                  <th className="py-3 px-3 border border-slate-200 dark:border-slate-700 text-center">Skor</th>
                  <th className="py-3 px-3 border border-slate-200 dark:border-slate-700">Ringkasan / Catatan</th>
                </tr>
              </thead>
              <tbody>
                {monthLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400 border border-slate-200 dark:border-slate-700">
                      Belum ada catatan kehadiran pada bulan {formatMonthLabel(selectedMonth)}.
                    </td>
                  </tr>
                ) : (
                  monthLogs.map((log, idx) => (
                    <tr key={log.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-3 border border-slate-200 dark:border-slate-700 text-center font-mono text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-2 border border-slate-200 dark:border-slate-700 text-center">
                        {log.snapshotDataUrl ? (
                          <img
                            src={safeImageSrc(log.snapshotDataUrl)}
                            alt={`Wajah ${log.attendanceDate}`}
                            className="w-9 h-9 rounded-lg object-cover border border-emerald-300 dark:border-emerald-700 mx-auto"
                          />
                        ) : (
                          <span className="text-[10px] text-slate-400">-</span>
                        )}
                      </td>
                      <td className="py-3 px-4 border border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {log.attendanceDate}
                      </td>
                      <td className="py-3 px-3 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                        {log.checkInTime ? `${log.checkInTime.slice(0, 5)} WIB` : '-'}
                      </td>
                      <td className="py-3 px-3 border border-slate-200 dark:border-slate-700 text-center whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${getStatusBadgeClass(
                            log.status
                          )}`}
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                        {log.attendanceMethod}
                      </td>
                      <td className="py-3 px-3 border border-slate-200 dark:border-slate-700 text-center whitespace-nowrap">
                        {log.aiVerified ? (
                          <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                            Auto {log.aiConfidence !== null ? `${log.aiConfidence.toFixed(1)}%` : ''}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">Non-AI</span>
                        )}
                      </td>
                      <td className="py-3 px-3 border border-slate-200 dark:border-slate-700 max-w-xs truncate">
                        {log.aiSummary || log.notes || '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
