/*
 * script.js - everything the page does: loading the books, filters, sorting,
 * the book cards and the pop-ups.
 *
 * Small helpers shared with request.html (validation, dates, the $ shortcut)
 * are in common.js, which loads before this file.
 *
 * Talking to the server happens ONLY through api.js:
 *   submitChoice, removeChoice, getMyChoices, getBookCounts,
 *   submitReview, getReviews, getSettings, getCatalog, adminGetData,
 *   adminSaveSettings, adminAddBook, adminRemoveBook, adminLend, adminReturn,
 *   adminSetCopies, adminSetRequestStatus, isDemoMode
 *
 * The books come from books.json, plus the books admins added in the control
 * panel (from getCatalog). Those have `added: true` and ids from 1001.
 *
 * PRIVACY: names and personal numbers are read from the form, sent to api.js
 * and then cleared. They are never printed to the console, shown on the page
 * or saved in the browser. The one exception: a review is shown with its
 * writer's name and מחזור. Personal numbers are never shown, except to a
 * logged-in admin in the control panel. The admin's details are kept only
 * while the panel is open.
 */

// ---------------------------------------------------------------------------
// Settings and page state
// ---------------------------------------------------------------------------

const BOOKS_FILE = "books.json";
const YEAR_LABELS = { 1: "שנה א'", 2: "שנה ב'", 3: "שנה ג'" };
const MAX_PERSON_ICONS = 5; // how many little person icons to show on a card
const MAX_STARS = 5;
const LOAN_DAYS = 14;         // the default loan length in the control panel

// Compares Hebrew (and English) text the way a Hebrew reader expects.
const hebrewCollator = new Intl.Collator("he", { sensitivity: "base", numeric: true });

let allBooks = [];      // every book from books.json
let bookCounts = {};    // {bookId: how many people chose it}
let currentBook = null; // the book whose "choose" pop-up is open
let bookReviews = {};   // {bookId: [{rating, text, date, name, cohort}], newest first}
let reviewsLoaded = false; // false until the reviews arrive from the server
let reviewBook = null;  // the book whose reviews pop-up is open
let showCovers = false; // admins turn covers on or off in the control panel
let bookAvailability = {};      // {bookId: {copies, onLoan, nextDue}} - physical copies, no names
let availabilityLoaded = false; // false until it arrives from the server


// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

document.addEventListener("DOMContentLoaded", init);

async function init() {
  $("demo-banner").hidden = !isDemoMode();
  setUpControls();
  setUpChooseDialog();
  setUpMineDialog();
  setUpReviewDialog();
  setUpAdminDialog();
  refreshSettings(); // runs while the books load; re-draws the cards if needed

  try {
    allBooks = await loadBooks();
  } catch (error) {
    showLoadError();
    return;
  }
  fillSubjectOptions(allBooks);
  renderBooks();
  refreshCounts();
  refreshReviews();
  refreshCatalog();
}

/** Downloads books.json and returns the list of books. */
async function loadBooks() {
  const response = await fetch(BOOKS_FILE);
  if (!response.ok) throw new Error("Could not load " + BOOKS_FILE);
  return response.json();
}

/** Downloads the site settings that admins control. */
async function refreshSettings() {
  const result = await getSettings();
  if (result.ok && result.settings) applySettings(result.settings);
}

/** Uses new settings, re-drawing the cards if something visible changed. */
function applySettings(settings) {
  const changed = Boolean(settings.showCovers) !== showCovers;
  showCovers = Boolean(settings.showCovers);
  if (changed && allBooks.length > 0) renderBooks();
}

function showLoadError() {
  $("results-count").textContent =
    "לא הצלחנו לטעון את רשימת הספרים. נסו לרענן את הדף.";
}

// ---------------------------------------------------------------------------
// Filters and sorting
// ---------------------------------------------------------------------------

/** Re-draw the books whenever a filter or the sort order changes. */
function setUpControls() {
  $("subject-filter").addEventListener("change", renderBooks);
  $("copy-filter").addEventListener("change", renderBooks);
  $("sort-select").addEventListener("change", renderBooks);
  getYearCheckboxes().forEach((box) => box.addEventListener("change", renderBooks));
}

function getYearCheckboxes() {
  return document.querySelectorAll("#year-filter input[type=checkbox]");
}

/**
 * Fills the subject filter with one <option> per subject, sorted alphabetically,
 * keeping the chosen one. Also fills the subject suggestions in "add a book".
 */
function fillSubjectOptions(books) {
  const subjects = [...new Set(books.map((book) => book.subject).filter(Boolean))];
  subjects.sort(hebrewCollator.compare);
  const select = $("subject-filter");
  const chosen = select.value;
  select.replaceChildren(new Option("כל המקצועות", "all"),
    ...subjects.map((subject) => new Option(subject, subject)));
  select.value = subjects.includes(chosen) ? chosen : "all";
  $("subject-options").replaceChildren(...subjects.map((subject) => new Option(subject)));
}

/** Returns the year numbers whose checkbox is checked, e.g. [1, 3]. */
function getCheckedYears() {
  return [...getYearCheckboxes()].filter((box) => box.checked).map((box) => Number(box.value));
}

/** Keeps the books that match the chosen subject, any checked year, and the copy filter. */
function filterBooks(books) {
  const subject = $("subject-filter").value;
  const years = getCheckedYears();
  return books.filter((book) =>
    (subject === "all" || book.subject === subject) &&
    book.years.some((year) => years.includes(year)) &&
    matchesCopyFilter(book)
  );
}

/**
 * The "עותק בספרייה" menu: all books, books the library has a physical copy of,
 * or books with a copy free to borrow now. Until the server's numbers arrive,
 * the copies from books.json are used (and nothing counts as lent).
 */
function matchesCopyFilter(book) {
  const filter = $("copy-filter").value;
  if (filter === "all") return true;
  const info = availabilityLoaded && bookAvailability[book.id];
  const copies = info ? info.copies : book.copies || 0;
  const onLoan = info ? info.onLoan : 0;
  return filter === "owned" ? copies > 0 : copies - onLoan > 0;
}

/** Compares two books by title (Hebrew-aware). */
function compareByName(a, b) {
  return hebrewCollator.compare(a.title, b.title);
}

/** Compares two books by the lowest year they are relevant for. Ties: by name. */
function compareByYear(a, b) {
  return Math.min(...a.years) - Math.min(...b.years) || compareByName(a, b);
}

/** Returns a sorted copy of the books, by the option chosen in the sort menu. */
function sortBooks(books) {
  const sorted = [...books];
  switch ($("sort-select").value) {
    case "name-asc":  return sorted.sort(compareByName);
    case "name-desc": return sorted.sort((a, b) => compareByName(b, a));
    case "year-asc":  return sorted.sort(compareByYear);
    // High -> low by year, but ties still go by name א -> ת.
    case "year-desc": return sorted.sort((a, b) =>
      Math.min(...b.years) - Math.min(...a.years) || compareByName(a, b));
    default:          return sorted;
  }
}

// ---------------------------------------------------------------------------
// Book cards
// ---------------------------------------------------------------------------

/** Filters, sorts and draws all the book cards. */
function renderBooks() {
  const books = sortBooks(filterBooks(allBooks));
  $("book-list").replaceChildren(...books.map(createBookCard));
  showResultsCount(books.length);
}

function showResultsCount(count) {
  let message;
  if (getCheckedYears().length === 0) message = "יש לסמן לפחות שנה אחת.";
  else if (count === 0) message = "לא נמצאו ספרים שמתאימים לסינון.";
  else if (count === 1) message = "מוצג ספר אחד";
  else message = `מוצגים ${count} ספרים`;
  $("results-count").textContent = message;
}

