/*
 * request.js - the "בקשת השאלה" page (request.html): asking the library to
 * lend books that the person types in themselves (they don't have to be on
 * the site's list), and seeing and cancelling your own requests.
 *
 * Talks to the server ONLY through api.js:
 *   requestLoan, getMyRequests, cancelLoanRequest, isDemoMode
 * Uses the helpers in common.js.
 *
 * PRIVACY: names and personal numbers are read from the form, sent to api.js
 * and then cleared. They are never printed, saved in the browser or shown.
 * While "הבקשות שלי" is open they are kept in memory only, for the cancel
 * buttons, and erased with "סיום".
 */

const MAX_BOOKS_PER_REQUEST = 5; // keep the same as Code.gs

document.addEventListener("DOMContentLoaded", () => {
  $("demo-banner").hidden = !isDemoMode();
  setUpRequestForm();
  setUpMyRequests();
});

// ---------------------------------------------------------------------------
// A new request
// ---------------------------------------------------------------------------

function setUpRequestForm() {
  clearErrorWhileTyping("request");
  $("request-form").addEventListener("submit", handleRequestSubmit);
  $("request-add-book").addEventListener("click", () => {
    addBookRow();
    bookRows().at(-1).querySelector(".request-book-title").focus();
  });
  $("request-cohort").addEventListener("change", () => {
    showFieldError($("request-cohort"), $("request-cohort-error"), "");
    showRequestDepartment();
  });
  $("request-department").addEventListener("change", () =>
    showFieldError($("request-department"), $("request-department-error"), ""));
  $("request-again").addEventListener("click", () => {
    resetRequestForm();
    bookRows()[0].querySelector(".request-book-title").focus();
  });
  resetRequestForm();
}

function bookRows() {
  return [...$("request-book-list").children];
}

/** Adds one "title + author" row to the list of requested books. */
function addBookRow() {
  const row = $("request-book-template").content.firstElementChild.cloneNode(true);
  row.querySelector(".request-book-remove").addEventListener("click", () => {
    const rows = bookRows();
    const index = rows.indexOf(row);
    row.remove();
    updateBookRows();
    // Keep the keyboard focus nearby.
    const next = bookRows()[Math.min(index, bookRows().length - 1)];
    next.querySelector(".request-book-title").focus();
  });
  row.addEventListener("input", () => {
    row.querySelector(".request-book-title").removeAttribute("aria-invalid");
    $("request-books-error").textContent = "";
  });
  $("request-book-list").append(row);
  updateBookRows();
}

/** Numbers the rows for screen readers, and shows "remove" / "add" only when they make sense. */
function updateBookRows() {
  const rows = bookRows();
  rows.forEach((row, index) => {
    const remove = row.querySelector(".request-book-remove");
    remove.hidden = rows.length === 1;
    remove.setAttribute("aria-label", `הסרת ספר ${index + 1}`);
    row.querySelector(".request-book-title").setAttribute("aria-label", `שם הספר ${index + 1}`);
    row.querySelector(".request-book-author").setAttribute("aria-label", `מחבר ספר ${index + 1} (לא חובה)`);
  });
  $("request-add-book").hidden = rows.length >= MAX_BOOKS_PER_REQUEST;
}

function showRequestDepartment() {
  const show = cohortNeedsDepartment($("request-cohort").value);
  $("request-department-field").hidden = !show;
  if (!show) {
    $("request-department").value = "";
    showFieldError($("request-department"), $("request-department-error"), "");
  }
}

/**
 * Reads the books, skipping empty rows. Returns {books, wrongInput}: wrongInput
 * is the input to focus when something is missing (and the error is shown), or null.
 */
function readRequestedBooks() {
  const books = [];
  let firstWrong = null;
  for (const row of bookRows()) {
    const title = row.querySelector(".request-book-title");
    const author = row.querySelector(".request-book-author");
    const book = { title: cleanName(title.value), author: cleanName(author.value) };
    if (!book.title && !book.author) continue;
    if (!book.title) {
      title.setAttribute("aria-invalid", "true");
      firstWrong = firstWrong || title;
      continue;
    }
    books.push(book);
  }
  const keys = books.map((book) => book.title.toLowerCase());
  let message = "";
  if (firstWrong) message = "יש לכתוב שם ספר לכל מחבר שהוזן.";
  else if (books.length === 0) message = "יש לכתוב את שם הספר המבוקש.";
  else if (new Set(keys).size !== keys.length) message = "אותו ספר מופיע פעמיים בבקשה.";
  $("request-books-error").textContent = message;
  if (!message) return { books, wrongInput: null };
  const wrongInput = firstWrong || bookRows()[0].querySelector(".request-book-title");
  wrongInput.setAttribute("aria-invalid", "true");
  return { books, wrongInput };
}

