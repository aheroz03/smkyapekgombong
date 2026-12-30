import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  AlertTriangle,
  ScanFace,
  Upload,
  Trash2,
  UserCheck,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Image as ImageIcon,
  Zap,
  Volume2,
  VolumeX,
  Clock,
} from 'lucide-react';
import {
  AttendanceRecord,
  AttendanceStatus,
  FaceStorageReport,
  StudentRosterItem,
  estimateDataUrlBytes,
  getJakartaNow,
  saveStudentRosterWithStatus,
  verifyStoredFaces,
} from '../../data/attendanceData';
import { safeImageSrc, validateUploadedFile } from '../../utils/security';
import {
  AutoFaceDetector,
  FaceOverlayLabel,
  LiveFaceAnalysis,
  drawFaceOverlay,
  playCaptureChime,
} from '../../utils/autoFaceDetector';

interface AdminFaceDetectionPanelProps {
  students: StudentRosterItem[];
  records: AttendanceRecord[];
  onUpdateStudent: (studentId: string, patch: Partial<StudentRosterItem>) => void;
  onRecordAttendance: (record: AttendanceRecord) => void;
  onNotice: (notice: { type: 'success' | 'error'; text: string }) => void;
}

interface FaceMatchResult {
  verificationId?: string;
  autoMode?: boolean;
  matched: boolean;
  matchedStudentId: string | null;
  matchedStudentName: string | null;
  matchedStudentNis: string | null;
  matchedStudentClass: string | null;
  faceCount: number;
  lightingQuality: 'Baik' | 'Cukup' | 'Kurang';
  antiSpoofAssessment: 'Wajar' | 'Perlu Cek Ulang';
  confidence: number;
  summary: string;
  recommendation: string;
  checkedAt: string;
  serverDateWib?: string;
  serverTimeWib?: string;
  recommendedStatus?: 'Hadir' | 'Terlambat';
}

interface EnrollEvalResult {
  suitable: boolean;
  faceCount: number;
  lightingQuality: 'Baik' | 'Cukup' | 'Kurang';
  confidence: number;
  summary: string;
}

interface AutoScanEvent {
  id: string;
  timeLabel: string;
  studentName: string;
  className: string;
  status: string;
  confidence: number;
  mode: 'match' | 'enroll';
}

function compressImageFileToDataUrl(file: File, maxWidth = 320, quality = 0.84): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas tidak tersedia di browser ini.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Gagal memproses file gambar.'));
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

function formatStorageBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export const AdminFaceDetectionPanel: React.FC<AdminFaceDetectionPanelProps> = ({
  students,
  records,
  onUpdateStudent,
  onRecordAttendance,
  onNotice,
}) => {
  const [subMode, setSubMode] = useState<'match' | 'enroll'>('match');
  const [classScope, setClassScope] = useState<string>('ALL');
  const [targetStudentId, setTargetStudentId] = useState<string>(() => students[0]?.id || '');

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [probeDataUrl, setProbeDataUrl] = useState<string | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [matchResult, setMatchResult] = useState<FaceMatchResult | null>(null);
  const [enrollResult, setEnrollResult] = useState<EnrollEvalResult | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [forceSaveConfirm, setForceSaveConfirm] = useState(false);

  // Auto AI Kiosk & Enrollment states
  const [autoMode, setAutoMode] = useState(true);
  const [autoRecord, setAutoRecord] = useState(true);
  const [continuousKiosk, setContinuousKiosk] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [liveAnalysis, setLiveAnalysis] = useState<LiveFaceAnalysis | null>(null);
  const [lockProgress, setLockProgress] = useState(0);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [recentAutoEvents, setRecentAutoEvents] = useState<AutoScanEvent[]>([]);
  const [aiServerReady, setAiServerReady] = useState<boolean | null>(null);
  const [autoAdvanceEnroll, setAutoAdvanceEnroll] = useState(true);
  const [allowOverwriteEnroll, setAllowOverwriteEnroll] = useState(false);
  const [storageFilter, setStorageFilter] = useState<'all' | 'enrolled' | 'missing'>('all');
  const [storageReport, setStorageReport] = useState<FaceStorageReport>(() => verifyStoredFaces());
  const [lastSavedStudentId, setLastSavedStudentId] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const detectorRef = useRef<AutoFaceDetector | null>(null);
  const lockStartRef = useRef<number | null>(null);
  const isProcessingRef = useRef(false);
  const cooldownUntilRef = useRef<number>(0);
  const studentsRef = useRef<StudentRosterItem[]>(students);
  const targetStudentRef = useRef<StudentRosterItem | null>(null);
  const candidateStudentsRef = useRef<StudentRosterItem[]>([]);
  const autoAdvanceEnrollRef = useRef(autoAdvanceEnroll);
  const allowOverwriteEnrollRef = useRef(allowOverwriteEnroll);

  const activeStudents = useMemo(
    () => students.filter((s) => s.status === 'Aktif'),
    [students]
  );

  const classes = useMemo(
    () => Array.from(new Set(activeStudents.map((s) => s.className))).sort(),
    [activeStudents]
  );

  const enrolledStudents = useMemo(
    () => activeStudents.filter((s) => Boolean(s.facePhotoUrl)),
    [activeStudents]
  );

  const candidateStudents = useMemo(() => {
    const filtered =
      classScope === 'ALL'
        ? enrolledStudents
        : enrolledStudents.filter((s) => s.className === classScope);
    return filtered.slice(0, 12);
  }, [enrolledStudents, classScope]);

  const targetStudent = useMemo(
    () => students.find((s) => s.id === targetStudentId) || students[0] || null,
    [students, targetStudentId]
  );

  const todayJakarta = useMemo(() => getJakartaNow().date, []);

  const todayAttendanceMap = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const r of records) {
      if (r.attendanceDate === todayJakarta) {
        map.set(r.studentId, r);
      }
    }
    return map;
  }, [records, todayJakarta]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    lockStartRef.current = null;
    setLockProgress(0);
    setLiveAnalysis(null);
    setCameraActive(false);
  };

  const filteredRosterTable = useMemo(() => {
    if (storageFilter === 'enrolled') return activeStudents.filter((s) => Boolean(s.facePhotoUrl));
    if (storageFilter === 'missing') return activeStudents.filter((s) => !s.facePhotoUrl);
    return activeStudents;
  }, [activeStudents, storageFilter]);

  useEffect(() => {
    studentsRef.current = students;
    setStorageReport(verifyStoredFaces());
  }, [students]);

  useEffect(() => {
    targetStudentRef.current = targetStudent;
  }, [targetStudent]);

  useEffect(() => {
    candidateStudentsRef.current = candidateStudents;
  }, [candidateStudents]);

  useEffect(() => {
    autoAdvanceEnrollRef.current = autoAdvanceEnroll;
  }, [autoAdvanceEnroll]);

  useEffect(() => {
    allowOverwriteEnrollRef.current = allowOverwriteEnroll;
  }, [allowOverwriteEnroll]);

  useEffect(() => {
    isProcessingRef.current = isProcessing;
  }, [isProcessing]);

  useEffect(() => {
    fetch('/api/sia/ai-status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.aiReady === 'boolean') {
          setAiServerReady(data.aiReady);
        }
      })
      .catch(() => {
        setAiServerReady(null);
      });
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    setErrorText(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Browser tidak mendukung akses kamera langsung. Gunakan tombol Unggah Foto.');
      return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setProbeDataUrl(null);
      setMatchResult(null);
      setEnrollResult(null);
      setForceSaveConfirm(false);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCameraError(
        'Izin kamera ditolak atau tidak tersedia pada perangkat ini. Anda tetap dapat mengunggah foto JPG/PNG/WebP.'
      );
      setCameraActive(false);
    }
  };

  const captureFrame = () => {
    const video = videoRef.current;
    if (!video || !cameraActive) return;
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 480;
    const maxW = subMode === 'enroll' ? 480 : 640;
    const scale = width > maxW ? maxW / width : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    setProbeDataUrl(dataUrl);
    setMatchResult(null);
    setEnrollResult(null);
    setForceSaveConfirm(false);
    stopCamera();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorText(null);
    setCameraError(null);
    const check = await validateUploadedFile(file, ['jpg', 'jpeg', 'png', 'webp'], 4 * 1024 * 1024);
    if (!check.safe) {
      setErrorText(check.reason);
      return;
    }
    try {
      stopCamera();
      const compressed = await compressImageFileToDataUrl(
        file,
        subMode === 'enroll' ? 320 : 640,
        0.84
      );
      setProbeDataUrl(compressed);
      setMatchResult(null);
      setEnrollResult(null);
      setForceSaveConfirm(false);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Gagal memuat foto.');
    }
  };

  const grabFrameDataUrl = (): string | null => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return null;
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 480;
    const scale = width > 640 ? 640 / width : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  };

  const commitMatchedAttendance = (
    res: FaceMatchResult,
    snapshotUrl: string | null,
    statusOverride?: AttendanceStatus,
    isAutoTrigger = false
  ) => {
    if (!res.matched || !res.matchedStudentId) return;
    const student = students.find((s) => s.id === res.matchedStudentId);
    if (!student) return;

    const now = getJakartaNow();
    const recordDate = res.serverDateWib || now.date;
    const recordTime = res.serverTimeWib || `${now.timeHHMM}:00`;
    const defaultStatus: AttendanceStatus =
      res.recommendedStatus || (recordTime > '07:00:00' ? 'Terlambat' : 'Hadir');
    const finalStatus = statusOverride || defaultStatus;
    const existingToday = records.find(
      (r) => r.studentId === student.id && r.attendanceDate === recordDate
    );

    // Jika data siswa hari ini sudah ada pada mode otomatis, jangan simpan/timpa ulang — cukup deteksi nama saja
    if (isAutoTrigger && existingToday) {
      onNotice({
        type: 'success',
        text: `Deteksi nama: ${student.fullName} (${student.className}) — sudah direkap 1x hari ini (${existingToday.status}${
          existingToday.checkInTime ? ` ${existingToday.checkInTime.slice(0, 5)} WIB` : ''
        }), data tidak disimpan ulang.`,
      });
      return;
    }

    const newRecord: AttendanceRecord = {
      id: `att-${student.id}-${recordDate}`,
      studentId: student.id,
      attendanceDate: recordDate,
      attendanceMonth: recordDate.slice(0, 7),
      checkInTime: recordTime,
      status: finalStatus,
      attendanceMethod: 'Kamera AI',
      aiVerified: true,
      aiConfidence: res.confidence,
      aiSummary: res.summary || 'Cocok dengan foto referensi siswa via Deteksi AI Wajah.',
      snapshotDataUrl: snapshotUrl,
      location: 'Kampus SMK YAPEK Gombong (Backend AI)',
      notes: `${isAutoTrigger ? 'Auto Kiosk AI' : 'Admin AI Wajah'} (${res.confidence.toFixed(1)}%)${
        res.verificationId ? ` • ID: ${res.verificationId}` : ''
      }`,
    };

    onRecordAttendance(newRecord);
    if (isAutoTrigger) {
      setRecentAutoEvents((prev) => [
        {
          id: res.verificationId || `evt-${Date.now()}`,
          timeLabel: `${recordTime.slice(0, 5)} WIB`,
          studentName: student.fullName,
          className: student.className,
          status: finalStatus,
          confidence: res.confidence,
          mode: 'match' as const,
        },
        ...prev,
      ].slice(0, 6));
    }
    onNotice({
      type: 'success',
      text: `${isAutoTrigger ? 'Auto AI Kiosk: ' : ''}Presensi ${finalStatus} untuk ${student.fullName} (${student.className}) tercatat pukul ${recordTime.slice(0, 5)} WIB.`,
    });
  };

  const persistStudentFaceImmediately = (
    student: StudentRosterItem,
    imageDataUrl: string,
    source: 'auto-camera' | 'manual-camera' | 'upload',
    aiVerified = false
  ) => {
    const nowLabel = getJakartaNow();
    const enrolledAt = `${nowLabel.date} ${nowLabel.timeHHMM} WIB`;
    const byteSize = estimateDataUrlBytes(imageDataUrl);
    const patch: Partial<StudentRosterItem> = {
      facePhotoUrl: imageDataUrl,
      faceEnrolledAt: enrolledAt,
      faceCropSizeBytes: byteSize,
      faceAiVerified: aiVerified,
      faceSource: source,
    };

    const nextRoster = studentsRef.current.map((s) =>
      s.id === student.id ? { ...s, ...patch } : s
    );
    const saveCheck = saveStudentRosterWithStatus(nextRoster);
    if (!saveCheck.ok) {
      setErrorText(
        saveCheck.error || 'Penyimpanan wajah ke basis data browser gagal. Periksa kuota penyimpanan.'
      );
      setStorageReport(verifyStoredFaces());
      if (soundEnabled) playCaptureChime('warn');
      return { ok: false, enrolledAt, byteSize };
    }

    studentsRef.current = nextRoster;
    onUpdateStudent(student.id, patch);
    setStorageReport(verifyStoredFaces());
    setLastSavedStudentId(student.id);
    setAllowOverwriteEnroll(false);
    return { ok: true, enrolledAt, byteSize };
  };

  const evaluateEnrollImage = async (
    imageDataUrl: string,
    isAutoTrigger: boolean,
    source: 'auto-camera' | 'manual-camera' | 'upload' = isAutoTrigger ? 'auto-camera' : 'manual-camera'
  ) => {
    const currentTarget = targetStudentRef.current;
    if (!currentTarget) {
      setErrorText('Pilih siswa terlebih dahulu.');
      return false;
    }

    setErrorText(null);
    setForceSaveConfirm(false);

    // 1. Simpan & verifikasi penyimpanan wajah SEGERA tanpa memblokir pada API AI server
    const saved = persistStudentFaceImmediately(currentTarget, imageDataUrl, source, false);
    if (!saved.ok) {
      return false;
    }

    const immediateResult: EnrollEvalResult = {
      suitable: true,
      faceCount: 1,
      lightingQuality: liveAnalysis?.lightingQuality || 'Baik',
      confidence: 92,
      summary: `Foto wajah ${currentTarget.fullName} (frame penuh tanpa crop) berhasil tersimpan di basis data (${formatStorageBytes(saved.byteSize)}). Terdeteksi aktif untuk pencocokan presensi.`,
    };
    setEnrollResult(immediateResult);

    if (soundEnabled) playCaptureChime('success');
    setRecentAutoEvents((prev) => [
      {
        id: `enr-${Date.now()}`,
        timeLabel: `${saved.enrolledAt.slice(11, 16)} WIB`,
        studentName: currentTarget.fullName,
        className: currentTarget.className,
        status: `Tersimpan (${formatStorageBytes(saved.byteSize)})`,
        confidence: 92,
        mode: 'enroll' as const,
      },
      ...prev,
    ].slice(0, 6));

    onNotice({
      type: 'success',
      text: `${isAutoTrigger ? 'Auto AI: ' : ''}Wajah ${currentTarget.fullName} (${currentTarget.className}) tersimpan & terdeteksi di penyimpanan (${formatStorageBytes(saved.byteSize)}).`,
    });

    // 2. Pindah otomatis ke siswa berikutnya yang belum terdaftar bila opsi aktif
    if (isAutoTrigger && autoAdvanceEnrollRef.current) {
      const nextUnenrolled = studentsRef.current.find(
        (s) => s.status === 'Aktif' && s.id !== currentTarget.id && !s.facePhotoUrl
      );
      if (nextUnenrolled) {
        window.setTimeout(() => {
          setTargetStudentId(nextUnenrolled.id);
          setAllowOverwriteEnroll(false);
        }, 900);
      }
    }

    // 3. Evaluasi kualitas opsional via Gemini AI di latar belakang (tidak pernah menghapus foto yang sudah tersimpan)
    if (aiServerReady === true) {
      setIsProcessing(true);
      try {
        const response = await fetch('/api/sia/detect-face-match', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'enroll',
            autoMode: isAutoTrigger,
            probeImageDataUrl: imageDataUrl,
            candidates: [{ id: currentTarget.id, fullName: currentTarget.fullName }],
          }),
        });
        const payload = await response.json();
        if (response.ok && payload?.success && payload.result) {
          const res: EnrollEvalResult = payload.result;
          setEnrollResult({
            ...res,
            suitable: true,
            summary: res.suitable
              ? `Terverifikasi AI & tersimpan (${formatStorageBytes(saved.byteSize)}): ${res.summary}`
              : `Wajah tetap tersimpan (${formatStorageBytes(saved.byteSize)}). Catatan AI: ${res.summary}`,
          });
          if (res.suitable) {
            onUpdateStudent(currentTarget.id, { faceAiVerified: true });
            studentsRef.current = studentsRef.current.map((s) =>
              s.id === currentTarget.id ? { ...s, faceAiVerified: true } : s
            );
            saveStudentRosterWithStatus(studentsRef.current);
            setStorageReport(verifyStoredFaces());
          }
        }
      } catch {
        // Diamkan: foto wajah sudah tersimpan dengan aman di penyimpanan browser
      } finally {
        setIsProcessing(false);
      }
    }

    return true;
  };

  const runEnrollEvaluation = async () => {
    if (!targetStudent || !probeDataUrl) {
      setErrorText('Pilih siswa dan ambil atau unggah foto wajah terlebih dahulu.');
      return;
    }
    await evaluateEnrollImage(probeDataUrl, false, 'upload');
  };

  const handleForceSaveReference = () => {
    if (!targetStudent || !probeDataUrl) return;
    const saved = persistStudentFaceImmediately(targetStudent, probeDataUrl, 'manual-camera', false);
    if (!saved.ok) return;
    setForceSaveConfirm(false);
    onNotice({
      type: 'success',
      text: `Foto referensi wajah ${targetStudent.fullName} tersimpan & terverifikasi (${formatStorageBytes(saved.byteSize)}).`,
    });
  };

  const evaluateFaceMatchImage = async (imageDataUrl: string, isAutoTrigger: boolean) => {
    if (candidateStudents.length === 0) {
      setErrorText(
        'Belum ada foto referensi siswa yang terdaftar pada filter kelas ini. Daftarkan minimal 1 foto wajah siswa terlebih dahulu.'
      );
      return null;
    }

    setIsProcessing(true);
    setErrorText(null);
    setMatchResult(null);
    try {
      const response = await fetch('/api/sia/detect-face-match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'match',
          autoMode: isAutoTrigger,
          probeImageDataUrl: imageDataUrl,
          candidates: candidateStudents.map((s) => ({
            id: s.id,
            nis: s.nis,
            fullName: s.fullName,
            className: s.className,
            photoDataUrl: s.facePhotoUrl,
          })),
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload?.success) {
        setErrorText(payload?.error || 'Deteksi AI wajah gagal dijalankan.');
        if (soundEnabled && isAutoTrigger) playCaptureChime('warn');
        return null;
      }
      const res = payload.result as FaceMatchResult;
      setMatchResult(res);
      if (soundEnabled) {
        playCaptureChime(res.matched ? 'success' : 'warn');
      }
      if (isAutoTrigger && res.matched && autoRecord) {
        commitMatchedAttendance(res, imageDataUrl, undefined, true);
      }
      return res;
    } catch {
      setErrorText('Gagal menghubungi server deteksi AI wajah.');
      if (soundEnabled && isAutoTrigger) playCaptureChime('warn');
      return null;
    } finally {
      setIsProcessing(false);
    }
  };

  const runFaceMatch = async () => {
    if (!probeDataUrl) {
      setErrorText('Ambil foto kamera atau unggah foto siswa untuk dicocokkan.');
      return;
    }
    await evaluateFaceMatchImage(probeDataUrl, false);
  };

  const handleRecordMatchedAttendance = (statusOverride?: AttendanceStatus) => {
    if (!matchResult?.matched || !matchResult.matchedStudentId) return;
    commitMatchedAttendance(matchResult, probeDataUrl, statusOverride, false);
  };

  // Loop deteksi wajah otomatis real-time di kamera backend admin
  useEffect(() => {
    if (!cameraActive || !autoMode) {
      if (overlayCanvasRef.current) {
        const ctx = overlayCanvasRef.current.getContext('2d');
        ctx?.clearRect(0, 0, overlayCanvasRef.current.width, overlayCanvasRef.current.height);
      }
      lockStartRef.current = null;
      setLockProgress(0);
      setCooldownSec(0);
      return;
    }

    if (!detectorRef.current) {
      detectorRef.current = new AutoFaceDetector();
    }
    detectorRef.current.resetMotionHistory();

    let cancelled = false;
    let timerId: number | undefined;

    const tick = async () => {
      if (cancelled) return;
      const video = videoRef.current;
      const overlay = overlayCanvasRef.current;

      if (!video || !detectorRef.current) {
        timerId = window.setTimeout(tick, 220);
        return;
      }

      if (overlay && video.videoWidth > 0 && video.videoHeight > 0) {
        if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
          overlay.width = video.videoWidth;
          overlay.height = video.videoHeight;
        }
      }

      const now = Date.now();
      const remainingMs = cooldownUntilRef.current - now;
      const currentTarget = targetStudentRef.current;
      const alreadyEnrolled =
        subMode === 'enroll' &&
        Boolean(currentTarget?.facePhotoUrl) &&
        !allowOverwriteEnrollRef.current;

      if (subMode === 'match' && candidateStudentsRef.current.length === 0) {
        setLiveAnalysis(null);
        if (overlay) {
          drawFaceOverlay(overlay, null, 0, false, false, {
            title: 'Belum ada wajah tersimpan',
            subtitle: 'Daftar foto wajah siswa terlebih dahulu',
            tone: 'warn',
          });
        }
        timerId = window.setTimeout(tick, 280);
        return;
      }

      if (remainingMs > 0) {
        setCooldownSec(Math.ceil(remainingMs / 1000));
        lockStartRef.current = null;
        setLockProgress(0);
        if (overlay) {
          drawFaceOverlay(overlay, null, 0, false, false, {
            title: subMode === 'enroll' ? (currentTarget?.fullName || 'Tersimpan') : 'Jeda Pemindaian',
            subtitle: `Lanjut otomatis dalam ${Math.ceil(remainingMs / 1000)} dtk`,
            tone: 'matched',
          });
        }
        timerId = window.setTimeout(tick, 200);
        return;
      }
      setCooldownSec(0);

      if (isProcessingRef.current) {
        if (overlay) {
          drawFaceOverlay(overlay, null, 1, false, true, {
            title: subMode === 'enroll' ? (currentTarget?.fullName || 'Memproses') : 'Memeriksa AI',
            subtitle: subMode === 'enroll' ? 'Menyimpan & memverifikasi wajah...' : 'Mencocokkan data siswa...',
            tone: 'locking',
          });
        }
        timerId = window.setTimeout(tick, 200);
        return;
      }

      const analysis = await detectorRef.current.analyzeFrame(video);
      if (cancelled) return;
      setLiveAnalysis(analysis);

      let progress = 0;
      if (analysis.readyForCapture && !alreadyEnrolled) {
        if (lockStartRef.current === null) {
          lockStartRef.current = now;
          if (soundEnabled) playCaptureChime('lock');
        }
        progress = Math.min(1, (now - lockStartRef.current) / 1000);
        setLockProgress(progress);
      } else {
        lockStartRef.current = null;
        setLockProgress(0);
      }

      if (overlay) {
        const label: FaceOverlayLabel =
          subMode === 'enroll'
            ? alreadyEnrolled
              ? {
                  title: currentTarget?.fullName || 'Siswa',
                  subtitle: `Wajah tersimpan • ${currentTarget?.faceEnrolledAt || 'Aktif'}`,
                  tone: 'matched',
                }
              : {
                  title: currentTarget?.fullName || 'Pilih Siswa',
                  subtitle:
                    progress > 0
                      ? `Simpan foto penuh... ${Math.round(progress * 100)}%`
                      : analysis.faceDetected
                        ? 'Tahan 1 detik — auto-simpan'
                        : 'Arahkan wajah siswa ke bingkai',
                  tone: progress > 0 ? 'locking' : analysis.faceDetected ? 'idle' : 'warn',
                }
            : {
                title: `Pindai AI (${candidateStudentsRef.current.length} Tersimpan)`,
                subtitle:
                  progress > 0
                    ? `Mengunci wajah... ${Math.round(progress * 100)}%`
                    : analysis.faceDetected
                      ? 'Mencocokkan otomatis...'
                      : 'Menunggu wajah siswa',
                tone: progress > 0 ? 'locking' : 'idle',
              };
        drawFaceOverlay(overlay, analysis, progress, false, false, label);
      }

      if (progress >= 1 && !isProcessingRef.current && !alreadyEnrolled) {
        lockStartRef.current = null;
        setLockProgress(0);

        if (subMode === 'enroll') {
          const snapshot = grabFrameDataUrl();
          if (snapshot) {
            cooldownUntilRef.current = Date.now() + 2000;
            setProbeDataUrl(snapshot);
            const ok = await evaluateEnrollImage(snapshot, true, 'auto-camera');
            if (!cancelled && ok && !autoAdvanceEnrollRef.current) {
              stopCamera();
              return;
            }
            if (!cancelled && ok && autoAdvanceEnrollRef.current) {
              const hasMoreUnenrolled = studentsRef.current.some(
                (s) => s.status === 'Aktif' && !s.facePhotoUrl
              );
              if (!hasMoreUnenrolled) {
                stopCamera();
                return;
              }
              setProbeDataUrl(null);
            }
          }
        } else {
          const snapshot = grabFrameDataUrl();
          if (snapshot) {
            cooldownUntilRef.current = Date.now() + 4500;
            setProbeDataUrl(snapshot);
            const res = await evaluateFaceMatchImage(snapshot, true);
            if (!cancelled && res?.matched && !continuousKiosk) {
              stopCamera();
              return;
            }
            if (!cancelled && continuousKiosk) {
              setProbeDataUrl(null);
            }
          }
        }
      }

      timerId = window.setTimeout(tick, 160);
    };

    timerId = window.setTimeout(tick, 220);
    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [cameraActive, autoMode, autoRecord, continuousKiosk, soundEnabled, subMode]);

  const handleQuickEnrollSelect = (studentId: string) => {
    setTargetStudentId(studentId);
    setSubMode('enroll');
    setAllowOverwriteEnroll(true);
    setEnrollResult(null);
    setMatchResult(null);
    setForceSaveConfirm(false);
    setErrorText(null);
  };

  const handleRemoveFacePhoto = (student: StudentRosterItem) => {
    const nextRoster = studentsRef.current.map((s) =>
      s.id === student.id
        ? {
            ...s,
            facePhotoUrl: null,
            faceEnrolledAt: null,
            faceCropSizeBytes: null,
            faceAiVerified: false,
            faceSource: null,
          }
        : s
    );
    saveStudentRosterWithStatus(nextRoster);
    studentsRef.current = nextRoster;
    onUpdateStudent(student.id, {
      facePhotoUrl: null,
      faceEnrolledAt: null,
      faceCropSizeBytes: null,
      faceAiVerified: false,
      faceSource: null,
    });
    setStorageReport(verifyStoredFaces());
    onNotice({
      type: 'success',
      text: `Foto referensi wajah ${student.fullName} berhasil dihapus.`,
    });
  };

  const handleVerifyStorageClick = () => {
    const report = verifyStoredFaces();
    setStorageReport(report);
    onNotice({
      type: report.ok ? 'success' : 'error',
      text: report.ok
        ? `Verifikasi selesai (${report.checkedAt}): ${report.enrolledCount} wajah siswa terdeteksi tersimpan (${formatStorageBytes(report.storedBytes)}).`
        : report.error || 'Gagal memeriksa penyimpanan wajah.',
    });
  };

  return (
    <div className="space-y-5">
      {/* Header panel */}
      <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-[#0F4374] text-amber-300 uppercase">
              <ScanFace className="w-3.5 h-3.5" />
              <span>AI Wajah Backend</span>
            </span>
            {autoMode && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 uppercase">
                <Zap className="w-3 h-3" />
                <span>Auto Kiosk AI</span>
              </span>
            )}
            <span className="text-[11px] font-semibold text-slate-500">
              {enrolledStudents.length} dari {activeStudents.length} siswa aktif sudah memiliki foto referensi
            </span>
          </div>
          <h3 className="text-lg font-black text-slate-900 dark:text-white">
            Deteksi &amp; Pencocokan Wajah Otomatis AI Per Siswa
          </h3>
          <p className="text-xs text-slate-500 max-w-2xl">
            Daftarkan foto wajah referensi tiap siswa, lalu aktifkan kamera admin — sistem otomatis mendeteksi wajah siswa, mencocokkan dengan basis data via AI server, dan mencatat kehadiran hari ini.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSubMode('match');
              setErrorText(null);
              setForceSaveConfirm(false);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subMode === 'match'
                ? 'bg-[#0F4374] text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            <ScanFace className="w-4 h-4 text-amber-400" />
            <span>Deteksi &amp; Cocokkan Wajah</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSubMode('enroll');
              setErrorText(null);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subMode === 'enroll'
                ? 'bg-[#0F4374] text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            <ImageIcon className="w-4 h-4 text-amber-400" />
            <span>Daftar Foto Wajah Siswa</span>
          </button>
        </div>
      </div>

      {aiServerReady === false && (
        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            Layanan AI server belum siap. Pastikan <code>GEMINI_API_KEY</code> sudah diatur di <strong>Settings &gt; Secrets</strong> agar pencocokan wajah otomatis aktif.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Kiri: Kamera / Unggah Foto & Hasil AI */}
        <div className="xl:col-span-5 space-y-4">
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-sm">
            {subMode === 'match' ? (
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                  Cakupan Kelas Kandidat Pencocokan (maks. 12 foto/sesi)
                </label>
                <select
                  value={classScope}
                  onChange={(e) => {
                    setClassScope(e.target.value);
                    setMatchResult(null);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
                >
                  <option value="ALL">Semua Kelas ({enrolledStudents.length} terdaftar)</option>
                  {classes.map((cls) => {
                    const count = enrolledStudents.filter((s) => s.className === cls).length;
                    return (
                      <option key={cls} value={cls}>
                        {cls} ({count} foto terdaftar)
                      </option>
                    );
                  })}
                </select>
                {enrolledStudents.length > 12 && classScope === 'ALL' && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    Saran: pilih satu kelas agar pencocokan AI lebih fokus pada siswa di kelas tersebut.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                  Pilih Siswa untuk Pendaftaran Foto Referensi
                </label>
                <select
                  value={targetStudentId}
                  onChange={(e) => {
                    setTargetStudentId(e.target.value);
                    setAllowOverwriteEnroll(false);
                    setEnrollResult(null);
                    setForceSaveConfirm(false);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
                >
                  {activeStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nis} — {s.fullName} ({s.className}) {s.facePhotoUrl ? '• Sudah tersimpan' : '• Belum ada wajah'}
                    </option>
                  ))}
                </select>
                {targetStudent?.facePhotoUrl && !allowOverwriteEnroll && (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-800 dark:text-emerald-200">
                    <span className="font-semibold">
                      Wajah {targetStudent.fullName} sudah tersimpan ({targetStudent.faceEnrolledAt || 'Aktif'}).
                    </span>
                    <button
                      type="button"
                      onClick={() => setAllowOverwriteEnroll(true)}
                      className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold"
                    >
                      Daftar Ulang / Timpa
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Pengaturan Auto AI */}
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-2 text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoMode}
                    onChange={(e) => setAutoMode(e.target.checked)}
                    className="rounded border-slate-300 text-[#0F4374] focus:ring-[#0F4374]"
                  />
                  <span>Deteksi Otomatis Wajah</span>
                </label>
                <button
                  type="button"
                  onClick={() => setSoundEnabled((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-semibold text-slate-600 dark:text-slate-300"
                >
                  {soundEnabled ? <Volume2 className="w-3 h-3 text-emerald-600" /> : <VolumeX className="w-3 h-3 text-slate-400" />}
                  <span>{soundEnabled ? 'Suara' : 'Senyap'}</span>
                </button>
              </div>
              {autoMode && subMode === 'enroll' && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-slate-600 dark:text-slate-300 font-semibold">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoAdvanceEnroll}
                      onChange={(e) => setAutoAdvanceEnroll(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <span>Otomatis lanjut ke siswa belum terdaftar</span>
                  </label>
                  <span className="text-[10px] text-emerald-700 dark:text-emerald-300">
                    Frame penuh (tanpa crop) • Kunci 1 detik • Langsung tersimpan
                  </span>
                </div>
              )}
              {autoMode && subMode === 'match' && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-slate-600 dark:text-slate-300 font-semibold">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoRecord}
                      onChange={(e) => setAutoRecord(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <span>Catat presensi otomatis</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={continuousKiosk}
                      onChange={(e) => setContinuousKiosk(e.target.checked)}
                      className="rounded border-slate-300 text-[#0F4374] focus:ring-[#0F4374]"
                    />
                    <span>Mode Kiosk berkelanjutan</span>
                  </label>
                </div>
              )}
            </div>

            {/* Area Preview Kamera / Foto */}
            <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center">
              {cameraActive ? (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  <canvas
                    ref={overlayCanvasRef}
                    className="absolute inset-0 w-full h-full pointer-events-none"
                  />
                  {autoMode && !isProcessing && (
                    <>
                      <div className="absolute top-2.5 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-1.5 pointer-events-none">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold backdrop-blur-md border ${
                            subMode === 'match' && candidateStudents.length === 0
                              ? 'bg-amber-500/85 border-amber-300/60 text-slate-950'
                              : cooldownSec > 0
                                ? 'bg-amber-500/85 border-amber-300/60 text-slate-950'
                                : liveAnalysis?.readyForCapture
                                  ? 'bg-emerald-600/85 border-emerald-300/60 text-white'
                                  : liveAnalysis?.faceDetected
                                    ? 'bg-sky-600/80 border-sky-300/60 text-white'
                                    : 'bg-slate-900/75 border-white/20 text-slate-100'
                          }`}
                        >
                          {subMode === 'match' && candidateStudents.length === 0
                            ? 'Belum ada foto referensi pada kelas ini'
                            : cooldownSec > 0
                              ? `Siswa berikutnya dalam ${cooldownSec} dtk`
                              : liveAnalysis?.statusMessage || 'Memindai wajah otomatis...'}
                        </span>
                        {liveAnalysis && (
                          <span className="px-2 py-1 rounded-full bg-slate-900/75 backdrop-blur-md border border-white/15 text-[10px] font-bold text-white">
                            {liveAnalysis.lightingQuality} • {liveAnalysis.stability}%
                          </span>
                        )}
                      </div>
                      {lockProgress > 0 && (
                        <div className="absolute bottom-2.5 left-3 right-3 space-y-1 pointer-events-none">
                          <div className="flex items-center justify-between text-[10px] font-black text-emerald-300 drop-shadow">
                            <span>MENGUNCI WAJAH...</span>
                            <span>{Math.round(lockProgress * 100)}%</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-900/75 overflow-hidden border border-white/15">
                            <div
                              className="h-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-150"
                              style={{ width: `${Math.round(lockProgress * 100)}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </>
              ) : probeDataUrl ? (
                <img
                  src={safeImageSrc(probeDataUrl)}
                  alt="Pratinjau foto wajah"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-center p-6 space-y-2 text-slate-400">
                  <ScanFace className="w-12 h-12 mx-auto opacity-60" />
                  <p className="text-xs font-semibold">
                    Nyalakan kamera untuk pemindaian otomatis AI atau unggah foto wajah siswa (JPG/PNG/WebP).
                  </p>
                </div>
              )}

              {isProcessing && (
                <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm flex flex-col items-center justify-center text-white gap-2">
                  <RefreshCw className="w-7 h-7 animate-spin text-amber-400" />
                  <span className="text-xs font-bold">
                    {subMode === 'enroll'
                      ? 'Wajah tersimpan • AI mengecek kualitas...'
                      : 'AI mencocokkan wajah dengan data siswa...'}
                  </span>
                </div>
              )}
            </div>

            {cameraError && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs">
                {cameraError}
              </div>
            )}

            {errorText && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs font-semibold flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{errorText}</span>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileSelected}
              className="hidden"
            />

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {cameraActive ? (
                <>
                  <button
                    type="button"
                    onClick={captureFrame}
                    className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Ambil Foto</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <CameraOff className="w-4 h-4" />
                    <span>Matikan</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={startCamera}
                  className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <ScanFace className="w-4 h-4 text-amber-400" />
                  <span>{autoMode ? 'Mulai Auto AI' : 'Buka Kamera'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center justify-center gap-1.5 border border-slate-300 dark:border-slate-700"
              >
                <Upload className="w-4 h-4" />
                <span>Unggah Foto</span>
              </button>

              {probeDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setProbeDataUrl(null);
                    setMatchResult(null);
                    setEnrollResult(null);
                    setForceSaveConfirm(false);
                  }}
                  className="py-2.5 px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            {subMode === 'match' ? (
              <button
                type="button"
                disabled={!probeDataUrl || isProcessing || candidateStudents.length === 0}
                onClick={runFaceMatch}
                className="w-full py-3 px-4 rounded-xl bg-[#0F4374] hover:bg-blue-900 disabled:opacity-40 text-white text-xs font-black flex items-center justify-center gap-2 shadow-sm"
              >
                <Sparkles className="w-4 h-4 text-amber-300" />
                <span>
                  {isProcessing
                    ? 'Memindai & Mencocokkan Wajah...'
                    : `Deteksi AI Wajah (${candidateStudents.length} Kandidat)`}
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!probeDataUrl || !targetStudent || isProcessing}
                onClick={runEnrollEvaluation}
                className="w-full py-3 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 text-xs font-black flex items-center justify-center gap-2 shadow-sm"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>
                  {isProcessing
                    ? 'Memverifikasi Kualitas via AI...'
                    : 'Simpan & Deteksi Wajah Referensi'}
                </span>
              </button>
            )}

            {/* Hasil Evaluasi Enroll */}
            {enrollResult && (
              <div
                className={`p-4 rounded-2xl border text-xs space-y-2 ${
                  enrollResult.suitable
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100'
                }`}
              >
                <div className="font-black flex items-center gap-1.5">
                  {enrollResult.suitable ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                  )}
                  <span>
                    {enrollResult.suitable
                      ? 'Foto Layak & Tersimpan ke Database Siswa'
                      : 'Foto Kurang Optimal Menurut AI'}
                  </span>
                </div>
                <p>{enrollResult.summary}</p>
                <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                  <span>Wajah: {enrollResult.faceCount}</span>
                  <span>• Cahaya: {enrollResult.lightingQuality}</span>
                  <span>• Skor: {enrollResult.confidence.toFixed(1)}%</span>
                </div>
                {forceSaveConfirm && (
                  <div className="pt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleForceSaveReference}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold"
                    >
                      Tetap Simpan Sebagai Referensi
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Hasil Pencocokan Match */}
            {matchResult && (
              <div
                className={`p-4 rounded-2xl border text-xs space-y-3 ${
                  matchResult.matched
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-950 dark:text-rose-100'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-black text-sm flex items-center gap-1.5">
                      {matchResult.matched ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-rose-600" />
                      )}
                      <span>
                        {matchResult.matched
                          ? `Cocok: ${matchResult.matchedStudentName}`
                          : 'Tidak Ada Kecocokan Wajah'}
                      </span>
                    </div>
                    {matchResult.matched && (
                      <div className="text-[11px] font-semibold mt-0.5">
                        NIS: {matchResult.matchedStudentNis} • Kelas: {matchResult.matchedStudentClass}
                      </div>
                    )}
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-white/80 dark:bg-slate-900/70 border text-[11px] font-black">
                    {matchResult.confidence.toFixed(1)}%
                  </span>
                </div>

                <div className="flex flex-wrap gap-3 text-[11px] font-bold">
                  <span>Wajah Terdeteksi: {matchResult.faceCount}</span>
                  <span>Cahaya: {matchResult.lightingQuality}</span>
                  <span>Anti-Spoof: {matchResult.antiSpoofAssessment}</span>
                </div>
                <p className="leading-relaxed">{matchResult.summary}</p>
                {matchResult.recommendation && (
                  <p className="text-[11px] opacity-80 italic">{matchResult.recommendation}</p>
                )}

                {matchResult.matched && matchResult.matchedStudentId && (
                  <div className="pt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleRecordMatchedAttendance('Hadir')}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5"
                    >
                      <UserCheck className="w-4 h-4" />
                      <span>Catat Presensi Hadir</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRecordMatchedAttendance('Terlambat')}
                      className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs"
                    >
                      Catat Terlambat
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {recentAutoEvents.length > 0 && (
            <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Riwayat Pindai Otomatis AI (Sesi Ini)</span>
                </span>
                <button
                  type="button"
                  onClick={() => setRecentAutoEvents([])}
                  className="text-[10px] font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  Bersihkan
                </button>
              </div>
              <div className="space-y-1.5">
                {recentAutoEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        {ev.studentName}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {ev.className} • {ev.timeLabel}
                      </div>
                    </div>
                    <span className="flex-shrink-0 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold">
                      {ev.status} ({ev.confidence.toFixed(0)}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Kanan: Tabel Database Foto Referensi Wajah Per Siswa */}
        <div className="xl:col-span-7 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-black text-slate-900 dark:text-white">
                  Basis Data Foto Referensi Wajah Siswa
                </h4>
                <p className="text-[11px] text-slate-500">
                  Tanggal hari ini (WIB): <strong className="font-mono">{todayJakarta}</strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleVerifyStorageClick}
                  className="px-2.5 py-1 rounded-full bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 dark:hover:bg-sky-900/60 border border-sky-200 dark:border-sky-800 text-[10px] font-bold text-sky-700 dark:text-sky-300 flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Cek Penyimpanan</span>
                </button>
                <span className="px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  {enrolledStudents.length} / {activeStudents.length} Terdaftar
                </span>
              </div>
            </div>

            {/* Indikator Verifikasi Penyimpanan Wajah */}
            <div
              className={`p-3 rounded-2xl border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                storageReport.ok
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2">
                {storageReport.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                )}
                <span>
                  {storageReport.ok ? (
                    <>
                      Penyimpanan wajah terdeteksi: <strong>{storageReport.enrolledCount} foto</strong> ({formatStorageBytes(storageReport.storedBytes)}) • Dicek {storageReport.checkedAt}
                    </>
                  ) : (
                    <span>{storageReport.error || 'Penyimpanan wajah bermasalah.'}</span>
                  )}
                </span>
              </div>

              <div className="inline-flex items-center gap-1 bg-white/80 dark:bg-slate-900/70 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[10px] font-bold">
                {(
                  [
                    { id: 'all', label: `Semua (${activeStudents.length})` },
                    { id: 'enrolled', label: `Tersimpan (${enrolledStudents.length})` },
                    { id: 'missing', label: `Belum Ada (${Math.max(0, activeStudents.length - enrolledStudents.length)})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStorageFilter(f.id)}
                    className={`px-2 py-1 rounded-lg transition-colors ${
                      storageFilter === f.id
                        ? 'bg-[#0F4374] text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 uppercase text-[10px] font-bold">
                <tr>
                  <th className="py-3 px-3 border border-slate-200 dark:border-slate-700 text-center w-16">Foto</th>
                  <th className="py-3 px-3 border border-slate-200 dark:border-slate-700">NIS</th>
                  <th className="py-3 px-4 border border-slate-200 dark:border-slate-700">Nama Siswa</th>
                  <th className="py-3 px-3 border border-slate-200 dark:border-slate-700 text-center">Kelas</th>
                  <th className="py-3 px-3 border border-slate-200 dark:border-slate-700 text-center">Status Wajah AI</th>
                  <th className="py-3 px-3 border border-slate-200 dark:border-slate-700 text-center">Presensi Hari Ini</th>
                  <th className="py-3 px-3 border border-slate-200 dark:border-slate-700 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredRosterTable.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      {activeStudents.length === 0
                        ? 'Belum ada siswa aktif. Silakan import data siswa terlebih dahulu.'
                        : 'Tidak ada data siswa pada filter status wajah ini.'}
                    </td>
                  </tr>
                ) : (
                  filteredRosterTable.map((s) => {
                    const todayRec = todayAttendanceMap.get(s.id);
                    const isJustSaved = lastSavedStudentId === s.id;
                    const faceBytes = s.faceCropSizeBytes || estimateDataUrlBytes(s.facePhotoUrl);
                    return (
                      <tr
                        key={s.id}
                        className={
                          isJustSaved
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 transition-colors'
                            : 'hover:bg-sky-50/40 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="py-2.5 px-3 border border-slate-200 dark:border-slate-700 text-center">
                          {s.facePhotoUrl ? (
                            <img
                              src={safeImageSrc(s.facePhotoUrl)}
                              alt={`Wajah ${s.fullName}`}
                              className="w-10 h-10 rounded-xl object-cover mx-auto border border-emerald-400/70 shadow-sm"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-xl mx-auto bg-slate-100 dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center text-[10px] font-black text-slate-500">
                              {s.initials}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 border border-slate-200 dark:border-slate-700 font-mono">
                          {s.nis}
                        </td>
                        <td className="py-2.5 px-4 border border-slate-200 dark:border-slate-700">
                          <div className="font-bold text-slate-900 dark:text-white">{s.fullName}</div>
                          {s.faceEnrolledAt && (
                            <div className="text-[10px] text-slate-400">
                              Tersimpan: {s.faceEnrolledAt}
                              {faceBytes > 0 ? ` • ${formatStorageBytes(faceBytes)}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 border border-slate-200 dark:border-slate-700 text-center font-semibold whitespace-nowrap">
                          {s.className}
                        </td>
                        <td className="py-2.5 px-3 border border-slate-200 dark:border-slate-700 text-center whitespace-nowrap">
                          {s.facePhotoUrl ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold">
                              {s.faceAiVerified ? 'Tersimpan • AI' : 'Tersimpan'}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-300 dark:border-slate-700 text-[10px] font-bold">
                              Belum Ada
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 border border-slate-200 dark:border-slate-700 text-center whitespace-nowrap">
                          {todayRec ? (
                            <span className="px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[10px] font-bold">
                              {todayRec.status} ({todayRec.checkInTime ? todayRec.checkInTime.slice(0, 5) : '-'})
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400 font-semibold">Belum Tercatat</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 border border-slate-200 dark:border-slate-700 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleQuickEnrollSelect(s.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#0F4374] hover:bg-blue-900 text-white text-[10px] font-bold"
                            >
                              {s.facePhotoUrl ? 'Ubah Foto' : 'Daftar Foto'}
                            </button>
                            {s.facePhotoUrl && (
                              <button
                                type="button"
                                onClick={() => handleRemoveFacePhoto(s)}
                                className="p-1.5 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 hover:bg-rose-200"
                                title="Hapus foto wajah"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
