"""Stage 3: Jersey number OCR with pluggable backends and evidence-based voting.

Credibility rules:
- A number is only reported as "read" when repeated crop evidence agrees with
  sufficient confidence; disagreement is recorded as "uncertain" — never guessed.
- Backends are probed in order: easyocr -> tesseract (pytesseract) -> OpenCV
  digit-template fallback. If none is usable the state is "unavailable" and the
  coach is expected to correct manually in the web UI.
"""

from __future__ import annotations

import importlib.util
import re
import threading
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

# States reported per track
STATE_READ = "read"
STATE_UNCERTAIN = "uncertain"
STATE_FAILED = "failed"
STATE_UNAVAILABLE = "unavailable"

MAX_SAMPLES_PER_TRACK = 8
MIN_CROP_HEIGHT_PX = 42
READ_MIN_CONFIDENCE = 0.55
READ_MIN_AGREEMENT = 0.6

_reader_lock = threading.Lock()
_easyocr_reader: Any = None
_easyocr_probed = False


def _has_module(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def tesseract_available() -> bool:
    if not _has_module("pytesseract"):
        return False
    try:
        import pytesseract  # type: ignore

        return bool(pytesseract.get_tesseract_version())
    except Exception:
        return False


def easyocr_available() -> bool:
    return _has_module("easyocr")


def get_active_engine() -> str:
    """Returns the name of the OCR engine that will actually run, or 'unavailable'."""
    if easyocr_available():
        return "easyocr"
    if tesseract_available():
        return "tesseract"
    return "opencv_digit_fallback"


def _get_easyocr_reader() -> Any:
    global _easyocr_reader, _easyocr_probed
    with _reader_lock:
        if _easyocr_reader is None and not _easyocr_probed:
            try:
                import easyocr  # type: ignore

                _easyocr_reader = easyocr.Reader(["en"], gpu=False, verbose=False)
            except Exception:
                _easyocr_reader = None
            _easyocr_probed = True
        return _easyocr_reader


def extract_number_roi(
    frame_bgr: np.ndarray, bbox_xyxy: Tuple[float, float, float, float]
) -> Optional[np.ndarray]:
    """Crops the upper-torso band where chest/back jersey numbers usually live."""
    h_img, w_img = frame_bgr.shape[:2]
    x1, y1, x2, y2 = bbox_xyxy
    bw = max(1.0, x2 - x1)
    bh = max(1.0, y2 - y1)
    if bh < MIN_CROP_HEIGHT_PX:
        return None

    rx1 = max(0, int(x1 + bw * 0.15))
    rx2 = min(w_img, int(x1 + bw * 0.85))
    ry1 = max(0, int(y1 + bh * 0.08))
    ry2 = min(h_img, int(y1 + bh * 0.45))
    if rx2 - rx1 < 16 or ry2 - ry1 < 14:
        return None

    roi = frame_bgr[ry1:ry2, rx1:rx2]
    if roi.size == 0:
        return None
    return roi.copy()


def _preprocess_for_digits(crop_bgr: np.ndarray) -> np.ndarray:
    """Grayscale + upscale + contrast so digit strokes survive thresholding."""
    h, w = crop_bgr.shape[:2]
    scale = max(1, int(np.ceil(96 / max(1, h))))
    if scale > 1:
        crop_bgr = cv2.resize(
            crop_bgr, (w * scale, h * scale), interpolation=cv2.INTER_CUBIC
        )
    gray = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2GRAY)
    gray = cv2.normalize(gray, None, 0, 255, cv2.NORM_MINMAX)
    return gray


