export { GateHeader } from "./ui/gate-header";
export { GateScannerPage } from "./ui/gate-scanner-page";
export {
  BARCODE_DETECTOR_UNSUPPORTED_NOTICE,
  buildLookupPayload,
  buildScanPayload,
  describeGateError,
  extractQrToken,
  isValidEmail,
  isValidLast4,
  isValidUuid,
  parseGateErrorCode,
  type ScanFeedback,
  type ScanHistoryItem,
  type ScanVerdict,
} from "./domain/gate-rules";
