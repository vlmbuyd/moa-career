# Commit messages

Write commit subjects and bodies in English. Begin the subject with a capitalized imperative verb and describe the user-visible change. Omit type prefixes, trailing punctuation and version suffixes. Keep release numbers in tags and release notes.

Example: Improve job recommendations with company culture and deadline groups

# Resume work

When a task edits a resume stored in Moa, follow `skills/moa-resume/SKILL.md`. The app's resume studio loads `skills/moa-resume/principles.md` as its system prompt, so change the rules there and both stay in sync.

# Screen rules

- A company card opens on what the user acts on: the application documents, the application status, the saved posting and company information. Keep other tools one click away (the 서류 준비 fold, the 기록 tab) instead of stacking them on the first screen.
- Show a document by reading it in place. Leave the editor for 자료함.
- Never drop a feature or saved data when simplifying a screen. Move it and say where it went.
- Every tab page follows `src/unify.css`: one page title style with at most one short line under it, underline tabs for switching views, one filled accent button per area, and color only for the selected state, the main action and deadlines.
- Button labels say what happens when pressed (‘제출 완료로 표시’), status labels say where things stand (‘제출 후 진행’), and one thing keeps one name on every page. Leave out ‘·’ and ‘—’ in screen text.
- Show structure that is already in the user's text (questions and answers, a posting's 전형 절차 or 제출 서류) and never add words that are not there.
