/**
 * Code.gs - the server for "ספריית המודיעין".
 *
 * It runs on Google Apps Script, attached to a Google Sheet.
 * Every choice is saved as one row in the sheet tab "בחירות".
 *
 * The website talks to this script in two ways:
 *   GET  ...?action=counts       -> how many people chose each book (no names, no IDs)
 *   GET  ...?action=reviews      -> each book's reviews with the writer's name and מחזור (never personal numbers)
 *   POST {action: "review", ...} -> save a person's rating and review of a book
 *   POST {action: "add", ...}    -> add a book to a person's choices
 *   POST {action: "remove", ...} -> remove a book from a person's choices
 *   POST {action: "mine", ...}   -> list the book ids a person chose
 *   GET  ...?action=settings     -> the site settings (for now: show book covers or not)
 *   GET  ...?action=catalog      -> books added by admins, how many copies of each book are free,
 *                                   and how many people wait in line for each (no names)
 *   POST {action: "requestLoan", ...}   -> ask the library to lend books (titles typed freely, or a
 *                                          book from the list by its id: that joins its waiting line)
 *   POST {action: "myRequests", ...}    -> a person's loan requests and their status
 *   POST {action: "cancelRequest", ...} -> cancel one of your own requests that is still waiting
 *   POST {action: "admin", ...}         -> ADMINS ONLY: every choice and loan, with names and personal numbers
 *   POST {action: "adminSettings", ...} -> ADMINS ONLY: change the site settings
 *   POST {action: "adminAddBook", ...}    -> ADMINS ONLY: add a book to the site
 *   POST {action: "adminRemoveBook", ...} -> ADMINS ONLY: remove a book that an admin added
 *   POST {action: "adminLend", ...}       -> ADMINS ONLY: lend a copy of a book to someone
 *   POST {action: "adminReturn", ...}     -> ADMINS ONLY: mark a loan as returned
 *   POST {action: "adminSetCopies", ...}  -> ADMINS ONLY: set how many copies of a book the library has
 *   POST {action: "adminRequestStatus", ...} -> ADMINS ONLY: change a loan request's status and reply
 *
 * Books come from two places: Books.gs (made by convert.py from books.xlsx)
 * and the "ספרים שנוספו" tab (books admins added on the site, ids from 1001).
 * Loans are saved in the "השאלות" tab and copy counts in the "עותקים" tab.
 * Loan requests are saved in the "בקשות השאלה" tab, one row per book. A request
 * for a book from the list (it has a מספר ספר) is a place in that book's waiting
 * line (תור): the open requests for a book, oldest first.
 * All these tabs can also be read and edited by hand in the sheet.
 *
 * Admins are listed in the sheet tab "מנהלים" (full name, personal number,
 * password). Run setUpAdminTabs() once from the editor to create it.
 *
 * The rules are checked HERE, on the server, so nobody can skip them
 * by changing the website code in their browser:
 *   - the name and the personal number (מספר אישי) must be valid
 *   - the book id must exist (see Books.gs, created by convert.py)
 *   - the same person can't choose the same book twice
 *   - a personal number always belongs to the same name
 *   - optional: a maximum number of books per person
 *   - a person's first choice must include their מחזור, and a מחלקה too
 *     (except סגל). Later choices reuse them.
 *
 * Every answer is JSON: {ok: true, ...} or {ok: false, error: "Hebrew message"}.
 */

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

var SHEET_NAME = 'בחירות';         // the sheet tab where choices are saved
var MAX_BOOKS_PER_PERSON = 0;      // 0 = no limit. For example 1 = one book per person.
var LOCK_WAIT_MS = 10000;          // how long to wait for other submissions to finish

// Column order in the sheet (1 = column A).
var HEADERS = ['זמן', 'מספר ספר', 'שם הספר', 'שם מלא', 'מספר אישי', 'מחזור', 'מחלקה'];
var COL_BOOK_ID = 2;
var COL_NAME = 4;
var COL_PERSONAL_ID = 5;
var COL_CHOICE_COHORT = 6;
var COL_CHOICE_DEPARTMENT = 7;

// The מחלקה options (keep the same as index.html and api.js).
// Every מחזור has these, except the ones in COHORTS_WITHOUT_DEPARTMENT.
var DEPARTMENTS = ['1', '2', '3'];
var COHORTS_WITHOUT_DEPARTMENT = ['סגל'];

// Reviews are saved in their own sheet tab. The first columns match the choices tab.
var REVIEWS_SHEET_NAME = 'ביקורות';
var MAX_REVIEW_LENGTH = 1000;      // characters
var COHORTS = ['כ', 'כ"א', 'כ"ב', 'סגל']; // the מחזור options (keep the same as index.html)
var REVIEW_HEADERS = ['זמן', 'מספר ספר', 'שם הספר', 'שם מלא', 'מספר אישי', 'דירוג', 'ביקורת', 'מחזור'];
var COL_TIME = 1;
var COL_RATING = 6;
var COL_REVIEW_TEXT = 7;
var COL_COHORT = 8;

// Admins: one row per admin. Only people in this tab can open the control panel.
var ADMINS_SHEET_NAME = 'מנהלים';
var ADMIN_HEADERS = ['שם מלא', 'מספר אישי', 'סיסמה'];
var MAX_ADMIN_FAILURES = 5;        // wrong logins in a row before a personal number is blocked
var ADMIN_BLOCK_SECONDS = 15 * 60; // how long it stays blocked

// Site settings that admins change from the control panel.
var SETTINGS_SHEET_NAME = 'הגדרות';
var SETTINGS_HEADERS = ['הגדרה', 'ערך'];
var SETTING_SHOW_COVERS = 'הצגת כריכות';

// Books that admins add on the site. Their ids start above ADDED_BOOK_FIRST_ID,
// far from the ids convert.py gives, so the two lists never share an id.
var ADDED_BOOKS_SHEET_NAME = 'ספרים שנוספו';
var ADDED_BOOK_HEADERS = ['מספר ספר', 'שם הספר', 'מחבר', 'מקצוע', 'שנים', 'תקציר', 'קישור', 'נוסף בתאריך', 'נוסף על ידי'];
var ADDED_BOOK_FIRST_ID = 1001;
var LAST_ADDED_ID_PROPERTY = 'lastAddedBookId'; // remembers ids of deleted books, so they are never reused

// Loans of physical copies. A loan is active until "הוחזר בתאריך" is filled in
// (on the site, or by typing anything in that cell in the sheet).
var LOANS_SHEET_NAME = 'השאלות';
var LOAN_HEADERS = ['מזהה', 'מספר ספר', 'שם הספר', 'שם מלא', 'מספר אישי', 'תאריך השאלה', 'להחזיר עד', 'הוחזר בתאריך', 'הושאל על ידי'];

// How many physical copies of each book the library has. A row in this tab
// (set in the control panel or typed by hand) wins; otherwise the number from
// books.xlsx (BOOK_COPIES in Books.gs); otherwise DEFAULT_COPIES.
// 0 = no physical copy (nothing to lend).
var COPIES_SHEET_NAME = 'עותקים';
var COPIES_HEADERS = ['מספר ספר', 'שם הספר', 'עותקים'];
var DEFAULT_COPIES = 0;
var MAX_COPIES = 99;

