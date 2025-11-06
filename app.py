from flask import Flask, request, jsonify, send_from_directory, redirect, session
from flask_cors import CORS
import sqlite3
import os
import subprocess
import sys
import json
import base64
import cv2
import numpy as np
import threading
from datetime import datetime
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename
import geocoder

# ------------------ Flask Setup ------------------
app = Flask(__name__)
app.secret_key = 'your-secret-key-here'
CORS(app, resources={r"/api/*": {"origins": ["http://localhost:5173", "http://localhost:5000"], "supports_credentials": True}})

UPLOAD_FOLDER = "static/uploads"
os.makedirs(UPLOAD_FOLDER, exist_ok=True)
app.config["UPLOAD_FOLDER"] = UPLOAD_FOLDER


# ------------------ Database Init ------------------
def init_db():
    conn = sqlite3.connect("database.db")
    cursor = conn.cursor()

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT UNIQUE,
        password TEXT,
        role TEXT CHECK(role IN ('admin', 'user'))
    )
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS complaints (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        location TEXT,
        latitude REAL,
        longitude REAL,
        status TEXT,
        confidence REAL,
        image_path TEXT,
        reporter_email TEXT,
        reported_date TEXT
    )
    """)

    # Default admin
    cursor.execute("SELECT * FROM users WHERE role='admin'")
    if not cursor.fetchone():
        cursor.execute(
            "INSERT INTO users (email, password, role) VALUES (?, ?, ?)",
            ("admin@pothole.com", generate_password_hash("admin123"), "admin")
        )

    conn.commit()
    conn.close()


init_db()


def get_db():
    return sqlite3.connect("database.db")


# ------------------ Authentication ------------------
@app.route("/login", methods=["POST"])
def login():
    try:
        data = request.json
        email = data["email"]
        password = data["password"]

        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE email=?", (email,))
        user = cursor.fetchone()
        conn.close()

        if user and check_password_hash(user[2], password):
            session['user_email'] = email
            session['user_role'] = user[3]
            redirect_url = '/index.html' if user[3] == 'admin' else '/users.html'
            return jsonify({"message": "Login successful", "role": user[3], "redirect": redirect_url}), 200

        return jsonify({"message": "Invalid credentials"}), 401
    except Exception as e:
        print("Login error:", e)
        return jsonify({"message": "Server error"}), 500


@app.route("/register", methods=["POST"])
def register():
    try:
        data = request.json
        email = data.get("email")
        password = data.get("password")
        role = data.get("role", "user")

        if not email or not password:
            return jsonify({"message": "Email and password required"}), 400

        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE email=?", (email,))
        if cursor.fetchone():
            return jsonify({"message": "Email already registered"}), 400

        hashed_password = generate_password_hash(password)
        cursor.execute("INSERT INTO users (email, password, role) VALUES (?, ?, ?)", (email, hashed_password, role))
        conn.commit()
        conn.close()
        return jsonify({"message": "Registration successful"}), 201
    except Exception as e:
        print("Registration error:", e)
        return jsonify({"message": "Registration failed"}), 500


# ------------------ Complaints ------------------
@app.route("/api/complaints", methods=["POST"])
def create_complaint():
    try:
        image = request.files.get("image")
        location = request.form.get("location", "Auto-detected area")
        latitude = request.form.get("latitude")
        longitude = request.form.get("longitude")
        confidence = request.form.get("confidence")
        reporter = request.form.get("reportedBy", "System")
        reported_date = request.form.get("reportedDate", datetime.now().strftime("%Y-%m-%d %H:%M:%S"))

        if not image:
            return jsonify({"error": "Image is required"}), 400

        filename = secure_filename(f"pothole_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{image.filename}")
        image_path = os.path.join(app.config["UPLOAD_FOLDER"], filename)
        image.save(image_path)

        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO complaints (location, latitude, longitude, status, confidence, image_path, reporter_email, reported_date)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (location, latitude, longitude, "pending", confidence, filename, reporter, reported_date))
        conn.commit()
        conn.close()

        return jsonify({"message": "Complaint saved"}), 201
    except Exception as e:
        print("Error creating complaint:", e)
        return jsonify({"error": "Failed to create complaint"}), 500


@app.route("/api/complaints", methods=["GET"])
def get_complaints():
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM complaints ORDER BY reported_date DESC")
    rows = cursor.fetchall()
    conn.close()

    complaints = []
    for r in rows:
        complaints.append({
            "id": r[0],
            "location": r[1],
            "latitude": r[2],
            "longitude": r[3],
            "status": r[4],
            "confidence": r[5],
            "image_url": f"/uploads/{r[6]}" if r[6] else None,
            "reporter": r[7],
            "reported_date": r[8]
        })
    return jsonify(complaints), 200


@app.route("/api/complaints/<int:id>", methods=["PUT"])
def update_complaint(id):
    new_status = request.json.get("status")
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("UPDATE complaints SET status=? WHERE id=?", (new_status, id))
    conn.commit()
    conn.close()
    return jsonify({"message": "Status updated"}), 200


@app.route("/uploads/<path:name>")
def serve_image(name):
    return send_from_directory(app.config["UPLOAD_FOLDER"], name)


# ------------------ Location Handling (Browser + IP fallback) ------------------
@app.route("/api/save_location", methods=["POST"])
def save_location():
    """Save browser GPS or use IP-based fallback."""
    try:
        data = request.get_json() or {}
        lat = data.get("latitude")
        lon = data.get("longitude")
        acc = data.get("accuracy", None)

        if not lat or not lon:
            print("⚠️ Browser GPS not available — using IP fallback.")
            lat, lon, acc = get_ip_location()

        if lat and lon:
            with open("frontend_location.json", "w") as f:
                json.dump({"latitude": lat, "longitude": lon, "accuracy": acc}, f)
            print(f"📍 Saved location: {lat}, {lon}, acc={acc}")
            return jsonify({"status": "ok", "latitude": lat, "longitude": lon}), 200
        else:
            return jsonify({"error": "Could not determine location"}), 400

    except Exception as e:
        print("❌ Error saving location:", e)
        return jsonify({"error": str(e)}), 500


def get_ip_location():
    """Basic IP-based location fallback."""
    try:
        g = geocoder.ip('me')
        if g.latlng:
            lat, lon = g.latlng
            print(f"🌍 IP-based fallback → lat={lat}, lon={lon}")
            return lat, lon, 1000
    except Exception as e:
        print("⚠️ IP location error:", e)
    return None, None, None


# ------------------ Detection Process Control ------------------
frame_buffer = None
frame_buffer_lock = threading.Lock()
detection_process = None


@app.route("/api/detection/start", methods=["POST"])
def start_detection():
    global detection_process
    print("🔥 Starting detection...")

    if detection_process is not None and detection_process.poll() is None:
        print(f"⚠ Detection already running (PID: {detection_process.pid})")
        return jsonify({"message": "Detection already running"}), 200

    try:
        detection_process = subprocess.Popen(
            [sys.executable, "geolocation.py", "--flask"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            stdin=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW
        )
        print(f"✅ Process started (PID: {detection_process.pid})")
        return jsonify({"message": "Detection started"}), 200
    except Exception as e:
        print("❌ Error launching detection:", e)
        return jsonify({"message": f"Error: {e}"}), 500


@app.route("/api/detection/stop", methods=["POST"])
def stop_detection():
    global detection_process
    try:
        if detection_process and detection_process.poll() is None:
            print(f"🛑 Stopping detection (PID: {detection_process.pid})...")
            detection_process.terminate()
            detection_process.wait(timeout=3)
            print("✅ Detection stopped cleanly.")
            detection_process = None
        else:
            print("ℹ️ No detection process running.")
        return jsonify({"message": "Detection stopped"}), 200
    except Exception as e:
        print("❌ Error stopping detection:", e)
        return jsonify({"message": f"Failed to stop detection: {e}"}), 500


# ------------------ Live Frame Streaming ------------------
@app.route("/api/detection/push_frame", methods=["POST"])
def push_frame():
    global frame_buffer
    try:
        data = request.get_json()
        image_b64 = data.get("frame")
        if not image_b64:
            return jsonify({"message": "No frame provided"}), 400

        img_data = base64.b64decode(image_b64)
        nparr = np.frombuffer(img_data, np.uint8)
        frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)

        with frame_buffer_lock:
            frame_buffer = frame.copy()

        return jsonify({"message": "Frame received"}), 200
    except Exception as e:
        print("Error in push_frame:", e)
        return jsonify({"message": "Server error"}), 500


@app.route("/api/detection/frame", methods=["GET"])
def get_latest_frame():
    global frame_buffer
    try:
        with frame_buffer_lock:
            if frame_buffer is None:
                return jsonify({"message": "No frame"}), 404
            _, buffer = cv2.imencode('.jpg', frame_buffer)
            frame_base64 = base64.b64encode(buffer).decode('utf-8')
        return jsonify({"frame": frame_base64}), 200
    except Exception as e:
        print("Error returning frame:", e)
        return jsonify({"message": "Server error"}), 500


# ------------------ Static File Serving ------------------
@app.route('/')
def home():
    return redirect('/login.html')


@app.route('/<path:filename>.html')
def serve_html(filename):
    try:
        return send_from_directory('.', f'{filename}.html')
    except:
        return "Page not found", 404


@app.route('/<path:filename>.css')
def serve_css(filename):
    return send_from_directory('.', f'{filename}.css')


@app.route('/<path:filename>.js')
def serve_js(filename):
    return send_from_directory('.', f'{filename}.js')


@app.route('/static/<path:filename>')
def serve_static(filename):
    return send_from_directory('static', filename)


# ------------------ Run ------------------
if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
