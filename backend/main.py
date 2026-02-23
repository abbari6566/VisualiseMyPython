import json
import subprocess

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TraceRequest(BaseModel):
    code: str


@app.post("/trace")
def trace_code(request: TraceRequest):
    try:
        process = subprocess.run(
            [
                "docker", "run",
                "--rm",
                "--network", "none",
                "--read-only",
                "--tmpfs", "/tmp:rw,noexec,nosuid,size=16m",
                "--memory", "128m",
                "--cpus", "0.5",
                "--pids-limit", "64",
                "--cap-drop", "ALL",
                "--security-opt", "no-new-privileges:true",
                "--user", "10001:10001",
                "-i",
                "python-visualizer-runner"
            ],
            input=request.code,
            text=True,
            capture_output=True,
            timeout=5
        )
    except subprocess.TimeoutExpired:
        return {"error": "Execution timed out"}

    if process.returncode != 0:
        return {
            "error": "Runner failed",
            "runner_stdout": process.stdout,
            "runner_stderr": process.stderr,
            "returncode": process.returncode,
        }

    try:
        payload = json.loads(process.stdout)
    except json.JSONDecodeError:
        return {
            "error": "Invalid runner output",
            "runner_stdout": process.stdout,
            "runner_stderr": process.stderr,
        }

    if process.stderr:
        payload["runner_stderr"] = process.stderr

    return payload