def _segment_digit_boxes(gray: np.ndarray) -> List[Tuple[int, int, int, int]]:
    """Finds digit-like connected components (dark-on-light and light-on-dark)."""
    _, th_dark = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    _, th_light = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    boxes: List[Tuple[int, int, int, int]] = []
    h, w = gray.shape[:2]
    for th in (th_dark, th_light):
        contours, _ = cv2.findContours(th, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for c in contours:
            bx, by, bw, bh = cv2.boundingRect(c)
            if bh < h * 0.28 or bw < 3 or bw > w * 0.6:
                continue
            if bh > h * 0.97 and bw > w * 0.9:
                continue  # background blob
            aspect = bw / max(1, bh)
            if aspect > 1.05:
                continue  # digits are taller than wide (0/8 approx 0.55-0.75)
            fill = cv2.contourArea(c) / max(1.0, bw * bh)
            if fill < 0.18:
                continue
            boxes.append((bx, by, bw, bh))
    # Merge duplicates from the two thresholds (same location)
    boxes.sort(key=lambda b: (b[0], b[1]))
    merged: List[Tuple[int, int, int, int]] = []
    for b in boxes:
        overlap = False
        for m in merged:
            ix = max(0, min(b[0] + b[2], m[0] + m[2]) - max(b[0], m[0]))
            iy = max(0, min(b[1] + b[3], m[1] + m[3]) - max(b[1], m[1]))
            if ix * iy > 0.45 * min(b[2] * b[3], m[2] * m[3]):
                overlap = True
                break
        if not overlap:
            merged.append(b)
    merged.sort(key=lambda b: b[0])
    return merged


def _render_digit_templates() -> Dict[str, np.ndarray]:
    """Renders digits 0-9 (Hershey), trims, and normalizes to a 32x48 binary mask."""
    templates: Dict[str, np.ndarray] = {}
    canvas_h, canvas_w = 64, 44
    for d in range(10):
        img = np.zeros((canvas_h, canvas_w), dtype=np.uint8)
        cv2.putText(
            img, str(d), (6, 50), cv2.FONT_HERSHEY_SIMPLEX, 1.5, 255, 3, cv2.LINE_AA
        )
        trimmed = _trim_binary(img)
        if trimmed is None:
            continue
        resized = cv2.resize(trimmed, (32, 48), interpolation=cv2.INTER_AREA)
        templates[str(d)] = (resized > 127).astype(np.uint8)
    return templates


_TEMPLATES = None


def _trim_binary(binary: np.ndarray) -> Optional[np.ndarray]:
    ys, xs = np.where(binary > 0)
    if len(xs) == 0 or len(ys) == 0:
        return None
    return binary[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]


def _match_digit(patch_binary: np.ndarray) -> Tuple[Optional[str], float]:
    """Matches a segmented digit patch against rendered 0-9 templates via trimmed IoU.

    Both polarities are tried because shirt numbers may be light-on-dark or
    dark-on-light depending on the kit.
    """
    global _TEMPLATES
    if _TEMPLATES is None:
        _TEMPLATES = _render_digit_templates()
    ph, pw = patch_binary.shape[:2]
    if ph < 8 or pw < 4:
        return None, 0.0

    best_digit: Optional[str] = None
    best_score = 0.0
    for patch in (patch_binary, 255 - patch_binary):
        trimmed = _trim_binary(patch)
        if trimmed is None:
            continue
        resized = cv2.resize(trimmed, (32, 48), interpolation=cv2.INTER_AREA)
        binary = (resized > 127).astype(np.uint8)
        for digit, tpl in _TEMPLATES.items():
            inter = int(np.logical_and(binary, tpl).sum())
            union = int(np.logical_or(binary, tpl).sum())
            score = inter / max(1, union)
            if score > best_score:
                best_score = score
                best_digit = digit
    if best_digit is None or best_score < 0.60:
        return None, best_score
    return best_digit, best_score


def _read_with_opencv_fallback(crop_bgr: np.ndarray) -> List[Tuple[str, float]]:
    gray = _preprocess_for_digits(crop_bgr)
    boxes = _segment_digit_boxes(gray)
    if not boxes:
        return []
    _, th = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    found: List[Tuple[int, str, float]] = []
    for bx, by, bw, bh in boxes:
        patch = th[by : by + bh, bx : bx + bw]
        if patch.size == 0:
            continue
        digit, score = _match_digit(patch)
        if digit is not None:
            found.append((bx, digit, score))
    if not found:
        return []
    found.sort(key=lambda t: t[0])
    candidates: List[Tuple[str, float]] = []
    for value in _join_digits([f[1] for f in found]):
        conf = float(np.mean([f[2] for f in found]))
        candidates.append((value, conf))
    return candidates


def _join_digits(digits: List[str]) -> List[str]:
    """Combines segmented single digits into plausible shirt numbers (0-99)."""
    if not digits:
        return []
    joined = "".join(digits)
    values: List[str] = []
    # Whole read first (e.g. "10"), then singles
    for candidate in (joined, digits[0], digits[-1]):
        try:
            n = int(candidate)
        except ValueError:
            continue
        if 0 <= n <= 99 and candidate not in values:
            values.append(candidate)
    return values


def _read_with_easyocr(crop_bgr: np.ndarray) -> List[Tuple[str, float]]:
    reader = _get_easyocr_reader()
    if reader is None:
        return []
    try:
        gray = _preprocess_for_digits(crop_bgr)
        results = reader.readtext(gray, detail=1, allowlist="0123456789")
    except Exception:
        return []
    candidates: List[Tuple[str, float]] = []
    for _bbox, text, conf in results:
        cleaned = re.sub(r"[^0-9]", "", str(text))
        if not cleaned:
            continue
        try:
            n = int(cleaned)
        except ValueError:
            continue
        if 0 <= n <= 99:
            candidates.append((str(n), float(conf)))
    return candidates


def _read_with_tesseract(crop_bgr: np.ndarray) -> List[Tuple[str, float]]:
    if not tesseract_available():
        return []
    try:
        import pytesseract  # type: ignore

        gray = _preprocess_for_digits(crop_bgr)
        data = pytesseract.image_to_data(
            gray, output_type=pytesseract.Output.DICT, config="--psm 8 -c tessedit_char_whitelist=0123456789"
        )
    except Exception:
        return []
    candidates: List[Tuple[str, float]] = []
    for text, conf in zip(data.get("text", []), data.get("conf", [])):
        try:
            conf_f = float(conf)
        except (TypeError, ValueError):
            conf_f = -1.0
        cleaned = re.sub(r"[^0-9]", "", str(text))
        if not cleaned or conf_f < 0:
            continue
        try:
            n = int(cleaned)
        except ValueError:
            continue
        if 0 <= n <= 99:
            candidates.append((str(n), conf_f / 100.0))
    return candidates


def read_number_from_crop(crop_bgr: np.ndarray) -> List[Tuple[str, float]]:
    """Reads candidate shirt numbers from one crop using the best available engine."""
    if crop_bgr is None or crop_bgr.size == 0:
        return []
    engine = get_active_engine()
    if engine == "easyocr":
        found = _read_with_easyocr(crop_bgr)
        if found:
            return found
        return _read_with_opencv_fallback(crop_bgr)
    if engine == "tesseract":
        found = _read_with_tesseract(crop_bgr)
        if found:
            return found
        return _read_with_opencv_fallback(crop_bgr)
    return _read_with_opencv_fallback(crop_bgr)


def vote_jersey_number(
    crops: List[np.ndarray], engine: Optional[str] = None
) -> Dict[str, Any]:
    """Aggregates per-crop OCR candidates into a single evidence-based result.

    Returns: {state, number, confidence, samples, readSamples, engine}
    """
    active_engine = engine or get_active_engine()
    result: Dict[str, Any] = {
        "state": STATE_UNAVAILABLE,
        "number": None,
        "confidence": 0.0,
        "samples": len(crops),
        "readSamples": 0,
        "engine": active_engine,
    }
    if active_engine == "unavailable":
        return result
    if not crops:
        result["state"] = STATE_FAILED
        return result

    weights: Dict[str, float] = {}
    reads = 0
    for crop in crops[:MAX_SAMPLES_PER_TRACK]:
        candidates = read_number_from_crop(crop)
        if not candidates:
            continue
        reads += 1
        # best candidate per crop, weighted by its confidence
        value, conf = max(candidates, key=lambda c: c[1])
        conf = max(0.0, min(1.0, conf))
        weights[value] = weights.get(value, 0.0) + max(0.15, conf)

    result["readSamples"] = reads
    if reads == 0:
        result["state"] = STATE_FAILED
        return result

    total = sum(weights.values()) or 1.0
    winner, win_weight = max(weights.items(), key=lambda kv: kv[1])
    agreement = win_weight / total
    # Confidence blends crop-level confidence ratio with cross-sample agreement
    confidence = round(min(0.99, 0.5 * agreement + 0.5 * (win_weight / max(1, reads))), 3)

    if confidence >= READ_MIN_CONFIDENCE and agreement >= READ_MIN_AGREEMENT:
        result["state"] = STATE_READ
        result["number"] = int(winner)
        result["confidence"] = confidence
    else:
        result["state"] = STATE_UNCERTAIN
        result["number"] = int(winner)
        result["confidence"] = confidence
    return result
