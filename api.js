/*
 * api.js - ALL communication with the server lives in this file.
 *
 * The rest of the site only calls these functions:
 *   submitChoice(bookId, name, id, cohort, department) -> add a book to a person's choices.
 *                                      cohort/department are needed only on the first choice;
 *                                      without them the answer is {ok: false, needProfile: true}
 *   removeChoice(bookId, name, id)  -> remove a book from a person's choices
 *   getMyChoices(name, id)          -> the book ids a person chose, and the books lent to them now
 *                                      ({bookIds, loans: [{bookId, title, date, dueDate}]})
 *   getBookCounts()                 -> {bookId: number of people}, no personal details
 *   submitReview(bookId, name, id, rating, text, cohort) -> save (or replace) a person's review
 *   getReviews()                    -> {bookId: [{rating, text, date, name, cohort}]}, no personal numbers
 *   getSettings()                   -> {settings: {showCovers}} - public site settings
 *   requestLoan(name, id, request)  -> ask to borrow books: request = {cohort, department, books}.
 *                                      Each book is {title} (typed freely) or {bookId} (a book from the
 *                                      list: joins its waiting line). Answers {count, queued: [{bookId, title, queue}]}
 *   getMyRequests(name, id)         -> {requests: [{requestId, date, title, author, note, status, reply, updated,
 *                                        bookId, queue}]} - queue is the place in the book's line (0 = not in a line)
 *   cancelLoanRequest(name, id, requestId) -> cancel your own request while it's still waiting
 *   getCatalog()                    -> {addedBooks: [books added by admins, like books.json],
 *                                       availability: {bookId: {copies, onLoan, nextDue, waiting}}} - no names
 *   adminGetData(name, id, password)          -> ADMINS ONLY: {settings, choices: [{date, bookId, title, name, personalId, cohort, department}],
 *                                                addedBooks, requests: [{requestId, groupId, date, title, author, name, personalId,
 *                                                  cohort, department, note, status, reply, updated, updatedBy, bookId, queue}], loans: [{loanId, bookId, title, name, personalId, date, dueDate, returnedDate, lentBy}], availability}
 *   adminSaveSettings(name, id, password, settings) -> ADMINS ONLY: save settings, returns {settings}
 *   adminAddBook(name, id, password, book)    -> ADMINS ONLY: add a book ({title, author, subject, years, description, link, copies}), returns {book}
 *   adminRemoveBook(name, id, password, bookId) -> ADMINS ONLY: remove a book an admin added
 *   adminLend(name, id, password, loan)       -> ADMINS ONLY: lend a copy ({bookId, borrowerName, borrowerId, dueDate}),
 *                                                returns {loans, availability, requests}. The borrower's open requests
 *                                                for that book become "הושאלה" (they leave its waiting line)
 *   adminReturn(name, id, password, loanId)   -> ADMINS ONLY: mark a loan returned, returns {loans, availability}
 *   adminSetCopies(name, id, password, bookId, copies) -> ADMINS ONLY: set a book's number of copies, returns {loans, availability}
 *   adminSetRequestStatus(name, id, password, requestId, status, reply) -> ADMINS ONLY: answer a loan request, returns {requests}
 *   isDemoMode()                    -> true if no server is connected yet
 *
 * Every function returns a Promise of an object:
 *   {ok: true, ...}  or  {ok: false, error: "Hebrew message to show"}
 *
 * To switch to a different backend later, change only this file and keep
 * the same function names and the same kind of answers.
 *
 * PRIVACY: names and personal numbers are only sent to the server.
 * This file never logs them, never shows them and never saves them in the browser.
 * The one public exception: a review is published with its writer's name and
 * מחזור. Personal numbers are never published. Admins who log in to the
 * control panel see every choice with names and personal numbers.
 */

// Paste the Google Apps Script web app URL here (it ends with /exec).
// While it is empty, the site runs in DEMO MODE: choices are kept only in
// this browser tab's memory and disappear when the page reloads.
const API_URL = "https://script.google.com/macros/s/AKfycbyq46E3OfzIs8_MMKIadRmfA7kREEBaENMg3egSdkLfMyCxht2M_xYUXnN8DYGM9ohHZQ/exec";

