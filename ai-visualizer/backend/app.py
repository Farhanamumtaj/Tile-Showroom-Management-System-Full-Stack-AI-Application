"""Private FastAPI image-processing service for Suman Trading Company."""
import base64
import os
from contextlib import asynccontextmanager

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))

from segmentation import FloorSegmentor
from renderer import apply_tile

segmentor = None
rembg_session = None
MAX_IMAGE_BYTES = 8 * 1024 * 1024
ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    global segmentor
    if os.getenv("LOAD_SEGMENTATION_MODEL", "true").lower() == "true":
        print("Loading SegFormer floor segmentation model on CPU. First startup downloads model weights.")
        segmentor = FloorSegmentor()
        print("Floor segmentation model ready.")
    yield
    segmentor = None


app = FastAPI(title="Suman Tile Visualizer", version="1.0.0", lifespan=lifespan)
origins = [x.strip() for x in os.getenv("VISUALIZER_ALLOWED_ORIGINS", "http://localhost:3000").split(",") if x.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"], allow_headers=["*"])


def decode_image(raw: bytes):
    array = np.frombuffer(raw, dtype=np.uint8)
    image = cv2.imdecode(array, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("The uploaded file is not a supported image.")
    if max(image.shape[:2]) > 2400:
        scale = 2400 / max(image.shape[:2])
        image = cv2.resize(image, (int(image.shape[1] * scale), int(image.shape[0] * scale)), interpolation=cv2.INTER_AREA)
    return image


def encode_png(image):
    ok, data = cv2.imencode(".png", image)
    if not ok:
        raise ValueError("Could not encode the processed image.")
    return data.tobytes()


@app.get("/api/health")
async def health():
    return {"status": "ok", "model_loaded": segmentor is not None}


@app.post("/api/segment")
async def segment_floor(room_image: UploadFile = File(...)):
    if segmentor is None:
        raise HTTPException(503, "The floor segmentation model is not loaded. Check service startup logs.")
    if room_image.content_type not in ALLOWED_MIME:
        raise HTTPException(400, "Upload a JPG, PNG or WebP room photo.")
    raw = await room_image.read()
    if len(raw) > MAX_IMAGE_BYTES:
        raise HTTPException(400, "Room photo must be 8 MB or smaller.")
    try:
        room = decode_image(raw)
        mask = segmentor.segment_floor(room)
        ok, encoded = cv2.imencode(".png", mask)
        if not ok:
            raise ValueError("Could not encode floor mask.")
        return {"mask": base64.b64encode(encoded.tobytes()).decode("ascii"), "width": room.shape[1], "height": room.shape[0]}
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    except Exception as exc:
        raise HTTPException(500, f"Floor detection failed: {exc}")


@app.post("/api/apply")
async def apply_floor_tile(
    room_image: UploadFile = File(...),
    tile_image: UploadFile = File(...),
    mask: str = Form(...),
    pattern: str = Form("grid"),
    tile_scale: float = Form(1.0),
):
    if room_image.content_type not in ALLOWED_MIME or tile_image.content_type not in ALLOWED_MIME:
        raise HTTPException(400, "Room and tile images must be JPG, PNG or WebP.")
    room_raw, tile_raw = await room_image.read(), await tile_image.read()
    if len(room_raw) > MAX_IMAGE_BYTES or len(tile_raw) > MAX_IMAGE_BYTES:
        raise HTTPException(400, "Each image must be 8 MB or smaller.")
    if pattern not in {"grid", "brick"}:
        raise HTTPException(400, "Pattern must be grid or brick.")
    if not 0.25 <= tile_scale <= 3.0:
        raise HTTPException(400, "Tile scale must be between 0.25 and 3.")
    try:
        room, tile = decode_image(room_raw), decode_image(tile_raw)
        mask_bytes = base64.b64decode(mask, validate=True)
        mask = cv2.imdecode(np.frombuffer(mask_bytes, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
        if mask is None:
            raise ValueError("Floor mask is invalid. Detect the floor again.")
        result = apply_tile(room, tile, mask, pattern, tile_scale)
        return Response(content=encode_png(result), media_type="image/png")
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    except Exception as exc:
        raise HTTPException(500, f"Tile rendering failed: {exc}")


@app.post("/api/remove-background")
async def remove_object_background(image: UploadFile = File(...)):
    """Return a transparent PNG cutout of the uploaded object image."""
    if image.content_type not in ALLOWED_MIME:
        raise HTTPException(400, "Upload a JPG, PNG or WebP object image.")
    raw = await image.read()
    if len(raw) > MAX_IMAGE_BYTES:
        raise HTTPException(400, "Object image must be 8 MB or smaller.")
    try:
        # rembg is loaded lazily so the existing floor visualizer does not pay
        # its model-memory cost until a customer requests object extraction.
        from rembg import remove, new_session
        global rembg_session
        if rembg_session is None:
            rembg_session = new_session("u2netp")
        result = remove(raw, session=rembg_session, force_return_bytes=True)
        return Response(content=result, media_type="image/png")
    except ImportError:
        raise HTTPException(503, "AI background removal is not installed. Install rembg with: pip install 'rembg[cpu]'.")
    except Exception as exc:
        raise HTTPException(500, f"Object background removal failed: {exc}")
