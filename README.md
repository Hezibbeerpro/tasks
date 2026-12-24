# משימות

עמוד משימות אישי. האתר סטטי (GitHub Pages), והמשימות נמצאות בגיליון Google פרטי.
אין במאגר הזה משימות, קודי כניסה או מפתחות. לא להוסיף כאלה.

- `index.html`, `app.js`, `style.css`: האתר.
- `config.js`: כתובת הסקריפט של הגיליון.
- `apps-script/Code.gs`: הסקריפט שבתוך הגיליון. קורא וכותב משימות, מחשב חזרות.

## שני עמודים

האתר משרת שני אנשים. לכל אחד גיליון, סקריפט וקוד כניסה משלו; העיצוב והקוד משותפים.

- `/`: העמוד הראשי, לפי `config.js`.
- `/adi/`: העמוד השני, לפי `adi/config.js`. את `adi/index.html` לא עורכים: `dev/stamp.mjs` יוצר אותו מ-`index.html`.

## הקמה

1. בגיליון: תוספים (Extensions) > Apps Script. להדביק את `apps-script/Code.gs` במקום מה שיש שם ולשמור.
2. לבחור את הפונקציה `setup`, ללחוץ Run ולאשר הרשאות. קוד הכניסה מופיע ביומן ההרצה, ואחר כך בתפריט "משימות" בגיליון.
3. Deploy > New deployment > Web app. להריץ בתור: אני. גישה: כולם (Anyone). להעתיק את הכתובת ל-`config.js`.
4. להעלות ל-GitHub, ואז Settings > Pages > Deploy from a branch > main.

אחרי שינוי ב-`Code.gs`: להדביק מחדש, ואז Deploy > Manage deployments > עריכה > New version. הכתובת לא משתנה.

## פיתוח

`node --test dev/test.mjs` מריץ את הבדיקות. `node dev/serve.mjs` מריץ את האתר עם נתוני דוגמה.

אחרי כל שינוי באתר: `node dev/stamp.mjs`, אחרת מכשירים ימשיכו להציג את הגרסה השמורה אצלם.