/** Builds one card from the <template> in index.html. */
function createBookCard(book) {
  const card = $("book-card-template").content.firstElementChild.cloneNode(true);
  const find = (selector) => card.querySelector(selector);

  card.dataset.bookId = book.id;
  find(".book-subject").textContent = book.subject;
  find(".book-title").textContent = book.title;
  find(".book-author").textContent = book.author;
  find(".book-description").textContent = book.description;
  fillYears(find(".book-years"), book.years);
  fillLink(find(".book-link"), book.link);
  fillLink(find(".book-link-en"), book.link_en);
  fillAvailability(find(".book-availability"), book.id);
  fillCover(find(".book-cover"), book, card);
  fillCount(find(".book-count"), bookCounts[book.id] || 0);
  fillRating(find(".book-rating"), book.id);
  find(".choose-btn").addEventListener("click", () => openChooseDialog(book));
  find(".reviews-btn").addEventListener("click", () => openReviewDialog(book));
  return card;
}

function fillYears(list, years) {
  for (const year of years) {
    const item = document.createElement("li");
    item.textContent = YEAR_LABELS[year] || `שנה ${year}`;
    list.append(item);
  }
}

function fillLink(link, url) {
  if (!url) return;
  link.href = url;
  link.hidden = false;
}

function fillCover(img, book, card) {
  if (!showCovers || !book.cover) return;
  img.src = book.cover;
  img.alt = "כריכת הספר " + book.title;
  img.hidden = false;
  card.classList.add("has-cover");
}

/** Shows "how many people chose this book" with small person icons. */
function fillCount(element, count) {
  element.replaceChildren();
  if (count === 0) {
    element.textContent = "עוד לא נבחר";
    return;
  }
  const icons = document.createElement("span");
  icons.className = "person-icons";
  icons.setAttribute("aria-hidden", "true");
  for (let i = 0; i < Math.min(count, MAX_PERSON_ICONS); i++) {
    icons.append(createPersonIcon());
  }
  const text = count === 1 ? "בחירה אחת" : `${count} בחרו`;
  element.append(icons, document.createTextNode(text));
}

/** A small "person" drawing (SVG). */
function createPersonIcon() {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("class", "person-icon");
  const head = document.createElementNS(svgNS, "circle");
  head.setAttribute("cx", "8");
  head.setAttribute("cy", "5");
  head.setAttribute("r", "3");
  const body = document.createElementNS(svgNS, "path");
  body.setAttribute("d", "M2 15c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5z");
  svg.append(head, body);
  return svg;
}

/** Downloads the latest counts and updates the cards (without re-drawing them). */
async function refreshCounts() {
  const result = await getBookCounts();
  if (!result.ok) return; // counts are a nice extra; the site works without them
  bookCounts = result.counts || {};
  for (const card of document.querySelectorAll(".book-card")) {
    fillCount(card.querySelector(".book-count"), bookCounts[card.dataset.bookId] || 0);
  }
}

// ---------------------------------------------------------------------------
// Books added by admins, and physical copies for lending
// ---------------------------------------------------------------------------

/** Downloads the books admins added and which books can be borrowed now. */
async function refreshCatalog() {
  const result = await getCatalog();
  if (!result.ok) return; // the books from books.json still show without it
  mergeAddedBooks(result.addedBooks || []);
  applyAvailability(result.availability);
}

/** Keeps the books from books.json and puts the server's list of added books after them. */
function mergeAddedBooks(addedBooks) {
  const fromFile = allBooks.filter((book) => !book.added);
  const fileIds = new Set(fromFile.map((book) => book.id));
  allBooks = fromFile.concat(addedBooks
    .filter((book) => !fileIds.has(book.id))
    .map((book) => ({ ...book, added: true })));
  fillSubjectOptions(allBooks);
  renderBooks();
}

/** Uses new availability numbers and updates the cards. */
function applyAvailability(availability) {
  if (!availability) return;
  bookAvailability = availability;
  availabilityLoaded = true;
  if ($("copy-filter").value !== "all") {
    renderBooks(); // which books pass the copy filter may have changed
    return;
  }
  for (const card of document.querySelectorAll(".book-card")) {
    fillAvailability(card.querySelector(".book-availability"), card.dataset.bookId);
  }
}

/**
 * "זמין להשאלה" or "מושאל כרגע", on a card. Nothing for books with no physical copy.
 * A book that is out also shows how many wait for it, and a link to join its waiting line.
 */
function fillAvailability(element, bookId) {
  element.className = "book-availability";
  element.replaceChildren();
  const info = availabilityLoaded && bookAvailability[bookId];
  if (!info || !info.copies) return;
  const free = info.copies - info.onLoan;
  if (free > 0) {
    element.classList.add("is-available");
    element.textContent = info.copies > 1
      ? `זמין להשאלה בספרייה (${free} מתוך ${info.copies} עותקים)`
      : "זמין להשאלה בספרייה";
  } else {
    element.classList.add("is-out");
    element.textContent = ["מושאל כרגע", info.nextDue ? `אמור לחזור עד ${formatDay(info.nextDue)}` : "",
      waitingLabel(info.waiting)].filter(Boolean).join(" · ") + " ";
    const join = document.createElement("a");
    join.className = "join-queue-link";
    join.href = `request.html?book=${encodeURIComponent(bookId)}`;
    join.textContent = "להצטרפות לתור";
    element.append(join);
  }
}

// ---------------------------------------------------------------------------
// Ratings on the cards
// ---------------------------------------------------------------------------

/** Downloads the latest reviews and updates the cards and the open pop-up. */
async function refreshReviews() {
  const result = await getReviews();
  if (!result.ok) return; // reviews are a nice extra; the site works without them
  bookReviews = result.reviews || {};
  reviewsLoaded = true;
  for (const card of document.querySelectorAll(".book-card")) {
    fillRating(card.querySelector(".book-rating"), card.dataset.bookId);
  }
  if (reviewBook) showReviews(reviewBook);
}

/** Returns the average rating with one decimal, e.g. "4.5". */
function averageRating(reviews) {
  const total = reviews.reduce((sum, review) => sum + review.rating, 0);
  return (total / reviews.length).toFixed(1);
}

/** "דירוג אחד" or "3 דירוגים" */
function ratingCountText(count) {
  return count === 1 ? "דירוג אחד" : `${count} דירוגים`;
}

/** Draws filled and empty stars for a rating (rounded to a whole star). */
function createStars(rating) {
  const filledCount = Math.round(rating);
  const stars = document.createElement("span");
  stars.className = "stars";
  stars.setAttribute("role", "img");
  stars.setAttribute("aria-label", `${rating} מתוך ${MAX_STARS} כוכבים`);
  const empty = document.createElement("span");
  empty.className = "stars-empty";
  empty.textContent = "★".repeat(MAX_STARS - filledCount);
  stars.append("★".repeat(filledCount), empty);
  return stars;
}

/** Puts the stars, the average and the number of ratings into an element. */
function fillRatingSummary(element, reviews) {
  element.append(createStars(averageRating(reviews)),
    document.createTextNode(` ${averageRating(reviews)} (${ratingCountText(reviews.length)})`));
}

/** Shows a book's average rating on its card. */
function fillRating(element, bookId) {
  element.replaceChildren();
  if (!reviewsLoaded) return;
  const reviews = bookReviews[bookId] || [];
  if (reviews.length === 0) element.textContent = "עוד לא דורג";
  else fillRatingSummary(element, reviews);
}

// ---------------------------------------------------------------------------
// Pop-up helpers
// ---------------------------------------------------------------------------

/** Every button with data-close closes the pop-up it is in. */
function setUpCloseButtons(dialog) {
  dialog.querySelectorAll("[data-close]").forEach((button) =>
    button.addEventListener("click", () => dialog.close()));
}

// ---------------------------------------------------------------------------
// Pop-up: choose a book
// ---------------------------------------------------------------------------