// Loan requests, one row per book. People type the books they want (they don't
// have to be on the site), or ask for a book from the list by its id (column
// "מספר ספר"): that is a place in the book's waiting line. A row's status moves
// from "ממתינה" on; admins change it in the control panel or by typing one of
// REQUEST_STATUSES in the sheet.
var REQUESTS_SHEET_NAME = 'בקשות השאלה';
var REQUEST_HEADERS = ['מזהה', 'מספר בקשה', 'זמן', 'שם הספר', 'מחבר', 'שם מלא', 'מספר אישי', 'מחזור', 'מחלקה',
  'הערה', 'סטטוס', 'תשובת הספרייה', 'עודכן בתאריך', 'עודכן על ידי', 'מספר ספר'];
var REQUEST_STATUS_COLUMN = 11;
var STATUS_PENDING = 'ממתינה';
var STATUS_APPROVED = 'אושרה';
var STATUS_LENT = 'הושאלה';
var STATUS_CANCELLED = 'בוטלה';
var REQUEST_STATUSES = [STATUS_PENDING, STATUS_APPROVED, STATUS_LENT, 'הוחזרה', 'נדחתה', STATUS_CANCELLED];
var MAX_BOOKS_PER_REQUEST = 5;
var MAX_OPEN_REQUESTS = 15;        // books a person may have waiting or approved at once
var MAX_REQUEST_NOTE_LENGTH = 500;
var MAX_REQUEST_REPLY_LENGTH = 500;

// ---------------------------------------------------------------------------
// Entry points (Google calls these automatically)
// ---------------------------------------------------------------------------

/** Handles GET requests. Only returns public numbers, never personal details. */
function doGet(e) {
  var action = e && e.parameter ? e.parameter.action : '';
  if (action === 'counts') {
    return jsonResponse({ ok: true, counts: countChoicesPerBook() });
  }
  if (action === 'reviews') {
    return jsonResponse({ ok: true, reviews: getPublicReviews() });
  }
  if (action === 'settings') {
    return jsonResponse({ ok: true, settings: readSettings() });
  }
  if (action === 'catalog') {
    return jsonResponse({ ok: true, addedBooks: readAddedBooks(), availability: getAvailability() });
  }
  return jsonResponse({ ok: false, error: 'בקשה לא מוכרת.' });
}

/** Handles POST requests (add / remove / mine / review). */
function doPost(e) {
  var request;
  try {
    request = JSON.parse(e.postData.contents);
  } catch (error) {
    return jsonResponse({ ok: false, error: 'הבקשה לא תקינה.' });
  }

  var name = normalizeName(request.name);
  var personalId = String(request.id || '').replace(/\s/g, '');

  // Check the person's details before anything else.
  var detailsError = getNameError(name) || getPersonalIdError(personalId);
  if (detailsError) {
    return jsonResponse({ ok: false, error: detailsError });
  }

  if (String(request.action).indexOf('admin') === 0) {
    var adminError = checkAdmin(name, personalId, request.password);
    if (adminError) return jsonResponse({ ok: false, error: adminError });
    return jsonResponse(handleAdminAction(request, name));
  }

  if (request.action === 'mine') {
    return jsonResponse(getChoicesOf(name, personalId));
  }
  if (request.action === 'requestLoan') {
    return jsonResponse(withLock(function () {
      return saveLoanRequest(name, personalId, request);
    }));
  }
  if (request.action === 'myRequests') {
    return jsonResponse(getRequestsOf(name, personalId));
  }
  if (request.action === 'cancelRequest') {
    return jsonResponse(withLock(function () {
      return cancelRequest(name, personalId, String(request.requestId || ''));
    }));
  }
  if (request.action === 'add' || request.action === 'remove' || request.action === 'review') {
    var bookId = String(request.bookId);
    if (!bookTitle(bookId)) {
      return jsonResponse({ ok: false, error: 'הספר לא נמצא ברשימה. רעננו את הדף ונסו שוב.' });
    }
    if (request.action === 'review') {
      var rating = Number(request.rating);
      var text = normalizeReviewText(request.text);
      var cohort = String(request.cohort || '');
      var reviewError = getRatingError(rating) || getReviewTextError(text) || getCohortError(cohort);
      if (reviewError) {
        return jsonResponse({ ok: false, error: reviewError });
      }
      return jsonResponse(withLock(function () {
        return saveReview(bookId, name, personalId, rating, text, cohort);
      }));
    }
    // Only one add/remove runs at a time, so two requests can't break the rules together.
    return jsonResponse(withLock(function () {
      return request.action === 'add'
        ? saveChoice(bookId, name, personalId, String(request.cohort || ''), String(request.department || ''))
        : deleteChoice(bookId, name, personalId);
    }));
  }
  return jsonResponse({ ok: false, error: 'בקשה לא מוכרת.' });
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/**
 * Saves a new choice, after checking all the rules.
 * cohort and department are needed only for a person's first choice.
 */
function saveChoice(bookId, name, personalId, cohort, department) {
  var rows = rowsOfPerson(personalId);

  var nameError = checkSameName(identityRows(personalId, rows), name);
  if (nameError) return { ok: false, error: nameError };

  var alreadyChosen = rows.some(function (row) { return row.bookId === bookId; });
  if (alreadyChosen) {
    return { ok: false, error: 'כבר בחרת בספר הזה. הוא מופיע ב"הבחירות שלי".' };
  }

  if (MAX_BOOKS_PER_PERSON > 0 && rows.length >= MAX_BOOKS_PER_PERSON) {
    return { ok: false, error: 'אפשר לבחור עד ' + MAX_BOOKS_PER_PERSON +
      ' ספרים. כדי לבחור ספר אחר, הסירו קודם ספר מ"הבחירות שלי".' };
  }

  var profile = profileOf(rows);
  if (!profile) {
    // First choice: the site must send the מחזור and מחלקה.
    if (!cohort) {
      return { ok: false, needProfile: true, error: 'זו הבחירה הראשונה שלך. יש לבחור מחזור ומחלקה.' };
    }
    var profileError = getCohortError(cohort) || getDepartmentError(cohort, department);
    if (profileError) return { ok: false, needProfile: true, error: profileError };
    profile = { cohort: cohort, department: needsDepartment(cohort) ? department : '' };
  }

  var sheet = getSheet();
  fillMissingHeaders(sheet, HEADERS);
  var newRow = nextFreeRow(sheet, 1);
  var range = sheet.getRange(newRow, 1, 1, HEADERS.length);
  range.setNumberFormat('@'); // save everything as text, so "0123456" keeps its leading 0
  range.setValues([[new Date().toISOString(), bookId, bookTitle(bookId), name, personalId,
    profile.cohort, profile.department]]);
  return { ok: true };
}

/** Deletes one choice of this person. */
function deleteChoice(bookId, name, personalId) {
  var rows = rowsOfPerson(personalId);

  var nameError = checkSameName(identityRows(personalId, rows), name);
  if (nameError) return { ok: false, error: nameError };

  var match = rows.filter(function (row) { return row.bookId === bookId; })[0];
  if (!match) {
    return { ok: false, error: 'הספר הזה לא נמצא בבחירות שלך.' };
  }
  getSheet().deleteRow(match.rowNumber);
  return { ok: true };
}

/**
 * Returns {cohort, department} from a person's earlier choices, or null if
 * none of them has a מחזור (a new person, or choices made before this was asked).
 */
function profileOf(rows) {
  var withCohort = rows.filter(function (row) { return row.cohort; })[0];
  return withCohort ? { cohort: withCohort.cohort, department: withCohort.department } : null;
}

/**
 * Returns the book ids that this person chose, and the books lent to them now.
 * A loan is shown only if it was saved with this exact name too, so a personal
 * number alone never reveals someone's loans.
 */
function getChoicesOf(name, personalId) {
  var rows = rowsOfPerson(personalId);
  var nameError = checkSameName(identityRows(personalId, rows), name);
  if (nameError) return { ok: false, error: nameError };
  var loans = readAllLoans()
    .filter(function (loan) { return !loan.returnedDate && loan.personalId === personalId && loan.name === name; })
    .map(function (loan) { return { bookId: Number(loan.bookId), title: loan.title, date: loan.date, dueDate: loan.dueDate }; });
  return { ok: true, bookIds: rows.map(function (row) { return Number(row.bookId); }), loans: loans };
}

/** Returns {bookId: numberOfPeople}. Contains no personal details. */
function countChoicesPerBook() {
  var counts = {};
  readAllRows().forEach(function (row) {
    counts[row.bookId] = (counts[row.bookId] || 0) + 1;
  });
  return counts;
}

/** Saves this person's review of a book. A second review replaces the first. */
function saveReview(bookId, name, personalId, rating, text, cohort) {
  var reviews = reviewsOfPerson(personalId);

  var nameError = checkSameName(identityRows(personalId, null, reviews), name);
  if (nameError) return { ok: false, error: nameError };

  var existing = reviews.filter(function (row) { return row.bookId === bookId; })[0];
  var sheet = getOrCreateSheet(REVIEWS_SHEET_NAME, REVIEW_HEADERS);
  var rowNumber = existing ? existing.rowNumber : nextFreeRow(sheet, 1);
  var range = sheet.getRange(rowNumber, 1, 1, REVIEW_HEADERS.length);
  range.setNumberFormat('@'); // text only, so a review starting with "=" is never run as a formula
  range.setValues([[new Date().toISOString(), bookId, bookTitle(bookId), name, personalId, String(rating), text, cohort]]);
  return { ok: true, updated: Boolean(existing) };
}

/**
 * Returns {bookId: [{rating, text, date, name, cohort}, ...]}, newest first.
 * Never includes personal numbers. Reviews with no מחזור were written when
 * reviews were promised to be anonymous, so their names stay hidden.
 */
function getPublicReviews() {
  var reviews = {};
  readAllReviews()
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; })
    .forEach(function (row) {
      if (!reviews[row.bookId]) reviews[row.bookId] = [];
      reviews[row.bookId].push({
        rating: row.rating,
        text: row.text,
        date: row.date,
        name: row.cohort ? row.name : '',
        cohort: row.cohort
      });
    });
  return reviews;
}

