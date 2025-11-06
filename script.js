// State
let complaints = [];
let filteredComplaints = [];
let currentComplaint = null;
let statusChart = null;
let trendsChart = null;

// DOM Elements
const searchInput = document.getElementById('searchInput');
const statusFilter = document.getElementById('statusFilter');
const tableBody = document.getElementById('complaintsTableBody');
const modal = document.getElementById('complaintModal');
const modalClose = document.getElementById('modalClose');
const toast = document.getElementById('toast');

document.addEventListener('DOMContentLoaded', () => {
    fetchComplaints();
    attachEventListeners();
});

// Fetch data from backend
async function fetchComplaints() {
    try {
        const res = await fetch('/api/complaints');
        complaints = await res.json();

        // Sort complaints by date (newest first)
        complaints.sort((a, b) => new Date(b.reported_date) - new Date(a.reported_date));

        filteredComplaints = [...complaints];
        updateStatistics();
        renderTable();
        initCharts(); // Now dynamic

        // Schedule next update
        setTimeout(fetchComplaints, 5000); // Update every 5 seconds
    } catch (err) {
        console.error('Error fetching complaints:', err);
        // Retry on error after 5 seconds
        setTimeout(fetchComplaints, 5000);
    }
}

// Update Stats
function updateStatistics() {
    const total = complaints.length;
    const pending = complaints.filter(c => c.status === 'pending').length;
    const inProgress = complaints.filter(c => c.status === 'in-progress').length;
    const resolved = complaints.filter(c => c.status === 'resolved').length;

    // Update counts
    document.getElementById('totalCount').textContent = total;
    document.getElementById('pendingCount').textContent = pending;
    document.getElementById('inProgressCount').textContent = inProgress;
    document.getElementById('resolvedCount').textContent = resolved;

    // Update colors based on status
    document.getElementById('pendingCount').parentElement.style.opacity = pending > 0 ? '1' : '0.5';
    document.getElementById('inProgressCount').parentElement.style.opacity = inProgress > 0 ? '1' : '0.5';
    document.getElementById('resolvedCount').parentElement.style.opacity = resolved > 0 ? '1' : '0.5';
}

// Init Charts
function initCharts() {
    const statusCounts = {
        pending: complaints.filter(c => c.status === 'pending').length,
        inProgress: complaints.filter(c => c.status === 'in-progress').length,
        resolved: complaints.filter(c => c.status === 'resolved').length
    };

    const statusCtx = document.getElementById('statusChart').getContext('2d');
    if (statusChart) statusChart.destroy();
    statusChart = new Chart(statusCtx, {
        type: 'pie',
        data: {
            labels: ['Pending', 'In Progress', 'Resolved'],
            datasets: [
                {
                    data: [
                        statusCounts.pending,
                        statusCounts.inProgress,
                        statusCounts.resolved
                    ],
                    backgroundColor: [
                        '#ea580c',  // Orange for Pending
                        '#eab308',  // Yellow for In Progress
                        '#16a34a'   // Green for Resolved
                    ],
                    borderColor: [
                        '#c2410c',  // Darker Orange
                        '#ca8a04',  // Darker Yellow
                        '#15803d'   // Darker Green
                    ],
                    borderWidth: 1
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: true,
                    position: 'top'
                },
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            const label = context.label || '';
                            const value = context.parsed || 0;
                            const total = context.dataset.data.reduce((a, b) => a + b, 0);
                            const percentage = ((value * 100) / total).toFixed(1);
                            return `${label}: ${value} (${percentage}%)`;
                        }
                    }
                }
            }
        }
    });

    // Trends chart — showing complaints over time
    const trendsCtx = document.getElementById('trendsChart').getContext('2d');
    if (trendsChart) trendsChart.destroy();

    // Group complaints by month
    const monthGroups = {};
    complaints.forEach(c => {
        const date = new Date(c.reported_date);
        const monthYear = date.toLocaleString('default', { month: 'long', year: 'numeric' });
        if (!monthGroups[monthYear]) {
            monthGroups[monthYear] = 0;
        }
        monthGroups[monthYear]++;
    });

    // Sort months chronologically
    const months = Object.keys(monthGroups).sort((a, b) => {
        const dateA = new Date(a);
        const dateB = new Date(b);
        return dateA - dateB;
    });
    
    trendsChart = new Chart(trendsCtx, {
        type: 'line',
        data: {
            labels: months,
            datasets: [
                {
                    label: 'Total Complaints',
                    data: months.map(month => monthGroups[month]),
                    borderColor: '#3b82f6',
                    backgroundColor: 'rgba(59, 130, 246, 0.1)',
                    tension: 0.1,
                    fill: true
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: true,
                    position: 'top'
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        stepSize: 1
                    }
                }
            }
        }
    });
}

