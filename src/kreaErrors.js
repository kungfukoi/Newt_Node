// Extract only diagnostic fields, never echoed input, prompts or entire bodies.
export function kreaErrorMessage(data, fallback = "Krea request failed.") {
  const messages = [];
  function collect(value, path = "", depth = 0) {
    if (!value || depth > 6) return;
    if (typeof value === "string") {
      const message = value.trim();
      if (message) messages.push(path ? `${path}: ${message}` : message);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value.slice(0, 8)) collect(item, path, depth + 1);
      return;
    }
    if (typeof value !== "object") return;
    const location = value.param || value.field || value.loc || value.path || path;
    const field = Array.isArray(location) ? location.filter(part => part !== "body").join(".") : String(location || "");
    const message = typeof value.message === "string" ? value.message : value.msg;
    const code = typeof value.code === "string" ? value.code : "";
    if (message) collect(code ? `${code}: ${message}` : message, field, depth + 1);
    for (const name of ["detail", "details", "errors", "issues", "error", "formErrors"]) collect(value[name], field, depth + 1);
    if (value.fieldErrors && typeof value.fieldErrors === "object") {
      for (const [name, errors] of Object.entries(value.fieldErrors).slice(0, 8)) collect(errors, name, depth + 1);
    }
    if (code && !message && !messages.length) collect(code, field, depth + 1);
  }
  const internal = String(data?.error?.code || data?.code || "").toLowerCase() === "internal";
  if (internal && !data?.error?.message && !data?.message && !data?.detail && !data?.errors && !data?.details) {
    return "Krea Seedance failed internally after accepting the request. Retry once, or select Fal for Seedance in Settings if Krea continues to fail.";
  }
  collect(data);
  return [...new Set(messages)].slice(0, 8).join("; ").slice(0, 600) || fallback;
}
