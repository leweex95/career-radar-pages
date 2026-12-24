# Career Radar Pages

Static, source-backed professional vacancies across job functions and locations.
Discovery and collected-postings views expose the public inventory. The existing
workplace and geography filters can be cleared to explore other regions.
The site is populated only from the private repository's validated allowlisted export.

No matching AI Product Manager titles were present in the six authorized pilot boards
at the initial publication on 2026-11-22. The site shows the latest source observation
state and does not infer a rating or job eligibility when evidence is unavailable.


## Staging preview

PR #9 is pinned to commit `306d077008cfc4d50c47595ad2ad74950a3d8a9a` and deployed at https://leweex95.github.io/career-radar-pages/staging/pr-9/. Each production deployment preserves the preview. It contains the pinned public inventory and UI, with a staging banner, separate browser storage, disabled localhost connection, and read-only health refresh. It cannot dispatch production collection or access the private assessment runner. The preview shares the same web origin, so this is test-state separation, not a separate security boundary. Production root assets remain unchanged by the preview build. No SQLite database, CV, or credential is published.
