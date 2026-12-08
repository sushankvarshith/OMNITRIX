# Start OMNITRIX DANER Backend (Python FastAPI)
# Run this in a separate PowerShell window before starting the OMNITRIX web server

Write-Host "Starting DANER Backend..." -ForegroundColor Cyan

# Check if Python is available
if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    Write-Host "Python not found. Please install Python 3.11+." -ForegroundColor Red
    exit 1
}

# Check if pip is available
if (-not (Get-Command pip -ErrorAction SilentlyContinue)) {
    Write-Host "pip not found. Please install pip." -ForegroundColor Red
    exit 1
}

# Install DANER dependencies
Write-Host "Installing DANER dependencies..." -ForegroundColor Yellow
pip install -r daner/requirements.txt

# Install Playwright browsers
Write-Host "Installing Playwright browsers..." -ForegroundColor Yellow
python -m playwright install chromium

# Set environment variables
$env:GEMINI_API_KEY = "your_gemini_api_key_here"
$env:DANER_LLM_PROVIDER = "gemini"
$env:DANER_API_PORT = "8741"
$env:DANER_API_HOST = "127.0.0.1"
$env:DANER_PERMISSION_MODE = "enforce"
$env:DANER_MEMORY = "true"

# Start the DANER backend
Write-Host "Starting DANER FastAPI backend on http://127.0.0.1:8741" -ForegroundColor Green
Write-Host "Keep this window running. Start OMNITRIX web server in another window." -ForegroundColor Cyan
python daner/main.py