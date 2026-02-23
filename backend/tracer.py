def trace_lines_factory(steps):
    def trace_lines(frame, event, arg):
        if event == "line":
            snapshot = {
                "line": frame.f_lineno,
                "locals": frame.f_locals.copy(),
                "globals": {
                    k: v for k, v in frame.f_globals.items()
                    if not k.startswith("__")
                }
            }
            steps.append(snapshot)
        return trace_lines
    return trace_lines