import pandas as pd
import re
from datetime import datetime, timedelta

INPUT_FILE = "attendance.csv"
OUTPUT_FILE = "final_output.csv"


def parse_time(t):
    return datetime.strptime(t, "%H:%M")


def extract_punches(text):
    if not isinstance(text, str):
        return []
    return re.findall(r"(\d{2}:\d{2}):(in|out)", text.lower())


def calculate_work_break(punches):
    if not punches:
        return "00:00:00", "00:00:00", "00:00:00", []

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
            steps.append(f"{t1:%H:%M} in -> {t2:%H:%M} out = WORK {diff}")

        elif s1 == "out" and s2 == "in":
            break_time += diff
            steps.append(f"{t1:%H:%M} out -> {t2:%H:%M} in = BREAK {diff}")

        elif s1 == "in" and s2 == "in":
            unnoticed += diff
            steps.append(f"{t1:%H:%M} in -> {t2:%H:%M} in = UNNOTICED {diff}")

        elif s1 == "out" and s2 == "out":
            steps.append(f"{t1:%H:%M} out -> {t2:%H:%M} out = IGNORE")

    return str(work), str(break_time), str(unnoticed), steps


# =========================
# MAIN PROCESS
# =========================

df = pd.read_csv(INPUT_FILE, header=None, encoding="latin1")

output = []
current_name = ""

for _, row in df.iterrows():
    row_text = ",".join(str(x) for x in row if pd.notna(x))

    # Detect employee name
    if "Employee Name" in row_text:
        current_name = row_text.split("Employee Name")[-1].replace(",", "").strip()
        output.append([f"name {current_name}", "", "", "", ""])
        continue

    # Detect date row
    if len(row) > 1 and isinstance(row[1], str) and re.match(r"\d{2}-[A-Za-z]{3}-\d{4}", row[1]):
        date = row[1]

        punch_text = ""
        for v in row[::-1]:
            if isinstance(v, str) and "in(" in v.lower():
                punch_text = v
                break

        work, brk, unnoticed, steps = calculate_work_break(extract_punches(punch_text))

        output.append([date, work, brk, unnoticed, ""])

        for s in steps:
            output.append(["", "", "", "", s])


# =========================
# WRITE OUTPUT
# =========================

with open(OUTPUT_FILE, "w", newline="", encoding="utf-8") as f:
    f.write("Emp Code,Employee Name,Date,Work Time,Break Time,Unnoticed Time\n")
    for row in output:
        f.write(",".join(row) + "\n")

print("✅ DONE — Output saved as:", OUTPUT_FILE)