// ---------------------------------------------------------------------------
// Books: the list from Books.gs plus the books admins added
// ---------------------------------------------------------------------------

/** The title of a book id from either list, or '' if there is no such book. */
function bookTitle(bookId) {
  bookId = String(bookId);
  if (BOOK_TITLES.hasOwnProperty(bookId)) return BOOK_TITLES[bookId];
  var added = readAddedBooks().filter(function (book) { return String(book.id) === bookId; })[0];
  return added ? added.title : '';
}

/** Every valid book id (as text), from both lists. */
function allBookIds() {
  return Object.keys(BOOK_TITLES).concat(readAddedBooks().map(function (book) { return String(book.id); }));
}

/**
 * Reads the books admins added, in the same shape as books.json:
 * [{id, title, author, subject, years, description, link, cover, added: true}].
 * Rows with no number or no title (for example half-typed in the sheet) are skipped.
 */
function readAddedBooks() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ADDED_BOOKS_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, ADDED_BOOK_HEADERS.length).getDisplayValues()
    .map(function (cells, index) {
      var years = parseYears(cells[4]);
      return {
        rowNumber: index + 2,
        id: Number(cells[0]),
        title: String(cells[1]).trim(),
        author: String(cells[2]).trim(),
        subject: String(cells[3]).trim(),
        years: years.length ? years : [1, 2, 3],
        description: String(cells[5]).trim(),
        link: String(cells[6]).trim(),
        cover: '',
        added: true
      };
    })
    .filter(function (book) { return book.id >= ADDED_BOOK_FIRST_ID && book.title; })
    .map(function (book) { delete book.rowNumber; return book; });
}

