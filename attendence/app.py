# app.py
import os
import re
import json
import pandas as pd
from datetime import datetime, timedelta
from flask import Flask, render_template, request, jsonify, send_file
from flask_socketio import SocketIO, emit
from werkzeug.utils import secure_filename
import io

app = Flask(__name__)
app.config['SECRET_KEY'] = 'your-secret-key-here'
app.config['UPLOAD_FOLDER'] = 'uploads'
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024  # 16MB max

socketio = SocketIO(app, cors_allowed_origins="*")

# Ensure upload folder exists
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

ALLOWED_EXTENSIONS = {'csv'}


def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


def parse_time(t):
    """Parse time string to datetime object"""
    return datetime.strptime(t, "%H:%M")


def extract_punches(text):
    """Extract punch in/out times from text"""
    if not isinstance(text, str):
        return []
    return re.findall(r"(\d{2}:\d{2}):(in|out)", text.lower())


def timedelta_to_str(td):
    """Convert timedelta to HH:MM:SS string"""
    total_seconds = int(td.total_seconds())
    hours, remainder = divmod(total_seconds, 3600)
    minutes, seconds = divmod(remainder, 60)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}"


def calculate_work_break(punches):
    """Calculate work time, break time, and unnoticed time from punches"""
    if not punches:
        return "00:00:00", "00:00:00", "00:00:00", [], {
            'work_seconds': 0,
            'break_seconds': 0,
            'unnoticed_seconds': 0
        }

    events = [(parse_time(t), s) for t, s in punches]
    events.sort()

    work = timedelta()
    break_time = timedelta()
    unnoticed = timedelta()
    steps = []

    for i in range(len(events) - 1):
        t1, s1 = events[i]
        t2, s2 = events[i + 1]

        # Midnight handling
        if t2 < t1:
            t2 += timedelta(days=1)

        diff = t2 - t1

        if s1 == "in" and s2 == "out":
            work += diff
            steps.append({
                'from_time': t1.strftime("%H:%M"),
                'to_time': t2.strftime("%H:%M"),
                'from_status': 'in',
                'to_status': 'out',
                'type': 'WORK',
                'duration': str(diff)
            })

        elif s1 == "out" and s2 == "in":
            break_time += diff
            steps.append({
                'from_time': t1.strftime("%H:%M"),
                'to_time': t2.strftime("%H:%M"),
                'from_status': 'out',
                'to_status': 'in',
                'type': 'BREAK',
                'duration': str(diff)
            })

        elif s1 == "in" and s2 == "in":
            unnoticed += diff
            steps.append({
                'from_time': t1.strftime("%H:%M"),
                'to_time': t2.strftime("%H:%M"),
                'from_status': 'in',
                'to_status': 'in',
                'type': 'UNNOTICED',
                'duration': str(diff)
            })

        elif s1 == "out" and s2 == "out":
            steps.append({
                'from_time': t1.strftime("%H:%M"),
                'to_time': t2.strftime("%H:%M"),
                'from_status': 'out',
                'to_status': 'out',
                'type': 'IGNORE',
                'duration': str(diff)
            })

    return (
        timedelta_to_str(work),
        timedelta_to_str(break_time),
        timedelta_to_str(unnoticed),
        steps,
        {
            'work_seconds': int(work.total_seconds()),
            'break_seconds': int(break_time.total_seconds()),
            'unnoticed_seconds': int(unnoticed.total_seconds())
        }
    )