// Apply Filters
function applyFilters() {
    const searchTerm = searchInput.value.toLowerCase();
    const status = statusFilter.value;

    filteredComplaints = complaints.filter(complaint => {
        const matchSearch =
            complaint.location.toLowerCase().includes(searchTerm) ||
            complaint.id.toLowerCase().includes(searchTerm);

        const matchStatus =
            status === 'all' || complaint.status === status;

        return matchSearch && matchStatus;
    });

    renderTable();
}

// Render Table
function renderTable() {
    tableBody.innerHTML = '';

    if (filteredComplaints.length === 0) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="5" class="empty-state">No complaints found.</td>
            </tr>`;
        return;
    }

    filteredComplaints.forEach(c => {
        // Skip resolved complaints in the table view
        if (c.status === 'resolved') return;

        const row = document.createElement('tr');
        
        // Create action buttons based on status
        let actionButtons = '';
        if (c.status === 'pending') {
            actionButtons = `
                <button class="btn-action btn-progress" onclick="updateStatus(${c.id}, 'in-progress')">
                    <svg class="w-4 h-4 mr-1 inline" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M12 4v6m0 0v6m0-6h6m-6 0H6"/>
                    </svg>
                    Start Work
                </button>`;
        } else if (c.status === 'in-progress') {
            actionButtons = `
                <button class="btn-action btn-resolve" onclick="updateStatus(${c.id}, 'resolved')">
                    <svg class="w-4 h-4 mr-1 inline" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M5 13l4 4L19 7"/>
                    </svg>
                    Mark Complete
                </button>`;
        }

        // Create Google Maps link
        const mapsLink = c.latitude && c.longitude ? 
            `<a href="https://www.google.com/maps?q=${c.latitude},${c.longitude}" 
                target="_blank" 
                class="maps-link"
                title="View on Google Maps">
                <svg class="map-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zM12 11.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                </svg>
                View Location
            </a>` : 
            '<span class="text-gray-500">Location unavailable</span>';

        row.innerHTML = `
            <td>${c.id}</td>
            <td class="location-cell">${mapsLink}</td>
            <td><span class="badge badge-${c.status}">${formatStatus(c.status)}</span></td>
            <td>${formatDate(c.reported_date)}</td>
            <td>${c.reporter || 'System'}</td>
            <td class="action-buttons">
                ${actionButtons}
            </td>
        `;
        
        row.addEventListener('click', function(e) {
            // Only view complaint if not clicking a button
            if (!e.target.closest('button')) {
                viewComplaint(c.id);
            }
        });
        
        row.setAttribute('data-id', c.id);
        tableBody.appendChild(row);
    });
}

// View Complaint Modal
function viewComplaint(id) {
    currentComplaint = complaints.find(c => c.id === id);
    if (!currentComplaint) return;

    document.getElementById('modalId').textContent = `Complaint ID: ${currentComplaint.id}`;
    document.getElementById('modalImage').src = currentComplaint.image_url || '';
    
    // Update location information with Google Maps link
    const modalLocation = document.getElementById('modalLocation');
    if (currentComplaint.latitude && currentComplaint.longitude) {
        modalLocation.innerHTML = `
            <a href="https://www.google.com/maps?q=${currentComplaint.latitude},${currentComplaint.longitude}" 
               target="_blank" 
               class="maps-link modal-maps-link">
                <svg class="map-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zM12 11.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                </svg>
                Open in Google Maps
            </a>`;
    } else {
        modalLocation.textContent = 'Location unavailable';
    }
    
    document.getElementById('modalCoordinates').textContent = 
        currentComplaint.latitude && currentComplaint.longitude ? 
        `Coordinates: ${currentComplaint.latitude}, ${currentComplaint.longitude}` : 
        '';
    document.getElementById('modalDate').textContent = formatDate(currentComplaint.reported_date);
    document.getElementById('modalReporter').textContent = currentComplaint.reporter || 'System';
    document.getElementById('modalStatusSelect').value = currentComplaint.status;

    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
}

// Close Modal
function closeModal() {
    modal.classList.remove('active');
    document.body.style.overflow = '';
    currentComplaint = null;
}

// Update complaint status (backend PUT)
async function updateComplaintStatus() {
    if (!currentComplaint) return;
    const newStatus = document.getElementById('modalStatusSelect').value;

    try {
        const response = await fetch(`/api/complaints/${currentComplaint.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: newStatus })
        });

        if (!response.ok) {
            throw new Error('Failed to update status');
        }

        // Update local state
        currentComplaint.status = newStatus;
        
        // Update UI
        const row = tableBody.querySelector(`tr[data-id="${currentComplaint.id}"]`);
        if (row) {
            const statusCell = row.querySelector('td:nth-child(3)');
            if (statusCell) {
                statusCell.innerHTML = `<span class="badge badge-${newStatus}">${formatStatus(newStatus)}</span>`;
            }
        }

        // Refresh data and UI
        updateStatistics();
        applyFilters();
        initCharts();
        showToast('Status updated successfully.');
    } catch (error) {
        console.error('Error updating status:', error);
        showToast('Error updating status.');
    }
}

