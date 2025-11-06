<#
PowerShell helper to create a venv and install requirements.
It will NOT install PyTorch (too platform-specific) but prints instructions for it.
#>

param(
    [switch]$ReplaceOpenCVWithHeadless
)

Write-Host "Creating virtual environment .venv..."
python -m venv .venv

Write-Host "Activating virtual environment..."
. .\.venv\Scripts\Activate.ps1

Write-Host "Upgrading pip..."
python -m pip install --upgrade pip

Write-Host "Installing requirements from requirements.txt..."
python -m pip install -r .\requirements.txt

if ($ReplaceOpenCVWithHeadless) {
    Write-Host "Replacing opencv-python with opencv-python-headless (headless mode)..."
    python -m pip uninstall -y opencv-python
    python -m pip install opencv-python-headless
}

Write-Host "Done. IMPORTANT: Install PyTorch manually for 'ultralytics' (choose the correct command from https://pytorch.org/get-started/locally/)."
Write-Host "Example (CPU-only): python -m pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cpu"

Write-Host "To activate the venv in a new PowerShell session run: . .\.venv\Scripts\Activate.ps1"
