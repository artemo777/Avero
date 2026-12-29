#!/usr/bin/env python3
"""Low-memory local background removal worker for Avero.

The ONNX model is downloaded into REMBG_HOME (a per-job temporary directory)
and removed by the Node caller after this process exits.
"""
import io
import os
import sys

os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")
os.environ.setdefault("NUMEXPR_NUM_THREADS", "1")

from PIL import Image, ImageOps
import onnxruntime as ort
from rembg import new_session, remove

MAX_SIDE = 1024
MAX_PIXELS = 16_000_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS


def process(source_path: str, output_path: str, session) -> None:
    with Image.open(source_path) as source:
        source = ImageOps.exif_transpose(source)
        source.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
        normalized = io.BytesIO()
        source.convert("RGB").save(normalized, format="PNG", optimize=False)
    result = remove(normalized.getvalue(), session=session)
    with Image.open(io.BytesIO(result)) as output:
        output.load()
        output.save(output_path, format="PNG", optimize=False)


def main() -> int:
    if len(sys.argv) < 3 or (len(sys.argv) - 1) % 2:
        print("Expected input/output path pairs.", file=sys.stderr)
        return 2
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
    session = new_session("u2netp", providers=["CPUExecutionProvider"], sess_options=options)
    for index in range(1, len(sys.argv), 2):
        process(sys.argv[index], sys.argv[index + 1], session)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"Local background removal failed: {error}", file=sys.stderr)
        raise
