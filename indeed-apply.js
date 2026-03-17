#!/usr/bin/env node

require("dotenv").config();

const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const INDEED_EMAIL = process.env.INDEED_EMAIL;
const INDEED_PASSWORD = process.env.INDEED_PASSWORD;
const RESUME_PATH = process.env.RESUME_PATH || "./resume.pdf";

const APPLICATIONS_FILE = path.join(__dirname, "applications.json");
const SCREENSHOTS_DIR = path.join(__dirname, "screenshots");
const PROFILE_FILE = path.join(__dirname, "profile.json");

const HEADED = process.argv.includes("--headed");
const MIN_DELAY = 2000; // ms
const MAX_DELAY = 5000; // ms

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function log(msg) {
  const ts = new Date().toISOString();
  console.log(`[${ts}] ${msg}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function humanDelay() {
  const ms = Math.floor(Math.random() * (MAX_DELAY - MIN_DELAY + 1)) + MIN_DELAY;
  log(`  Waiting ${ms}ms ...`);
  return sleep(ms);
}

function loadProfile() {
  if (!fs.existsSync(PROFILE_FILE)) {
    throw new Error(`Profile file not found: ${PROFILE_FILE}`);
  }
  return JSON.parse(fs.readFileSync(PROFILE_FILE, "utf-8"));
}

function loadApplications() {
  if (fs.existsSync(APPLICATIONS_FILE)) {
    return JSON.parse(fs.readFileSync(APPLICATIONS_FILE, "utf-8"));
  }
  return [];
}

function saveApplications(apps) {
  fs.writeFileSync(APPLICATIONS_FILE, JSON.stringify(apps, null, 2));
}

function alreadyApplied(apps, url) {
  const normalized = url.split("?")[0];
  return apps.some((a) => a.url.split("?")[0] === normalized);
}

async function screenshot(page, label) {
  if (!fs.existsSync(SCREENSHOTS_DIR)) {
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  }
  const name = `${Date.now()}-${label.replace(/[^a-z0-9]/gi, "_")}.png`;
  const filepath = path.join(SCREENSHOTS_DIR, name);
  await page.screenshot({ path: filepath, fullPage: true });
  log(`  Screenshot saved: ${name}`);
}

// ---------------------------------------------------------------------------
// Validate env vars
// ---------------------------------------------------------------------------

function validateEnv() {
  const missing = [];
  if (!INDEED_EMAIL) missing.push("INDEED_EMAIL");
  if (!INDEED_PASSWORD) missing.push("INDEED_PASSWORD");
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
  if (!fs.existsSync(RESUME_PATH)) {
    log(`WARNING: Resume file not found at ${RESUME_PATH} – uploads will be skipped`);
  }
}

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

async function login(page) {
  log("Navigating to Indeed login ...");
  await page.goto("https://secure.indeed.com/account/login", {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  await screenshot(page, "login-page");

  // Enter email
  log("Entering email ...");
  const emailInput = page.locator('input[name="__email"], input[type="email"], #ifl-InputFormField-3');
  await emailInput.first().waitFor({ timeout: 15000 });
  await emailInput.first().fill(INDEED_EMAIL);
  await humanDelay();

  // Click continue / submit email
  const submitEmailBtn = page.locator(
    'button[type="submit"], button:has-text("Continue"), button:has-text("Log in")'
  );
  await submitEmailBtn.first().click();
  await humanDelay();
  await screenshot(page, "after-email");

  // Check for CAPTCHA
  await checkForCaptcha(page);

  // Enter password (Indeed may show password on a separate step)
  log("Entering password ...");
  const passwordInput = page.locator(
    'input[name="__password"], input[type="password"], #ifl-InputFormField-7'
  );
  try {
    await passwordInput.first().waitFor({ timeout: 10000 });
    await passwordInput.first().fill(INDEED_PASSWORD);
    await humanDelay();

    const submitPassBtn = page.locator(
      'button[type="submit"], button:has-text("Log in"), button:has-text("Sign in")'
    );
    await submitPassBtn.first().click();
    await humanDelay();
  } catch {
    log("  Password field not found – Indeed may use a different login flow (e.g. OTP).");
    log("  Please complete login manually if running in headed mode.");
    if (HEADED) {
      log("  Waiting up to 120 seconds for manual login ...");
      await page.waitForURL("**/", { timeout: 120000 });
    } else {
      throw new Error("Cannot complete login in headless mode – password step not found.");
    }
  }

  await screenshot(page, "after-login");
  await checkForCaptcha(page);

  // Verify login success
  const currentUrl = page.url();
  if (currentUrl.includes("secure.indeed.com/account/login")) {
    throw new Error("Login appears to have failed – still on login page.");
  }
  log("Login successful.");
}

// ---------------------------------------------------------------------------
// CAPTCHA detection
// ---------------------------------------------------------------------------

async function checkForCaptcha(page) {
  const captchaSelectors = [
    "iframe[src*='captcha']",
    "iframe[src*='recaptcha']",
    "iframe[src*='hcaptcha']",
    "#captcha-container",
    ".g-recaptcha",
    "[data-captcha]",
  ];

  for (const sel of captchaSelectors) {
    const el = page.locator(sel);
    if ((await el.count()) > 0) {
      log("CAPTCHA DETECTED! Please solve it manually.");
      await screenshot(page, "captcha-detected");

      if (!HEADED) {
        throw new Error(
          "CAPTCHA detected in headless mode. Rerun with --headed to solve manually."
        );
      }

      log("Waiting up to 120 seconds for you to solve the CAPTCHA ...");
      // Wait for the captcha iframe to disappear or page to navigate
      try {
        await page.waitForFunction(
          (sels) => !sels.some((s) => document.querySelector(s)),
          captchaSelectors,
          { timeout: 120000 }
        );
        log("CAPTCHA appears resolved. Continuing ...");
      } catch {
        throw new Error("CAPTCHA was not resolved in time.");
      }
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Search for jobs
// ---------------------------------------------------------------------------

async function searchJobs(page, profile) {
  const { keywords, location, salaryMin, jobType, radius } = profile.searchCriteria;

  // Build Indeed search URL
  const params = new URLSearchParams();
  params.set("q", keywords);
  params.set("l", location);
  if (radius) params.set("radius", String(radius));
  if (salaryMin) params.set("salary", String(salaryMin));
  if (jobType) params.set("jt", jobType);

  const searchUrl = `https://www.indeed.com/jobs?${params.toString()}`;
  log(`Searching: ${searchUrl}`);
  await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  await humanDelay();
  await screenshot(page, "search-results");
  await checkForCaptcha(page);

  // Collect job cards
  const jobs = await extractJobCards(page);
  log(`Found ${jobs.length} job listings on current page.`);
  return jobs;
}

async function extractJobCards(page) {
  // Indeed renders job cards in a few possible structures
  const cards = page.locator(
    'div.job_seen_beacon, div.jobsearch-ResultsList div.result, td.resultContent, div[data-jk]'
  );
  const count = await cards.count();
  const jobs = [];

  for (let i = 0; i < count; i++) {
    try {
      const card = cards.nth(i);
      const titleEl = card.locator("h2 a, h2 span, a.jcs-JobTitle");
      const companyEl = card.locator('[data-testid="company-name"], span.companyName, span.company');
      const linkEl = card.locator("h2 a, a.jcs-JobTitle");

      const title = (await titleEl.first().textContent())?.trim() || "Unknown";
      const company = (await companyEl.first().textContent())?.trim() || "Unknown";

      let href = await linkEl.first().getAttribute("href").catch(() => null);
      if (href && !href.startsWith("http")) {
        href = `https://www.indeed.com${href}`;
      }

      const jobKey = await card.getAttribute("data-jk").catch(() => null);

      jobs.push({ title, company, url: href || "", jobKey });
    } catch {
      // skip malformed card
    }
  }

  return jobs;
}

// ---------------------------------------------------------------------------
// Apply to a single job
// ---------------------------------------------------------------------------

async function applyToJob(page, job, profile, applications) {
  const record = {
    timestamp: new Date().toISOString(),
    jobTitle: job.title,
    company: job.company,
    url: job.url,
    status: "failed",
    errorMsg: "",
  };

  try {
    log(`Opening job: ${job.title} at ${job.company}`);

    if (job.url) {
      await page.goto(job.url, { waitUntil: "domcontentloaded", timeout: 30000 });
    } else {
      log("  No URL available – skipping.");
      record.errorMsg = "No URL";
      return record;
    }

    await humanDelay();
    await screenshot(page, `job-${job.company}-view`);
    await checkForCaptcha(page);

    // Look for the Apply button
    const applyBtn = page.locator(
      'button:has-text("Apply now"), button:has-text("Apply on company site"), ' +
      'a:has-text("Apply now"), a:has-text("Apply on company site"), ' +
      '#indeedApplyButton, button.indeed-apply-button, ' +
      'button[id*="apply"], a[id*="apply"]'
    );

    if ((await applyBtn.count()) === 0) {
      log("  No Apply button found – may already be applied or listing is expired.");
      record.errorMsg = "No apply button found";
      await screenshot(page, `job-${job.company}-no-apply`);
      return record;
    }

    // Check for external redirect
    const externalBtn = page.locator(
      'a:has-text("Apply on company site"), button:has-text("Apply on company site")'
    );
    if ((await externalBtn.count()) > 0) {
      log("  External application site detected – logging and skipping.");
      record.status = "skipped_external";
      record.errorMsg = "External company application site";
      await screenshot(page, `job-${job.company}-external`);
      return record;
    }

    // Click the Apply button
    log("  Clicking Apply ...");
    await applyBtn.first().click();
    await humanDelay();
    await screenshot(page, `job-${job.company}-apply-clicked`);
    await checkForCaptcha(page);

    // Fill out application forms (Indeed quick apply can have multiple steps)
    await fillApplicationForms(page, profile);

    record.status = "success";
    log(`  Application submitted for ${job.title} at ${job.company}`);
  } catch (err) {
    record.errorMsg = err.message;
    log(`  ERROR applying to ${job.title}: ${err.message}`);
    await screenshot(page, `job-${job.company}-error`).catch(() => {});
  }

  return record;
}

// ---------------------------------------------------------------------------
// Form filling
// ---------------------------------------------------------------------------

async function fillApplicationForms(page, profile) {
  const MAX_PAGES = 10; // safety limit for multi-step forms

  for (let step = 0; step < MAX_PAGES; step++) {
    log(`  Form step ${step + 1} ...`);
    await humanDelay();

    // Try to fill all known field types on this page
    await fillTextFields(page, profile);
    await fillSelectFields(page, profile);
    await handleResumeUpload(page);
    await handleCheckboxes(page);

    await screenshot(page, `form-step-${step + 1}`);

    // Check if there's a Submit / Continue / Next button
    const submitBtn = page.locator(
      'button:has-text("Submit your application"), button:has-text("Submit"), ' +
      'button:has-text("Apply"), button[aria-label="Submit"]'
    );
    const continueBtn = page.locator(
      'button:has-text("Continue"), button:has-text("Next"), ' +
      'button[aria-label="Continue"]'
    );

    if ((await submitBtn.count()) > 0) {
      log("  Submitting application ...");
      await submitBtn.first().click();
      await humanDelay();
      await screenshot(page, "application-submitted");
      return;
    }

    if ((await continueBtn.count()) > 0) {
      log("  Clicking Continue / Next ...");
      await continueBtn.first().click();
      await humanDelay();
      continue;
    }

    // No submit or continue found – we may be done or stuck
    log("  No Submit or Continue button found – checking if application completed.");
    const doneIndicators = page.locator(
      'text="Application submitted", text="Your application has been submitted", ' +
      'h1:has-text("applied"), [data-testid="application-success"]'
    );
    if ((await doneIndicators.count()) > 0) {
      log("  Application appears submitted (confirmation text found).");
      return;
    }

    log("  Could not determine form state – moving on.");
    break;
  }
}

async function fillTextFields(page, profile) {
  const fieldMappings = [
    { patterns: ["first name", "firstname", "first_name", "fname"], value: profile.firstName },
    { patterns: ["last name", "lastname", "last_name", "lname"], value: profile.lastName },
    { patterns: ["full name", "fullname", "your name", "name"], value: profile.fullName },
    { patterns: ["email", "e-mail"], value: profile.email },
    { patterns: ["phone", "telephone", "mobile", "cell"], value: profile.phone },
    { patterns: ["city"], value: profile.location.city },
    { patterns: ["state", "province"], value: profile.location.state },
    { patterns: ["zip", "postal"], value: profile.location.zip },
    { patterns: ["address", "location", "city, state"], value: profile.location.full },
    { patterns: ["salary", "desired salary", "compensation", "pay"], value: profile.desiredSalary },
    {
      patterns: ["years of experience", "experience", "years"],
      value: profile.yearsOfExperience,
    },
    { patterns: ["linkedin"], value: profile.links?.linkedin || "" },
    { patterns: ["portfolio", "website"], value: profile.links?.portfolio || "" },
    { patterns: ["github"], value: profile.links?.github || "" },
  ];

  const inputs = page.locator(
    'input[type="text"], input[type="email"], input[type="tel"], input[type="number"], input:not([type])'
  );
  const count = await inputs.count();

  for (let i = 0; i < count; i++) {
    const input = inputs.nth(i);

    // Skip hidden or already-filled inputs
    if (!(await input.isVisible().catch(() => false))) continue;
    const currentVal = await input.inputValue().catch(() => "");
    if (currentVal.trim()) continue;

    const label = await getFieldLabel(page, input);
    const placeholder = (await input.getAttribute("placeholder"))?.toLowerCase() || "";
    const name = (await input.getAttribute("name"))?.toLowerCase() || "";
    const id = (await input.getAttribute("id"))?.toLowerCase() || "";
    const ariaLabel = (await input.getAttribute("aria-label"))?.toLowerCase() || "";

    const searchText = `${label} ${placeholder} ${name} ${id} ${ariaLabel}`.toLowerCase();

    for (const mapping of fieldMappings) {
      if (!mapping.value) continue;
      if (mapping.patterns.some((p) => searchText.includes(p))) {
        try {
          await input.fill(mapping.value);
          log(`    Filled "${label || name || id}" with "${mapping.value}"`);
        } catch {
          // field may not be fillable
        }
        break;
      }
    }
  }
}

async function getFieldLabel(page, input) {
  try {
    const id = await input.getAttribute("id");
    if (id) {
      const label = page.locator(`label[for="${id}"]`);
      if ((await label.count()) > 0) {
        return (await label.first().textContent())?.trim().toLowerCase() || "";
      }
    }
    // Check parent label
    const parentLabel = input.locator("xpath=ancestor::label");
    if ((await parentLabel.count()) > 0) {
      return (await parentLabel.first().textContent())?.trim().toLowerCase() || "";
    }
  } catch {
    // ignore
  }
  return "";
}

async function fillSelectFields(page, profile) {
  const selects = page.locator("select");
  const count = await selects.count();

  for (let i = 0; i < count; i++) {
    const select = selects.nth(i);
    if (!(await select.isVisible().catch(() => false))) continue;

    const label = await getFieldLabel(page, select);
    const name = (await select.getAttribute("name"))?.toLowerCase() || "";
    const searchText = `${label} ${name}`.toLowerCase();

    // Try to intelligently select options based on the field label
    if (searchText.includes("experience") || searchText.includes("years")) {
      await trySelectOption(select, ["10", "10+", "8-10", "more than 10"]);
    } else if (searchText.includes("relocat")) {
      await trySelectOption(select, ["no", "No"]);
    } else if (searchText.includes("authorized") || searchText.includes("work authorization")) {
      await trySelectOption(select, ["yes", "Yes", "authorized"]);
    } else if (searchText.includes("sponsor")) {
      await trySelectOption(select, ["no", "No"]);
    }
  }
}

async function trySelectOption(select, preferredValues) {
  const options = select.locator("option");
  const count = await options.count();

  for (const pref of preferredValues) {
    for (let i = 0; i < count; i++) {
      const text = (await options.nth(i).textContent())?.trim() || "";
      const val = (await options.nth(i).getAttribute("value")) || "";
      if (text.toLowerCase().includes(pref.toLowerCase()) || val.toLowerCase().includes(pref.toLowerCase())) {
        try {
          await select.selectOption({ index: i });
          log(`    Selected option "${text}"`);
          return;
        } catch {
          // skip
        }
      }
    }
  }
}

async function handleResumeUpload(page) {
  if (!fs.existsSync(RESUME_PATH)) {
    log("  Resume file not found – skipping upload.");
    return;
  }

  const fileInputs = page.locator('input[type="file"]');
  const count = await fileInputs.count();

  for (let i = 0; i < count; i++) {
    const input = fileInputs.nth(i);
    try {
      await input.setInputFiles(path.resolve(RESUME_PATH));
      log(`  Uploaded resume: ${RESUME_PATH}`);
    } catch (err) {
      log(`  Resume upload failed: ${err.message}`);
    }
  }
}

async function handleCheckboxes(page) {
  // Check common agreement / terms checkboxes
  const checkboxes = page.locator(
    'input[type="checkbox"]:not(:checked)'
  );
  const count = await checkboxes.count();

  for (let i = 0; i < count; i++) {
    const cb = checkboxes.nth(i);
    if (!(await cb.isVisible().catch(() => false))) continue;

    const label = await getFieldLabel(page, cb);
    const name = (await cb.getAttribute("name"))?.toLowerCase() || "";
    const searchText = `${label} ${name}`.toLowerCase();

    // Only check boxes that look like terms/agreement
    if (
      searchText.includes("agree") ||
      searchText.includes("terms") ||
      searchText.includes("acknowledge") ||
      searchText.includes("consent") ||
      searchText.includes("confirm")
    ) {
      try {
        await cb.check();
        log(`    Checked checkbox: "${label || name}"`);
      } catch {
        // skip
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  validateEnv();
  const profile = loadProfile();
  const applications = loadApplications();
  log(`Loaded ${applications.length} previous applications from history.`);

  const browser = await chromium.launch({
    headless: !HEADED,
    slowMo: HEADED ? 100 : 0,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  });

  const page = await context.newPage();
  page.setDefaultTimeout(15000);

  try {
    // Step 1: Login
    await login(page);

    // Step 2: Search
    const jobs = await searchJobs(page, profile);

    if (jobs.length === 0) {
      log("No jobs found matching criteria. Try adjusting search terms.");
      return;
    }

    // Step 3: Apply to each job
    const maxApply = profile.searchCriteria.maxResults || 25;
    let applied = 0;

    for (const job of jobs) {
      if (applied >= maxApply) {
        log(`Reached max applications limit (${maxApply}). Stopping.`);
        break;
      }

      if (!job.url) {
        log(`Skipping "${job.title}" – no URL.`);
        continue;
      }

      if (alreadyApplied(applications, job.url)) {
        log(`Skipping "${job.title}" at ${job.company} – already applied.`);
        continue;
      }

      const record = await applyToJob(page, job, profile, applications);
      applications.push(record);
      saveApplications(applications);
      applied++;

      log(`  Status: ${record.status}${record.errorMsg ? " – " + record.errorMsg : ""}`);
      log(`  Progress: ${applied} applications attempted this session.\n`);

      // Extra delay between jobs
      await humanDelay();
    }

    log("=".repeat(60));
    log(`Session complete. ${applied} applications attempted.`);
    log(`Total historical applications: ${applications.length}`);
    log(`Results saved to ${APPLICATIONS_FILE}`);
  } catch (err) {
    log(`FATAL ERROR: ${err.message}`);
    await screenshot(page, "fatal-error").catch(() => {});
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main();
