"use client";

import { useState } from "react";

const DEFAULT_CODE = `def fib_pair(n):
    a = 0
    b = 1
    for _ in range(n):
        a, b = b, a + b
    return [a, b]

result = fib_pair(5)
print(result)
`;

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";

function isPlainObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function formatPrimitive(value) {
  if (value === null) return "None";
  if (typeof value === "string") return JSON.stringify(value);
  return String(value);
}

function TraceValue({ value, heap, depth = 0 }) {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return <span className="value-primitive">{formatPrimitive(value)}</span>;
  }

  if (!isPlainObject(value)) {
    return <span className="value-primitive">{String(value)}</span>;
  }

  if (value.ref) {
    return <span className="value-ref">{value.ref}</span>;
  }

  if (value.type && Object.prototype.hasOwnProperty.call(value, "value")) {
    return (
      <span className="value-tagged">
        {value.type}: {String(value.value)}
      </span>
    );
  }

  if (depth > 2) {
    return <span className="value-primitive">{"{...}"}</span>;
  }

  return (
    <span className="value-inline-object">
      {"{"}
      {Object.entries(value).map(([key, child], index) => (
        <span key={key}>
          {index ? ", " : ""}
          <span className="value-key">{key}</span>:{" "}
          <TraceValue value={child} heap={heap} depth={depth + 1} />
        </span>
      ))}
      {"}"}
    </span>
  );
}

function LocalsTable({ locals, heap }) {
  const entries = Object.entries(locals || {});
  if (!entries.length) {
    return <div className="empty-state">No locals</div>;
  }

  return (
    <div className="kv-list">
      {entries.map(([name, value]) => (
        <div className="kv-row" key={name}>
          <div className="kv-key">{name}</div>
          <div className="kv-value">
            <TraceValue value={value} heap={heap} />
          </div>
        </div>
      ))}
    </div>
  );
}

function HeapObject({ id, object, heap }) {
  if (!object) return null;

  let body = null;

  if (object.items) {
    body = (
      <div className="heap-items">
        {object.items.map((item, index) => (
          <div key={index} className="kv-row">
            <div className="kv-key">{index}</div>
            <div className="kv-value">
              <TraceValue value={item} heap={heap} />
            </div>
          </div>
        ))}
      </div>
    );
  } else if (object.entries) {
    body = (
      <div className="heap-items">
        {object.entries.map((entry, index) => (
          <div key={index} className="dict-entry">
            <div>
              <span className="dict-label">key</span>{" "}
              <TraceValue value={entry.key} heap={heap} />
            </div>
            <div>
              <span className="dict-label">value</span>{" "}
              <TraceValue value={entry.value} heap={heap} />
            </div>
          </div>
        ))}
      </div>
    );
  } else if (object.attributes) {
    body = <LocalsTable locals={object.attributes} heap={heap} />;
  } else if (Object.prototype.hasOwnProperty.call(object, "value")) {
    body = <div className="value-primitive">{String(object.value)}</div>;
  }

  return (
    <article className="heap-card">
      <header className="heap-card-header">
        <span className="heap-id">{id}</span>
        <span className="heap-type">{object.type || "object"}</span>
      </header>
      {body || <div className="empty-state">No fields</div>}
    </article>
  );
}

function SourceViewer({ code, currentLine }) {
  const lines = code.split("\n");
  return (
    <div className="source-panel">
      {lines.map((line, index) => {
        const lineNo = index + 1;
        const active = currentLine === lineNo;
        return (
          <div className={`source-line ${active ? "active" : ""}`} key={lineNo}>
            <span className="line-number">{lineNo}</span>
            <code>{line || " "}</code>
          </div>
        );
      })}
    </div>
  );
}