/** "1,3", "שנה א' ו-ג'" or "כולם" -> a sorted list like [1, 3]. Unknown text -> []. */
function parseYears(text) {
  text = String(text);
  if (text.indexOf('כולם') !== -1 || text.indexOf('כל השנים') !== -1) return [1, 2, 3];
  var years = [];
  var add = function (year) { if (years.indexOf(year) === -1) years.push(year); };
  (text.match(/[1-3]/g) || []).forEach(function (digit) { add(Number(digit)); });
  (text.match(/[אבג](?=['׳])/g) || []).forEach(function (letter) { add({ 'א': 1, 'ב': 2, 'ג': 3 }[letter]); });
  return years.sort();
}

/** Same words, ignoring spaces, punctuation and letter case. Used to catch duplicate titles. */
function titleKey(title) {
  return String(title).toLowerCase().replace(/[^0-9a-zא-ת]+/g, ' ').trim();
}

/** Checks and saves a new book. Returns {ok, book} or {ok: false, error}. */
function addBook(input, adminName) {
  var book = {
    title: String(input.title || '').replace(/\s+/g, ' ').trim(),
    author: String(input.author || '').replace(/\s+/g, ' ').trim(),
    subject: String(input.subject || '').replace(/\s+/g, ' ').trim(),
    years: (Array.isArray(input.years) ? input.years : []).map(Number)
      .filter(function (year, i, all) { return [1, 2, 3].indexOf(year) !== -1 && all.indexOf(year) === i; })
      .sort(),
    description: String(input.description || '').replace(/\r\n?/g, '\n').trim(),
    link: String(input.link || '').trim()
  };
  var copies = Number(input.copies);
  var error =
    (!book.title ? 'יש להזין את שם הספר.' : '') ||
    (book.title.length > 200 ? 'שם הספר ארוך מדי.' : '') ||
    (book.author.length > 120 ? 'שם המחבר ארוך מדי.' : '') ||
    (!book.subject ? 'יש להזין מקצוע.' : '') ||
    (book.subject.length > 80 ? 'שם המקצוע ארוך מדי.' : '') ||
    (book.years.length === 0 ? 'יש לסמן לפחות שנה אחת.' : '') ||
    (book.description.length > 2000 ? 'התקציר ארוך מדי.' : '') ||
    (book.link && !/^https?:\/\/\S+$/i.test(book.link) ? 'הקישור צריך להתחיל ב-https://' : '') ||
    (book.link.length > 500 ? 'הקישור ארוך מדי.' : '') ||
    getCopiesError(copies);
  if (error) return { ok: false, error: error };

  var key = titleKey(book.title);
  var allTitles = Object.keys(BOOK_TITLES).map(function (id) { return BOOK_TITLES[id]; })
    .concat(readAddedBooks().map(function (added) { return added.title; }));
  if (allTitles.some(function (title) { return titleKey(title) === key; })) {
    return { ok: false, error: 'ספר בשם הזה כבר קיים ברשימה.' };
  }

  // A new id: above every id given so far, including ids of books that were deleted.
  var properties = PropertiesService.getScriptProperties();
  var lastId = Math.max(ADDED_BOOK_FIRST_ID - 1, Number(properties.getProperty(LAST_ADDED_ID_PROPERTY) || 0));
  var sheet = getOrCreateSheet(ADDED_BOOKS_SHEET_NAME, ADDED_BOOK_HEADERS);
  if (sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues().forEach(function (cells) {
      lastId = Math.max(lastId, Number(cells[0]) || 0);
    });
  }
  book.id = lastId + 1;
  properties.setProperty(LAST_ADDED_ID_PROPERTY, String(book.id));

  var range = sheet.getRange(nextFreeRow(sheet, 1), 1, 1, ADDED_BOOK_HEADERS.length);
  range.setNumberFormat('@'); // text only, so nothing typed is ever run as a formula
  range.setValues([[String(book.id), book.title, book.author, book.subject, book.years.join(','),
    book.description, book.link, today(), adminName]]);
  writeCopies(String(book.id), book.title, copies);

  book.cover = '';
  book.added = true;
  return { ok: true, book: book };
}

/** Deletes a book an admin added. Books from books.xlsx can't be deleted here. */
function removeAddedBook(bookId) {
  bookId = String(bookId);
  if (BOOK_TITLES.hasOwnProperty(bookId)) {
    return { ok: false, error: 'את הספר הזה אפשר להסיר רק מקובץ האקסל (books.xlsx).' };
  }
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ADDED_BOOKS_SHEET_NAME);
  var rowNumber = 0;
  if (sheet && sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues().forEach(function (cells, index) {
      if (String(cells[0]).trim() === bookId) rowNumber = index + 2;
    });
  }
  if (!rowNumber) return { ok: false, error: 'הספר לא נמצא. רעננו את הדף ונסו שוב.' };
  var onLoan = readAllLoans().some(function (loan) { return loan.bookId === bookId && !loan.returnedDate; });
  if (onLoan) return { ok: false, error: 'יש עותק מושאל של הספר הזה. סמנו קודם שהוחזר.' };
  sheet.deleteRow(rowNumber);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Loans and copies
// ---------------------------------------------------------------------------

/** Today's date as "yyyy-mm-dd", in the script's time zone. */
function today() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

/**
 * Turns a date typed in the sheet into "yyyy-mm-dd". Accepts "2026-12-31",
 * "31/12/2026" and "31.12.2026". Returns '' for anything else.
 */
function normalizeDate(text) {
  text = String(text || '').trim();
  var match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) return pad(match[1], 4) + '-' + pad(match[2], 2) + '-' + pad(match[3], 2);
  match = text.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4})$/);
  if (match) {
    var year = match[3].length === 2 ? '20' + match[3] : match[3];
    return pad(year, 4) + '-' + pad(match[2], 2) + '-' + pad(match[1], 2);
  }
  return '';
}

function pad(text, length) {
  return ('0000' + text).slice(-length);
}

/** Reads every loan: [{rowNumber, loanId, bookId, title, name, personalId, date, dueDate, returnedDate, lentBy}]. */
function readAllLoans() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LOANS_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, LOAN_HEADERS.length).getDisplayValues()
    .map(function (cells, index) {
      return {
        rowNumber: index + 2,
        loanId: String(cells[0]).trim(),
        bookId: String(cells[1]).trim(),
        title: String(cells[2]).trim(),
        name: normalizeName(cells[3]),
        personalId: String(cells[4]).replace(/\s/g, ''),
        date: normalizeDate(cells[5]) || String(cells[5]).trim(),
        dueDate: normalizeDate(cells[6]),
        // Anything typed here (a date, "כן", "v") means the book came back.
        returnedDate: String(cells[7]).trim(),
        lentBy: String(cells[8]).trim()
      };
    })
    .filter(function (loan) { return loan.bookId && loan.name; });
}