function setUpChooseDialog() {
  const dialog = $("choose-dialog");
  setUpCloseButtons(dialog);
  clearErrorWhileTyping("choose");
  $("choose-form").addEventListener("submit", handleChooseSubmit);
  $("choose-cohort").addEventListener("change", () => {
    showFieldError($("choose-cohort"), $("choose-cohort-error"), "");
    showDepartmentField();
  });
  $("choose-department").addEventListener("change", () =>
    showFieldError($("choose-department"), $("choose-department-error"), ""));
  // The "close" event arrives a moment after closing. If the pop-up was already
  // opened again by then, don't reset it.
  dialog.addEventListener("close", () => { if (!dialog.open) resetChooseDialog(); });
}

function openChooseDialog(book) {
  resetChooseDialog();
  currentBook = book;
  $("choose-book-title").textContent = book.title;
  $("choose-dialog").showModal();
  $("choose-name").focus();
}

function showDepartmentField() {
  const show = cohortNeedsDepartment($("choose-cohort").value);
  $("choose-department-field").hidden = !show;
  if (!show) {
    $("choose-department").value = "";
    showFieldError($("choose-department"), $("choose-department-error"), "");
  }
}

/** Checks the מחזור and מחלקה fields (only when they are shown). Focuses the first wrong one. */
function validateProfileFields() {
  const cohort = $("choose-cohort");
  const department = $("choose-department");
  const cohortOk = showFieldError(cohort, $("choose-cohort-error"), cohort.value ? "" : "יש לבחור מחזור.");
  const departmentOk = !cohortNeedsDepartment(cohort.value) ||
    showFieldError(department, $("choose-department-error"), department.value ? "" : "יש לבחור מחלקה.");
  if (!cohortOk) cohort.focus();
  else if (!departmentOk) department.focus();
  return cohortOk && departmentOk;
}

