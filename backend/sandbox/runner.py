import io
import json
import math
import sys

MAX_STEPS = 300
MAX_OUTPUT_CHARS = 20_000
TRACE_EVENTS = {"call", "line", "return", "exception"}


class LimitedBuffer(io.StringIO):
    def __init__(self, limit):
        super().__init__()
        self.limit = limit
        self.truncated = False

    def write(self, s):
        text = str(s)
        remaining = self.limit - self.tell()
        if remaining <= 0:
            self.truncated = True
            return len(text)

        if len(text) > remaining:
            super().write(text[:remaining])
            self.truncated = True
            return len(text)

        return super().write(text)


def _is_primitive(value):
    return value is None or isinstance(value, (bool, int, str))


def _serialize_value(value, heap, seen):
    if _is_primitive(value):
        return value

    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            return {"type": "float", "value": repr(value)}
        return value

    if isinstance(value, bytes):
        return {"type": "bytes", "value": repr(value)}

    obj_id = id(value)
    if obj_id in seen:
        return {"ref": seen[obj_id]}

    ref = f"obj_{len(seen) + 1}"
    seen[obj_id] = ref

    if isinstance(value, list):
        heap[ref] = {"type": "list", "items": []}
        heap[ref]["items"] = [_serialize_value(item, heap, seen) for item in value]
        return {"ref": ref}

    if isinstance(value, tuple):
        heap[ref] = {"type": "tuple", "items": []}
        heap[ref]["items"] = [_serialize_value(item, heap, seen) for item in value]
        return {"ref": ref}

    if isinstance(value, (set, frozenset)):
        heap[ref] = {"type": type(value).__name__, "items": []}
        items = sorted(value, key=lambda item: repr(item))
        heap[ref]["items"] = [_serialize_value(item, heap, seen) for item in items]
        return {"ref": ref}

    if isinstance(value, dict):
        heap[ref] = {"type": "dict", "entries": []}
        entries = []
        for key, item in value.items():
            entries.append({
                "key": _serialize_value(key, heap, seen),
                "value": _serialize_value(item, heap, seen),
            })
        heap[ref]["entries"] = entries
        return {"ref": ref}

    if hasattr(value, "__dict__"):
        heap[ref] = {
            "type": type(value).__name__,
            "attributes": {},
        }
        attrs = {}
        for key, item in vars(value).items():
            if str(key).startswith("__"):
                continue
            attrs[str(key)] = _serialize_value(item, heap, seen)
        heap[ref]["attributes"] = attrs
        return {"ref": ref}

    try:
        return {"type": type(value).__name__, "value": repr(value)}
    except Exception:
        return {"type": "unserializable", "value": "<unserializable>"}


def _iter_user_frames(frame, filename):
    frames = []
    current = frame
    while current is not None:
        if current.f_code.co_filename == filename:
            frames.append(current)
        current = current.f_back
    frames.reverse()
    return frames


def _frame_snapshot(frame, event, arg, filename):
    heap = {}
    seen = {}
    stack = []

    for current in _iter_user_frames(frame, filename):
        locals_view = {}
        for key, value in current.f_locals.items():
            if str(key).startswith("__"):
                continue
            locals_view[str(key)] = _serialize_value(value, heap, seen)

        stack.append({
            "frame_id": f"frame_{id(current)}",
            "name": current.f_code.co_name,
            "line": current.f_lineno,
            "is_module": current.f_code.co_name == "<module>",
            "locals": locals_view,
        })

    snapshot = {
        "event": event,
        "line": frame.f_lineno,
        "stack": stack,
        "heap": heap,
    }

    if event == "return":
        snapshot["return"] = _serialize_value(arg, heap, seen)
    elif event == "exception" and isinstance(arg, tuple) and len(arg) >= 2:
        exc_type, exc_value = arg[0], arg[1]
        snapshot["exception"] = {
            "type": getattr(exc_type, "__name__", str(exc_type)),
            "message": str(exc_value),
        }

    return snapshot


def trace_lines_factory(steps, filename):
    def trace_lines(frame, event, arg):
        if frame.f_code.co_filename != filename:
            return trace_lines

        if event not in TRACE_EVENTS:
            return trace_lines

        if len(steps) >= MAX_STEPS:
            raise RuntimeError("Step limit exceeded")

        steps.append(_frame_snapshot(frame, event, arg, filename))
        return trace_lines

    return trace_lines


def run_user_code(code: str):
    steps = []
    stdout = LimitedBuffer(MAX_OUTPUT_CHARS)
    stderr = LimitedBuffer(MAX_OUTPUT_CHARS)
    original_stdout = sys.stdout
    original_stderr = sys.stderr
    sys.stdout = stdout
    sys.stderr = stderr

    filename = "<user_code>"
    tracer = trace_lines_factory(steps, filename)
    error = None

    try:
        compiled = compile(code, filename, "exec")
        sys.settrace(tracer)
        exec(compiled, {"__name__": "__main__"})
    except Exception as exc:
        error = {
            "type": exc.__class__.__name__,
            "message": str(exc),
        }
    finally:
        sys.settrace(None)
        sys.stdout = original_stdout
        sys.stderr = original_stderr

    result = {
        "steps": steps,
        "stdout": stdout.getvalue(),
        "stderr": stderr.getvalue(),
        "stdout_truncated": stdout.truncated,
        "stderr_truncated": stderr.truncated,
    }
    if error is not None:
        result["error"] = error
    return result


if __name__ == "__main__":
    code = sys.stdin.read()
    result = run_user_code(code)
    print(json.dumps(result), flush=True)