/** {bookId: number of copies} for every book that has a row in the copies tab. */
function readCopies() {
  var copies = {};
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(COPIES_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return copies;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getDisplayValues().forEach(function (cells) {
    var id = String(cells[0]).trim();
    var count = Number(String(cells[2]).trim());
    if (id && String(cells[2]).trim() !== '' && count >= 0) copies[id] = Math.floor(count);
  });
  return copies;
}

/** copies: from readCopies(). Then books.xlsx (Books.gs), then DEFAULT_COPIES. */
function copiesOf(copies, bookId) {
  if (copies.hasOwnProperty(bookId)) return copies[bookId];
  // typeof: an older Books.gs, pasted before this list existed, has no BOOK_COPIES.
  if (typeof BOOK_COPIES !== 'undefined' && BOOK_COPIES.hasOwnProperty(bookId)) return BOOK_COPIES[bookId];
  return DEFAULT_COPIES;
}

function getCopiesError(copies) {
  return (Math.floor(copies) !== copies || copies < 0 || copies > MAX_COPIES)
    ? 'מספר העותקים צריך להיות מספר שלם בין 0 ל-' + MAX_COPIES + '.' : '';
}

/** Saves the number of copies of one book, updating its row or adding a new one. */
function writeCopies(bookId, title, count) {
  var sheet = getOrCreateSheet(COPIES_SHEET_NAME, COPIES_HEADERS);
  var rowNumber = 0;
  if (sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues().forEach(function (cells, index) {
      if (String(cells[0]).trim() === bookId) rowNumber = index + 2;
    });
  }
  if (!rowNumber) rowNumber = nextFreeRow(sheet, 1);
  var range = sheet.getRange(rowNumber, 1, 1, 3);
  range.setNumberFormat('@');
  range.setValues([[bookId, title, String(count)]]);
}

/**
 * Public: {bookId: {copies, onLoan, nextDue, waiting}} for every book. No names.
 * nextDue is the earliest "return by" date of the copies that are out, and
 * waiting is how many people are in the book's waiting line.
 */
function getAvailability() {
  var copies = readCopies();
  var availability = {};
  allBookIds().forEach(function (id) {
    availability[id] = { copies: copiesOf(copies, id), onLoan: 0, nextDue: '', waiting: 0 };
  });
  readAllLoans().forEach(function (loan) {
    var entry = availability[loan.bookId];
    if (!entry || loan.returnedDate) return;
    entry.onLoan += 1;
    if (loan.dueDate && (!entry.nextDue || loan.dueDate < entry.nextDue)) entry.nextDue = loan.dueDate;
  });
  readAllRequests().forEach(function (row) {
    var entry = availability[row.bookId];
    if (entry && isOpenRequest(row)) entry.waiting += 1;
  });
  return availability;
}

/** Everything the control panel shows about loans. Run it inside withLock(). */
function loansForAdmin() {
  // Loans typed by hand in the sheet have no id yet; give them one, so the
  // control panel can mark them as returned.
  var missing = readAllLoans().filter(function (loan) { return !loan.loanId; });
  if (missing.length) {
    var sheet = getOrCreateSheet(LOANS_SHEET_NAME, LOAN_HEADERS);
    missing.forEach(function (loan) {
      sheet.getRange(loan.rowNumber, 1).setNumberFormat('@').setValue(Utilities.getUuid().slice(0, 8));
    });
  }
  var loans = readAllLoans().map(function (loan) {
    delete loan.rowNumber;
    return loan;
  });
  return { ok: true, loans: loans, availability: getAvailability() };
}

/** Lends one copy of a book, after checking that a copy is free. */
function lendBook(bookId, borrowerName, borrowerId, dueDate, adminName) {
  bookId = String(bookId);
  var title = bookTitle(bookId);
  if (!title) return { ok: false, error: 'הספר לא נמצא ברשימה. רעננו את הדף ונסו שוב.' };
  borrowerName = normalizeName(borrowerName);
  borrowerId = String(borrowerId || '').replace(/\s/g, '');
  var error = getNameError(borrowerName) || getPersonalIdError(borrowerId);
  if (error) return { ok: false, error: 'פרטי השואל: ' + error };
  dueDate = normalizeDate(dueDate);
  if (!dueDate) return { ok: false, error: 'יש לבחור תאריך החזרה.' };
  if (dueDate < today()) return { ok: false, error: 'תאריך ההחזרה כבר עבר.' };

  // The same personal number must always come with the same name, like on the rest of the site.
  var known = identityRows(borrowerId)[0];
  if (known && known.name !== borrowerName) {
    return { ok: false, error: 'המספר האישי הזה רשום באתר בשם "' + known.name + '". יש להקליד את השם כך.' };
  }

  var loans = readAllLoans();
  var active = loans.filter(function (loan) { return loan.bookId === bookId && !loan.returnedDate; });
  if (active.some(function (loan) { return loan.personalId === borrowerId; })) {
    return { ok: false, error: 'עותק של הספר הזה כבר מושאל לאדם הזה.' };
  }
  var copies = copiesOf(readCopies(), bookId);
  if (active.length >= copies) {
    return { ok: false, error: copies === 0
      ? 'לספרייה אין עותק של הספר הזה. אפשר לשנות את מספר העותקים.'
      : 'כל העותקים של הספר הזה מושאלים כרגע.' };
  }

  var sheet = getOrCreateSheet(LOANS_SHEET_NAME, LOAN_HEADERS);
  var range = sheet.getRange(nextFreeRow(sheet, 1), 1, 1, LOAN_HEADERS.length);
  range.setNumberFormat('@');
  range.setValues([[Utilities.getUuid().slice(0, 8), bookId, title, borrowerName, borrowerId,
    today(), dueDate, '', adminName]]);

  // The borrower got the book, so their place in its waiting line is done.
  readAllRequests().forEach(function (row) {
    if (row.bookId === bookId && row.personalId === borrowerId && isOpenRequest(row)) {
      writeRequestStatus(row, STATUS_LENT, row.reply, adminName);
    }
  });
  var result = loansForAdmin();
  result.requests = requestsForAdmin();
  return result;
}

/** Marks a loan as returned today. */
function returnLoan(loanId) {
  var loan = readAllLoans().filter(function (row) { return row.loanId && row.loanId === String(loanId); })[0];
  if (!loan) return { ok: false, error: 'ההשאלה לא נמצאה. לחצו על "רענון" ונסו שוב.' };
  if (!loan.returnedDate) {
    var cell = getOrCreateSheet(LOANS_SHEET_NAME, LOAN_HEADERS).getRange(loan.rowNumber, 8);
    cell.setNumberFormat('@');
    cell.setValue(today());
  }
  return loansForAdmin();
}

/** Sets how many copies of a book the library has. */
function setCopies(bookId, count) {
  bookId = String(bookId);
  var title = bookTitle(bookId);
  if (!title) return { ok: false, error: 'הספר לא נמצא ברשימה. רעננו את הדף ונסו שוב.' };
  count = Number(count);
  var error = getCopiesError(count);
  if (error) return { ok: false, error: error };
  writeCopies(bookId, title, count);
  return loansForAdmin();
}

// ---------------------------------------------------------------------------
// Loan requests (books typed by the person, or from the list) and waiting lines
// ---------------------------------------------------------------------------

/** Reads every request row. Rows with no title or name (half-typed in the sheet) are skipped. */
function readAllRequests() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(REQUESTS_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, REQUEST_HEADERS.length).getDisplayValues()
    .map(function (cells, index) {
      return {
        rowNumber: index + 2,
        requestId: String(cells[0]).trim(),
        groupId: String(cells[1]).trim(),
        date: String(cells[2]).trim(),
        title: String(cells[3]).trim(),
        author: String(cells[4]).trim(),
        name: normalizeName(cells[5]),
        personalId: String(cells[6]).replace(/\s/g, ''),
        cohort: String(cells[7]).trim(),
        department: String(cells[8]).trim(),
        note: String(cells[9]).trim(),
        status: String(cells[10]).trim() || STATUS_PENDING,
        reply: String(cells[11]).trim(),
        updated: String(cells[12]).trim(),
        updatedBy: String(cells[13]).trim(),
        bookId: String(cells[14]).trim()
      };
    })
    .filter(function (row) { return row.title && row.name; });
}

function requestsOfPerson(personalId) {
  return readAllRequests().filter(function (row) { return row.personalId === personalId; });
}

/**
 * Every row that ties a personal number to a name: choices, reviews and loan requests.
 * Pass rows already read (choices or reviews) to save reading them again.
 */
function identityRows(personalId, choiceRows, reviewRows) {
  return (choiceRows || rowsOfPerson(personalId))
    .concat(reviewRows || reviewsOfPerson(personalId), requestsOfPerson(personalId));
}

/** "Open" = still needs the library to do something, or the book is out. */
function isOpenRequest(row) {
  return row.status === STATUS_PENDING || row.status === STATUS_APPROVED;
}

/**
 * {requestId: place in line} for every open request of a book from the list.
 * Each book's line is its open requests, oldest first (1 = next in line).
 */
function queuePlaces(rows) {
  var lines = {};
  rows.filter(function (row) { return row.bookId && isOpenRequest(row); })
    .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.rowNumber - b.rowNumber; })
    .forEach(function (row) {
      lines[row.bookId] = (lines[row.bookId] || 0) + 1;
      row.queue = lines[row.bookId];
    });
  var places = {};
  rows.forEach(function (row) { if (row.queue) places[row.requestId] = row.queue; });
  return places;
}