const NETWORK_ERROR = "לא ניתן להתחבר לשרת. בדקו את החיבור לאינטרנט ונסו שוב.";

// ---------------------------------------------------------------------------
// Public functions
// ---------------------------------------------------------------------------

function isDemoMode() {
  return API_URL === "";
}

function submitChoice(bookId, name, id, cohort = "", department = "") {
  if (isDemoMode()) return demoServer.add(bookId, name, id, cohort, department);
  return postToServer({ action: "add", bookId, name, id, cohort, department });
}

function removeChoice(bookId, name, id) {
  if (isDemoMode()) return demoServer.remove(bookId, name, id);
  return postToServer({ action: "remove", bookId, name, id });
}

function getMyChoices(name, id) {
  if (isDemoMode()) return demoServer.mine(name, id);
  return postToServer({ action: "mine", name, id });
}

function getBookCounts() {
  if (isDemoMode()) return demoServer.counts();
  return getFromServer("counts");
}

function submitReview(bookId, name, id, rating, text, cohort) {
  if (isDemoMode()) return demoServer.review(bookId, name, id, rating, text, cohort);
  return postToServer({ action: "review", bookId, name, id, rating, text, cohort });
}

function getReviews() {
  if (isDemoMode()) return demoServer.reviews();
  return getFromServer("reviews");
}

function getSettings() {
  if (isDemoMode()) return demoServer.settings();
  return getFromServer("settings");
}

function adminGetData(name, id, password) {
  if (isDemoMode()) return demoServer.admin(name, id, password);
  return postToServer({ action: "admin", name, id, password });
}

function adminSaveSettings(name, id, password, settings) {
  if (isDemoMode()) return demoServer.adminSettings(name, id, password, settings);
  return postToServer({ action: "adminSettings", name, id, password, settings });
}

function requestLoan(name, id, request) {
  if (isDemoMode()) return demoServer.requestLoan(name, id, request);
  return postToServer({ action: "requestLoan", name, id, ...request });
}

function getMyRequests(name, id) {
  if (isDemoMode()) return demoServer.myRequests(name, id);
  return postToServer({ action: "myRequests", name, id });
}

function cancelLoanRequest(name, id, requestId) {
  if (isDemoMode()) return demoServer.cancelRequest(name, id, requestId);
  return postToServer({ action: "cancelRequest", name, id, requestId });
}

function adminSetRequestStatus(name, id, password, requestId, status, reply) {
  if (isDemoMode()) return demoServer.adminSetRequestStatus(name, id, password, requestId, status, reply);
  return postToServer({ action: "adminRequestStatus", name, id, password, requestId, status, reply });
}

function getCatalog() {
  if (isDemoMode()) return demoServer.catalog();
  return getFromServer("catalog");
}

function adminAddBook(name, id, password, book) {
  if (isDemoMode()) return demoServer.adminAddBook(name, id, password, book);
  return postToServer({ action: "adminAddBook", name, id, password, book });
}

function adminRemoveBook(name, id, password, bookId) {
  if (isDemoMode()) return demoServer.adminRemoveBook(name, id, password, bookId);
  return postToServer({ action: "adminRemoveBook", name, id, password, bookId });
}

function adminLend(name, id, password, loan) {
  if (isDemoMode()) return demoServer.adminLend(name, id, password, loan);
  return postToServer({ action: "adminLend", name, id, password, ...loan });
}

function adminReturn(name, id, password, loanId) {
  if (isDemoMode()) return demoServer.adminReturn(name, id, password, loanId);
  return postToServer({ action: "adminReturn", name, id, password, loanId });
}

function adminSetCopies(name, id, password, bookId, copies) {
  if (isDemoMode()) return demoServer.adminSetCopies(name, id, password, bookId, copies);
  return postToServer({ action: "adminSetCopies", name, id, password, bookId, copies });
}

