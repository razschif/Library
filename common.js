/*
 * common.js - small helpers used by both pages (index.html and request.html):
 * the $ shortcut, checking names and personal numbers, showing form errors,
 * waiting lines and dates. Load it after api.js and before the page's own script.
 *
 * PRIVACY: nothing here logs, shows or saves names or personal numbers.
 */

// Shortcut for finding elements by id.
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Form validation (the server checks the same rules again)
// ---------------------------------------------------------------------------

/** "  ישראל   ישראלי " -> "ישראל ישראלי" */
function cleanName(name) {
  return name.replace(/\s+/g, " ").trim();
}

/** Removes spaces, so "123 4567" is accepted as "1234567". */
function cleanPersonalId(id) {
  return id.replace(/\s/g, "");
}

/** Returns a Hebrew error message, or "" if the name is OK. */
function validateName(rawName) {
  const name = cleanName(rawName);
  if (!name) return "יש להזין שם מלא.";
  if (name.split(" ").length < 2) return "יש להזין שם פרטי ושם משפחה.";
  if (!/^[א-תA-Za-z\s'"׳״.\-]+$/.test(name)) return "השם יכול להכיל אותיות בלבד.";
  return "";
}

/** Returns a Hebrew error message, or "" if the personal number is 7 digits. */
function validatePersonalId(rawId) {
  const id = cleanPersonalId(rawId);
  if (!id) return "יש להזין מספר אישי.";
  if (!/^\d+$/.test(id)) return "המספר האישי יכול להכיל ספרות בלבד.";
  if (id.length !== 7) return `מספר אישי צריך להכיל בדיוק 7 ספרות (הוזנו ${id.length}).`;
  return "";
}

/** Shows (or clears) the error under one input. Returns true if there is no error. */
function showFieldError(input, errorElement, message) {
  errorElement.textContent = message;
  input.setAttribute("aria-invalid", message ? "true" : "false");
  return !message;
}

/** Checks a name + personal-number pair of inputs. Focuses the first wrong one. */
function validateIdentityFields(prefix) {
  const nameInput = $(`${prefix}-name`);
  const idInput = $(`${prefix}-id`);
  const nameOk = showFieldError(nameInput, $(`${prefix}-name-error`), validateName(nameInput.value));
  const idOk = showFieldError(idInput, $(`${prefix}-id-error`), validatePersonalId(idInput.value));
  if (!nameOk) nameInput.focus();
  else if (!idOk) idInput.focus();
  return nameOk && idOk;
}

/** Clears a field's error as soon as the user starts fixing it. */
function clearErrorWhileTyping(prefix) {
  for (const field of ["name", "id"]) {
    $(`${prefix}-${field}`).addEventListener("input", () =>
      showFieldError($(`${prefix}-${field}`), $(`${prefix}-${field}-error`), ""));
  }
}

/** Shows a general error (for example from the server) at the bottom of a form. */
function showFormError(element, message) {
  element.textContent = message;
  element.hidden = !message;
}

/** Disables a button and changes its text while waiting for the server. */
function setBusy(button, busy, busyText) {
  if (busy) button.dataset.text = button.textContent;
  button.textContent = busy ? busyText : button.dataset.text;
  button.disabled = busy;
}

// ---------------------------------------------------------------------------
// מחזור and מחלקה
// ---------------------------------------------------------------------------

/** סגל has no מחלקות, so the מחלקה field shows only for the other מחזורים. */
function cohortNeedsDepartment(cohort) {
  return cohort !== "" && cohort !== "סגל";
}

/** 'כ"א' -> 'מחזור כ"א', but staff are just "סגל". */
function cohortLabel(cohort) {
  return cohort === "סגל" ? cohort : `מחזור ${cohort}`;
}

/** "2 ממתינים בתור", or "" when nobody is waiting for the book. */
function waitingLabel(count) {
  if (!count) return "";
  return count === 1 ? "ממתין אחד בתור" : `${count} ממתינים בתור`;
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/** "2026-12-31" -> "31.12.2026". Other text (typed by hand in the sheet) stays as it is. */
function formatDay(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || "");
  return match ? `${Number(match[3])}.${Number(match[2])}.${match[1]}` : String(text || "");
}

/** A date as "yyyy-mm-dd" in the browser's time zone (the same form the server saves). */
function dayText(date) {
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// ---------------------------------------------------------------------------
// Loan request statuses (keep the same as REQUEST_STATUSES in Code.gs)
// ---------------------------------------------------------------------------

// status (as saved in the sheet) -> {forUser: what the person sees, tone: its color}
const REQUEST_STATUSES = {
  "ממתינה": { forUser: "ממתינה לטיפול", tone: "pending" },
  "אושרה": { forUser: "אושרה – אפשר לאסוף מהספרייה", tone: "ready" },
  "הושאלה": { forUser: "הושאלה לך", tone: "out" },
  "הוחזרה": { forUser: "הוחזרה", tone: "closed" },
  "נדחתה": { forUser: "נדחתה", tone: "declined" },
  "בוטלה": { forUser: "בוטלה", tone: "closed" },
};

/**
 * A small colored label with a request's status. forUser: the wording the
 * person sees ("אושרה – אפשר לאסוף מהספרייה"); otherwise the status itself.
 * A status typed by hand in the sheet that isn't on the list is shown as it is.
 */
function createStatusChip(status, forUser) {
  const info = REQUEST_STATUSES[status];
  const chip = document.createElement("span");
  chip.className = `status-chip tone-${info ? info.tone : "pending"}`;
  chip.textContent = info && forUser ? info.forUser : status;
  return chip;
}

/** An ISO time or "yyyy-mm-dd" -> "31.12.2026". "" if it can't be read. */
function formatTime(text) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(text || "")) return formatDay(text);
  const date = new Date(text);
  return isNaN(date) ? "" : date.toLocaleDateString("he-IL");
}