// Toast Notification
function showToast(msg) {
    document.getElementById('toastMessage').textContent = msg;
    toast.classList.add('active');
    setTimeout(() => toast.classList.remove('active'), 3000);
}

// Event Listeners
function attachEventListeners() {
    searchInput.addEventListener('input', applyFilters);
    statusFilter.addEventListener('change', applyFilters);
    modalClose.addEventListener('click', closeModal);
    modal.querySelector('.modal-overlay').addEventListener('click', closeModal);
    document.getElementById('modalStatusSelect').addEventListener('change', updateComplaintStatus);
}

// Update complaint status directly from table
async function updateStatus(id, newStatus) {
    try {
        const response = await fetch(`/api/complaints/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: newStatus })
        });

        if (!response.ok) {
            throw new Error('Failed to update status');
        }

        // Update local state
        const complaint = complaints.find(c => c.id === id);
        if (complaint) {
            complaint.status = newStatus;
            
            if (newStatus === 'resolved') {
                // Fade out and remove the row
                const row = tableBody.querySelector(`tr[data-id="${id}"]`);
                if (row) {
                    row.style.transition = 'opacity 0.5s ease-out';
                    row.style.opacity = '0';
                    setTimeout(() => {
                        row.remove();
                    }, 500);
                }
            } else {
                // Update row with new status and buttons
                const row = tableBody.querySelector(`tr[data-id="${id}"]`);
                if (row) {
                    const statusCell = row.querySelector('td:nth-child(3)');
                    const actionCell = row.querySelector('td:last-child');
                    if (statusCell && actionCell) {
                        statusCell.innerHTML = `<span class="badge badge-${newStatus}">${formatStatus(newStatus)}</span>`;
                        actionCell.innerHTML = newStatus === 'in-progress' ? 
                            `<button class="btn-action btn-resolve" onclick="updateStatus(${id}, 'resolved')">
                                Mark Resolved
                            </button>` : '';
                    }
                }
            }
            
            // Update stats and charts
            updateStatistics();
            initCharts();
            showToast(`Complaint marked as ${formatStatus(newStatus)}`);
        }
    } catch (error) {
        console.error('Error updating status:', error);
        showToast('Error updating status.');
    }
}

// Utility functions
function formatStatus(s) { return s.replace('-', ' '); }
function formatDate(d) { return new Date(d).toLocaleDateString(); }

// Expose to global
window.viewComplaint = viewComplaint;
window.updateStatus = updateStatus;