// ---------------------------------------------------------------------------
// Talking to Google Apps Script
// ---------------------------------------------------------------------------

/** Asks the server for public information (never personal details). */
async function getFromServer(action) {
  try {
    const response = await fetch(`${API_URL}?action=${action}`);
    return await response.json();
  } catch (error) {
    return { ok: false, error: NETWORK_ERROR };
  }
}

/*
 * Sends data to the server with POST.
 * We send it as "text/plain" on purpose: Apps Script can't answer the extra
 * "may I send JSON?" check (CORS preflight) that browsers do for "application/json".
 */
async function postToServer(data) {
  try {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(data),
    });
    return await response.json();
  } catch (error) {
    return { ok: false, error: NETWORK_ERROR };
  }
}

// ---------------------------------------------------------------------------
// Demo server (used only while API_URL is empty)
// It follows the same rules as apps-script/Code.gs, so you can try the site
// before the real server exists. Everything is lost when the page reloads.
// Demo admin: name "מנהל הדגמה", personal number 1234567, password "admin".
// ---------------------------------------------------------------------------

const demoServer = (() => {
  const people = new Map(); // personal id -> {name, cohort, department, bookIds: Map(bookId -> date chosen)}
  const reviewers = new Map(); // personal id -> {name, byBook: Map(bookId -> review)}
  const settings = { showCovers: false };
  const addedBooks = []; // books added in the control panel
  const loans = [];      // [{loanId, bookId, title, name, personalId, date, dueDate, returnedDate, lentBy}]
  const copies = new Map(); // bookId -> number of copies set in the panel (else books.json, else 0)
  let lastAddedId = 1000;
  const requests = []; // loan requests, one per book, like the "בקשות השאלה" tab
  const REQUEST_STATUSES = ["ממתינה", "אושרה", "הושאלה", "הוחזרה", "נדחתה", "בוטלה"];
  const newId = () => Math.random().toString(16).slice(2, 10);
  const titleKey = (title) => String(title).toLowerCase().replace(/[^0-9a-zא-ת]+/g, " ").trim();
  const DEMO_ADMIN = { name: "מנהל הדגמה", id: "1234567", password: "admin" };
  const COHORTS = ['כ', 'כ"א', 'כ"ב', 'סגל'];
  const DEPARTMENTS = ["1", "2", "3"];
  const needsDepartment = (cohort) => cohort !== "סגל";

  // Wait a little, like a real network request would.
  const answer = (result) => new Promise((resolve) => setTimeout(() => resolve(result), 300));
  const cleanName = (name) => String(name).replace(/\s+/g, " ").trim();
  const isAdmin = (name, id, password) =>
    cleanName(name) === DEMO_ADMIN.name && id === DEMO_ADMIN.id && password === DEMO_ADMIN.password;
  const notAdmin = () => answer({ ok: false, error: "פרטי הכניסה שגויים, או שאין לך הרשאת מנהל." });
  const todayText = () => new Date().toLocaleDateString("en-CA"); // yyyy-mm-dd, local time
  const copiesOf = (bookId) => {
    if (copies.has(String(bookId))) return copies.get(String(bookId));
    const book = typeof allBooks !== "undefined" && allBooks.find((b) => String(b.id) === String(bookId));
    return (book && book.copies) || 0;
  };
  // The demo doesn't know books.json, so it trusts the title the page shows.
  const titleOf = (bookId) => {
    const book = typeof allBooks !== "undefined" && allBooks.find((b) => String(b.id) === String(bookId));
    return book ? book.title : "";
  };

  function availability() {
    const result = {};
    for (const book of (typeof allBooks !== "undefined" ? allBooks : [])) {
      result[book.id] = { copies: copiesOf(book.id), onLoan: 0, nextDue: "", waiting: 0 };
    }
    for (const loan of loans) {
      const entry = result[loan.bookId];
      if (!entry || loan.returnedDate) continue;
      entry.onLoan += 1;
      if (!entry.nextDue || loan.dueDate < entry.nextDue) entry.nextDue = loan.dueDate;
    }
    for (const row of requests) {
      if (result[row.bookId] && isOpen(row)) result[row.bookId].waiting += 1;
    }
    return result;
  }
  const isOpen = (row) => ["ממתינה", "אושרה"].includes(row.status);
  // Each book's waiting line: its open requests, oldest first. Adds row.queue (0 = not in a line).
  function withQueue(rows) {
    const lines = {};
    for (const row of requests) row.queue = 0;
    for (const row of requests) {
      if (row.bookId && isOpen(row)) row.queue = lines[row.bookId] = (lines[row.bookId] || 0) + 1;
    }
    return rows.map((row) => ({ ...row }));
  }
  const loansAnswer = () => answer({ ok: true, loans: loans.map((loan) => ({ ...loan })), availability: availability() });

  function checkPerson(name, id) {
    const person = people.get(id) || reviewers.get(id) || requests.find((row) => row.personalId === id);
    if (person && person.name !== cleanName(name)) {
      return "השם לא תואם לשם שנרשם עם המספר האישי הזה. יש להקליד את השם בדיוק כמו בפעם הראשונה.";
    }
    return "";
  }

  return {
    add(bookId, name, id, cohort, department) {
      const error = checkPerson(name, id);
      if (error) return answer({ ok: false, error });
      const person = people.get(id) || { name: cleanName(name), bookIds: new Map() };
      if (person.bookIds.has(bookId)) {
        return answer({ ok: false, error: 'כבר בחרת בספר הזה. הוא מופיע ב"הבחירות שלי".' });
      }
      if (!person.cohort) {
        if (!cohort) {
          return answer({ ok: false, needProfile: true, error: "זו הבחירה הראשונה שלך. יש לבחור מחזור ומחלקה." });
        }
        if (!COHORTS.includes(cohort)) return answer({ ok: false, needProfile: true, error: "יש לבחור מחזור." });
        if (needsDepartment(cohort) && !DEPARTMENTS.includes(department)) {
          return answer({ ok: false, needProfile: true, error: "יש לבחור מחלקה." });
        }
        person.cohort = cohort;
        person.department = needsDepartment(cohort) ? department : "";
      }
      person.bookIds.set(bookId, new Date().toISOString());
      people.set(id, person);
      return answer({ ok: true });
    },
    remove(bookId, name, id) {
      const error = checkPerson(name, id);
      if (error) return answer({ ok: false, error });
      const person = people.get(id);
      if (!person || !person.bookIds.delete(bookId)) {
        return answer({ ok: false, error: "הספר הזה לא נמצא בבחירות שלך." });
      }
      if (person.bookIds.size === 0) people.delete(id);
      return answer({ ok: true });
    },
    mine(name, id) {
      const error = checkPerson(name, id);
      if (error) return answer({ ok: false, error });
      const person = people.get(id);
      const myLoans = loans
        .filter((loan) => !loan.returnedDate && loan.personalId === id && loan.name === cleanName(name))
        .map(({ bookId, title, date, dueDate }) => ({ bookId: Number(bookId), title, date, dueDate }));
      return answer({ ok: true, bookIds: person ? [...person.bookIds.keys()] : [], loans: myLoans });
    },
    counts() {
      const counts = {};
      for (const person of people.values()) {
        for (const bookId of person.bookIds.keys()) counts[bookId] = (counts[bookId] || 0) + 1;
      }
      return answer({ ok: true, counts });
    },
    review(bookId, name, id, rating, text, cohort) {
      const error = checkPerson(name, id);
      if (error) return answer({ ok: false, error });
      if (![1, 2, 3, 4, 5].includes(rating)) {
        return answer({ ok: false, error: "יש לבחור דירוג של 1 עד 5 כוכבים." });
      }
      if (!['כ', 'כ"א', 'כ"ב', 'סגל'].includes(cohort)) {
        return answer({ ok: false, error: "יש לבחור מחזור." });
      }
      const reviewer = reviewers.get(id) || { name: cleanName(name), byBook: new Map() };
      const updated = reviewer.byBook.has(bookId);
      reviewer.byBook.set(bookId, {
        rating, text: text.trim(), date: new Date().toISOString(), name: reviewer.name, cohort,
      });
      reviewers.set(id, reviewer);
      return answer({ ok: true, updated });
    },
    reviews() {
      const all = [];
      for (const reviewer of reviewers.values()) {
        for (const [bookId, review] of reviewer.byBook) all.push({ bookId, review });
      }
      all.sort((a, b) => (a.review.date < b.review.date ? 1 : -1));
      const reviews = {};
      for (const { bookId, review } of all) (reviews[bookId] = reviews[bookId] || []).push(review);
      return answer({ ok: true, reviews });
    },
    settings() {
      return answer({ ok: true, settings: { ...settings } });
    },
    admin(name, id, password) {
      if (!isAdmin(name, id, password)) return notAdmin();
      const choices = [];
      for (const [personalId, person] of people) {
        for (const [bookId, date] of person.bookIds) {
          choices.push({ date, bookId, title: "", name: person.name, personalId,
            cohort: person.cohort, department: person.department });
        }
      }
      choices.sort((a, b) => (a.date < b.date ? 1 : -1));
      return answer({ ok: true, settings: { ...settings }, choices,
        addedBooks: addedBooks.map((book) => ({ ...book })), requests: withQueue(requests), loans: loans.map((loan) => ({ ...loan })), availability: availability() });
    },
    async adminSettings(name, id, password, newSettings) {
      const check = await this.admin(name, id, password);
      if (!check.ok) return check;
      if (typeof newSettings.showCovers === "boolean") settings.showCovers = newSettings.showCovers;
      return { ok: true, settings: { ...settings } };
    },
    requestLoan(name, id, { cohort, department, books, note }) {
      const error = checkPerson(name, id);
      if (error) return answer({ ok: false, error });
      if (!COHORTS.includes(cohort)) return answer({ ok: false, error: "יש לבחור מחזור." });
      if (needsDepartment(cohort) && !DEPARTMENTS.includes(department)) return answer({ ok: false, error: "יש לבחור מחלקה." });
      const list = (books || []).map((book) => {
        const bookId = String(book.bookId || "");
        return { bookId, title: bookId ? titleOf(bookId) : cleanName(book.title || ""), author: cleanName(book.author || "") };
      }).filter((book) => book.bookId || book.title || book.author);
      if (list.length === 0) return answer({ ok: false, error: "יש לכתוב את שם הספר המבוקש." });
      if (list.length > 5) return answer({ ok: false, error: "אפשר לבקש עד 5 ספרים בבקשה אחת." });
      if (list.some((book) => book.bookId && !book.title)) {
        return answer({ ok: false, error: "אחד הספרים כבר לא נמצא ברשימה. רעננו את הדף ונסו שוב." });
      }
      if (list.some((book) => !book.title)) return answer({ ok: false, error: "יש לכתוב את שם הספר." });
      const keys = list.map((book) => titleKey(book.title));
      if (new Set(keys).size !== keys.length) return answer({ ok: false, error: "אותו ספר מופיע פעמיים בבקשה." });
      const open = requests.filter((row) => row.personalId === id && ["ממתינה", "אושרה"].includes(row.status));
      const repeated = list.find((book) => open.some((row) => titleKey(row.title) === titleKey(book.title)));
      if (repeated) {
        return answer({ ok: false, error: `כבר ביקשת את "${repeated.title}" והבקשה עוד פתוחה. אפשר לראות אותה ב"הבקשות שלי".` });
      }
      const myLoan = list.find((book) => book.bookId &&
        loans.some((loan) => loan.bookId === book.bookId && loan.personalId === id && !loan.returnedDate));
      if (myLoan) return answer({ ok: false, error: `הספר "${myLoan.title}" מושאל לך כרגע.` });
      const groupId = newId().slice(0, 6);
      const date = new Date().toISOString();
      for (const book of list) {
        requests.push({ requestId: newId(), groupId, date, title: book.title, author: book.author,
          name: cleanName(name), personalId: id, cohort, department: needsDepartment(cohort) ? department : "",
          note: String(note || "").trim(), status: "ממתינה", reply: "", updated: "", updatedBy: "", bookId: book.bookId });
      }
      const added = withQueue(requests.slice(-list.length));
      const queued = added.filter((row) => row.bookId).map(({ bookId, title, queue }) => ({ bookId, title, queue }));
      return answer({ ok: true, count: list.length, queued });
    },
    myRequests(name, id) {
      const error = checkPerson(name, id);
      if (error) return answer({ ok: false, error });
      const mine = withQueue(requests).filter((row) => row.personalId === id)
        .sort((a, b) => (a.date < b.date ? 1 : -1))
        .map(({ requestId, date, title, author, note, status, reply, updated, bookId, queue }) =>
          ({ requestId, date, title, author, note, status, reply, updated, bookId, queue }));
      return answer({ ok: true, requests: mine });
    },
    cancelRequest(name, id, requestId) {
      const error = checkPerson(name, id);
      if (error) return answer({ ok: false, error });
      const row = requests.find((r) => r.personalId === id && r.requestId === requestId);
      if (!row) return answer({ ok: false, error: "הבקשה לא נמצאה. רעננו את הדף ונסו שוב." });
      if (row.status !== "ממתינה") return answer({ ok: false, error: `אפשר לבטל רק בקשה שממתינה. הבקשה הזו כבר ${row.status}.` });
      Object.assign(row, { status: "בוטלה", updated: todayText(), updatedBy: row.name });
      return answer({ ok: true });
    },
    adminSetRequestStatus(name, id, password, requestId, status, reply) {
      if (!isAdmin(name, id, password)) return notAdmin();
      if (!REQUEST_STATUSES.includes(status)) return answer({ ok: false, error: "סטטוס לא מוכר." });
      const row = requests.find((r) => r.requestId === requestId);
      if (!row) return answer({ ok: false, error: 'הבקשה לא נמצאה. לחצו על "רענון" ונסו שוב.' });
      Object.assign(row, { status, reply: String(reply || "").trim(), updated: todayText(), updatedBy: DEMO_ADMIN.name });
      return answer({ ok: true, requests: withQueue(requests) });
    },
    catalog() {
      return answer({ ok: true, addedBooks: addedBooks.map((book) => ({ ...book })), availability: availability() });
    },
    adminAddBook(name, id, password, input) {
      if (!isAdmin(name, id, password)) return notAdmin();
      const title = cleanName(input.title || "");
      const subject = cleanName(input.subject || "");
      const years = [...new Set((input.years || []).map(Number))].filter((y) => [1, 2, 3].includes(y)).sort();
      const link = String(input.link || "").trim();
      const count = Number(input.copies);
      if (!title) return answer({ ok: false, error: "יש להזין את שם הספר." });
      if (!subject) return answer({ ok: false, error: "יש להזין מקצוע." });
      if (years.length === 0) return answer({ ok: false, error: "יש לסמן לפחות שנה אחת." });
      if (link && !/^https?:\/\/\S+$/i.test(link)) return answer({ ok: false, error: "הקישור צריך להתחיל ב-https://" });
      if (!Number.isInteger(count) || count < 0 || count > 99) {
        return answer({ ok: false, error: "מספר העותקים צריך להיות מספר שלם בין 0 ל-99." });
      }
      if (typeof allBooks !== "undefined" && allBooks.some((b) => b.title.trim().toLowerCase() === title.toLowerCase())) {
        return answer({ ok: false, error: "ספר בשם הזה כבר קיים ברשימה." });
      }
      lastAddedId += 1;
      const book = { id: lastAddedId, title, author: cleanName(input.author || ""), subject, years,
        description: String(input.description || "").trim(), link, cover: "", added: true };
      addedBooks.push(book);
      copies.set(String(book.id), count);
      return answer({ ok: true, book: { ...book } });
    },
    adminRemoveBook(name, id, password, bookId) {
      if (!isAdmin(name, id, password)) return notAdmin();
      const index = addedBooks.findIndex((book) => book.id === Number(bookId));
      if (index === -1) return answer({ ok: false, error: "את הספר הזה אפשר להסיר רק מקובץ האקסל (books.xlsx)." });
      if (loans.some((loan) => loan.bookId === String(bookId) && !loan.returnedDate)) {
        return answer({ ok: false, error: "יש עותק מושאל של הספר הזה. סמנו קודם שהוחזר." });
      }
      addedBooks.splice(index, 1);
      return answer({ ok: true });
    },
    adminLend(name, id, password, { bookId, borrowerName, borrowerId, dueDate }) {
      if (!isAdmin(name, id, password)) return notAdmin();
      bookId = String(bookId);
      const title = titleOf(bookId);
      if (!title) return answer({ ok: false, error: "הספר לא נמצא ברשימה. רעננו את הדף ונסו שוב." });
      borrowerName = cleanName(borrowerName || "");
      if (borrowerName.split(" ").length < 2) return answer({ ok: false, error: "פרטי השואל: יש להזין שם פרטי ושם משפחה." });
      if (!/^\d{7}$/.test(borrowerId)) return answer({ ok: false, error: "פרטי השואל: מספר אישי צריך להכיל בדיוק 7 ספרות." });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate || "")) return answer({ ok: false, error: "יש לבחור תאריך החזרה." });
      if (dueDate < todayText()) return answer({ ok: false, error: "תאריך ההחזרה כבר עבר." });
      const known = people.get(borrowerId) || reviewers.get(borrowerId);
      if (known && known.name !== borrowerName) {
        return answer({ ok: false, error: `המספר האישי הזה רשום באתר בשם "${known.name}". יש להקליד את השם כך.` });
      }
      const active = loans.filter((loan) => loan.bookId === bookId && !loan.returnedDate);
      if (active.some((loan) => loan.personalId === borrowerId)) {
        return answer({ ok: false, error: "עותק של הספר הזה כבר מושאל לאדם הזה." });
      }
      if (active.length >= copiesOf(bookId)) {
        return answer({ ok: false, error: copiesOf(bookId) === 0
          ? "לספרייה אין עותק של הספר הזה. אפשר לשנות את מספר העותקים."
          : "כל העותקים של הספר הזה מושאלים כרגע." });
      }
      loans.push({ loanId: Math.random().toString(16).slice(2, 10), bookId, title, name: borrowerName,
        personalId: borrowerId, date: todayText(), dueDate, returnedDate: "", lentBy: DEMO_ADMIN.name });
      // The borrower got the book, so their place in its waiting line is done.
      for (const row of requests) {
        if (row.bookId === bookId && row.personalId === borrowerId && isOpen(row)) {
          Object.assign(row, { status: "הושאלה", updated: todayText(), updatedBy: DEMO_ADMIN.name });
        }
      }
      return answer({ ok: true, loans: loans.map((loan) => ({ ...loan })), availability: availability(), requests: withQueue(requests) });
    },
    adminReturn(name, id, password, loanId) {
      if (!isAdmin(name, id, password)) return notAdmin();
      const loan = loans.find((row) => row.loanId === loanId);
      if (!loan) return answer({ ok: false, error: 'ההשאלה לא נמצאה. לחצו על "רענון" ונסו שוב.' });
      if (!loan.returnedDate) loan.returnedDate = todayText();
      return loansAnswer();
    },
    adminSetCopies(name, id, password, bookId, count) {
      if (!isAdmin(name, id, password)) return notAdmin();
      if (!titleOf(bookId)) return answer({ ok: false, error: "הספר לא נמצא ברשימה. רעננו את הדף ונסו שוב." });
      if (!Number.isInteger(count) || count < 0 || count > 99) {
        return answer({ ok: false, error: "מספר העותקים צריך להיות מספר שלם בין 0 ל-99." });
      }
      copies.set(String(bookId), count);
      return loansAnswer();
    },
  };
})();
