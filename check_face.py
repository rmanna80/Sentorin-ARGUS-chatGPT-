"""Check one image from Matplotlib's bundled sample data. No camera needed."""

from pathlib import Path
import matplotlib
import mediapipe as mp
from app import process

path = Path(matplotlib.get_data_path()) / "sample_data" / "grace_hopper.jpg"
with mp.solutions.face_mesh.FaceMesh(max_num_faces=2) as mesh:
    result = process(mesh, path.read_bytes())
assert result["count"] == 1 and result["eye"] > 0 and result["mouth"] >= 0, result
print("Single-face landmark check passed")
