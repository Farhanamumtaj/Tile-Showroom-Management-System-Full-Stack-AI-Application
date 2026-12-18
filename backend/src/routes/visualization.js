import { Router } from "express";
import { requireAuth } from "../auth.js";
import { client } from "../ai.js";

const router = Router();
router.post("/analyze-room", requireAuth, async (req, res) => {
  try {
    const { imageBase64, mimeType } = req.body || {};
    if (!client) return res.status(503).json({ error: "Room analysis requires GROQ_API_KEY." });
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType) || typeof imageBase64 !== 'string' || imageBase64.length > 7_000_000) {
      return res.status(400).json({ error: "Upload a JPG, PNG or WebP room photo smaller than 5 MB." });
    }
    const model = process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";
    const completion = await client.chat.completions.create({
      model,
      temperature: 0,
      max_tokens: 500,
      messages: [
        { role: "system", content: "You are a precise indoor-scene geometry analyser. Your ONLY task is to outline the visible FLOOR that a person would walk on, never a wall, window, rug hanging on a wall, ceiling, or furniture. The floor is the horizontal ground plane below the wall-floor boundary and usually occupies the lower part of the image. Find the boundary where the floor meets the back wall, then trace the floor perimeter to the bottom/side image edges. Return JSON only: {\"found\":true,\"corners\":[[x,y],[x,y],[x,y],[x,y]],\"surface\":\"floor\",\"confidence\":0.0}. Coordinates are normalized 0..1 in this exact order: back-left floor corner, back-right floor corner, front-right floor corner, front-left floor corner. The first two points MUST lie on the wall-floor junction, not halfway up the wall. The last two points MUST lie at the visible front floor boundary or bottom image edge. In a typical room photo, the back edge is around the lower half of the image and the front edge is near the bottom. If you cannot clearly see the floor or its boundary, return {\"found\":false,\"reason\":\"Floor boundary is not sufficiently visible\"}. Never select a wall rectangle. Do not invent geometry." },
        { role: "user", content: [
          { type: "text", text: "Locate ONLY the walkable floor plane. Trace the wall-to-floor seam as the back edge and the visible front/side floor limits as the remaining edges. Do not outline any wall. Return the four normalized corners in the required order." },
          { type: "image_url", image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
        ] },
      ],
    });
    const raw = completion.choices?.[0]?.message?.content || "";
    const json = raw.match(/\{[\s\S]*\}/)?.[0];
    if (!json) return res.status(422).json({ error: "The room analyser could not identify a usable floor region. Try a photo where more of the floor is visible." });
    const result = JSON.parse(json);
    if (!result.found || !Array.isArray(result.corners) || result.corners.length !== 4 || result.corners.some((p) => !Array.isArray(p) || p.length !== 2 || p.some((n) => !Number.isFinite(n) || n < 0 || n > 1))) {
      return res.status(422).json({ error: result.reason || "The floor region could not be identified clearly. Try another room photo." });
    }

    // Reject common vision mistakes where a wall/window is returned as the floor.
    const [backLeft, backRight, frontRight, frontLeft] = result.corners;
    const backY = (backLeft[1] + backRight[1]) / 2;
    const frontY = (frontLeft[1] + frontRight[1]) / 2;
    const horizontalSpan = Math.min(backRight[0], frontRight[0]) - Math.max(backLeft[0], frontLeft[0]);
    const polygonArea = Math.abs(result.corners.reduce((sum, point, index) => {
      const next = result.corners[(index + 1) % 4];
      return sum + point[0] * next[1] - next[0] * point[1];
    }, 0)) / 2;
    const ordered = backLeft[0] < backRight[0] && frontLeft[0] < frontRight[0];
    const floorLike = ordered && backY >= 0.48 && frontY >= 0.78 && frontY - backY >= 0.12 && horizontalSpan >= 0.35 && polygonArea >= 0.045;
    if (!floorLike) {
      return res.status(422).json({ error: "The AI selected a wall or an unclear surface instead of the floor. Please try a room photo showing more of the floor and its boundary with the wall." });
    }
    res.json({ corners: result.corners, confidence: Number(result.confidence || 0), surface: "floor" });
  } catch (error) {
    console.error("Room image analysis failed:", error?.message || error);
    res.status(502).json({ error: "AI room analysis failed. Check the configured vision model and try again." });
  }
});

router.post("/analyze-scene", requireAuth, async (req, res) => {
  try {
    const { roomImageBase64, roomMimeType, objectImageBase64, objectMimeType } = req.body || {};
    const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!client) return res.status(503).json({ error: "AI scene recognition requires GROQ_API_KEY in backend/.env." });
    if (!allowed.has(roomMimeType) || !allowed.has(objectMimeType) ||
        typeof roomImageBase64 !== "string" || typeof objectImageBase64 !== "string" ||
        roomImageBase64.length > 2_900_000 || objectImageBase64.length > 2_900_000) {
      return res.status(400).json({ error: "Upload two JPG, PNG or WebP images, each no larger than 2 MB." });
    }
    const model = process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";
    const completion = await client.chat.completions.create({
      model,
      temperature: 0.1,
      max_tokens: 650,
      messages: [
        { role: "system", content: "You are an interior-scene and product recognition assistant. Inspect the first image as the room/environment and the second image as the object/product. Identify only visible facts. Do not claim exact measurements or true 3D geometry from a 2D photo. Return valid JSON only with this schema: {\"room\":{\"type\":\"...\",\"description\":\"...\"},\"object\":{\"label\":\"...\",\"category\":\"...\",\"description\":\"...\",\"approximate_dimensions\":\"unknown unless visible\"},\"placement\":{\"suggestion\":\"...\",\"surface\":\"...\"}}. Keep descriptions concise and placement practical. If uncertain, say so." },
        { role: "user", content: [
          { type: "text", text: "Image 1 is the room/environment. Image 2 is the object to place in that room. Identify both and suggest a sensible placement." },
          { type: "image_url", image_url: { url: `data:${roomMimeType};base64,${roomImageBase64}` } },
          { type: "image_url", image_url: { url: `data:${objectMimeType};base64,${objectImageBase64}` } }
        ] }
      ]
    });
    const raw = completion.choices?.[0]?.message?.content || "";
    const json = raw.match(/\{[\s\S]*\}/)?.[0];
    if (!json) return res.status(422).json({ error: "AI could not return a structured scene analysis. Try clearer images." });
    const result = JSON.parse(json);
    if (!result.room || !result.object || !result.placement) return res.status(422).json({ error: "AI returned an incomplete scene analysis. Please retry." });
    res.json(result);
  } catch (error) {
    console.error("AI scene analysis failed:", error?.message || error);
    res.status(502).json({ error: "AI scene analysis failed. Check the configured vision model and try again." });
  }
});

export default router;