async function handleChooseSubmit(event) {
  event.preventDefault();
  showFormError($("choose-error"), "");
  const askingProfile = !$("choose-profile").hidden;
  if (!validateIdentityFields("choose")) return;
  if (askingProfile && !validateProfileFields()) return;

  const button = $("choose-submit");
  setBusy(button, true, "שומר…");
  const result = await submitChoice(
    currentBook.id,
    cleanName($("choose-name").value),
    cleanPersonalId($("choose-id").value),
    askingProfile ? $("choose-cohort").value : "",
    askingProfile ? $("choose-department").value : ""
  );
  setBusy(button, false);

  if (!result.ok && result.needProfile && !askingProfile) {
    // First choice of this person: ask for the מחזור and מחלקה, then they send again.
    $("choose-profile").hidden = false;
    $("choose-cohort").focus();
    return;
  }
  if (!result.ok) {
    showFormError($("choose-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  showChooseSuccess();
  refreshCounts();
}

function showChooseSuccess() {
  $("choose-form").reset(); // forget the name and number right away
  $("success-book-title").textContent = currentBook.title;
  $("choose-form").hidden = true;
  $("choose-success").hidden = false;
  $("choose-success").querySelector("button").focus();
}

/** Runs every time the pop-up closes: back to an empty form. */
function resetChooseDialog() {
  $("choose-form").reset();
  for (const field of ["name", "id", "cohort", "department"]) {
    showFieldError($(`choose-${field}`), $(`choose-${field}-error`), "");
  }
  showFormError($("choose-error"), "");
  $("choose-profile").hidden = true;
  $("choose-department-field").hidden = true;
  $("choose-form").hidden = false;
  $("choose-success").hidden = true;
  currentBook = null;
}

// ---------------------------------------------------------------------------
// Pop-up: rating and reviews
// ---------------------------------------------------------------------------

function setUpReviewDialog() {
  const dialog = $("review-dialog");
  setUpCloseButtons(dialog);
  clearErrorWhileTyping("review");
  $("review-form").addEventListener("submit", handleReviewSubmit);
  $("review-form").addEventListener("change", (event) => {
    if (event.target.name === "rating") $("review-rating-error").textContent = "";
    if (event.target.id === "review-cohort") showFieldError(event.target, $("review-cohort-error"), "");
  });
  dialog.addEventListener("close", () => { if (!dialog.open) resetReviewDialog(); });
}

function openReviewDialog(book) {
  resetReviewDialog();
  reviewBook = book;
  $("review-book-title").textContent = book.title;
  showReviews(book);
  $("review-dialog").showModal();
  $("review-heading").focus(); // start at the top, so the reviews are seen first
}

/** Draws the average and the list of reviews of one book. */
function showReviews(book) {
  const reviews = bookReviews[book.id] || [];
  $("review-summary").replaceChildren();
  if (reviews.length > 0) fillRatingSummary($("review-summary"), reviews);
  $("review-list").replaceChildren(...reviews.map(createReviewItem));
  $("review-empty").textContent = reviewsLoaded
    ? "עדיין אין ביקורות על הספר הזה."
    : "הביקורות עדיין לא נטענו.";
  $("review-empty").hidden = reviews.length > 0;
}

function createReviewItem(review) {
  const item = document.createElement("li");
  if (review.name) {
    const author = document.createElement("p");
    author.className = "review-author";
    author.textContent = `${review.name} · ${cohortLabel(review.cohort)}`;
    item.append(author);
  }

  const header = document.createElement("div");
  header.className = "review-header";
  const date = document.createElement("span");
  date.className = "review-date";
  date.textContent = new Date(review.date).toLocaleDateString("he-IL");
  header.append(createStars(review.rating), date);
  item.append(header);

  if (review.text) {
    const text = document.createElement("p");
    text.className = "review-text";
    text.dir = "auto";
    text.textContent = review.text;
    item.append(text);
  }
  return item;
}

async function handleReviewSubmit(event) {
  event.preventDefault();
  showFormError($("review-error"), "");

  const checkedStar = $("review-form").querySelector("input[name=rating]:checked");
  $("review-rating-error").textContent = checkedStar ? "" : "יש לבחור דירוג.";
  const identityOk = validateIdentityFields("review");
  const cohortInput = $("review-cohort");
  const cohortOk = showFieldError(cohortInput, $("review-cohort-error"), cohortInput.value ? "" : "יש לבחור מחזור.");
  if (identityOk && !cohortOk) cohortInput.focus();
  if (!checkedStar || !identityOk || !cohortOk) return;

  const book = reviewBook;
  const button = $("review-submit");
  setBusy(button, true, "שומר…");
  const result = await submitReview(
    book.id,
    cleanName($("review-name").value),
    cleanPersonalId($("review-id").value),
    Number(checkedStar.value),
    $("review-text").value,
    cohortInput.value
  );
  setBusy(button, false);

  // The pop-up may have been closed, or opened on another book, while waiting.
  if (reviewBook === book) {
    if (result.ok) showReviewSaved(result.updated);
    else showFormError($("review-error"), result.error || "אירעה שגיאה. נסו שוב.");
  }
  if (result.ok) refreshReviews();
}

function showReviewSaved(updated) {
  $("review-form").reset(); // forget the name and number right away
  $("review-saved-message").textContent = updated ? "הביקורת שלך עודכנה. תודה!" : "הביקורת נשמרה. תודה!";
  $("review-form").hidden = true;
  $("review-success").hidden = false;
  $("review-success").querySelector("button").focus();
}

/** Runs every time the pop-up closes: back to an empty form. */
function resetReviewDialog() {
  $("review-form").reset();
  for (const field of ["name", "id", "cohort"]) {
    showFieldError($(`review-${field}`), $(`review-${field}-error`), "");
  }
  $("review-rating-error").textContent = "";
  showFormError($("review-error"), "");
  $("review-form").hidden = false;
  $("review-success").hidden = true;
  reviewBook = null;
}

// ---------------------------------------------------------------------------
// Pop-up: my choices
// ---------------------------------------------------------------------------

// While this pop-up is open we keep the person's details here, so the
// "remove" buttons can use them. They are erased when the pop-up closes.
let mineIdentity = null;

function setUpMineDialog() {
  const dialog = $("mine-dialog");
  setUpCloseButtons(dialog);
  clearErrorWhileTyping("mine");
  $("my-choices-btn").addEventListener("click", () => {
    resetMineDialog();
    dialog.showModal();
    $("mine-name").focus();
  });
  $("mine-form").addEventListener("submit", handleMineSubmit);
  dialog.addEventListener("close", () => { if (!dialog.open) resetMineDialog(); });
}

async function handleMineSubmit(event) {
  event.preventDefault();
  showFormError($("mine-error"), "");
  if (!validateIdentityFields("mine")) return;

  const identity = {
    name: cleanName($("mine-name").value),
    id: cleanPersonalId($("mine-id").value),
  };
  const button = $("mine-submit");
  setBusy(button, true, "טוען…");
  const result = await getMyChoices(identity.name, identity.id);
  setBusy(button, false);

  if (!result.ok) {
    showFormError($("mine-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  mineIdentity = identity;
  $("mine-form").reset();
  $("mine-form").hidden = true;
  $("mine-results").hidden = false;
  showMyBooks(result.bookIds || []);
  showMyLoans(result.loans || []);
}

/** Lists the books lent to this person now, with the return date. */
function showMyLoans(loans) {
  const today = dayText(new Date());
  $("mine-loans").replaceChildren(...loans.map((loan) => {
    const book = allBooks.find((b) => b.id === Number(loan.bookId));
    const item = document.createElement("li");
    const title = document.createElement("span");
    title.dir = "auto";
    title.textContent = book ? book.title : loan.title;
    const due = document.createElement("span");
    due.className = "loan-due";
    if (loan.dueDate && loan.dueDate < today) {
      due.classList.add("is-late");
      due.textContent = `היה צריך לחזור עד ${formatDay(loan.dueDate)}`;
    } else {
      due.textContent = loan.dueDate ? `להחזיר עד ${formatDay(loan.dueDate)}` : "";
    }
    item.append(title, due);
    return item;
  }));
  $("mine-loans-section").hidden = loans.length === 0;
}

/** Draws the list of chosen books, each with a "remove" button. */
function showMyBooks(bookIds) {
  const items = bookIds.map(createMineItem);
  $("mine-list").replaceChildren(...items);
  $("mine-empty").hidden = items.length > 0;
}

function createMineItem(bookId) {
  const book = allBooks.find((b) => b.id === Number(bookId));
  const item = document.createElement("li");
  const title = document.createElement("span");
  title.dir = "auto";
  title.textContent = book ? book.title : `ספר שהוסר מהרשימה (מספר ${bookId})`;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn-danger btn-small";
  button.textContent = "הסרה";
  button.addEventListener("click", () => handleRemove(bookId, item, button));

  item.append(title, button);
  return item;
}

async function handleRemove(bookId, item, button) {
  if (!mineIdentity) return;
  showFormError($("mine-error"), "");
  setBusy(button, true, "מסיר…");
  const result = await removeChoice(Number(bookId), mineIdentity.name, mineIdentity.id);
  if (!result.ok) {
    setBusy(button, false);
    showFormError($("mine-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  item.remove();
  $("mine-empty").hidden = $("mine-list").children.length > 0;
  refreshCounts();
}

/** Runs every time the pop-up closes: forget the person and empty everything. */
function resetMineDialog() {
  mineIdentity = null;
  $("mine-form").reset();
  for (const field of ["name", "id"]) {
    showFieldError($(`mine-${field}`), $(`mine-${field}-error`), "");
  }
  showFormError($("mine-error"), "");
  $("mine-list").replaceChildren();
  $("mine-loans").replaceChildren();
  $("mine-loans-section").hidden = true;
  $("mine-form").hidden = false;
  $("mine-results").hidden = true;
}

// ---------------------------------------------------------------------------
// Pop-up: admin login and control panel
// ---------------------------------------------------------------------------

// The admin's login details, kept only while the panel is open, so the panel
// can save settings and refresh. Erased when the pop-up closes.
let adminIdentity = null;
let adminChoices = []; // every choice, from the server
let adminLoans = [];   // every loan, from the server
let adminRequests = []; // every loan request, from the server

function setUpAdminDialog() {
  const dialog = $("admin-dialog");
  setUpCloseButtons(dialog);
  clearErrorWhileTyping("admin");
  $("admin-password").addEventListener("input", () =>
    showFieldError($("admin-password"), $("admin-password-error"), ""));
  $("admin-btn").addEventListener("click", () => {
    resetAdminDialog();
    dialog.showModal();
    $("admin-name").focus();
  });
  $("admin-form").addEventListener("submit", handleAdminLogin);
  $("admin-save-settings").addEventListener("click", handleAdminSaveSettings);
  $("admin-show-covers").addEventListener("change", () => { $("admin-settings-status").textContent = ""; });
  $("admin-refresh").addEventListener("click", handleAdminRefresh);
  $("admin-search").addEventListener("input", renderAdminChoices);
  $("admin-group").addEventListener("change", renderAdminChoices);
  for (const tab of document.querySelectorAll(".admin-tab")) {
    tab.addEventListener("click", () => showAdminTab(tab.dataset.tab));
  }
  setUpLending();
  setUpCopies();
  setUpAddBook();
  $("requests-search").addEventListener("input", renderRequests);
  $("requests-filter").addEventListener("change", renderRequests);
  dialog.addEventListener("close", () => { if (!dialog.open) resetAdminDialog(); });
}

async function handleAdminLogin(event) {
  event.preventDefault();
  showFormError($("admin-error"), "");
  const identityOk = validateIdentityFields("admin");
  const passwordInput = $("admin-password");
  const passwordOk = showFieldError(passwordInput, $("admin-password-error"),
    passwordInput.value ? "" : "יש להזין סיסמה.");
  if (identityOk && !passwordOk) passwordInput.focus();
  if (!identityOk || !passwordOk) return;

  const identity = {
    name: cleanName($("admin-name").value),
    id: cleanPersonalId($("admin-id").value),
    password: passwordInput.value,
  };
  const button = $("admin-submit");
  setBusy(button, true, "בודק…");
  const result = await adminGetData(identity.name, identity.id, identity.password);
  setBusy(button, false);

  if (!result.ok) {
    showFormError($("admin-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  adminIdentity = identity;
  $("admin-form").reset();
  $("admin-form").hidden = true;
  $("admin-panel").hidden = false;
  showAdminTab("choices");
  resetLendForm();
  showAdminData(result);
  $("admin-heading").focus();
}

/** Fills the panel with the settings, choices, books and loans from the server. */
function showAdminData(result) {
  $("admin-show-covers").checked = Boolean(result.settings && result.settings.showCovers);
  if (result.addedBooks) mergeAddedBooks(result.addedBooks);
  adminChoices = result.choices || [];
  renderAdminChoices();
  renderAddedBooks();
  applyAdminLoans(result);
  adminRequests = result.requests || [];
  renderRequests();
}

/** Shows one tab of the control panel and hides the others. */
function showAdminTab(name) {
  for (const tab of document.querySelectorAll(".admin-tab")) {
    tab.setAttribute("aria-pressed", String(tab.dataset.tab === name));
  }
  for (const panel of document.querySelectorAll("[data-tab-panel]")) {
    panel.hidden = panel.dataset.tabPanel !== name;
  }
}

async function handleAdminSaveSettings() {
  if (!adminIdentity) return;
  showFormError($("admin-panel-error"), "");
  $("admin-settings-status").textContent = "";
  const button = $("admin-save-settings");
  setBusy(button, true, "שומר…");
  const result = await adminSaveSettings(adminIdentity.name, adminIdentity.id, adminIdentity.password,
    { showCovers: $("admin-show-covers").checked });
  setBusy(button, false);
  if (!result.ok) {
    showFormError($("admin-panel-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  $("admin-show-covers").checked = Boolean(result.settings.showCovers);
  $("admin-settings-status").textContent = "ההגדרות נשמרו ויחולו על כל המשתמשים.";
  applySettings(result.settings); // show the change on this page right away
}

async function handleAdminRefresh() {
  if (!adminIdentity) return;
  showFormError($("admin-panel-error"), "");
  const button = $("admin-refresh");
  setBusy(button, true, "טוען…");
  const result = await adminGetData(adminIdentity.name, adminIdentity.id, adminIdentity.password);
  setBusy(button, false);
  if (!result.ok) {
    showFormError($("admin-panel-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  showAdminData(result);
}

/** The book's current title, or the title saved with the choice if it was removed. */
function adminBookTitle(choice) {
  const book = allBooks.find((b) => b.id === Number(choice.bookId));
  if (book) return book.title;
  return choice.title || `ספר שהוסר מהרשימה (מספר ${choice.bookId})`;
}

/** 'כ"א' + '2' -> 'מחזור כ"א, מחלקה 2'. '' if unknown (choices from before it was asked). */
function profileLabel(choice) {
  if (!choice.cohort) return "";
  const cohort = cohortLabel(choice.cohort);
  return choice.department ? `${cohort}, מחלקה ${choice.department}` : cohort;
}

/** Draws the choices, grouped by person or by book, filtered by the search box. */
function renderAdminChoices() {
  const search = $("admin-search").value.trim().toLowerCase();
  const matches = adminChoices.filter((choice) => !search ||
    [choice.name, choice.personalId, adminBookTitle(choice), profileLabel(choice)].some((text) =>
      String(text).toLowerCase().includes(search)));

  const people = new Set(adminChoices.map((choice) => choice.personalId)).size;
  $("admin-summary").textContent = adminChoices.length === 0 ? "" :
    `סך הכול ${adminChoices.length} בחירות של ${people} אנשים.`;

  const byPerson = $("admin-group").value === "person";
  const groups = new Map();
  for (const choice of matches) {
    const key = byPerson ? choice.personalId : String(choice.bookId);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(choice);
  }

  const sections = [...groups.values()].map((choices) => {
    const first = choices[0];
    return {
      title: byPerson ? first.name : adminBookTitle(first),
      subtitle: byPerson
        ? [`מספר אישי ${first.personalId}`, profileLabel(first)].filter(Boolean).join(" · ")
        : "",
      lines: choices.map((choice) => ({
        text: byPerson
          ? adminBookTitle(choice)
          : [`${choice.name} (${choice.personalId})`, profileLabel(choice)].filter(Boolean).join(" · "),
        date: choice.date,
        choice,
      })),
    };
  });
  // People: by name. Books: most chosen first.
  sections.sort((a, b) => byPerson
    ? hebrewCollator.compare(a.title, b.title)
    : b.lines.length - a.lines.length || hebrewCollator.compare(a.title, b.title));

  $("admin-choices").replaceChildren(...sections.map(createAdminGroup));
  $("admin-empty").textContent = adminChoices.length === 0
    ? "עדיין אין בחירות."
    : "לא נמצאו בחירות שמתאימות לחיפוש.";
  $("admin-empty").hidden = sections.length > 0;
}

function createAdminGroup(section) {
  const group = document.createElement("section");
  group.className = "admin-group";

  const heading = document.createElement("h4");
  heading.dir = "auto";
  heading.textContent = section.title;
  const count = document.createElement("span");
  count.className = "admin-count";
  count.textContent = section.lines.length === 1 ? "בחירה אחת" : `${section.lines.length} בחירות`;
  heading.append(" ", count);
  group.append(heading);

  if (section.subtitle) {
    const subtitle = document.createElement("p");
    subtitle.className = "admin-subtitle";
    subtitle.textContent = section.subtitle;
    group.append(subtitle);
  }

  const list = document.createElement("ul");
  for (const line of section.lines) {
    const item = document.createElement("li");
    const text = document.createElement("span");
    text.dir = "auto";
    text.textContent = line.text;
    const date = document.createElement("span");
    date.className = "review-date";
    const parsed = new Date(line.date);
    date.textContent = isNaN(parsed) ? "" : parsed.toLocaleDateString("he-IL");
    const end = document.createElement("span");
    end.className = "admin-line-end";
    end.append(date);
    // A shortcut: lend this book to this person (only for books still on the list).
    if (allBooks.some((book) => book.id === Number(line.choice.bookId))) {
      const lend = document.createElement("button");
      lend.type = "button";
      lend.className = "btn btn-secondary btn-tiny";
      lend.textContent = "השאלה";
      lend.setAttribute("aria-label", `השאלת ${adminBookTitle(line.choice)} ל${line.choice.name}`);
      lend.addEventListener("click", () => startLendFromChoice(line.choice));
      end.append(lend);
    }
    item.append(text, end);
    list.append(item);
  }
  group.append(list);
  return group;
}

/** Runs every time the pop-up closes: forget the admin and empty everything. */
function resetAdminDialog() {
  adminIdentity = null;
  adminChoices = [];
  adminLoans = [];
  adminRequests = [];
  $("requests-search").value = "";
  $("requests-filter").value = "open";
  $("requests-list").replaceChildren();
  $("requests-badge").hidden = true;
  resetLendForm();
  resetAddBookForm();
  $("loans-search").value = "";
  $("loans-filter").value = "active";
  $("loans-list").replaceChildren();
  $("added-books-list").replaceChildren();
  showAdminTab("choices");
  $("admin-form").reset();
  for (const field of ["name", "id", "password"]) {
    showFieldError($(`admin-${field}`), $(`admin-${field}-error`), "");
  }
  showFormError($("admin-error"), "");
  showFormError($("admin-panel-error"), "");
  $("admin-settings-status").textContent = "";
  $("admin-search").value = "";
  $("admin-choices").replaceChildren();
  $("admin-summary").textContent = "";
  $("admin-empty").hidden = true;
  $("admin-form").hidden = false;
  $("admin-panel").hidden = true;
}

// ---------------------------------------------------------------------------
// Control panel: lending physical copies
// ---------------------------------------------------------------------------

function setUpLending() {
  clearErrorWhileTyping("lend");
  $("lend-form").addEventListener("submit", handleLend);
  $("lend-book").addEventListener("change", () => {
    showFieldError($("lend-book"), $("lend-book-error"), "");
    showLendBookStatus();
  });
  $("lend-due").addEventListener("input", () => showFieldError($("lend-due"), $("lend-due-error"), ""));
  $("lend-save-copies").addEventListener("click", handleSaveCopies);
  $("loans-search").addEventListener("input", renderLoans);
  $("loans-filter").addEventListener("change", renderLoans);
}

/** Uses the loans and copy numbers from the server, in the panel and on the cards. */
function applyAdminLoans(result) {
  adminLoans = result.loans || [];
  applyAvailability(result.availability);
  if (result.requests) { // lending closes the borrower's place in the waiting line
    adminRequests = result.requests;
    renderRequests();
  }
  fillLendBookOptions();
  renderLoans();
  renderCopies();
}

/** The availability of one book, or the default (no copy, none lent) if it's unknown. */
function availabilityOf(bookId) {
  return bookAvailability[bookId] || { copies: 0, onLoan: 0, nextDue: "", waiting: 0 };
}

/** One <option> per book, by title, showing whether a copy is free. Keeps the chosen book. */
function fillLendBookOptions() {
  const select = $("lend-book");
  const chosen = select.value;
  const books = [...allBooks].sort(compareByName);
  select.replaceChildren(new Option("בחירת ספר", ""), ...books.map((book) => {
    const info = availabilityOf(book.id);
    const free = info.copies - info.onLoan;
    const note = info.copies === 0 ? " (אין עותק)" : free > 0 ? "" : " (כל העותקים מושאלים)";
    return new Option(book.title + note, String(book.id));
  }));
  select.value = books.some((book) => String(book.id) === chosen) ? chosen : "";
  showLendBookStatus();
}

/** "1 מתוך 2 עותקים פנויים" under the chosen book, and its number of copies. */
function showLendBookStatus() {
  const bookId = $("lend-book").value;
  $("lend-copies").closest(".copies-row").hidden = !bookId;
  if (!bookId) return;
  const info = availabilityOf(bookId);
  const free = Math.max(0, info.copies - info.onLoan);
  const line = adminRequests.filter((request) => String(request.bookId) === bookId && request.queue > 0)
    .sort((a, b) => a.queue - b.queue);
  $("lend-book-status").textContent = [info.copies === 0
    ? "לספרייה אין עותק של הספר הזה."
    : `${free} מתוך ${info.copies} ${info.copies === 1 ? "עותק פנוי" : "עותקים פנויים"}`,
  line.length ? `${line.length === 1 ? "ממתין אחד" : `${line.length} ממתינים`} בתור (הבא: ${line[0].name})` : ""]
    .filter(Boolean).join(" · ");
  $("lend-copies").value = info.copies;
}

/** Empties the lend form, with the return date LOAN_DAYS from today. */
function resetLendForm() {
  $("lend-form").reset();
  for (const field of ["book", "name", "id", "due"]) {
    showFieldError($(`lend-${field}`), $(`lend-${field}-error`), "");
  }
  showFormError($("lend-error"), "");
  $("lend-status").textContent = "";
  setDefaultDueDate();
  showLendBookStatus();
}

function setDefaultDueDate() {
  const due = new Date();
  due.setDate(due.getDate() + LOAN_DAYS);
  $("lend-due").min = dayText(new Date());
  $("lend-due").value = dayText(due);
}

/**
 * From "מה כל אחד בחר", or from someone's place in a waiting line in "בקשות":
 * fills the lend form with this {bookId, name, personalId}.
 */
function startLendFromChoice(choice) {
  resetLendForm();
  showAdminTab("loans");
  $("lend-book").value = String(choice.bookId);
  $("lend-name").value = choice.name;
  $("lend-id").value = choice.personalId;
  showLendBookStatus();
  $("lend-due").focus();
}

async function handleLend(event) {
  event.preventDefault();
  if (!adminIdentity) return;
  showFormError($("lend-error"), "");
  $("lend-status").textContent = "";
  const bookOk = showFieldError($("lend-book"), $("lend-book-error"), $("lend-book").value ? "" : "יש לבחור ספר.");
  const identityOk = validateIdentityFields("lend");
  const dueOk = showFieldError($("lend-due"), $("lend-due-error"), $("lend-due").value ? "" : "יש לבחור תאריך החזרה.");
  if (!bookOk) $("lend-book").focus();
  else if (identityOk && !dueOk) $("lend-due").focus();
  if (!bookOk || !identityOk || !dueOk) return;

  const borrowerName = cleanName($("lend-name").value);
  const button = $("lend-submit");
  setBusy(button, true, "שומר…");
  const result = await adminLend(adminIdentity.name, adminIdentity.id, adminIdentity.password, {
    bookId: Number($("lend-book").value),
    borrowerName,
    borrowerId: cleanPersonalId($("lend-id").value),
    dueDate: $("lend-due").value,
  });
  setBusy(button, false);
  if (!result.ok) {
    showFormError($("lend-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  const title = $("lend-book").selectedOptions[0].textContent;
  applyAdminLoans(result);
  resetLendForm();
  $("lend-status").textContent = `"${title}" הושאל ל${borrowerName}.`;
}

async function handleSaveCopies() {
  if (!adminIdentity) return;
  const bookId = $("lend-book").value;
  const copies = Number($("lend-copies").value);
  showFormError($("lend-error"), "");
  $("lend-status").textContent = "";
  if ($("lend-copies").value === "" || !Number.isInteger(copies) || copies < 0 || copies > 99) {
    showFormError($("lend-error"), "מספר העותקים צריך להיות מספר שלם בין 0 ל-99.");
    $("lend-copies").focus();
    return;
  }
  const button = $("lend-save-copies");
  setBusy(button, true, "שומר…");
  const result = await adminSetCopies(adminIdentity.name, adminIdentity.id, adminIdentity.password,
    Number(bookId), copies);
  setBusy(button, false);
  if (!result.ok) {
    showFormError($("lend-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  applyAdminLoans(result);
  $("lend-status").textContent = "מספר העותקים עודכן.";
}

// ---------------------------------------------------------------------------
// Control panel: how many copies of each book the library has
// ---------------------------------------------------------------------------

function setUpCopies() {
  $("copies-search").addEventListener("input", renderCopies);
}

/** One row per book: its title, how many are lent, and its number of copies to change. */
function renderCopies() {
  const search = $("copies-search").value.trim().toLowerCase();
  const books = [...allBooks].sort(compareByName);
  const total = books.reduce((sum, book) => sum + availabilityOf(book.id).copies, 0);
  const none = books.filter((book) => availabilityOf(book.id).copies === 0).length;
  $("copies-summary").textContent = `${total} עותקים של ${books.length} ספרים` +
    (none ? `. ל-${none === 1 ? "ספר אחד" : `${none} ספרים`} אין עותק בספרייה.` : ".");
  const shown = books.filter((book) => !search || book.title.toLowerCase().includes(search));
  $("copies-list").replaceChildren(...shown.map(createCopiesItem));
  $("copies-empty").hidden = shown.length > 0;
}

function createCopiesItem(book) {
  const info = availabilityOf(book.id);
  const item = document.createElement("li");
  item.className = "copies-item";
  item.dataset.bookId = book.id;

  const text = document.createElement("div");
  const title = document.createElement("strong");
  title.dir = "auto";
  title.textContent = book.title;
  const lent = document.createElement("p");
  lent.className = "loan-line loan-dates";
  lent.textContent = info.copies === 0 ? "אין עותק בספרייה"
    : info.onLoan ? `${info.onLoan} מושאלים, ${Math.max(0, info.copies - info.onLoan)} פנויים` : "אף עותק לא מושאל";
  text.append(title, lent);

  const form = document.createElement("form");
  form.className = "copies-form";
  form.noValidate = true;
  const input = document.createElement("input");
  input.type = "number";
  input.min = "0";
  input.max = "99";
  input.step = "1";
  input.inputMode = "numeric";
  input.value = info.copies;
  input.setAttribute("aria-label", `מספר העותקים של ${book.title}`);
  const save = document.createElement("button");
  save.type = "submit";
  save.className = "btn btn-secondary btn-small";
  save.textContent = "שמירה";
  save.setAttribute("aria-label", `שמירת מספר העותקים של ${book.title}`);
  form.append(input, save);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    handleCopiesChange(book, input, save);
  });
  item.append(text, form);
  return item;
}

async function handleCopiesChange(book, input, button) {
  if (!adminIdentity) return;
  showFormError($("copies-error"), "");
  $("copies-status").textContent = "";
  const copies = Number(input.value);
  if (input.value === "" || !Number.isInteger(copies) || copies < 0 || copies > 99) {
    showFormError($("copies-error"), "מספר העותקים צריך להיות מספר שלם בין 0 ל-99.");
    input.focus();
    return;
  }
  const onLoan = availabilityOf(book.id).onLoan;
  if (copies < onLoan && !confirm(`${onLoan} עותקים של "${book.title}" מושאלים כרגע, יותר מ-${copies}. לשמור בכל זאת?`)) {
    return;
  }
  setBusy(button, true, "שומר…");
  const result = await adminSetCopies(adminIdentity.name, adminIdentity.id, adminIdentity.password, book.id, copies);
  setBusy(button, false);
  if (!result.ok) {
    showFormError($("copies-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  applyAdminLoans(result); // draws the list again
  $("copies-status").textContent = `מספר העותקים של "${book.title}" עודכן ל-${copies}.`;
  // Keep the keyboard on the same book after the list is drawn again.
  const row = $("copies-list").querySelector(`[data-book-id="${book.id}"] input`);
  if (row) row.focus();
}

function isOverdue(loan, today) {
  return !loan.returnedDate && Boolean(loan.dueDate) && loan.dueDate < today;
}

/** Draws the loans, filtered by the menu and the search box. */
function renderLoans() {
  const today = dayText(new Date());
  const filter = $("loans-filter").value;
  const search = $("loans-search").value.trim().toLowerCase();
  const active = adminLoans.filter((loan) => !loan.returnedDate);
  const overdue = active.filter((loan) => isOverdue(loan, today));

  $("loans-summary").textContent = adminLoans.length === 0 ? "" :
    `${active.length === 1 ? "ספר אחד מושאל" : `${active.length} ספרים מושאלים`} כרגע` +
    (overdue.length ? `, מתוכם ${overdue.length} באיחור.` : ".");

  const shown = adminLoans
    .filter((loan) =>
      filter === "all" ||
      (filter === "active" && !loan.returnedDate) ||
      (filter === "overdue" && isOverdue(loan, today)) ||
      (filter === "returned" && loan.returnedDate))
    .filter((loan) => !search ||
      [loan.name, loan.personalId, loanTitle(loan)].some((text) => String(text).toLowerCase().includes(search)))
    // Books that are out: the one due first on top. Returned books: the newest on top.
    .sort((a, b) => {
      if (!a.returnedDate !== !b.returnedDate) return a.returnedDate ? 1 : -1;
      if (!a.returnedDate) return (a.dueDate || "9").localeCompare(b.dueDate || "9");
      return b.date.localeCompare(a.date);
    });

  $("loans-list").replaceChildren(...shown.map((loan) => createLoanItem(loan, today)));
  const emptyText = { active: "אין ספרים מושאלים כרגע.", overdue: "אין השאלות באיחור.",
    returned: "עדיין לא הוחזרו ספרים.", all: "עדיין אין השאלות." };
  $("loans-empty").textContent = adminLoans.length === 0 ? "עדיין אין השאלות."
    : search ? "לא נמצאו השאלות שמתאימות לחיפוש." : emptyText[filter];
  $("loans-empty").hidden = shown.length > 0;
}

/** The book's current title, or the title saved with the loan. */
function loanTitle(loan) {
  const book = allBooks.find((b) => b.id === Number(loan.bookId));
  return book ? book.title : loan.title;
}

function createLoanItem(loan, today) {
  const item = document.createElement("li");
  item.className = "loan-item";
  const late = isOverdue(loan, today);
  if (late) item.classList.add("is-late");
  if (loan.returnedDate) item.classList.add("is-returned");

  const main = document.createElement("div");
  const title = document.createElement("strong");
  title.dir = "auto";
  title.textContent = loanTitle(loan);
  const who = document.createElement("p");
  who.className = "loan-line";
  who.textContent = `${loan.name} (${loan.personalId})`;
  const dates = document.createElement("p");
  dates.className = "loan-line loan-dates";
  const parts = [`הושאל ב-${formatDay(loan.date)}`];
  if (loan.returnedDate) parts.push(`הוחזר ב-${formatDay(loan.returnedDate)}`);
  else if (loan.dueDate) parts.push(`${late ? "היה צריך לחזור עד" : "להחזיר עד"} ${formatDay(loan.dueDate)}`);
  dates.textContent = parts.join(" · ");
  main.append(title, who, dates);
  item.append(main);

  if (!loan.returnedDate) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-secondary btn-small";
    button.textContent = "הוחזר";
    button.setAttribute("aria-label", `${loanTitle(loan)} הוחזר על ידי ${loan.name}`);
    button.addEventListener("click", () => handleReturn(loan.loanId, button));
    item.append(button);
  }
  return item;
}

async function handleReturn(loanId, button) {
  if (!adminIdentity) return;
  showFormError($("admin-panel-error"), "");
  setBusy(button, true, "שומר…");
  const result = await adminReturn(adminIdentity.name, adminIdentity.id, adminIdentity.password, loanId);
  if (!result.ok) {
    setBusy(button, false);
    showFormError($("admin-panel-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  applyAdminLoans(result);
}

// ---------------------------------------------------------------------------
// Control panel: adding books
// ---------------------------------------------------------------------------

const ADD_BOOK_FIELDS = ["title", "subject", "years", "link", "copies"];

function setUpAddBook() {
  $("add-book-form").addEventListener("submit", handleAddBook);
  $("add-book-form").addEventListener("input", (event) => {
    const field = event.target.name === "add-years" ? "years" : event.target.id.replace("add-", "");
    if (ADD_BOOK_FIELDS.includes(field)) clearAddBookError(field);
    $("add-book-status").textContent = "";
  });
}

/** The input of a field in "add a book" (for the years: the first checkbox). */
function addBookInput(field) {
  return field === "years" ? document.querySelector("input[name=add-years]") : $(`add-${field}`);
}

function clearAddBookError(field) {
  showFieldError(addBookInput(field), $(`add-${field}-error`), "");
}

function resetAddBookForm() {
  $("add-book-form").reset();
  ADD_BOOK_FIELDS.forEach(clearAddBookError);
  showFormError($("add-book-error"), "");
  $("add-book-status").textContent = "";
}

/** Checks the "add a book" form. Returns the book to send, or null (and shows the errors). */
function readAddBookForm() {
  const title = cleanName($("add-title").value);
  const subject = cleanName($("add-subject").value);
  const years = [...document.querySelectorAll("input[name=add-years]:checked")].map((box) => Number(box.value));
  const link = $("add-link").value.trim();
  const copiesText = $("add-copies").value;
  const copies = Number(copiesText);
  const duplicate = allBooks.some((book) => book.title.trim().toLowerCase() === title.toLowerCase());

  const errors = {
    title: !title ? "יש להזין את שם הספר." : duplicate ? "ספר בשם הזה כבר קיים ברשימה." : "",
    subject: subject ? "" : "יש להזין מקצוע.",
    years: years.length ? "" : "יש לסמן לפחות שנה אחת.",
    link: !link || /^https?:\/\/\S+$/i.test(link) ? "" : "הקישור צריך להתחיל ב-https://",
    copies: copiesText !== "" && Number.isInteger(copies) && copies >= 0 && copies <= 99
      ? "" : "מספר שלם בין 0 ל-99.",
  };
  for (const field of ADD_BOOK_FIELDS) {
    showFieldError(addBookInput(field), $(`add-${field}-error`), errors[field]);
  }
  const firstWrong = ADD_BOOK_FIELDS.find((field) => errors[field]);
  if (firstWrong) {
    addBookInput(firstWrong).focus();
    return null;
  }
  return {
    title, subject, years, link, copies,
    author: cleanName($("add-author").value),
    description: $("add-description").value.trim(),
  };
}

async function handleAddBook(event) {
  event.preventDefault();
  if (!adminIdentity) return;
  showFormError($("add-book-error"), "");
  $("add-book-status").textContent = "";
  const book = readAddBookForm();
  if (!book) return;

  const button = $("add-book-submit");
  setBusy(button, true, "שומר…");
  const result = await adminAddBook(adminIdentity.name, adminIdentity.id, adminIdentity.password, book);
  setBusy(button, false);
  if (!result.ok) {
    showFormError($("add-book-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  allBooks.push({ ...result.book, added: true });
  bookAvailability[result.book.id] = { copies: book.copies, onLoan: 0, nextDue: "" };
  fillSubjectOptions(allBooks);
  renderBooks();
  renderAddedBooks();
  fillLendBookOptions();
  renderCopies();
  resetAddBookForm();
  $("add-book-status").textContent = `"${result.book.title}" נוסף לאתר.`;
  $("add-title").focus();
}

/** Lists the books admins added, each with a "remove" button. */
function renderAddedBooks() {
  const books = allBooks.filter((book) => book.added).sort(compareByName);
  $("added-books-list").replaceChildren(...books.map((book) => {
    const item = document.createElement("li");
    const title = document.createElement("span");
    title.dir = "auto";
    title.textContent = book.author ? `${book.title} · ${book.author}` : book.title;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-danger btn-small";
    button.textContent = "הסרה";
    button.setAttribute("aria-label", `הסרת ${book.title}`);
    button.addEventListener("click", () => handleRemoveBook(book, button));
    item.append(title, button);
    return item;
  }));
  $("added-books-empty").hidden = books.length > 0;
}

async function handleRemoveBook(book, button) {
  if (!adminIdentity) return;
  if (!confirm(`להסיר את "${book.title}" מהאתר? בחירות וביקורות שכבר נשמרו עליו יישארו בגיליון.`)) return;
  showFormError($("add-book-error"), "");
  setBusy(button, true, "מסיר…");
  const result = await adminRemoveBook(adminIdentity.name, adminIdentity.id, adminIdentity.password, book.id);
  if (!result.ok) {
    setBusy(button, false);
    showFormError($("add-book-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  allBooks = allBooks.filter((b) => b.id !== book.id);
  fillSubjectOptions(allBooks);
  renderBooks();
  renderAddedBooks();
  fillLendBookOptions();
  renderCopies();
  renderAdminChoices();
}

// ---------------------------------------------------------------------------
// Control panel: loan requests (books people typed in on request.html)
// ---------------------------------------------------------------------------

const OPEN_STATUSES = ["ממתינה", "אושרה"];
const CLOSED_STATUSES = ["הוחזרה", "נדחתה", "בוטלה"];

/** Does a request match the "הצגה" menu? */
function requestMatchesFilter(request, filter) {
  if (filter === "all") return true;
  if (filter === "open") return OPEN_STATUSES.includes(request.status);
  if (filter === "closed") return CLOSED_STATUSES.includes(request.status);
  return request.status === filter;
}

/** Draws the requests: waiting ones first (oldest on top, so nobody waits forever), then the rest, newest first. */
function renderRequests() {
  const filter = $("requests-filter").value;
  const search = $("requests-search").value.trim().toLowerCase();
  const pending = adminRequests.filter((request) => request.status === "ממתינה").length;
  const approved = adminRequests.filter((request) => request.status === "אושרה").length;

  $("requests-badge").textContent = pending;
  $("requests-badge").hidden = pending === 0;
  $("requests-badge").setAttribute("aria-label", `${pending} ממתינות`);
  $("requests-summary").textContent = adminRequests.length === 0 ? "" :
    [`${pending === 1 ? "בקשה אחת ממתינה" : `${pending} בקשות ממתינות`} לטיפול`,
      approved ? `${approved === 1 ? "אחת אושרה" : `${approved} אושרו`} ומחכות לאיסוף` : ""]
      .filter(Boolean).join(", ") + ".";

  const shown = adminRequests
    .filter((request) => requestMatchesFilter(request, filter))
    .filter((request) => !search ||
      [request.title, request.author, request.name, request.personalId, request.note]
        .some((text) => String(text || "").toLowerCase().includes(search)))
    .sort((a, b) => {
      const aWaiting = a.status === "ממתינה", bWaiting = b.status === "ממתינה";
      if (aWaiting !== bWaiting) return aWaiting ? -1 : 1;
      return aWaiting ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date);
    });

  $("requests-list").replaceChildren(...shown.map(createRequestItem));
  $("requests-empty").textContent = adminRequests.length === 0 ? "עדיין אין בקשות השאלה."
    : search ? "לא נמצאו בקשות שמתאימות לחיפוש." : "אין בקשות כאלה.";
  $("requests-empty").hidden = shown.length > 0;
}

function createRequestItem(request) {
  const item = document.createElement("li");
  item.className = "request-item";

  const top = document.createElement("div");
  top.className = "myreq-top";
  const title = document.createElement("strong");
  title.dir = "auto";
  title.textContent = request.author ? `${request.title} · ${request.author}` : request.title;
  top.append(title, createStatusChip(request.status, false));

  const who = document.createElement("p");
  who.className = "loan-line";
  who.textContent = [`${request.name} (${request.personalId})`, profileLabel(request)].filter(Boolean).join(" · ");
  const dates = document.createElement("p");
  dates.className = "loan-line loan-dates";
  dates.textContent = [`נשלחה ב-${formatTime(request.date)}`,
    request.updated ? `עודכנה ב-${formatTime(request.updated)}${request.updatedBy ? ` על ידי ${request.updatedBy}` : ""}` : ""]
    .filter(Boolean).join(" · ");
  item.append(top, who, dates);

  if (request.bookId) {
    const queue = document.createElement("p");
    queue.className = "loan-line";
    queue.textContent = request.queue
      ? `תור לספר מהרשימה · מקום ${request.queue} בתור`
      : "ספר מהרשימה";
    item.append(queue);
  }

  if (request.note) {
    const note = document.createElement("p");
    note.className = "request-reply";
    note.dir = "auto";
    note.textContent = `הערת המבקש: ${request.note}`;
    item.append(note);
  }

  // Change the status and the reply the person sees.
  const form = document.createElement("form");
  form.className = "request-answer";
  form.noValidate = true;
  const status = document.createElement("select");
  status.setAttribute("aria-label", `סטטוס הבקשה לספר ${request.title}`);
  const statuses = Object.keys(REQUEST_STATUSES);
  if (!statuses.includes(request.status)) statuses.unshift(request.status); // typed by hand in the sheet
  status.replaceChildren(...statuses.map((value) => new Option(value, value)));
  status.value = request.status;
  const reply = document.createElement("input");
  reply.type = "text";
  reply.maxLength = 500;
  reply.dir = "auto";
  reply.value = request.reply || "";
  reply.placeholder = "תשובה למבקש (לא חובה)";
  reply.setAttribute("aria-label", `תשובה למבקש על הספר ${request.title}`);
  const save = document.createElement("button");
  save.type = "submit";
  save.className = "btn btn-primary btn-small";
  save.textContent = "שמירה";
  form.append(status, reply, save);
  if (request.bookId && request.queue && allBooks.some((book) => String(book.id) === String(request.bookId))) {
    const lend = document.createElement("button");
    lend.type = "button";
    lend.className = "btn btn-secondary btn-small";
    lend.textContent = "השאלה";
    lend.setAttribute("aria-label", `השאלת ${request.title} ל${request.name}`);
    lend.addEventListener("click", () => startLendFromChoice(request));
    form.append(lend);
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    handleRequestAnswer(request, status.value, reply.value.trim(), save);
  });
  item.append(form);
  return item;
}

async function handleRequestAnswer(request, status, reply, button) {
  if (!adminIdentity) return;
  showFormError($("admin-panel-error"), "");
  if (!REQUEST_STATUSES[status]) {
    showFormError($("admin-panel-error"), "יש לבחור סטטוס מהרשימה.");
    return;
  }
  setBusy(button, true, "שומר…");
  const result = await adminSetRequestStatus(adminIdentity.name, adminIdentity.id, adminIdentity.password,
    request.requestId, status, reply);
  setBusy(button, false);
  if (!result.ok) {
    showFormError($("admin-panel-error"), result.error || "אירעה שגיאה. נסו שוב.");
    return;
  }
  adminRequests = result.requests || [];
  renderRequests();
}
