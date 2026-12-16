"""Jersey color extraction and perceptual team classification (Stage 2)."""

from __future__ import annotations

import math
from typing import Literal, Optional, Tuple

import cv2
import numpy as np

TeamClassification = Literal["team_one", "team_two", "uncertain"]


def hex_to_bgr(hex_color: str) -> Tuple[int, int, int]:
    clean = hex_color.strip().lstrip("#")
    if len(clean) != 6:
        return (128, 128, 128)
    try:
        r = int(clean[0:2], 16)
        g = int(clean[2:4], 16)
        b = int(clean[4:6], 16)
        return (b, g, r)
    except ValueError:
        return (128, 128, 128)


def bgr_to_hex(bgr: Tuple[int, int, int]) -> str:
    b, g, r = (max(0, min(255, int(c))) for c in bgr)
    return f"#{r:02x}{g:02x}{b:02x}"


def bgr_to_lab(bgr: Tuple[int, int, int]) -> np.ndarray:
    patch = np.uint8([[list(bgr)]])
    lab = cv2.cvtColor(patch, cv2.COLOR_BGR2Lab)
    return lab[0, 0].astype(np.float32)


def _is_green_kit(hex_color: str) -> bool:
    bgr = hex_to_bgr(hex_color)
    patch = np.uint8([[list(bgr)]])
    hsv = cv2.cvtColor(patch, cv2.COLOR_BGR2HSV)[0, 0]
    h, s, v = int(hsv[0]), int(hsv[1]), int(hsv[2])
    return 35 <= h <= 92 and s >= 45 and v >= 35


def extract_torso_dominant_bgr(
    frame_bgr: np.ndarray,
    bbox_xyxy: Tuple[float, float, float, float],
    suppress_pitch_green: bool = True,
) -> Optional[Tuple[int, int, int]]:
    """Extracts dominant jersey BGR color from the central torso region of a player box."""
    h_img, w_img = frame_bgr.shape[:2]
    x1, y1, x2, y2 = bbox_xyxy
    bw = max(1.0, x2 - x1)
    bh = max(1.0, y2 - y1)

    tx1 = max(0, int(x1 + bw * 0.28))
    tx2 = min(w_img, int(x1 + bw * 0.72))
    ty1 = max(0, int(y1 + bh * 0.20))
    ty2 = min(h_img, int(y1 + bh * 0.50))

    if tx2 <= tx1 or ty2 <= ty1:
        return None

    torso = frame_bgr[ty1:ty2, tx1:tx2]
    if torso.size == 0:
        return None

    pixels_bgr = torso.reshape(-1, 3)

    if suppress_pitch_green:
        torso_hsv = cv2.cvtColor(torso, cv2.COLOR_BGR2HSV).reshape(-1, 3)
        not_grass = ~(
            (torso_hsv[:, 0] >= 35)
            & (torso_hsv[:, 0] <= 90)
            & (torso_hsv[:, 1] >= 50)
            & (torso_hsv[:, 2] >= 35)
        )
        filtered = pixels_bgr[not_grass]
        if len(filtered) >= max(8, int(len(pixels_bgr) * 0.20)):
            pixels_bgr = filtered

    median_bgr = np.median(pixels_bgr, axis=0)
    return (int(median_bgr[0]), int(median_bgr[1]), int(median_bgr[2]))


def classify_kit_color(
    torso_bgr: Optional[Tuple[int, int, int]],
    team_one_hex: str,
    team_two_hex: str,
    team_one_secondary_hex: str = "#ffffff",
    team_two_secondary_hex: str = "#111827",
) -> Tuple[TeamClassification, float]:
    """Classifies a detected player's jersey color against Team 1 & Team 2 with confidence [0..1]."""
    if torso_bgr is None:
        return ("uncertain", 0.0)

    sample_lab = bgr_to_lab(torso_bgr)
    t1_primary = bgr_to_lab(hex_to_bgr(team_one_hex))
    t2_primary = bgr_to_lab(hex_to_bgr(team_two_hex))
    t1_sec = bgr_to_lab(hex_to_bgr(team_one_secondary_hex))
    t2_sec = bgr_to_lab(hex_to_bgr(team_two_secondary_hex))

    # Weighted perceptual distance: primary jersey matters most, secondary helps tie-break
    d1_primary = float(np.linalg.norm(sample_lab - t1_primary))
    d2_primary = float(np.linalg.norm(sample_lab - t2_primary))
    d1_sec = float(np.linalg.norm(sample_lab - t1_sec)) * 1.35
    d2_sec = float(np.linalg.norm(sample_lab - t2_sec)) * 1.35

    d1 = min(d1_primary, d1_sec)
    d2 = min(d2_primary, d2_sec)

    d_win = min(d1, d2)
    d_lose = max(d1, d2)
    margin = d_lose - d_win

    # Absolute fit + separation margin determine confidence
    closeness = math.exp(-d_win / 55.0)
    separation = margin / (d1 + d2 + 1e-6)
    raw_conf = 0.55 * closeness + 0.45 * min(1.0, separation * 2.4)
    confidence = round(max(0.0, min(0.99, raw_conf)), 3)

    # Strict uncertainty guard: do not force classification for referees / distinct GK kits / ambiguous shadows
    if d_win > 68.0 or margin < 7.0 or confidence < 0.48:
        return ("uncertain", confidence)

    winner: TeamClassification = "team_one" if d1 < d2 else "team_two"
    return (winner, confidence)


def should_suppress_grass(team_one_hex: str, team_two_hex: str) -> bool:
    """Avoid masking green pixels if either team wears a green jersey."""
    return not (_is_green_kit(team_one_hex) or _is_green_kit(team_two_hex))
