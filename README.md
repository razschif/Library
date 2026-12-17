# ספריית המודיעין – how to run, connect and update the site

## What each file does

| File | What it is |
|---|---|
| `index.html` | The page: header, filters, book cards, the two pop-ups |
| `style.css` | Colors, fonts and layout (colors are at the top, under `:root`) |
| `script.js` | Filters, sorting, cards, pop-ups and the admin control panel |
| `request.html` + `request.js` | The "בקשת השאלה" page: asking to borrow any book, typed in freely, and joining the waiting line of a book that is on loan |
| `common.js` | Small helpers both pages use: checking names and personal numbers, dates, request statuses |
| `api.js` | **The only file that talks to the server.** Paste the server URL here |
| `books.json` | The book list. Created by `convert.py` – don't edit by hand |
| `book-ids.json` | Every book id ever given out, including removed books. Kept up to date by `convert.py` – don't edit or delete it |
| `Books/` | Digital copies of the books (PDF / EPUB) |
| `covers/` | Optional cover pictures |
| `convert.py` | Turns `books.xlsx` into `books.json` and `apps-script/Books.gs` |
| `apps-script/Code.gs` | The server code (Google Apps Script): choices, reviews, admins, books added on the site and loans |
| `apps-script/Books.gs` | List of valid book ids for the server. Created by `convert.py` |
| `apps-script/DummyData.gs` | Optional. Adds or removes sample reviews and choices for trying out the site |

---

## 1. Run the site on your computer

