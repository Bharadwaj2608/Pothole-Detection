import cv2
import os
import time
import json
import base64
import requests
from datetime import datetime
from ultralytics import YOLO
from concurrent.futures import ThreadPoolExecutor

# ------------------ CONFIG ------------------
API_SERVER = "http://localhost:5000"
CREATE_COMPLAINT_ENDPOINT = f"{API_SERVER}/api/complaints"
PUSH_FRAME_ENDPOINT = f"{API_SERVER}/api/detection/push_frame"
MODEL_PATH = r"C:\Users\harsh\Desktop\7th sem mp\ro2\weights\best.pt"
OUTPUT_DIR = "pothole_captures"
os.makedirs(OUTPUT_DIR, exist_ok=True)

print("🚀 Loading YOLO model...")
model = YOLO(MODEL_PATH)
print("✅ Model loaded successfully.")

# ------------------ CAMERA INIT ------------------
cap = cv2.VideoCapture(0)
if not cap.isOpened():
    print("❌ Camera not available.")
    exit(1)

thread_pool = ThreadPoolExecutor(max_workers=3)
last_capture_time = 0
capture_interval = 3
frame_push_interval = 0.3
last_frame_push = 0


# ------------------ LOCATION READER ------------------
def get_precise_location():
    """Reads last known location from frontend_location.json"""
    try:
        if os.path.exists("frontend_location.json"):
            with open("frontend_location.json", "r") as f:
                data = json.load(f)
                lat = data.get("latitude")
                lon = data.get("longitude")
                acc = data.get("accuracy", 999)
                return lat, lon, acc
    except Exception as e:
        print(f"⚠️ Error reading location file: {e}")
    return None, None, None


# ------------------ PUSH LIVE FRAME ------------------
def push_frame_to_server(frame):
    """Sends current frame to Flask backend for live preview"""
    try:
        small = cv2.resize(frame, (480, 360), interpolation=cv2.INTER_AREA)
        _, buffer = cv2.imencode('.jpg', small, [cv2.IMWRITE_JPEG_QUALITY, 70])
        b64 = base64.b64encode(buffer).decode('utf-8')
        requests.post(PUSH_FRAME_ENDPOINT, json={"frame": b64}, timeout=0.5)
    except Exception:
        pass


# ------------------ HANDLE DETECTION UPLOAD ------------------
def handle_detection(frame, conf):
    lat, lon, acc = get_precise_location()
    if lat is None or lon is None:
        print("⚠️ No valid location available. Skipping upload.")
        return

    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    img_name = f"pothole_{timestamp}.jpg"
    img_path = os.path.join(OUTPUT_DIR, img_name)
    cv2.imwrite(img_path, frame)
    print(f"📸 Saved {img_name} | lat={lat}, lon={lon}, conf={conf:.2f}")

    try:
        with open(img_path, "rb") as img_file:
            files = {'image': img_file}
            data = {
                "location": "Auto-detected area",
                "latitude": str(lat),
                "longitude": str(lon),
                "confidence": str(conf),
                "reportedBy": "System",
                "reportedDate": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            }
            resp = requests.post(CREATE_COMPLAINT_ENDPOINT, data=data, files=files, timeout=10)
            if resp.status_code in (200, 201):
                print("✅ Uploaded detection successfully.")
            else:
                print(f"⚠️ Upload failed: {resp.status_code}")
    except Exception as e:
        print("❌ Error uploading detection:", e)


# ------------------ MAIN LOOP ------------------
print("✅ Detection started.")
while True:
    ret, frame = cap.read()
    if not ret:
        print("⚠️ Camera read failed.")
        break

    # Run YOLO detection
    results = model(frame, stream=True)

    # Draw bounding boxes
    for r in results:
        for box in r.boxes:
            conf = float(box.conf[0])
            if conf > 0.6:
                # Get bounding box coordinates
                x1, y1, x2, y2 = map(int, box.xyxy[0])
                label = f"Pothole {conf*100:.1f}%"
                # Draw rectangle + label
                cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 255, 0), 2)
                cv2.putText(
                    frame, label, (x1, y1 - 10),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2
                )

                now = time.time()
                if now - last_capture_time > capture_interval:
                    last_capture_time = now
                    thread_pool.submit(handle_detection, frame.copy(), conf)

    # Push live frame to backend for dashboard preview
    now = time.time()
    if now - last_frame_push > frame_push_interval:
        last_frame_push = now
        thread_pool.submit(push_frame_to_server, frame.copy())

cap.release()
cv2.destroyAllWindows()
