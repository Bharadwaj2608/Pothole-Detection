# Install guide — quick steps for this project

This project uses Python and contains a small Flask backend plus a YOLO-based detection script.

Quick steps (Windows / PowerShell):

1. Create and activate a virtual environment

```powershell
python -m venv .venv
# Activate
. .\.venv\Scripts\Activate.ps1
```

2. Install dependencies from `requirements.txt`

```powershell
python -m pip install --upgrade pip
python -m pip install -r .\requirements.txt
```

3. Install PyTorch for `ultralytics` (required for YOLO model inference)

Visit https://pytorch.org/get-started/locally/ and choose your OS / CUDA version, then run the suggested command.

For CPU-only (example):

```powershell
python -m pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cpu
```

4. (Optional) If you're running on a headless server, replace `opencv-python` with `opencv-python-headless`:

```powershell
python -m pip uninstall opencv-python
python -m pip install opencv-python-headless
```

5. Run the Flask app

```powershell
python app.py
```

Notes:
- If you need pinned package versions for reproducible deployments, I can generate a pinned `requirements.txt` for your target Python version.
- `ultralytics` may also recommend additional optional packages; check its docs after installation.
