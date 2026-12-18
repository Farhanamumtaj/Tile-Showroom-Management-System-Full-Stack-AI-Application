"""CPU-based semantic floor segmentation for the showroom visualiser."""
import os
import cv2
import numpy as np
import torch
from PIL import Image
from transformers import AutoImageProcessor, SegformerForSemanticSegmentation


class FloorSegmentor:
    # ADE20K reduced-label class used for floor by the selected SegFormer checkpoint.
    FLOOR_CLASS = 3

    def __init__(self):
        model_name = os.getenv(
            "SEGFORMER_MODEL", "nvidia/segformer-b0-finetuned-ade-512-512"
        )
        self.device = torch.device("cpu")
        self.processor = AutoImageProcessor.from_pretrained(model_name)
        self.model = SegformerForSemanticSegmentation.from_pretrained(model_name)
        self.model.to(self.device)
        self.model.eval()

    def segment_floor(self, bgr: np.ndarray) -> np.ndarray:
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        inputs = self.processor(images=Image.fromarray(rgb), return_tensors="pt")
        inputs = {key: value.to(self.device) for key, value in inputs.items()}
        with torch.inference_mode():
            logits = self.model(**inputs).logits
            logits = torch.nn.functional.interpolate(
                logits, size=bgr.shape[:2], mode="bilinear", align_corners=False
            )
            labels = logits.argmax(dim=1)[0].cpu().numpy()

        # Do not include rugs: customers should see their existing rugs preserved.
        mask = np.where(labels == self.FLOOR_CLASS, 255, 0).astype(np.uint8)
        close_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))
        open_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, close_kernel)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, open_kernel)

        count, labels_cc, stats, _ = cv2.connectedComponentsWithStats(mask, 8)
        cleaned = np.zeros_like(mask)
        min_area = max(500, int(mask.shape[0] * mask.shape[1] * 0.004))
        for component in range(1, count):
            if stats[component, cv2.CC_STAT_AREA] >= min_area:
                cleaned[labels_cc == component] = 255
        if cv2.countNonZero(cleaned) < mask.size * 0.025:
            raise ValueError("The floor was not detected clearly. Upload a photo showing more of the floor.")
        return cleaned
