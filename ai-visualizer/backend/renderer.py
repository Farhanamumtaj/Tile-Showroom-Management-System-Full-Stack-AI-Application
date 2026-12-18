"""Perspective-aware tile mapping and photo compositing."""
import cv2
import numpy as np


def _floor_quad(mask: np.ndarray):
    rows = np.flatnonzero(np.any(mask > 0, axis=1))
    if len(rows) < 12:
        return None
    top, bottom = int(rows[0]), int(rows[-1])
    band = max(4, int((bottom - top) * 0.08))
    top_cols = np.flatnonzero(np.any(mask[top:min(bottom + 1, top + band + 1)] > 0, axis=0))
    bottom_cols = np.flatnonzero(np.any(mask[max(top, bottom - band):bottom + 1] > 0, axis=0))
    if len(top_cols) < 2 or len(bottom_cols) < 2:
        return None
    return np.array([
        [top_cols[0], top], [top_cols[-1], top],
        [bottom_cols[-1], bottom], [bottom_cols[0], bottom]
    ], dtype=np.float32)


def _repeat_texture(tile: np.ndarray, height: int, width: int, pattern: str, scale: float):
    th, tw = tile.shape[:2]
    target_w = max(24, min(1200, int(tw * scale)))
    target_h = max(24, min(1200, int(th * scale)))
    resized = cv2.resize(tile, (target_w, target_h), interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
    cols = width // target_w + 3
    rows = height // target_h + 3
    if pattern == "brick":
        strips = []
        for row in range(rows):
            strip = np.tile(resized, (1, cols + 1, 1))
            if row % 2:
                strip = np.roll(strip, target_w // 2, axis=1)
            strips.append(strip[:, :width, :])
        tiled = np.vstack(strips)
    else:
        tiled = np.tile(resized, (rows, cols, 1))
    return tiled[:height, :width].copy()


def _match_light_and_shadows(original: np.ndarray, texture: np.ndarray, mask: np.ndarray):
    inside = mask > 0
    if not np.any(inside):
        return texture
    original_lab = cv2.cvtColor(original, cv2.COLOR_BGR2LAB).astype(np.float32)
    texture_lab = cv2.cvtColor(texture, cv2.COLOR_BGR2LAB).astype(np.float32)
    original_l = original_lab[:, :, 0][inside]
    texture_l = texture_lab[:, :, 0][inside]
    o_mean, o_std = float(original_l.mean()), float(original_l.std()) + 1e-5
    t_mean, t_std = float(texture_l.mean()), float(texture_l.std()) + 1e-5
    texture_lab[:, :, 0] = np.clip((texture_lab[:, :, 0] - t_mean) * (o_std / t_std) * 0.55 + o_mean, 0, 255)
    lit = cv2.cvtColor(texture_lab.astype(np.uint8), cv2.COLOR_LAB2BGR).astype(np.float32)

    # Preserve broad original light/shadow variation without copying the old floor colour.
    gray = cv2.cvtColor(original, cv2.COLOR_BGR2GRAY).astype(np.float32)
    blur_size = max(31, (min(gray.shape) // 7) | 1)
    base_light = cv2.GaussianBlur(gray, (blur_size, blur_size), 0)
    shadow = np.clip(gray / (base_light + 1e-3), 0.58, 1.55)
    shadow = cv2.GaussianBlur(shadow, (9, 9), 0)
    lit *= shadow[:, :, None]
    return np.clip(lit, 0, 255).astype(np.uint8)


def apply_tile(room: np.ndarray, tile: np.ndarray, mask: np.ndarray, pattern: str = "grid", tile_scale: float = 1.0):
    height, width = room.shape[:2]
    if mask.shape[:2] != (height, width):
        mask = cv2.resize(mask, (width, height), interpolation=cv2.INTER_NEAREST)
    mask = np.where(mask > 127, 255, 0).astype(np.uint8)
    quad = _floor_quad(mask)

    if quad is None:
        warped = _repeat_texture(tile, height, width, pattern, tile_scale)
    else:
        top_width = max(1.0, float(quad[1, 0] - quad[0, 0]))
        bottom_width = max(1.0, float(quad[2, 0] - quad[3, 0]))
        # Scale controls approximate tile size near the front edge of the floor.
        desired_cols = max(3, min(24, int(8 / max(0.25, tile_scale))))
        tile_width = max(18, int(bottom_width / desired_cols))
        effective_scale = tile_width / max(1, tile.shape[1])
        tiled = _repeat_texture(tile, max(height * 2, 800), max(width * 2, 800), pattern, effective_scale)
        src = np.array([[0, 0], [tiled.shape[1] - 1, 0], [tiled.shape[1] - 1, tiled.shape[0] - 1], [0, tiled.shape[0] - 1]], dtype=np.float32)
        transform = cv2.getPerspectiveTransform(src, quad)
        warped = cv2.warpPerspective(tiled, transform, (width, height), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)

    adjusted = _match_light_and_shadows(room, warped, mask)
    soft = cv2.GaussianBlur(mask, (0, 0), 2.2).astype(np.float32) / 255.0
    # Keep the centre of the detected floor fully covered; feather only its boundary.
    inner = cv2.erode(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))) > 0
    soft[inner] = 1.0
    result = adjusted.astype(np.float32) * soft[:, :, None] + room.astype(np.float32) * (1.0 - soft[:, :, None])
    return np.clip(result, 0, 255).astype(np.uint8)