/** Saves a new loan request: one row per book. */
function saveLoanRequest(name, personalId, input) {
  var nameError = checkSameName(identityRows(personalId), name);
  if (nameError) return { ok: false, error: nameError };

  var cohort = String(input.cohort || '');
  var department = String(input.department || '');
  var profileError = getCohortError(cohort) || getDepartmentError(cohort, department);
  if (profileError) return { ok: false, error: profileError };
  if (!needsDepartment(cohort)) department = '';

  var books = (Array.isArray(input.books) ? input.books : [])
    .map(function (book) {
      var bookId = String((book && book.bookId) || '').trim();
      return {
        bookId: bookId,
        // A book from the list is saved with its title from the list.
        title: bookId ? bookTitle(bookId) : String((book && book.title) || '').replace(/\s+/g, ' ').trim(),
        author: String((book && book.author) || '').replace(/\s+/g, ' ').trim()
      };
    })
    .filter(function (book) { return book.bookId || book.title || book.author; });
  if (books.length === 0) return { ok: false, error: 'יש לכתוב את שם הספר המבוקש.' };
  if (books.length > MAX_BOOKS_PER_REQUEST) {
    return { ok: false, error: 'אפשר לבקש עד ' + MAX_BOOKS_PER_REQUEST + ' ספרים בבקשה אחת.' };
  }
  for (var i = 0; i < books.length; i++) {
    if (books[i].bookId && !books[i].title) {
      return { ok: false, error: 'אחד הספרים כבר לא נמצא ברשימה. רעננו את הדף ונסו שוב.' };
    }
    if (!books[i].title) return { ok: false, error: 'יש לכתוב את שם הספר.' };
    if (books[i].title.length > 200) return { ok: false, error: 'שם הספר ארוך מדי.' };
    if (books[i].author.length > 120) return { ok: false, error: 'שם המחבר ארוך מדי.' };
  }
  var keys = books.map(function (book) { return titleKey(book.title); });
  if (keys.some(function (key, index) { return keys.indexOf(key) !== index; })) {
    return { ok: false, error: 'אותו ספר מופיע פעמיים בבקשה.' };
  }
  var note = normalizeReviewText(input.note);
  if (note.length > MAX_REQUEST_NOTE_LENGTH) return { ok: false, error: 'ההערה ארוכה מדי.' };

  var open = requestsOfPerson(personalId).filter(isOpenRequest);
  var repeated = books.filter(function (book) {
    return open.some(function (row) { return titleKey(row.title) === titleKey(book.title); });
  })[0];
  if (repeated) {
    return { ok: false, error: 'כבר ביקשת את "' + repeated.title + '" והבקשה עוד פתוחה. אפשר לראות אותה ב"הבקשות שלי".' };
  }
  var myLoan = books.filter(function (book) {
    return book.bookId && readAllLoans().some(function (loan) {
      return loan.bookId === book.bookId && loan.personalId === personalId && !loan.returnedDate;
    });
  })[0];
  if (myLoan) return { ok: false, error: 'הספר "' + myLoan.title + '" מושאל לך כרגע.' };
  if (open.length + books.length > MAX_OPEN_REQUESTS) {
    return { ok: false, error: 'יש לך כבר ' + open.length + ' בקשות פתוחות. אפשר לבקש עוד אחרי שהספרייה תטפל בהן.' };
  }

  var groupId = Utilities.getUuid().slice(0, 6);
  var time = new Date().toISOString();
  var values = books.map(function (book) {
    return [Utilities.getUuid().slice(0, 8), groupId, time, book.title, book.author, name, personalId,
      cohort, department, note, STATUS_PENDING, '', '', '', book.bookId];
  });
  var sheet = getOrCreateSheet(REQUESTS_SHEET_NAME, REQUEST_HEADERS);
  fillMissingHeaders(sheet, REQUEST_HEADERS); // tabs made before the "מספר ספר" column
  var range = sheet.getRange(nextFreeRow(sheet, values.length), 1, values.length, REQUEST_HEADERS.length);
  range.setNumberFormat('@'); // text only, so nothing typed is ever run as a formula
  range.setValues(values);
  var places = queuePlaces(readAllRequests());
  var queued = values.filter(function (row) { return row[14]; }).map(function (row) {
    return { bookId: row[14], title: row[3], queue: places[row[0]] || 0 };
  });
  return { ok: true, count: values.length, queued: queued };
}

/** The person's own requests, newest first. Only what they may see: no admin names. */
function getRequestsOf(name, personalId) {
  var nameError = checkSameName(identityRows(personalId), name);
  if (nameError) return { ok: false, error: nameError };
  var places = queuePlaces(readAllRequests());
  return {
    ok: true,
    requests: requestsOfPerson(personalId)
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; })
      .map(function (row) {
        return { requestId: row.requestId, date: row.date, title: row.title, author: row.author,
          note: row.note, status: row.status, reply: row.reply, updated: row.updated,
          bookId: row.bookId, queue: places[row.requestId] || 0 };
      })
  };
}

/** A person cancels one of their own requests, while it's still waiting. */
function cancelRequest(name, personalId, requestId) {
  var nameError = checkSameName(identityRows(personalId), name);
  if (nameError) return { ok: false, error: nameError };
  var row = requestsOfPerson(personalId).filter(function (r) { return r.requestId && r.requestId === requestId; })[0];
  if (!row) return { ok: false, error: 'הבקשה לא נמצאה. רעננו את הדף ונסו שוב.' };
  if (row.status !== STATUS_PENDING) {
    return { ok: false, error: 'אפשר לבטל רק בקשה שממתינה. הבקשה הזו כבר ' + row.status + '.' };
  }
  writeRequestStatus(row, STATUS_CANCELLED, row.reply, name);
  return { ok: true };
}

/** Writes a request's status and reply, with today's date and who changed it. */
function writeRequestStatus(row, status, reply, changedBy) {
  var sheet = getOrCreateSheet(REQUESTS_SHEET_NAME, REQUEST_HEADERS);
  var range = sheet.getRange(row.rowNumber, REQUEST_STATUS_COLUMN, 1, 4);
  range.setNumberFormat('@');
  range.setValues([[status, reply, today(), changedBy]]);
}

/** Every request, for the control panel. Rows typed by hand get an id first. Run inside withLock(). */
function requestsForAdmin() {
  var missing = readAllRequests().filter(function (row) { return !row.requestId; });
  if (missing.length) {
    var sheet = getOrCreateSheet(REQUESTS_SHEET_NAME, REQUEST_HEADERS);
    missing.forEach(function (row) {
      sheet.getRange(row.rowNumber, 1).setNumberFormat('@').setValue(Utilities.getUuid().slice(0, 8));
    });
  }
  var rows = readAllRequests();
  var places = queuePlaces(rows);
  return rows.map(function (row) {
    delete row.rowNumber;
    row.queue = places[row.requestId] || 0;
    return row;
  });
}

