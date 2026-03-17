# Indeed Auto Apply

Automated job application tool for Indeed using Playwright.

## Setup

### Prerequisites
- Node.js 18+
- Chromium (installed automatically by Playwright)

### Install

```bash
npm install
npx playwright install chromium
```

### Environment Variables

Copy the example env file and fill in your credentials:

```bash
cp .env.example .env
```

| Variable | Required | Description |
|---|---|---|
| `INDEED_EMAIL` | Yes | Your Indeed account email |
| `INDEED_PASSWORD` | Yes | Your Indeed account password |
| `RESUME_PATH` | No | Path to your resume PDF (default: `./resume.pdf`) |

### Profile Configuration

Edit `profile.json` to set your personal information and search criteria:

- **Personal info**: name, email, phone, location
- **Search criteria**: keywords, location, salary, job type, radius, max results

## Usage

```bash
# Run in headless mode (default)
npm start

# Run in headed mode (visible browser, useful for debugging / CAPTCHAs)
npm run start:headed

# Or directly
node indeed-apply.js
node indeed-apply.js --headed
```

## Output

- **`applications.json`** — Array of application records:
  ```json
  [
    {
      "timestamp": "2026-03-17T12:00:00.000Z",
      "jobTitle": "Software Engineer",
      "company": "Acme Corp",
      "url": "https://www.indeed.com/viewjob?jk=abc123",
      "status": "success",
      "errorMsg": ""
    }
  ]
  ```
- **`screenshots/`** — PNG screenshots of each step for debugging
- **Console** — Timestamped logs of all actions

## How It Works

1. Logs into Indeed with your credentials
2. Searches for jobs matching your criteria in `profile.json`
3. For each listing:
   - Skips if already applied (checks `applications.json`)
   - Skips external company application sites
   - Clicks "Apply now" for Indeed Quick Apply jobs
   - Fills out multi-step forms using your profile data
   - Uploads your resume
   - Checks agreement checkboxes
   - Takes screenshots at every step
4. Saves results to `applications.json`

## CAPTCHA Handling

If a CAPTCHA is detected:
- **Headed mode**: The script pauses and waits up to 120 seconds for you to solve it manually
- **Headless mode**: The script throws an error — rerun with `--headed`

## Safety & Rate Limiting

- 2–5 second random delays between all actions to simulate human behavior
- Results are saved after each application so progress is not lost on errors
- The script limits to `maxResults` applications per session (default 25)
- Previously applied jobs are skipped automatically

**Important**: Automated interactions with Indeed may violate their Terms of Service. This tool is provided for educational purposes. Use responsibly and at your own risk. Consider:
- Running in headed mode to monitor behavior
- Keeping `maxResults` low
- Reviewing applications.json to verify submissions
- Not running the tool excessively
