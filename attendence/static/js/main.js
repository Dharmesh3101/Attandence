// static/js/main.js

class AttendanceApp {
    constructor() {
        this.employees = [];
        this.filteredData = [];
        this.currentPage = 1;
        this.itemsPerPage = 10;
        this.socket = null;
        this.charts = {};
        
        this.init();
    }

    init() {
        this.bindEvents();
        this.initSocket();
        this.initCharts();
    }

    // ===========================================
    // Socket.IO Connection
    // ===========================================
    initSocket() {
        this.socket = io();
        
        this.socket.on('connect', () => {
            this.updateConnectionStatus(true);
            this.showToast('Connected to server', 'success');
        });

        this.socket.on('disconnect', () => {
            this.updateConnectionStatus(false);
            this.showToast('Disconnected from server', 'warning');
        });

        this.socket.on('processing_progress', (data) => {
            this.updateProgress(data.progress);
        });

        this.socket.on('processing_complete', (data) => {
            if (data.success) {
                this.employees = data.employees;
                this.displayResults();
            }
        });

        this.socket.on('processing_error', (data) => {
            this.showToast(`Error: ${data.error}`, 'error');
            this.hideProgress();
        });
    }

    updateConnectionStatus(connected) {
        const statusDot = document.querySelector('.status-dot');
        const statusText = document.getElementById('connectionStatus');
        
        if (connected) {
            statusDot.classList.add('connected');
            statusText.textContent = 'Connected';
        } else {
            statusDot.classList.remove('connected');
            statusText.textContent = 'Disconnected';
        }
    }

