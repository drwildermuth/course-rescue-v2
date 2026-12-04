RISE RESCUE + EDITOR (version 2)
================================

What it does
------------
1. RESCUE: open a Rise course exported with Share > Export > Web (the .zip).
   The app rebuilds the course as a plain website that never expires.
2. EDIT: change titles and text, add or remove lessons, and add questions
   (multiple choice, multiple response, matching, fill in the blank) plus
   open-ended questions, which Rise does not have.
3. DOWNLOAD: you get one zip with the finished website (index.html + assets)
   and a course.json file. Drop that zip back into the app any time to keep editing.

Everything happens in your browser. Nothing is uploaded anywhere.

How to use it
-------------
- Go to the app's GitHub Pages address, drop in the Rise zip (or a zip you
  saved earlier), or choose "Start a new course from scratch".
- Edit, use Preview to try it, then Download course.
- To publish: unzip and upload the contents to a GitHub repository, then turn on
  GitHub Pages (Settings > Pages > main branch). Open index.html to test locally.

Open-ended questions
--------------------
The learner types an answer; it is saved on their own device. A "Download my
answers" button in the course menu gives them a text file (with their name)
to send to the instructor. Answers are not sent automatically.

Limits
------
- Only Rise "Web" exports are supported. Storyline exports are a different format.
- No SCORM and no grade reporting.
- In the editor preview, tabs and flashcards appear as expandable sections.
- If the rescue report lists anything missing or unsupported, send it
  (recovery-report.json, inside the downloaded zip) for a fix.

Files in this repository
------------------------
index.html (app), render.js (course website builder), rise.js (Rise reader),
editor.js (editor), jszip.min.js (zip library).
