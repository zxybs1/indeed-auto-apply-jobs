# AGENTS.md

## Cursor Cloud specific instructions

### Overview

This is a single-file Node.js CLI automation tool (Indeed Auto Apply) that uses Playwright to automate job applications on Indeed.com. There is no backend, no database, no build step, and no test suite.

### Running the application

- `npm start` runs in headless mode (default)
- `npm run start:headed` runs with visible browser (requires display server)
- The script requires valid `INDEED_EMAIL` and `INDEED_PASSWORD` in a `.env` file (see `.env.example`)
- Without real Indeed credentials, the script will launch Chromium, navigate to Indeed, attempt login, and fail at the password/OTP step — this is expected behavior for placeholder credentials

### Key caveats

- There are **no automated tests** (no test framework, no test scripts). Verification is done by running the tool and checking console output + `screenshots/` directory + `applications.json`.
- The tool requires network access to `indeed.com` and `secure.indeed.com`.
- Playwright Chromium must be installed via `npx playwright install chromium --with-deps` (system dependencies included).
- A `.env` file must exist with at least `INDEED_EMAIL` and `INDEED_PASSWORD` set. Copy from `.env.example`.
- The `profile.json` file contains search criteria and personal info used for form-filling — already committed to the repo.
- The `screenshots/` directory and `applications.json` are generated at runtime and gitignored.

### Linting / formatting

There is no linter or formatter configured in this project. No ESLint, Prettier, or similar tooling exists.
