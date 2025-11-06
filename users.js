// users.js
// State
let isDetecting = false;
let confidenceThreshold = 0.6;
let totalPotholes = 0;
let detectionInterval = null;
let videoFeed = null;
let userLocation = null;

// DOM Elements
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const uploadBtn = document.getElementById("uploadBtn");
const confidenceSlider = document.getElementById("confidenceSlider");
const thresholdValue = document.getElementById("thresholdValue");
const videoInput = document.getElementById("videoInput");
const lastDetectionEl = document.getElementById("lastDetection");
const totalPotholesEl = document.getElementById("totalPotholes");
const avgConfidenceEl = document.getElementById("avgConfidence");
const trendList = document.getElementById("trendList");
const videoFeedArea = document.querySelector(".video-feed");

// Initialize video feed
function initializeVideoFeed() {
  videoFeedArea.innerHTML = '<img id="videoElement" width="100%" alt="Live feed">';
  videoFeed = document.getElementById("videoElement");
}

// Event Listeners
startBtn.addEventListener("click", handleStartDetection);
stopBtn.addEventListener("click", handleStopDetection);
uploadBtn.addEventListener("click", handleUploadVideo);
confidenceSlider.addEventListener("input", handleSliderChange);
videoInput.addEventListener("change", handleVideoSelected);

// Functions
async function requestLocationPermission() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation is not supported by your browser"));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        userLocation = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        };

        // Display on UI
        const locationStatus = document.getElementById("locationStatus");
        if (locationStatus) {
          locationStatus.innerHTML = `
            <strong>Location found:</strong><br>
            Latitude: ${position.coords.latitude.toFixed(6)}<br>
            Longitude: ${position.coords.longitude.toFixed(6)}<br>
            Accuracy: ±${Math.round(position.coords.accuracy)} meters
          `;
          locationStatus.classList.add("success");
        }

        // Send location to Flask backend
        fetch("/api/location/update", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(userLocation),
          credentials: "same-origin",
        })
          .then((res) => res.json())
          .then((data) => console.log("📍 Location sent to Flask:", data))
          .catch((err) => console.error("⚠️ Failed to send location to Flask:", err));

        resolve(userLocation);
      },
      (error) => {
        let errorMessage;
        switch (error.code) {
          case error.PERMISSION_DENIED:
            errorMessage = "Location access denied. Please enable location services.";
            break;
          case error.POSITION_UNAVAILABLE:
            errorMessage = "Location information unavailable.";
            break;
          case error.TIMEOUT:
            errorMessage = "Location request timed out.";
            break;
          default:
            errorMessage = "Unknown error occurred while getting location.";
        }
        reject(new Error(errorMessage));
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  });
}

async function handleStartDetection() {
  try {
    // Step 1️⃣ — Ask for location first
    try {
      await requestLocationPermission();
    } catch (locationError) {
      alert(locationError.message);
      return;
    }

    // Step 2️⃣ — Confirm backend stored location
    const locCheck = await fetch("/session_browser_location", { credentials: "same-origin" });
    if (!locCheck.ok) {
      alert("⚠️ Location not detected yet. Please allow browser location access.");
      return;
    }

    // Step 3️⃣ — Start YOLO detection
    const response = await fetch("/api/detection/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Failed to start detection");

    isDetecting = true;
    startBtn.disabled = true;
    stopBtn.disabled = false;

    if (!videoFeed) initializeVideoFeed();
    startFrameUpdates();

    // Fetch stats every few seconds
    fetchDetectionStats();
    detectionInterval = setInterval(fetchDetectionStats, 3000);

  } catch (error) {
    console.error("Error starting detection:", error);
    alert("Failed to start detection. Please try again.");
  }
}

async function handleStopDetection() {
  try {
    const response = await fetch("/api/detection/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Failed to stop detection");

    isDetecting = false;
    startBtn.disabled = false;
    stopBtn.disabled = true;

    if (detectionInterval) {
      clearInterval(detectionInterval);
      detectionInterval = null;
    }

    if (frameUpdateInterval) {
      clearInterval(frameUpdateInterval);
      frameUpdateInterval = null;
    }

    // ✅ Stop the frame loop cleanly
    if (typeof startFrameUpdates.stop === "function") {
      startFrameUpdates.stop();
    }

    // Reset the video feed
    if (videoFeed) {
      videoFeed.src = "";
      videoFeed.srcObject = null;
      videoFeed.dataset.timestamp = "";
    }

    videoFeedArea.innerHTML = '<p class="video-placeholder">Video feed will appear here</p>';

  } catch (error) {
    console.error("Error stopping detection:", error);
    alert("Failed to stop detection. Please try again.");
  }
}