    // ===========================================
    // Event Bindings
    // ===========================================
    bindEvents() {
        // Upload area events
        const uploadArea = document.getElementById('uploadArea');
        const fileInput = document.getElementById('fileInput');
        const uploadBtn = document.getElementById('uploadBtn');

        uploadArea.addEventListener('click', () => fileInput.click());
        uploadBtn.addEventListener('click', () => fileInput.click());
        
        fileInput.addEventListener('change', (e) => this.handleFileSelect(e));

        // Drag and drop
        uploadArea.addEventListener('dragover', (e) => {
            e.preventDefault();
            uploadArea.classList.add('dragover');
        });

        uploadArea.addEventListener('dragleave', () => {
            uploadArea.classList.remove('dragover');
        });

        uploadArea.addEventListener('drop', (e) => {
            e.preventDefault();
            uploadArea.classList.remove('dragover');
            const files = e.dataTransfer.files;
            if (files.length) {
                this.uploadFile(files[0]);
            }
        });

        // Search
        const searchInput = document.getElementById('searchInput');
        searchInput.addEventListener('input', (e) => this.handleSearch(e.target.value));

        // Filters
        const employeeFilter = document.getElementById('employeeFilter');
        const dateFilter = document.getElementById('dateFilter');
        
        employeeFilter.addEventListener('change', () => this.applyFilters());
        dateFilter.addEventListener('change', () => this.applyFilters());

        // Export buttons
        document.getElementById('exportCsvBtn').addEventListener('click', () => this.exportData('csv'));
        document.getElementById('exportJsonBtn').addEventListener('click', () => this.exportData('json'));

        // Modal
        document.getElementById('modalClose').addEventListener('click', () => this.closeModal());
        document.querySelector('.modal-overlay').addEventListener('click', () => this.closeModal());

        // Mobile menu toggle
        document.getElementById('menuToggle').addEventListener('click', () => {
            document.querySelector('.sidebar').classList.toggle('active');
        });

        // Navigation
        document.querySelectorAll('.nav-item').forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
                item.classList.add('active');
            });
        });

        // Select all checkbox
        document.getElementById('selectAll').addEventListener('change', (e) => {
            document.querySelectorAll('tbody input[type="checkbox"]').forEach(cb => {
                cb.checked = e.target.checked;
            });
        });
    }

    // ===========================================
    // File Upload
    // ===========================================
    handleFileSelect(event) {
        const file = event.target.files[0];
        if (file) {
            this.uploadFile(file);
        }
    }

    async uploadFile(file) {
        if (!file.name.endsWith('.csv')) {
            this.showToast('Please upload a CSV file', 'error');
            return;
        }

        const formData = new FormData();
        formData.append('file', file);

        this.showProgress();
        this.updateProgress(0);

        try {
            const response = await fetch('/upload', {
                method: 'POST',
                body: formData
            });

            const data = await response.json();

            if (data.success) {
                this.employees = data.employees;
                this.updateProgress(100);
                
                setTimeout(() => {
                    this.hideProgress();
                    this.displayResults();
                    this.showToast(`Successfully processed ${data.summary.total_employees} employees`, 'success');
                }, 500);
            } else {
                this.showToast(data.error, 'error');
                this.hideProgress();
            }
        } catch (error) {
            this.showToast('Upload failed. Please try again.', 'error');
            this.hideProgress();
        }
    }

    // ===========================================
    // Progress Bar
    // ===========================================
    showProgress() {
        document.getElementById('progressContainer').style.display = 'block';
        document.getElementById('uploadArea').style.display = 'none';
    }

    hideProgress() {
        document.getElementById('progressContainer').style.display = 'none';
        document.getElementById('uploadArea').style.display = 'block';
    }

    updateProgress(percent) {
        document.getElementById('progressFill').style.width = `${percent}%`;
        document.getElementById('progressPercent').textContent = `${percent}%`;
    }

    // ===========================================
    // Display Results
    // ===========================================
    displayResults() {
        // Show sections
        document.getElementById('statsSection').style.display = 'block';
        document.getElementById('chartsSection').style.display = 'block';
        document.getElementById('tableSection').style.display = 'block';

        // Update statistics
        this.updateStatistics();

        // Update charts
        this.updateCharts();

        // Populate employee filter
        this.populateEmployeeFilter();

        // Display table
        this.filteredData = this.getFlattenedData();
        this.renderTable();
    }

    updateStatistics() {
        const totalEmployees = this.employees.length;
        const totalRecords = this.employees.reduce((sum, emp) => sum + emp.records.length, 0);
        const totalWorkHours = this.employees.reduce((sum, emp) => sum + emp.total_work, 0) / 3600;
        const totalBreakHours = this.employees.reduce((sum, emp) => sum + emp.total_break, 0) / 3600;

        document.getElementById('totalEmployees').textContent = totalEmployees;
        document.getElementById('totalRecords').textContent = totalRecords;
        document.getElementById('totalWorkHours').textContent = `${totalWorkHours.toFixed(1)}h`;
        document.getElementById('totalBreakHours').textContent = `${totalBreakHours.toFixed(1)}h`;
    }

    getFlattenedData() {
        const data = [];
        this.employees.forEach(emp => {
            emp.records.forEach(record => {
                data.push({
                    ...record,
                    emp_code: emp.emp_code,
                    name: emp.name
                });
            });
        });
        return data;
    }

    // ===========================================
    // Charts
    // ===========================================
    initCharts() {
        // Work vs Break Chart
        const workBreakCtx = document.getElementById('workBreakChart').getContext('2d');
        this.charts.workBreak = new Chart(workBreakCtx, {
            type: 'doughnut',
            data: {
                labels: ['Work Time', 'Break Time', 'Unnoticed'],
                datasets: [{
                    data: [0, 0, 0],
                    backgroundColor: ['#10b981', '#f59e0b', '#ef4444'],
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: {
                            color: '#94a3b8',
                            padding: 20
                        }
                    }
                }
            }
        });

        // Employee Chart
        const employeeCtx = document.getElementById('employeeChart').getContext('2d');
        this.charts.employee = new Chart(employeeCtx, {
            type: 'bar',
            data: {
                labels: [],
                datasets: [{
                    label: 'Work Hours',
                    data: [],
                    backgroundColor: '#6366f1',
                    borderRadius: 4
                }, {
                    label: 'Break Hours',
                    data: [],
                    backgroundColor: '#f59e0b',
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: {
                            color: '#94a3b8',
                            padding: 20
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: '#334155' },
                        ticks: { color: '#94a3b8' }
                    },
                    y: {
                        grid: { color: '#334155' },
                        ticks: { color: '#94a3b8' }
                    }
                }
            }
        });
    }

    updateCharts() {
        // Update Work vs Break Chart
        const totalWork = this.employees.reduce((sum, emp) => sum + emp.total_work, 0) / 3600;
        const totalBreak = this.employees.reduce((sum, emp) => sum + emp.total_break, 0) / 3600;
        const totalUnnoticed = this.employees.reduce((sum, emp) => sum + emp.total_unnoticed, 0) / 3600;

        this.charts.workBreak.data.datasets[0].data = [totalWork, totalBreak, totalUnnoticed];
        this.charts.workBreak.update();

        // Update Employee Chart
        const labels = this.employees.slice(0, 10).map(emp => emp.name.split(' ')[0]);
        const workData = this.employees.slice(0, 10).map(emp => emp.total_work / 3600);
        const breakData = this.employees.slice(0, 10).map(emp => emp.total_break / 3600);

        this.charts.employee.data.labels = labels;
        this.charts.employee.data.datasets[0].data = workData;
        this.charts.employee.data.datasets[1].data = breakData;
        this.charts.employee.update();
    }

    // ===========================================
    // Table Rendering
    // ===========================================
    renderTable() {
        const tbody = document.getElementById('tableBody');
        const startIndex = (this.currentPage - 1) * this.itemsPerPage;
        const endIndex = startIndex + this.itemsPerPage;
        const pageData = this.filteredData.slice(startIndex, endIndex);

        tbody.innerHTML = pageData.map((record, index) => `
            <tr>
                <td><input type="checkbox" data-index="${startIndex + index}"></td>
                <td>
                    <div class="employee-cell">
                        <strong>${record.name}</strong>
                        ${record.emp_code ? `<span class="emp-code">${record.emp_code}</span>` : ''}
                    </div>
                </td>
                <td>${record.date}</td>
                <td><span class="tag work">${record.work_time}</span></td>
                <td><span class="tag break">${record.break_time}</span></td>
                <td><span class="tag unnoticed">${record.unnoticed_time}</span></td>
                <td>${record.punch_count}</td>
                <td>
                    <button class="btn-icon" onclick="app.showDetails(${startIndex + index})" title="View Details">
                        <i class="fas fa-eye"></i>
                    </button>
                </td>
            </tr>
        `).join('');

        this.updatePagination();
    }

    updatePagination() {
        const totalPages = Math.ceil(this.filteredData.length / this.itemsPerPage);
        const pagination = document.getElementById('pagination');
        
        let html = `
            <button ${this.currentPage === 1 ? 'disabled' : ''} onclick="app.goToPage(${this.currentPage - 1})">
                <i class="fas fa-chevron-left"></i>
            </button>
        `;

        for (let i = 1; i <= Math.min(totalPages, 5); i++) {
            html += `
                <button class="${this.currentPage === i ? 'active' : ''}" onclick="app.goToPage(${i})">
                    ${i}
                </button>
            `;
        }

        html += `
            <button ${this.currentPage === totalPages ? 'disabled' : ''} onclick="app.goToPage(${this.currentPage + 1})">
                <i class="fas fa-chevron-right"></i>
            </button>
        `;

        pagination.innerHTML = html;

        // Update pagination info
        const startIndex = (this.currentPage - 1) * this.itemsPerPage + 1;
        const endIndex = Math.min(this.currentPage * this.itemsPerPage, this.filteredData.length);
        
        document.getElementById('showingFrom').textContent = this.filteredData.length ? startIndex : 0;
        document.getElementById('showingTo').textContent = endIndex;
        document.getElementById('totalItems').textContent = this.filteredData.length;
    }

    goToPage(page) {
        const totalPages = Math.ceil(this.filteredData.length / this.itemsPerPage);
        if (page >= 1 && page <= totalPages) {
            this.currentPage = page;
            this.renderTable();
        }
    }

    // ===========================================
    // Filters & Search
    // ===========================================
    populateEmployeeFilter() {
        const select = document.getElementById('employeeFilter');
        select.innerHTML = '<option value="">All Employees</option>';
        
        this.employees.forEach(emp => {
            select.innerHTML += `<option value="${emp.name}">${emp.name}</option>`;
        });
    }

    handleSearch(query) {
        query = query.toLowerCase();
        this.filteredData = this.getFlattenedData().filter(record => 
            record.name.toLowerCase().includes(query) ||
            record.date.toLowerCase().includes(query) ||
            (record.emp_code && record.emp_code.toLowerCase().includes(query))
        );
        this.currentPage = 1;
        this.renderTable();
    }

    applyFilters() {
        const employeeFilter = document.getElementById('employeeFilter').value;
        const dateFilter = document.getElementById('dateFilter').value;

        this.filteredData = this.getFlattenedData().filter(record => {
            let match = true;
            
            if (employeeFilter) {
                match = match && record.name === employeeFilter;
            }
            
            if (dateFilter) {
                // Convert date formats for comparison
                match = match && record.date.includes(dateFilter);
            }
            
            return match;
        });

        this.currentPage = 1;
        this.renderTable();
    }

    // ===========================================
    // Modal
    // ===========================================
    showDetails(index) {
        const record = this.filteredData[index];
        const modal = document.getElementById('detailModal');
        const modalTitle = document.getElementById('modalTitle');
        const modalBody = document.getElementById('modalBody');

        modalTitle.textContent = `${record.name} - ${record.date}`;

        let stepsHtml = '<div class="punch-timeline">';
        
        if (record.steps && record.steps.length > 0) {
            record.steps.forEach(step => {
                const typeClass = step.type.toLowerCase();
                const icon = this.getStepIcon(step.type);
                
                stepsHtml += `
                    <div class="timeline-item">
                        <div class="timeline-dot ${typeClass}">
                            <i class="fas ${icon}"></i>
                        </div>
                        <div class="timeline-content">
                            <div class="timeline-header">
                                <span class="timeline-type">${step.type}</span>
                                <span class="timeline-duration">${step.duration}</span>
                            </div>
                            <div class="timeline-time">
                                ${step.from_time} (${step.from_status}) → ${step.to_time} (${step.to_status})
                            </div>
                        </div>
                    </div>
                `;
            });
        } else {
            stepsHtml += '<div class="empty-state"><p>No punch data available</p></div>';
        }
        
        stepsHtml += '</div>';

        modalBody.innerHTML = `
            <div class="detail-summary">
                <div class="detail-item">
                    <span class="label">Work Time</span>
                    <span class="value tag work">${record.work_time}</span>
                </div>
                <div class="detail-item">
                    <span class="label">Break Time</span>
                    <span class="value tag break">${record.break_time}</span>
                </div>
                <div class="detail-item">
                    <span class="label">Unnoticed Time</span>
                    <span class="value tag unnoticed">${record.unnoticed_time}</span>
                </div>
            </div>
            <h4 style="margin: 20px 0 16px;">Punch Timeline</h4>
            ${stepsHtml}
        `;

        modal.classList.add('active');
    }

    getStepIcon(type) {
        const icons = {
            'WORK': 'fa-briefcase',
            'BREAK': 'fa-coffee',
            'UNNOTICED': 'fa-exclamation',
            'IGNORE': 'fa-times'
        };
        return icons[type] || 'fa-circle';
    }

    closeModal() {
        document.getElementById('detailModal').classList.remove('active');
    }

    // ===========================================
    // Export
    // ===========================================
    async exportData(format) {
        try {
            const response = await fetch('/export', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    employees: this.employees,
                    format: format
                })
            });

            if (format === 'csv') {
                const blob = await response.blob();
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'attendance_report.csv';
                a.click();
                this.showToast('CSV exported successfully', 'success');
            } else {
                const data = await response.json();
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'attendance_report.json';
                a.click();
                this.showToast('JSON exported successfully', 'success');
            }
        } catch (error) {
            this.showToast('Export failed', 'error');
        }
    }

    // ===========================================
    // Toast Notifications
    // ===========================================
    showToast(message, type = 'info') {
        const container = document.getElementById('toastContainer');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        
        const icons = {
            success: 'fa-check-circle',
            error: 'fa-times-circle',
            warning: 'fa-exclamation-circle',
            info: 'fa-info-circle'
        };

        toast.innerHTML = `
            <div class="toast-icon">
                <i class="fas ${icons[type]}"></i>
            </div>
            <span class="toast-message">${message}</span>
            <button class="toast-close" onclick="this.parentElement.remove()">
                <i class="fas fa-times"></i>
            </button>
        `;

        container.appendChild(toast);

        setTimeout(() => {
            toast.style.animation = 'toastIn 0.3s ease reverse';
            setTimeout(() => toast.remove(), 300);
        }, 4000);
    }
}

// Initialize the app
const app = new AttendanceApp();