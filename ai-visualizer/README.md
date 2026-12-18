# Suman Trading Company — AI Tile Visualiser service

This is an independently implemented Python image-processing service integrated with the existing Next.js + Express + PostgreSQL showroom. Its processing flow follows the publicly documented capabilities of the referenced [Predipta17/floor-tile-visualizer](https://github.com/Predipta17/floor-tile-visualizer): semantic floor segmentation, perspective-aware repeated tile texture mapping, lighting/shadow transfer and image compositing.

The upstream GitHub page does not expose a repository licence file. Therefore, this integration does not copy its source files; it implements a compatible service boundary and processing pipeline for this project.

## Requirements

- Python 3.11 recommended
- Windows, macOS or Linux
- Internet access on first startup to download the Hugging Face model
- CPU is supported; a CUDA GPU is not required

## Windows setup

From the `suman-tiles` project root:

```powershell
cd ai-visualizer
py -3.11 -m venv .venv
.venv\Scripts\activate
python -m pip install --upgrade pip
pip install torch==2.6.0 --index-url https://download.pytorch.org/whl/cpu
pip install -r backend/requirements.txt
Copy-Item .env.example .env
uvicorn app:app --app-dir backend --host 127.0.0.1 --port 8001
```

## macOS / Linux setup

```bash
cd ai-visualizer
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install torch==2.6.0 --index-url https://download.pytorch.org/whl/cpu
pip install -r backend/requirements.txt
cp .env.example .env
uvicorn app:app --app-dir backend --host 127.0.0.1 --port 8001
```

The first startup downloads `nvidia/segformer-b3-finetuned-ade-512-512` from Hugging Face and loads it on CPU. Wait for the `Application startup complete` message before opening the showroom visualiser. The model is cached for later starts.

For this project laptop with 8 GB RAM, the `.env.example` and segmentation service now default to the smaller B0 checkpoint. You can switch to B3 by setting:

```env
SEGFORMER_MODEL=nvidia/segformer-b0-finetuned-ade-512-512
```

B0 is lighter and may be faster. To use the larger B3 checkpoint from the referenced project, set `SEGFORMER_MODEL=nvidia/segformer-b3-finetuned-ade-512-512`.

## Frontend configuration

In `frontend/.env.local`, set:

```env
NEXT_PUBLIC_VISUALIZER_API_URL=http://localhost:8001
```

Restart Next.js after changing environment variables. The frontend example file already includes this setting.

## API

- `GET /api/health` — service/model status.
- `POST /api/segment` — multipart field `room_image`; returns a base64 PNG floor mask and dimensions.
- `POST /api/apply` — multipart fields `room_image`, `tile_image`, `mask`, `pattern` (`grid` or `brick`) and `tile_scale`; returns a PNG preview.

The service only allows the configured origins in `VISUALIZER_ALLOWED_ORIGINS`; the default is `http://localhost:3000`. Keep it bound to `127.0.0.1` during local development. Do not expose this unauthenticated processing service directly to the public internet. For production, route requests through an authenticated Express proxy with rate limiting and file-size limits.

## Current integration notes

- The existing `/visualize` Next.js page calls this Python service for floor segmentation and tile compositing.
- The chatbot now calls this Python service directly: one photo upload triggers `/api/segment`, then `/api/apply`, and the returned PNG is displayed inside the chat. The old Express/Groq `/api/visualization/analyze-room` route is no longer used by the chatbot.
- The existing catalogue has colour/pattern fields but no actual tile image field. The chatbot currently creates a sample tile texture from each product’s catalogue `color` and `pattern` attributes and sends it as `tile_image`. For product-accurate previews, add a real tile texture/photo field to the Product model and send that image as `tile_image`.
- This is a 2D photo visualiser with perspective mapping, not a full 3D reconstruction, Three.js scene, AR session or VR walkthrough.
- Segmentation can be imperfect for rugs, reflective floors, cluttered rooms or photos where the floor is mostly hidden. The user should upload a clear view of the floor. A manual mask editor is a useful next enhancement.

## Object background removal for the Three.js studio

The same FastAPI service also exposes `POST /api/remove-background` with multipart field `image`. It returns a transparent PNG cutout using `rembg` with the lightweight `u2netp` model. The model is imported and loaded only when this endpoint is first called. The first request needs internet access to download model weights. If the installation is not available, the editor can still accept transparent PNGs or use the original image with background removal switched off.