function handleUploadVideo() {
  videoInput.click();
}

function handleVideoSelected(event) {
  const file = event.target.files[0];
  if (file) {
    const formData = new FormData();
    formData.append("video", file);

    fetch("/api/detection/upload", {
      method: "POST",
      body: formData,
      credentials: "same-origin",
    })
      .then((response) => response.json())
      .then(() => {
        alert("Video uploaded successfully!");
        fetchDetectionStats();
      })
      .catch((error) => {
        console.error("Error uploading video:", error);
        alert("Failed to upload video. Please try again.");
      });
  }
}

async function handleSliderChange(event) {
  const value = event.target.value;
  confidenceThreshold = value / 10;
  thresholdValue.textContent = confidenceThreshold.toFixed(1);

  try {
    await fetch("/api/detection/threshold", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threshold: confidenceThreshold }),
      credentials: "same-origin",
    });
  } catch (error) {
    console.error("Error updating threshold:", error);
  }
}

let frameUpdateInterval;

function startFrameUpdates() {
  let lastFrameTime = 0;
  let stopRequested = false;

  async function updateFrame() {
    if (!isDetecting || stopRequested) return;

    const now = performance.now();
    if (now - lastFrameTime < 33) {
      requestAnimationFrame(updateFrame);
      return;
    }

    try {
      const response = await fetch("/api/detection/frame", {
        credentials: "same-origin",
        cache: "no-store",
      });

      if (!response.ok) {
        if (response.status === 404) {
          console.log("🛑 Feed ended, stopping updates.");
          stopRequested = true;
          return;
        }
        throw new Error("No frame yet");
      }

      const data = await response.json();
      if (data.frame && videoFeed) {
        videoFeed.src = `data:image/jpeg;base64,${data.frame}`;
        lastFrameTime = now;
      }
    } catch (error) {
      if (isDetecting) console.debug("Frame fetch:", error);
    } finally {
      if (isDetecting && !stopRequested) {
        requestAnimationFrame(updateFrame);
      }
    }
  }

  // External stopper
  startFrameUpdates.stop = () => {
    stopRequested = true;
    isDetecting = false;
    console.log("🛑 Frame update loop stopped.");
  };

  updateFrame();
}

async function fetchDetectionStats() {
  try {
    const response = await fetch("/api/complaints", { credentials: "same-origin" });
    if (!response.ok) throw new Error("Failed to fetch stats");

    const complaints = await response.json();
    updateStats(complaints);
  } catch (error) {
    console.error("Error fetching detection stats:", error);
  }
}

function updateStats(complaints) {
  totalPotholes = complaints.length;
  totalPotholesEl.textContent = totalPotholes;

  let avgConfidence = 0;
  if (complaints.length > 0) {
    avgConfidence =
      complaints.reduce((acc, curr) => acc + (curr.confidence || 0), 0) / complaints.length;
  }
  avgConfidenceEl.textContent = complaints.length
    ? `${Math.round(avgConfidence * 100)}%`
    : "-";

  if (complaints.length > 0) {
    const lastDetection = new Date(complaints[complaints.length - 1].reported_date);
    const now = new Date();
    const diffSeconds = Math.floor((now - lastDetection) / 1000);
    if (diffSeconds < 60) {
      lastDetectionEl.textContent = `${diffSeconds}s ago`;
    } else {
      const diffMinutes = Math.floor(diffSeconds / 60);
      lastDetectionEl.textContent = `${diffMinutes}m ago`;
    }
  }

  updateTrendList(complaints);
}

function updateTrendList(complaints) {
  trendList.innerHTML = "";
  const hourlyDetections = {};
  complaints.forEach((complaint) => {
    const date = new Date(complaint.reported_date);
    const hour = date.getHours();
    const minutes = date.getMinutes();
    const timeKey = `${hour.toString().padStart(2, "0")}:${minutes
      .toString()
      .padStart(2, "0")}`;
    hourlyDetections[timeKey] = (hourlyDetections[timeKey] || 0) + 1;
  });

  Object.entries(hourlyDetections)
    .slice(-5)
    .forEach(([time, count]) => {
      const trendItem = document.createElement("div");
      trendItem.className = "trend-item";
      trendItem.textContent = `${time} — ${count} detection${count !== 1 ? "s" : ""}`;
      trendList.appendChild(trendItem);
    });
}

// Init
document.addEventListener("DOMContentLoaded", () => {
  fetchDetectionStats();
  console.log("Pothole Detection Dashboard initialized");
});