/** An admin changes a request's status and the reply the person sees. */
function setRequestStatus(requestId, status, reply, adminName) {
  status = String(status || '');
  reply = normalizeReviewText(reply);
  if (REQUEST_STATUSES.indexOf(status) === -1) return { ok: false, error: 'סטטוס לא מוכר.' };
  if (reply.length > MAX_REQUEST_REPLY_LENGTH) return { ok: false, error: 'התשובה ארוכה מדי.' };
  var row = readAllRequests().filter(function (r) { return r.requestId && r.requestId === String(requestId); })[0];
  if (!row) return { ok: false, error: 'הבקשה לא נמצאה. לחצו על "רענון" ונסו שוב.' };
  writeRequestStatus(row, status, reply, adminName);
  return { ok: true, requests: requestsForAdmin() };
}

// ---------------------------------------------------------------------------
// Admins and settings
// ---------------------------------------------------------------------------

/** Runs an admin request. checkAdmin() has already let this admin in. */
function handleAdminAction(request, adminName) {
  switch (request.action) {
    case 'admin':
      return withLock(function () {
        var data = loansForAdmin();
        if (!data.ok) return data;
        data.settings = readSettings();
        data.choices = getAllChoicesForAdmin();
        data.addedBooks = readAddedBooks();
        data.requests = requestsForAdmin();
        return data;
      });
    case 'adminSettings':
      return withLock(function () { return saveSettings(request.settings || {}); });
    case 'adminAddBook':
      return withLock(function () { return addBook(request.book || {}, adminName); });
    case 'adminRemoveBook':
      return withLock(function () { return removeAddedBook(request.bookId); });
    case 'adminLend':
      return withLock(function () {
        return lendBook(request.bookId, request.borrowerName, request.borrowerId, request.dueDate, adminName);
      });
    case 'adminReturn':
      return withLock(function () { return returnLoan(request.loanId); });
    case 'adminSetCopies':
      return withLock(function () { return setCopies(request.bookId, request.copies); });
    case 'adminRequestStatus':
      return withLock(function () {
        return setRequestStatus(request.requestId, request.status, request.reply, adminName);
      });
  }
  return { ok: false, error: 'בקשה לא מוכרת.' };
}

/**
 * Run this ONCE from the Apps Script editor (choose it in the list at the top,
 * then click Run). It creates the "מנהלים" and "הגדרות" tabs. Then type each
 * admin's full name, personal number and a password into "מנהלים".
 */
function setUpAdminTabs() {
  var admins = getOrCreateSheet(ADMINS_SHEET_NAME, ADMIN_HEADERS);
  admins.getRange('A:C').setNumberFormat('@'); // keeps leading zeros in personal numbers
  getOrCreateSheet(SETTINGS_SHEET_NAME, SETTINGS_HEADERS);
  // The library tabs are created by themselves when first used; creating them
  // here too lets the manager see them (and fill in copies) right away.
  getOrCreateSheet(LOANS_SHEET_NAME, LOAN_HEADERS).getRange('A:I').setNumberFormat('@');
  getOrCreateSheet(COPIES_SHEET_NAME, COPIES_HEADERS).getRange('A:C').setNumberFormat('@');
  getOrCreateSheet(ADDED_BOOKS_SHEET_NAME, ADDED_BOOK_HEADERS).getRange('A:I').setNumberFormat('@');
  getOrCreateSheet(REQUESTS_SHEET_NAME, REQUEST_HEADERS).getRange('A:O').setNumberFormat('@');
  Logger.log('Done. Add admins to the "' + ADMINS_SHEET_NAME + '" tab.');
}

/**
 * Returns '' if this person is an admin with the right password, or an error.
 * The error never says which detail was wrong, and after too many wrong tries
 * the personal number is blocked for a while, so passwords can't be guessed.
 */
function checkAdmin(name, personalId, password) {
  var cache = CacheService.getScriptCache();
  var failKey = 'admin-fail-' + personalId;
  var failures = Number(cache.get(failKey) || 0);
  if (failures >= MAX_ADMIN_FAILURES) {
    return 'יותר מדי ניסיונות כניסה שגויים. נסו שוב בעוד 15 דקות.';
  }
  password = String(password || '');
  var match = password && readAdmins().some(function (admin) {
    return admin.personalId === personalId && admin.name === name && admin.password === password;
  });
  if (!match) {
    cache.put(failKey, String(failures + 1), ADMIN_BLOCK_SECONDS);
    return 'פרטי הכניסה שגויים, או שאין לך הרשאת מנהל.';
  }
  cache.remove(failKey);
  return '';
}

/** Reads the admins tab as [{name, personalId, password}]. */
function readAdmins() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ADMINS_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, ADMIN_HEADERS.length).getDisplayValues()
    .map(function (cells) {
      var id = String(cells[1]).replace(/\s/g, '');
      // If the cell was typed as a number, the sheet drops leading zeros. Put them back.
      if (/^\d{1,6}$/.test(id)) id = ('0000000' + id).slice(-7);
      return { name: normalizeName(cells[0]), personalId: id, password: String(cells[2]) };
    })
    .filter(function (admin) { return admin.name && admin.personalId && admin.password; });
}

/** Every choice, newest first, for the admin control panel only. */
function getAllChoicesForAdmin() {
  var sheet = getSheet();
  if (sheet.getLastRow() < 2) return [];
  var choices = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.length).getDisplayValues()
    .map(function (cells) {
      return {
        date: String(cells[0]),
        bookId: Number(cells[COL_BOOK_ID - 1]),
        title: String(cells[2]),
        name: normalizeName(cells[COL_NAME - 1]),
        personalId: String(cells[COL_PERSONAL_ID - 1]),
        cohort: String(cells[COL_CHOICE_COHORT - 1]),
        department: String(cells[COL_CHOICE_DEPARTMENT - 1])
      };
    })
    .filter(function (choice) { return choice.name; });
  // Rows saved before מחזור was asked get it from the same person's newer rows.
  var profiles = {};
  choices.forEach(function (choice) {
    if (choice.cohort && !profiles[choice.personalId]) {
      profiles[choice.personalId] = { cohort: choice.cohort, department: choice.department };
    }
  });
  choices.forEach(function (choice) {
    var profile = profiles[choice.personalId];
    if (!choice.cohort && profile) {
      choice.cohort = profile.cohort;
      choice.department = profile.department;
    }
  });
  return choices.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
}

/** Returns the public site settings: {showCovers: true/false}. */
function readSettings() {
  var values = {};
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SETTINGS_SHEET_NAME);
  if (sheet && sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getDisplayValues().forEach(function (cells) {
      values[String(cells[0]).trim()] = String(cells[1]).trim();
    });
  }
  return { showCovers: isYes(values[SETTING_SHOW_COVERS]) };
}

/** "כן", "TRUE", "1" ... count as yes. Anything else (or empty) is no. */
function isYes(value) {
  return ['כן', 'true', '1', 'yes', 'v', '✓'].indexOf(String(value || '').toLowerCase()) !== -1;
}