async function handleRequestSubmit(event) {
  event.preventDefault();
  showFormError($("request-error"), "");

  const { books, wrongInput } = readRequestedBooks();
  const identityOk = validateIdentityFields("request");
  const cohort = $("request-cohort");
  const department = $("request-department");
  const cohortOk = showFieldError(cohort, $("request-cohort-error"), cohort.value ? "" : "יש לבחור מחזור.");
  const departmentOk = !cohortNeedsDepartment(cohort.value) ||
    showFieldError(department, $("request-department-error"), department.value ? "" : "יש לבחור מחלקה.");

  // Focus the first wrong field, from the top of the form.
  if (wrongInput) wrongInput.focus();
  else if (identityOk && !cohortOk) cohort.focus();
  else if (identityOk && !departmentOk) department.focus();
  if (wrongInput || !identityOk || !cohortOk || !departmentOk) return;

  const button = $("request-submit");
  setBusy(button, true, "שולח…");
  const result = await requestLoan(cleanName($("request-name").value), cleanPersonalId($("request-id").value), {
    cohort: cohort.value,
    department: department.value,
    books,
    note: $("request-note").value.trim(),
  });
  setBusy(button, false);
  if (!result.ok) {
    showFormError($("request-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  showRequestSent(books);
}

function showRequestSent(books) {
  $("request-form").reset(); // forget the name and number right away
  $("request-success-list").replaceChildren(...books.map((book) => {
    const item = document.createElement("li");
    item.dir = "auto";
    item.textContent = book.author ? `${book.title} · ${book.author}` : book.title;
    return item;
  }));
  $("request-form").hidden = true;
  $("request-success").hidden = false;
  $("request-again").focus();
}

/** Back to an empty form with one book row. */
function resetRequestForm() {
  $("request-form").reset();
  $("request-book-list").replaceChildren();
  addBookRow();
  for (const field of ["name", "id", "cohort", "department"]) {
    showFieldError($(`request-${field}`), $(`request-${field}-error`), "");
  }
  $("request-books-error").textContent = "";
  showFormError($("request-error"), "");
  $("request-department-field").hidden = true;
  $("request-form").hidden = false;
  $("request-success").hidden = true;
}

// ---------------------------------------------------------------------------
// My requests
// ---------------------------------------------------------------------------

// The person's details, kept only while their list is shown (for "refresh" and "cancel").
let myRequestsIdentity = null;

function setUpMyRequests() {
  clearErrorWhileTyping("myreq");
  $("myreq-form").addEventListener("submit", handleMyRequestsSubmit);
  $("myreq-refresh").addEventListener("click", () => loadMyRequests($("myreq-refresh")));
  $("myreq-done").addEventListener("click", () => {
    resetMyRequests();
    $("myreq-name").focus();
  });
}

async function handleMyRequestsSubmit(event) {
  event.preventDefault();
  showFormError($("myreq-error"), "");
  if (!validateIdentityFields("myreq")) return;
  myRequestsIdentity = { name: cleanName($("myreq-name").value), id: cleanPersonalId($("myreq-id").value) };
  const shown = await loadMyRequests($("myreq-submit"));
  if (!shown) {
    myRequestsIdentity = null;
    return;
  }
  $("myreq-form").reset();
  $("myreq-form").hidden = true;
  $("myreq-results").hidden = false;
  $("my-requests-heading").focus();
}

/** Asks the server for the list and draws it. Returns true if it worked. */
async function loadMyRequests(button) {
  if (!myRequestsIdentity) return false;
  showFormError($("myreq-error"), "");
  setBusy(button, true, "טוען…");
  const result = await getMyRequests(myRequestsIdentity.name, myRequestsIdentity.id);
  setBusy(button, false);
  if (!result.ok) {
    showFormError($("myreq-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return false;
  }
  const requests = result.requests || [];
  $("myreq-list").replaceChildren(...requests.map(createMyRequestItem));
  $("myreq-empty").hidden = requests.length > 0;
  return true;
}

function createMyRequestItem(request) {
  const item = document.createElement("li");
  item.className = "myreq-item";

  const top = document.createElement("div");
  top.className = "myreq-top";
  const title = document.createElement("strong");
  title.dir = "auto";
  title.textContent = request.author ? `${request.title} · ${request.author}` : request.title;
  top.append(title, createStatusChip(request.status, true));
  item.append(top);

  const dates = document.createElement("p");
  dates.className = "loan-line loan-dates";
  dates.textContent = [`נשלחה ב-${formatTime(request.date)}`,
    request.updated ? `עודכנה ב-${formatTime(request.updated)}` : ""].filter(Boolean).join(" · ");
  item.append(dates);

  if (request.reply) {
    const reply = document.createElement("p");
    reply.className = "request-reply";
    reply.dir = "auto";
    reply.textContent = `תשובת הספרייה: ${request.reply}`;
    item.append(reply);
  }

  if (request.status === "ממתינה") {
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn-danger btn-small";
    cancel.textContent = "ביטול הבקשה";
    cancel.setAttribute("aria-label", `ביטול הבקשה לספר ${request.title}`);
    cancel.addEventListener("click", () => handleCancel(request, cancel));
    item.append(cancel);
  }
  return item;
}

async function handleCancel(request, button) {
  if (!myRequestsIdentity) return;
  if (!confirm(`לבטל את הבקשה לספר "${request.title}"?`)) return;
  showFormError($("myreq-error"), "");
  setBusy(button, true, "מבטל…");
  const result = await cancelLoanRequest(myRequestsIdentity.name, myRequestsIdentity.id, request.requestId);
  if (!result.ok) {
    setBusy(button, false);
    showFormError($("myreq-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  await loadMyRequests($("myreq-refresh"));
  $("my-requests-heading").focus();
}

/** Forget the person and go back to the empty form. */
function resetMyRequests() {
  myRequestsIdentity = null;
  $("myreq-form").reset();
  for (const field of ["name", "id"]) showFieldError($(`myreq-${field}`), $(`myreq-${field}-error`), "");
  showFormError($("myreq-error"), "");
  $("myreq-list").replaceChildren();
  $("myreq-form").hidden = false;
  $("myreq-results").hidden = true;
}