The site must be opened through a small local server (double-clicking
`index.html` won't load the books, because browsers block that).

1. Open a terminal in this folder.
2. Run: `python -m http.server 8000`
3. Open <http://localhost:8000> in the browser.
4. Stop the server with `Ctrl+C`.

While `API_URL` in `api.js` is empty, the site runs in **demo mode**: a yellow
bar says so, and choices are kept only until the page is refreshed. This is
for trying the site out.

---

## 2. Set up the server (Google Sheet + Apps Script)

Do this once, with the Google account your unit approved.

**A. Create the sheet and the script**

1. Go to <https://sheets.google.com> and create a new, empty spreadsheet.
   Name it, for example, "ספריית המודיעין – בחירות".
2. In the menu: **Extensions → Apps Script**. A code editor opens in a new tab.
3. You'll see a file called `Code.gs` with a few lines in it. Delete them,
   and paste in **all** of `apps-script/Code.gs` from this folder.
4. Next to "Files", click **+ → Script**. Name it `Books` (Google adds `.gs`).
   Delete what's inside and paste in **all** of `apps-script/Books.gs`.
5. Click the 💾 **Save** icon.

**B. Publish it as a web app**

1. Click the blue **Deploy** button (top right) → **New deployment**.
2. Click the ⚙️ gear next to "Select type" → **Web app**.
3. Fill in:
   - Description: anything, e.g. `v1`
   - **Execute as: Me**
   - **Who has access: Anyone**  (participants don't need a Google account)
4. Click **Deploy**. Google asks for permission:
   **Authorize access** → choose your account → if you see "Google hasn't
   verified this app", click **Advanced → Go to (project name) (unsafe)** →
   **Allow**. (It's your own script, so this is expected.)
5. Copy the **Web app URL** (it ends with `/exec`).

**C. Connect the site**

1. Open `api.js` and paste the URL between the quotes:
   `const API_URL = "https://script.google.com/macros/s/.../exec";`
2. Check it works: open the URL in the browser with `?action=counts` at the
   end. You should see `{"ok":true,"counts":{}}`.
3. Refresh the site: the yellow demo bar is gone. Choose a book – a new tab
   called **בחירות** appears in the sheet with the choice.

**Changing the server code later** (for example after `Books.gs` changes):
paste the new code, Save, then **Deploy → Manage deployments → ✏️ (edit) →
Version: New version → Deploy**. The URL stays the same.
⚠️ Don't use "New deployment" again – that creates a *different* URL.

**Settings** at the top of `Code.gs`:
- `MAX_BOOKS_PER_PERSON = 0` means no limit. Set it to `1` to allow only one book per person.
- `DEPARTMENTS` lists the מחלקה options (now `1`, `2`, `3`), and
  `COHORTS_WITHOUT_DEPARTMENT` lists the מחזורים that have no מחלקות (now `סגל`).

**מחזור and מחלקה on the first choice.** The first time a person chooses a
book, the choose form also asks for their מחזור and, except for סגל, their
מחלקה. Later choices reuse them. They're saved in the columns **מחזור** and
**מחלקה** of the **בחירות** tab (the headers are added by themselves the next
time someone chooses a book) and shown in the admin control panel. People who
chose books before this was added are asked once, on their next choice. To
rename the מחלקות, change the options in the choose form in `index.html`
and `DEPARTMENTS` in `Code.gs` and in the demo server in `api.js`, keeping
them the same. If someone removes all their choices, they're asked again on
their next choice.

**Admins and the control panel.** Admins log in through the small
"כניסת מנהלים" button at the bottom of the site. The control panel shows what
everyone chose (by person or by book, with a search box) and has the setting
**"הצגת כריכות הספרים לכל המשתמשים"**, which turns book covers on or off for
everyone. Covers are off until an admin turns them on.

To add admins:
1. In the Apps Script editor, choose `setUpAdminTabs` in the function list at
   the top and click **Run** (once). It creates the tabs **מנהלים** and
   **הגדרות** in the sheet.
2. In the **מנהלים** tab, add one row per admin: full name, personal number
   and a password. The name must be typed the same way the admin will type it
   on the site.
3. To remove an admin, delete their row. No new deployment is needed for
   adding or removing admins.

After 5 wrong logins, that personal number is blocked from the control panel
for 15 minutes. The passwords are stored as plain text in the sheet, so anyone
who can open the sheet can see them – give each admin a password they don't
use anywhere else. The cover setting is saved in the **הגדרות** tab (`כן` /
`לא`), and can also be changed there by hand.

In demo mode (no server), the admin login is: name `מנהל הדגמה`, personal
number `1234567`, password `admin`.

**Privacy:** the sheet holds names and personal numbers. Share it only with
the staff who need it. The website never shows, logs or saves personal
numbers, and shows names only next to reviews (see below). The one exception
is the admin control panel, which shows logged-in admins every choice with
the person's name and personal number.

**Ratings and reviews** are saved in a tab called **ביקורות**, created with the
first review. Each person has one review per book; sending another replaces
it. The site shows the stars, text, date, writer's full name and מחזור to
everyone, but never the personal number. Reviews with an empty מחזור column
show no name. To take a review down, delete its row in the sheet. The מחזור
options are listed in `index.html` and in `COHORTS` at the top of `Code.gs`
(and in the demo server in `api.js`); keep them the same.

**Adding books from the site.** In the control panel, the tab **הוספת ספרים**
adds a book (title, author, subject, years, summary, an optional web link and
the number of copies). It shows up on the site for everyone right away, with
no `convert.py` and no new deployment. These books are saved in the sheet tab
**ספרים שנוספו**, where you can also fix a typo by hand. They get ids from
1001 up, so they never clash with the books from `books.xlsx`. A book added
here can be removed in the same tab (only if no copy is on loan). Books from
`books.xlsx` are still changed only in the Excel file. A book added on the
site can't have a cover or a file in `Books/`. For those, add it to
`books.xlsx` instead.

**Lending books.** The tab **השאלות** in the control panel is the library desk:
- **Lend:** choose the book, type the borrower's full name and personal
  number, and the return date (two weeks by default). Quicker: in the tab
  **בחירות**, the **השאלה** button next to a choice fills all of this in.
- **Return:** click **הוחזר** next to the loan.
- **Copies:** a book has the number of copies written in the column
  **עותקים** of `books.xlsx`; an empty cell means 0 (no physical copy). The control panel
  tab **עותקים** lists every book with its number of copies and how many are
  lent: type a new number and click **שמירה**. (The lend form can change it
  too, for the chosen book.) 0 means the library has no physical copy.
- **The list:** shows the books that are out now, with the ones due first on
  top and late ones in red. The menu switches to late loans only, returned
  books, or everything. You can search by name, personal number or book.

The server refuses a loan when every copy is already out, or when the same
person already has that book. It also refuses it when the personal number is
saved on the site under a different name. Type the name the way the error
message shows it.

Everyone sees on each card whether the book is **זמין להשאלה** or **מושאל
כרגע**, with the date it's due back and how many people wait for it, but
never who has it. A card that is out has a link **להצטרפות לתור**. The menu
**עותק בספרייה** at the top of the site shows all books, only the books the
library has a physical copy of, or only the books with a copy free to borrow now. In "הבחירות שלי",
people also see the books lent to them and when to return them.

**Loan requests (any book, typed in).** The page **בקשת השאלה**
(`request.html`, linked from the button at the top of the site) lets anyone
ask to borrow books by typing the title. The book doesn't have to be on the
site's list. Up to 5 books go in one request. The page asks for the same
name, personal number, מחזור and מחלקה as the rest of the site.

**Waiting line (תור) for books on loan.** The same page has the list
**מושאלים כרגע**: every book from the site's list that has a copy out, with
its return date and how many people wait for it (no names). Anyone can see
it, without logging in. Its button (or the link **להצטרפות לתור** on a card)
puts the book into the request form; sending the form puts the person in
that book's line. The line is the book's open requests (ממתינה or אושרה),
oldest first. People see their place in "הבקשות שלי", and admins see it in
the tab **בקשות**, with an **השאלה** button that fills in the lend form. The
lend form also shows how many wait for the chosen book and who is next. When
an admin lends the book to someone in its line, their request becomes
**הושאלה** by itself and the line moves up. Cancelling or rejecting a request
also takes the person out of the line. In the sheet, these requests have the
book's number in the column **מספר ספר** (the header is added by itself). On the same page, under **הבקשות שלי**, people
see each request's status and the library's reply, and can cancel a request
that is still waiting.

Admins handle requests in the control panel tab **בקשות**. The number on the
tab is how many are waiting. For each requested book, choose a status, write
an optional reply the person will see, and click **שמירה**. The statuses:

| Status | What the person sees |
|---|---|
| ממתינה | ממתינה לטיפול (new requests start here) |
| אושרה | אושרה – אפשר לאסוף מהספרייה |
| הושאלה | הושאלה לך |
| הוחזרה | הוחזרה |
| נדחתה | נדחתה |
| בוטלה | בוטלה (the person cancelled it) |

Requests are saved in the sheet tab **בקשות השאלה**, one row per book, and
can also be handled there by typing one of the statuses above and a reply.
These requests are separate from the lending in **השאלות**, which works only
for books on the site's list. When those books are added to the list, they
can be lent the usual way.

**Managing it in Google Sheets.** Everything is also in the sheet, and the
sheet can be edited directly:
- **השאלות:** one row per loan. To mark a book as returned, type a date (or
  anything) in **הוחזר בתאריך**. You can also add a loan by hand: fill in
  מספר ספר, שם מלא, מספר אישי, תאריך השאלה and להחזיר עד, and leave מזהה empty
  (it's filled in the next time an admin opens the control panel). Dates can
  be written as `2026-12-31` or `31/12/2026`. Use the sheet's own filter
  (Data → Create a filter) to sort or filter it.
- **עותקים:** the number of copies per book (מספר ספר, שם הספר, עותקים). A row
  here wins over the column **עותקים** in `books.xlsx`. A book with neither
  has 0 copies.
- **ספרים שנוספו:** the books added on the site. Deleting a row removes the
  book from the site.

The tabs are created automatically the first time they're needed. To see them
right away, run `setUpAdminTabs` again (see "To add admins" above).

**After this update:** upload the new and changed site files (including the
new `request.html`, `request.js` and `common.js`), then paste the new `Code.gs` into Apps Script and publish a
new version (see "Changing the server code later").

---

## 3. Update the books when the Excel file changes

1. Edit `books.xlsx` (keep the same column headers).
2. Run: `python convert.py`
3. Read the messages it prints:
   - `Warning … row skipped` – a row has no title or invalid years. Fix it in Excel.
   - `Note … not approved` – column "האם אושר?" isn't `1`, so the book is hidden.
   - `Note … no usable link` – there's no file for this book yet (see below).
4. If books were **added, removed or renamed**, copy the new
   `apps-script/Books.gs` into the Apps Script project and publish a new
   version (see "Changing the server code later" above). Otherwise the server
   will refuse choices for the new books.
5. Give the new `books.json` (and any new files in `Books/` or `covers/`) to
   whoever hosts the site.

Good to know:
- **Years column:** `מתאים לכולם` → all years, `כן, שנה ב'` → year ב'.
  You can also write `1,3` or `שנה ב' ו-ג'`.
- **Book ids never move.** A book keeps its id as long as its title stays the
  same, so saved choices stay correct. If you **rename** a book, it gets a new
  id, and old choices for it show in "הבחירות שלי" as "ספר שהוסר מהרשימה".
  Ids of removed books are never reused: `book-ids.json` remembers every id,
  so a new book always gets a number no book has had before. If a removed
  book is added back with the same title, it gets its old id back.
- **Adding a digital copy** (for example Nitzan's files): put the file in `Books/`,
  named with words from the title (e.g. `צבא וביטחון.pdf`), then run
  `convert.py`. If the name doesn't match, write the exact file name in the
  Excel column "עותק דיגיטלי/מיקום הספר". Web links (`https://…`) in that
  column also work. Links to `file:///C:/Users/...` are ignored, because they
  only work on one person's computer.
- **Adding an English copy:** in the Excel column `עותק באנגלית`, write the
  file name of a file in `Books/` (e.g. `Fundamental Surprises - Zvi Lanir.pdf`)
  or a web link. The card then shows a second link, "English version".
  Name the file in English, so it isn't mistaken for the main copy.
- **Adding a cover:** put a picture (jpg / png / webp) in `covers/`, named with
  words from the title (e.g. `המחקר המודיעיני.jpeg`), then run `convert.py`.
  Or add an Excel column named `כריכה` with the picture's file name.
  Books without a cover show as text only.

---

## 4. Files to give whoever hosts the site

The site is plain static files – any web host works.

**Upload these:**
```
index.html
request.html
style.css
script.js
request.js
common.js
api.js          (with API_URL filled in)
books.json
Books/          (the digital copies – about 160 MB; one PDF is 83 MB)
covers/
```

**Don't upload:** `books.xlsx`, `dummy-data.xlsx`, `convert.py`, `apps-script/`,
`README.md`, `presentation.pptx`, `main.html`.