/** Saves the settings an admin changed, and returns the new settings. */
function saveSettings(settings) {
  if (typeof settings.showCovers === 'boolean') {
    writeSetting(SETTING_SHOW_COVERS, settings.showCovers ? 'כן' : 'לא');
  }
  return { ok: true, settings: readSettings() };
}

/** Writes one setting, updating its row or adding a new one. */
function writeSetting(key, value) {
  var sheet = getOrCreateSheet(SETTINGS_SHEET_NAME, SETTINGS_HEADERS);
  var rowNumber = 0;
  if (sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues().forEach(function (cells, index) {
      if (String(cells[0]).trim() === key) rowNumber = index + 2;
    });
  }
  if (!rowNumber) rowNumber = nextFreeRow(sheet, 1);
  var range = sheet.getRange(rowNumber, 1, 1, 2);
  range.setNumberFormat('@');
  range.setValues([[key, value]]);
}

// ---------------------------------------------------------------------------
// Validation (the website checks the same things, but the server must too)
// ---------------------------------------------------------------------------

/** Removes extra spaces, so "  ישראל   ישראלי " becomes "ישראל ישראלי". */
function normalizeName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim();
}

/** Returns an error message, or '' if the name is OK. */
function getNameError(name) {
  if (!name) return 'יש להזין שם מלא.';
  if (name.length > 60) return 'השם ארוך מדי.';
  if (name.split(' ').length < 2) return 'יש להזין שם פרטי ושם משפחה.';
  if (!/^[א-תA-Za-z\s'"׳״.\-]+$/.test(name)) {
    return 'השם יכול להכיל אותיות בלבד.';
  }
  return '';
}

/** Returns an error message, or '' if the personal number is 7 digits. */
function getPersonalIdError(personalId) {
  if (!personalId) return 'יש להזין מספר אישי.';
  if (!/^\d+$/.test(personalId)) return 'המספר האישי יכול להכיל ספרות בלבד.';
  if (personalId.length !== 7) return 'מספר אישי צריך להכיל בדיוק 7 ספרות.';
  return '';
}

/** Returns the review text with unified line breaks and no spaces around it. */
function normalizeReviewText(text) {
  return String(text || '').replace(/\r\n?/g, '\n').trim();
}

/** Returns an error message, or '' if the rating is a whole number from 1 to 5. */
function getRatingError(rating) {
  return [1, 2, 3, 4, 5].indexOf(rating) === -1 ? 'יש לבחור דירוג של 1 עד 5 כוכבים.' : '';
}

/** Returns an error message, or '' if the review text is OK. It may be empty. */
function getReviewTextError(text) {
  return text.length > MAX_REVIEW_LENGTH ? 'הביקורת ארוכה מדי.' : '';
}

/** Returns an error message, or '' if the מחזור is one of the options. */
function getCohortError(cohort) {
  return COHORTS.indexOf(cohort) === -1 ? 'יש לבחור מחזור.' : '';
}

/** True if this מחזור is split into מחלקות. */
function needsDepartment(cohort) {
  return COHORTS_WITHOUT_DEPARTMENT.indexOf(cohort) === -1;
}

/** Returns an error message, or '' if the מחלקה fits the מחזור. */
function getDepartmentError(cohort, department) {
  if (!needsDepartment(cohort)) return '';
  return DEPARTMENTS.indexOf(department) === -1 ? 'יש לבחור מחלקה.' : '';
}

/**
 * A personal number must always come with the same name.
 * This stops someone from seeing or changing another person's choices
 * just by typing their personal number.
 */
function checkSameName(rows, name) {
  if (rows.length > 0 && rows[0].name !== name) {
    return 'השם לא תואם לשם שנרשם עם המספר האישי הזה. ' +
      'יש להקליד את השם בדיוק כמו בפעם הראשונה.';
  }
  return '';
}

// ---------------------------------------------------------------------------
// Sheet helpers
// ---------------------------------------------------------------------------

/** Returns the "בחירות" sheet tab, creating it (with headers) if needed. */
function getSheet() {
  return getOrCreateSheet(SHEET_NAME, HEADERS);
}

/** Returns a sheet tab by name, creating it (with headers) if needed. */
function getOrCreateSheet(sheetName, headers) {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(sheetName);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** Adds header names for columns that were added after the tab was created. */
function fillMissingHeaders(sheet, headers) {
  var range = sheet.getRange(1, 1, 1, headers.length);
  var current = range.getDisplayValues()[0];
  var changed = false;
  var filled = current.map(function (cell, index) {
    if (cell) return cell;
    changed = true;
    return headers[index];
  });
  if (changed) range.setValues([filled]);
}

/**
 * Returns the first empty row, adding rows if the tab is too short for `count`
 * more. Writing past the end of a tab fails, and imported tabs have no spare rows.
 */
function nextFreeRow(sheet, count) {
  var firstRow = sheet.getLastRow() + 1;
  var missing = firstRow + count - 1 - sheet.getMaxRows();
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
  return firstRow;
}

/** Reads every review row. Doesn't create the tab, so reading stays safe without the lock. */
function readAllReviews() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(REVIEWS_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, REVIEW_HEADERS.length).getDisplayValues();
  return values.map(function (cells, index) {
    return {
      rowNumber: index + 2,
      date: String(cells[COL_TIME - 1]),
      bookId: String(cells[COL_BOOK_ID - 1]),
      name: normalizeName(cells[COL_NAME - 1]),
      personalId: String(cells[COL_PERSONAL_ID - 1]),
      rating: Number(cells[COL_RATING - 1]),
      text: String(cells[COL_REVIEW_TEXT - 1]),
      cohort: String(cells[COL_COHORT - 1])
    };
  });
}

/** Returns only the reviews written with one personal number. */
function reviewsOfPerson(personalId) {
  return readAllReviews().filter(function (row) { return row.personalId === personalId; });
}

/** Reads every choice row as {rowNumber, bookId, name, personalId, cohort, department}. */
function readAllRows() {
  var sheet = getSheet();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var values = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getDisplayValues();
  return values.map(function (cells, index) {
    return {
      rowNumber: index + 2,
      bookId: String(cells[COL_BOOK_ID - 1]),
      name: normalizeName(cells[COL_NAME - 1]),
      personalId: String(cells[COL_PERSONAL_ID - 1]),
      cohort: String(cells[COL_CHOICE_COHORT - 1]),
      department: String(cells[COL_CHOICE_DEPARTMENT - 1])
    };
  });
}

/** Returns only the rows of one personal number. */
function rowsOfPerson(personalId) {
  return readAllRows().filter(function (row) { return row.personalId === personalId; });
}

/** Runs `work` while holding the lock, so only one change happens at a time. */
function withLock(work) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) {
    return { ok: false, error: 'השרת עמוס כרגע. נסו שוב בעוד רגע.' };
  }
  try {
    var result = work();
    SpreadsheetApp.flush(); // make sure the change is written before the lock is released
    return result;
  } finally {
    lock.releaseLock();
  }
}

/** Turns an object into a JSON answer for the website. */
function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