def process_attendance_file(filepath, socket_emit=None):
    """Process attendance CSV file and return structured data"""
    df = pd.read_csv(filepath, header=None, encoding="latin1")
    
    employees = []
    current_employee = None
    total_rows = len(df)
    processed = 0

    for _, row in df.iterrows():
        row_text = ",".join(str(x) for x in row if pd.notna(x))

        # Detect employee name
        if "Employee Name" in row_text:
            if current_employee:
                employees.append(current_employee)
            
            name = row_text.split("Employee Name")[-1].replace(",", "").strip()
            
            # Try to extract employee code
            emp_code = ""
            if "Employee Code" in row_text:
                code_match = re.search(r"Employee Code[:\s]*(\w+)", row_text)
                if code_match:
                    emp_code = code_match.group(1)
            
            current_employee = {
                'emp_code': emp_code,
                'name': name,
                'records': [],
                'total_work': 0,
                'total_break': 0,
                'total_unnoticed': 0
            }
            continue

        # Detect date row
        if len(row) > 1 and isinstance(row[1], str) and re.match(r"\d{2}-[A-Za-z]{3}-\d{4}", row[1]):
            if current_employee:
                date = row[1]

                punch_text = ""
                for v in row[::-1]:
                    if isinstance(v, str) and "in(" in v.lower():
                        punch_text = v
                        break

                punches = extract_punches(punch_text)
                work, brk, unnoticed, steps, seconds = calculate_work_break(punches)

                record = {
                    'date': date,
                    'work_time': work,
                    'break_time': brk,
                    'unnoticed_time': unnoticed,
                    'steps': steps,
                    'punch_count': len(punches),
                    'raw_punches': punch_text
                }

                current_employee['records'].append(record)
                current_employee['total_work'] += seconds['work_seconds']
                current_employee['total_break'] += seconds['break_seconds']
                current_employee['total_unnoticed'] += seconds['unnoticed_seconds']

        processed += 1
        
        # Emit progress via WebSocket
        if socket_emit and processed % 10 == 0:
            progress = int((processed / total_rows) * 100)
            socket_emit('processing_progress', {'progress': progress})

    if current_employee:
        employees.append(current_employee)

    # Convert total seconds to formatted strings
    for emp in employees:
        emp['total_work_formatted'] = timedelta_to_str(timedelta(seconds=emp['total_work']))
        emp['total_break_formatted'] = timedelta_to_str(timedelta(seconds=emp['total_break']))
        emp['total_unnoticed_formatted'] = timedelta_to_str(timedelta(seconds=emp['total_unnoticed']))

    return employees


@app.route('/')
def index():
    return render_template('index.html')


@app.route('/upload', methods=['POST'])
def upload_file():
    if 'file' not in request.files:
        return jsonify({'error': 'No file provided'}), 400

    file = request.files['file']
    
    if file.filename == '':
        return jsonify({'error': 'No file selected'}), 400

    if file and allowed_file(file.filename):
        filename = secure_filename(file.filename)
        filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
        file.save(filepath)

        try:
            employees = process_attendance_file(filepath)
            
            # Calculate summary statistics
            summary = {
                'total_employees': len(employees),
                'total_records': sum(len(emp['records']) for emp in employees),
                'total_work_hours': sum(emp['total_work'] for emp in employees) / 3600,
                'total_break_hours': sum(emp['total_break'] for emp in employees) / 3600,
            }

            return jsonify({
                'success': True,
                'employees': employees,
                'summary': summary,
                'filename': filename
            })

        except Exception as e:
            return jsonify({'error': str(e)}), 500

    return jsonify({'error': 'Invalid file type. Please upload a CSV file.'}), 400


@app.route('/export/<format_type>')
def export_data(format_type):
    # Get data from session or re-process
    # For simplicity, we'll expect the data to be sent via POST
    return jsonify({'error': 'Use POST to export with data'}), 400


@app.route('/export', methods=['POST'])
def export_data_post():
    data = request.json
    employees = data.get('employees', [])
    format_type = data.get('format', 'csv')

    if format_type == 'csv':
        output = io.StringIO()
        output.write("Emp Code,Employee Name,Date,Work Time,Break Time,Unnoticed Time,Punch Count\n")
        
        for emp in employees:
            for record in emp['records']:
                output.write(f"{emp['emp_code']},{emp['name']},{record['date']},"
                           f"{record['work_time']},{record['break_time']},"
                           f"{record['unnoticed_time']},{record['punch_count']}\n")

        output.seek(0)
        return send_file(
            io.BytesIO(output.getvalue().encode()),
            mimetype='text/csv',
            as_attachment=True,
            download_name='attendance_report.csv'
        )

    elif format_type == 'json':
        return jsonify(employees)

    return jsonify({'error': 'Invalid format'}), 400


# WebSocket events for real-time processing
@socketio.on('connect')
def handle_connect():
    emit('connected', {'status': 'Connected to server'})


@socketio.on('process_file')
def handle_process_file(data):
    filename = data.get('filename')
    if filename:
        filepath = os.path.join(app.config['UPLOAD_FOLDER'], secure_filename(filename))
        if os.path.exists(filepath):
            try:
                employees = process_attendance_file(filepath, emit)
                emit('processing_complete', {
                    'success': True,
                    'employees': employees
                })
            except Exception as e:
                emit('processing_error', {'error': str(e)})


if __name__ == '__main__':
    socketio.run(app, debug=True, host='0.0.0.0', port=5000)