export default function Page() {
  const [code, setCode] = useState(DEFAULT_CODE);
  const [trace, setTrace] = useState(null);
  const [selectedStep, setSelectedStep] = useState(0);
  const [requestError, setRequestError] = useState("");
  const [loading, setLoading] = useState(false);

  const steps = trace?.steps || [];
  const currentStep = steps[selectedStep] || null;
  const currentFrames = currentStep?.stack || [];
  const heap = currentStep?.heap || {};

  async function runTrace() {
    setLoading(true);
    setRequestError("");

    try {
      const response = await fetch(`${API_BASE}/trace`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.detail || `HTTP ${response.status}`);
      }

      if (data.error && typeof data.error === "string") {
        setRequestError(data.error);
      } else if (data.error?.message) {
        setRequestError(`${data.error.type}: ${data.error.message}`);
      }

      setTrace(data);
      setSelectedStep(0);
    } catch (error) {
      setRequestError(error.message || "Failed to contact backend");
      setTrace(null);
    } finally {
      setLoading(false);
    }
  }

  const heapEntries = Object.entries(heap);

  return (
    <main className="app-shell">
      <section className="hero">
        <div>
          <p className="eyebrow">Python Execution Visualizer</p>
          <h1>Step through frames and heap state</h1>
          <p className="subtitle">
            Run Python in the sandboxed backend and inspect each execution step,
            active call stack, and shared object references.
          </p>
        </div>
        <button className="run-button" onClick={runTrace} disabled={loading}>
          {loading ? "Running..." : "Run Trace"}
        </button>
      </section>

      <section className="grid two-up">
        <div className="panel">
          <div className="panel-title">Editor</div>
          <textarea
            className="editor"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            spellCheck={false}
          />
        </div>

        <div className="panel">
          <div className="panel-title">Source + Current Line</div>
          <SourceViewer code={code} currentLine={currentStep?.line} />
        </div>
      </section>

      <section className="grid two-up">
        <div className="panel">
          <div className="panel-title">Stepper</div>
          {!steps.length ? (
            <div className="empty-state">Run code to generate trace steps</div>
          ) : (
            <>
              <div className="stepper-controls">
                <button
                  className="secondary-button"
                  onClick={() => setSelectedStep((s) => Math.max(0, s - 1))}
                  disabled={selectedStep === 0}
                >
                  Prev
                </button>
                <div className="step-meta">
                  Step {selectedStep + 1} / {steps.length}
                  {currentStep ? ` • ${currentStep.event} @ line ${currentStep.line}` : ""}
                </div>
                <button
                  className="secondary-button"
                  onClick={() =>
                    setSelectedStep((s) => Math.min(steps.length - 1, s + 1))
                  }
                  disabled={selectedStep >= steps.length - 1}
                >
                  Next
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(steps.length - 1, 0)}
                value={selectedStep}
                onChange={(e) => setSelectedStep(Number(e.target.value))}
                className="slider"
              />
            </>
          )}
        </div>

        <div className="panel">
          <div className="panel-title">Program Output</div>
          <pre className="console-output">{trace?.stdout || ""}</pre>
          {!!trace?.stderr && (
            <pre className="console-output error-output">{trace.stderr}</pre>
          )}
          {!!requestError && <div className="error-banner">{requestError}</div>}
          {!!trace?.runner_stderr && (
            <pre className="console-output error-output">{trace.runner_stderr}</pre>
          )}
        </div>
      </section>

      <section className="grid two-up">
        <div className="panel">
          <div className="panel-title">Call Stack / Frames</div>
          {!currentFrames.length ? (
            <div className="empty-state">No frame data yet</div>
          ) : (
            <div className="stack-list">
              {[...currentFrames].reverse().map((frame) => (
                <article className="frame-card" key={frame.frame_id}>
                  <header className="frame-header">
                    <div className="frame-name">
                      {frame.is_module ? "Global" : frame.name}
                    </div>
                    <div className="frame-line">line {frame.line}</div>
                  </header>
                  <LocalsTable locals={frame.locals} heap={heap} />
                </article>
              ))}
            </div>
          )}
        </div>

        <div className="panel">
          <div className="panel-title">Heap (Python Tutor-style refs)</div>
          {!heapEntries.length ? (
            <div className="empty-state">No heap objects in this step</div>
          ) : (
            <div className="heap-grid">
              {heapEntries.map(([id, object]) => (
                <HeapObject key={id} id={id} object={object} heap={heap} />
              ))}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
