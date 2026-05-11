# הכריכייה — Production ERP / MES for Book Printing & Binding

מערכת ERP / MES ייעודית לבית דפוס וכריכייה לניהול הזמנות, רצפת ייצור, מחלקות, אספקה, הדפסות ודוחות בזמן אמת.

## מטרת הפרויקט

המערכת נבנתה כדי להחליף עבודה ידנית המבוססת על:

* Trello
* Excel
* WhatsApp
* טפסים מודפסים

במערכת אחת מרכזית שמנהלת את כל מחזור החיים של ספר:
מהזמנה → ייצור → כריכה → איסוף → מסירה.

---

# טכנולוגיות

## Frontend

* HTML
* CSS
* Vanilla JavaScript

## Backend

* Node.js
* Express.js

## Data

* JSON persistence (`data/factory.json`)

---

# פיצ'רים מרכזיים

## ניהול הזמנות

* פתיחת הזמנות
* עריכת הזמנות
* הזמנה חוזרת / השלמה
* חיפוש וסינון
* מספר הזמנה אוטומטי

---

# מחלקות ייצור

המערכת בנויה לפי תחנות עבודה בבית דפוס:

* הזמנות חדשות
* קיפול
* תפירה
* דבק
* כריכה
* איסוף
* ארכיון

---

# לוח ייצור

Kanban / Production Board המציג:

* מצב עבודות
* עומסים
* SLA
* עבודות דחופות
* סטטוסים בזמן אמת

---

# סוגי כריכה

## כריכה רכה

הזמנה עוברת ישירות מאיסוף לכריכה.

## כריכה קשה

עוברת דרך תפירה ודבק.

---

# אספקה

לכל הזמנה קיימת מערכת Supply Checklist:

* גליונות
* פורזץ
* כריכה

באמצעות סימון ✔ בלבד.

---

# הדפסות

## כרטיס הזמנה

Printable production card.

## מדבקות משטח

* עמוד מלא
* מספור:

  * משטח 1/3
  * משטח 2/3
  * משטח 3/3

---

# דוחות

* דוחות ייצור
* עבודות פעילות
* עומסים
* איחורים
* סטטוס אספקה
* SLA
* פעילות משתמשים

---

# משתמשים והרשאות

משתמשים לפי מחלקות:

* admin
* neworders
* folding
* gathering
* sewing
* glue
* binding
* collection

---

# שפות

* עברית
* ערבית

RTL support מלא.

---

# עיצוב

המערכת מותאמת ל:

* Desktop
* Tablet
* Mobile

עם ממשק כהה/מודרני בסגנון Production ERP.

---

# מטרות עתידיות

* PostgreSQL
* Cloud deployment
* AI integration
* OCR
* Smart production planning
* WhatsApp notifications
* Google Workspace Login
* Machine monitoring integration
* MES analytics

---

# סטטוס הפרויקט

המערכת נמצאת בפיתוח פעיל ומיועדת להפוך לפלטפורמת ERP/MES מלאה עבור בתי דפוס וכריכיות.
