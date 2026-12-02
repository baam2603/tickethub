"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchPublicEvents } from "@/features/event";
import { lookupGateTicket, scanGateTicket } from "../api/gate-api";
import {
  BARCODE_DETECTOR_UNSUPPORTED_NOTICE,
  buildLookupPayload,
  buildScanPayload,
  extractQrToken,
  isValidEmail,
  isValidLast4,
  isValidUuid,
  type ScanFeedback,
  type ScanHistoryItem,
} from "../domain/gate-rules";
import { triggerScanFeedback } from "./sound-haptics";

export type GateMode = "QR" | "MANUAL";

type BarcodeDetectorCtor = new (opts: { formats: string[] }) => {
  detect: (
    source: HTMLVideoElement,
  ) => Promise<Array<{ rawValue?: string | undefined }>>;
};

function getBarcodeDetector(): BarcodeDetectorCtor | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor })
    .BarcodeDetector;
}

/** Quan ly trang thai quet QR camera va tra cuu thu cong tai cong. */
export function useGateScanner(
  initialMode: GateMode,
  videoRef: RefObject<HTMLVideoElement | null>,
) {
  const eventsQuery = useQuery({
    queryKey: ["gate-active-events"],
    queryFn: fetchPublicEvents,
    retry: 1,
  });
  const events = eventsQuery.data ?? [];

  const [selectedEventId, setSelectedEventId] = useState("");
  const [gateIdInput, setGateIdInput] = useState("");
  const [showAdvancedGate, setShowAdvancedGate] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);
  const [qrInput, setQrInput] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [ticketCode, setTicketCode] = useState("");
  const [contact, setContact] = useState("");
  const [reason, setReason] = useState(
    "Điện thoại khách hết pin hoặc không hiển thị được mã QR",
  );
  const [manualError, setManualError] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<ScanFeedback | null>(null);
  const [history, setHistory] = useState<ScanHistoryItem[]>([]);

  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const gateIdRef = useRef(gateIdInput);
  const inFlightRef = useRef(false);
  const lastCameraScanRef = useRef<{ token: string; at: number }>({
    token: "",
    at: 0,
  });

  useEffect(() => {
    gateIdRef.current = gateIdInput;
  }, [gateIdInput]);

  const activeEventId = selectedEventId || events[0]?.id || "";

  const pushFeedback = useCallback((result: ScanFeedback, mode: GateMode) => {
    setFeedback(result);
    if (result.needsGateId) setShowAdvancedGate(true);
    triggerScanFeedback(result.verdict);
    setHistory((prev) => [
      {
        ...result,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        scannedAt: new Date().toLocaleTimeString("vi-VN"),
        mode,
      },
      ...prev.slice(0, 19),
    ]);
  }, []);

  const submitQr = useCallback(
    async (raw: string, source: "INPUT" | "CAMERA" = "INPUT") => {
      if (inFlightRef.current) return;
      const { qrToken, ticketCode: code } = extractQrToken(raw);
      if (!qrToken) return;

      const gate = gateIdRef.current.trim();
      if (gate && !isValidUuid(gate)) {
        setShowAdvancedGate(true);
        setFeedback({
          verdict: "INVALID",
          headline: "Mã cổng không đúng định dạng",
          detail:
            "Mã cổng phải là UUID hợp lệ, hoặc để trống để dùng cổng bạn được phân công.",
          ticketCode: code,
          needsGateId: true,
        });
        return;
      }

      const now = Date.now();
      if (
        source === "CAMERA" &&
        lastCameraScanRef.current.token === qrToken &&
        now - lastCameraScanRef.current.at < 2500
      ) {
        return;
      }
      lastCameraScanRef.current = { token: qrToken, at: now };

      inFlightRef.current = true;
      setIsSubmitting(true);
      try {
        const result = await scanGateTicket(
          buildScanPayload(qrToken, gate || undefined),
          code,
        );
        pushFeedback(result, "QR");
        if (source === "INPUT") setQrInput("");
      } finally {
        inFlightRef.current = false;
        setIsSubmitting(false);
      }
    },
    [pushFeedback],
  );

  const submitManualLookup = useCallback(async () => {
    if (inFlightRef.current) return;
    setManualError(null);
    const code = ticketCode.trim().toUpperCase();
    const contactValue = contact.trim();
    const reasonValue = reason.trim();
    const gate = gateIdRef.current.trim();

    if (!activeEventId || !isValidUuid(activeEventId)) {
      setManualError("Chọn một sự kiện đang mở bán.");
      return;
    }
    if (gate && !isValidUuid(gate)) {
      setShowAdvancedGate(true);
      setManualError(
        "Mã cổng phải là UUID hợp lệ, hoặc để trống để dùng cổng đã phân công.",
      );
      return;
    }
    if (!code) {
      setManualError("Nhập mã vé tĩnh của khách.");
      return;
    }
    const validContact = contactValue.includes("@")
      ? isValidEmail(contactValue)
      : isValidLast4(contactValue);
    if (!validContact) {
      setManualError(
        "Nhập đúng 4 ký tự cuối SĐT/email hoặc địa chỉ email đầy đủ.",
      );
      return;
    }
    if (reasonValue.length < 5) {
      setManualError("Nhập lý do hỗ trợ tại cổng (tối thiểu 5 ký tự).");
      return;
    }

    inFlightRef.current = true;
    setIsSubmitting(true);
    try {
      const result = await lookupGateTicket(
        buildLookupPayload({
          eventId: activeEventId,
          ticketCode: code,
          contact: contactValue,
          reason: reasonValue,
          optionalGateId: gate || undefined,
        }),
      );
      pushFeedback(result, "MANUAL");
      if (result.verdict === "VALID") {
        setTicketCode("");
        setContact("");
      }
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  }, [activeEventId, contact, pushFeedback, reason, ticketCode]);

  const releaseMedia = useCallback(() => {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
  }, [videoRef]);

  const stopCamera = useCallback(() => {
    releaseMedia();
    setCameraActive(false);
  }, [releaseMedia]);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setCameraNotice(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setCameraError(
        "Thiết bị chưa hỗ trợ mở camera. Dùng máy quét cầm tay hoặc dán mã QR vào ô bên dưới.",
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);

      const Detector = getBarcodeDetector();
      if (Detector && videoRef.current) {
        const detector = new Detector({ formats: ["qr_code"] });
        scanTimerRef.current = setInterval(() => {
          if (
            inFlightRef.current ||
            !videoRef.current ||
            videoRef.current.readyState < 2
          ) {
            return;
          }
          void detector
            .detect(videoRef.current)
            .then((codes) => {
              const raw = codes[0]?.rawValue;
              if (raw) void submitQr(raw, "CAMERA");
            })
            .catch(() => undefined);
        }, 350);
      } else {
        setCameraNotice(BARCODE_DETECTOR_UNSUPPORTED_NOTICE);
      }
    } catch {
      setCameraError(
        "Không mở được camera. Hãy cấp quyền camera cho trình duyệt hoặc dán mã QR thủ công.",
      );
      stopCamera();
    }
  }, [stopCamera, submitQr, videoRef]);

  useEffect(() => () => releaseMedia(), [releaseMedia]);

  const validCount = history.filter((item) => item.verdict === "VALID").length;
  const rejectedCount = history.length - validCount;

  return {
    mode: initialMode,
    events,
    eventsLoading: eventsQuery.isLoading,
    eventsError: eventsQuery.isError,
    reloadEvents: () => void eventsQuery.refetch(),
    selectedEventId: activeEventId,
    setSelectedEventId,
    gateIdInput,
    setGateIdInput,
    showAdvancedGate,
    setShowAdvancedGate,
    cameraActive,
    cameraError,
    cameraNotice,
    startCamera,
    stopCamera,
    qrInput,
    setQrInput,
    isSubmitting,
    submitQr,
    ticketCode,
    setTicketCode,
    contact,
    setContact,
    reason,
    setReason,
    manualError,
    submitManualLookup,
    feedback,
    clearFeedback: () => setFeedback(null),
    history,
    validCount,
    rejectedCount,
  };
}
