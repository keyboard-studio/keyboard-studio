/**
 * E2E survey flow helpers — consolidated for spec 034+ walk tests.
 *
 * These helpers drive the authoring workflow from identity selection through
 * emission. Extracted from triplicated copy-paste helpers in carve.spec.ts,
 * copy-edit.spec.ts, and touch-derivation-us1.spec.ts.
 *
 * Updated for spec 036 (glottolog language-identify flow):
 *   - il_language_english is the first question (not il_language_autonym)
 *   - il_language_region is now the second question (new in spec 030 US3)
 *   - il_language_autonym is the third question
 *   - il_language_code is the fourth question
 *   - il_target_script is the fifth question
 */

import { type Locator, type Page, expect } from "playwright/test";

/**
 * Open a `ui/SelectMenu` and click one option by its underlying value.
 *
 * Native `<select>` popups do not open in the VS Code webview, so these fields
 * are a button + a DOM-rendered `<ul role="listbox">`. The list is
 * **portalled to `document.body`** (SelectMenu.tsx: an ancestor with
 * `overflow: hidden` would otherwise clip it), so it is NOT a descendant of
 * the trigger — an `xpath=..`-scoped option query can never find it, and hangs
 * until the test's own timeout with no clue as to why.
 *
 * Scoped to the OPEN listbox at page level, which is the only place the
 * options actually live.
 */
export async function selectMenuOption(
  page: Page,
  trigger: Locator,
  value: string,
): Promise<void> {
  await trigger.waitFor({ timeout: 15_000 });
  await trigger.click();
  await page.locator(`ul[role="listbox"] li[data-value="${value}"]`).click({ timeout: 15_000 });
}

/**
 * Every phase in the specs that renders SurveyRunner shares one forward
 * control: data-testid="survey-advance". Its accessible name toggles
 * "Next"/"Finish" depending on question position, but the testid is
 * constant — this fixed the bug where role+name "Next" matching missed
 * the final question's "Finish" label and hung for the full 90s timeout.
 */
export function surveyAdvance(page: Page) {
  return page.getByTestId("survey-advance");
}

/**
 * Seed the durable "returning visitor" flag (`ks.visited` in localStorage,
 * see src/lib/firstVisit.ts) BEFORE the page's first script runs, so
 * StudioShell's first-visit gate (defaultLandingRoute() in StudioShell.tsx)
 * skips WelcomeScreen and lands directly on the default route (the survey)
 * for a fresh Playwright browser context — which always starts with empty
 * localStorage and would otherwise be treated as a genuine first-time
 * visitor on every test.
 *
 * MUST be called before `page.goto(...)` (it uses addInitScript, which only
 * takes effect on documents created after it is registered) — it cannot live
 * inside driveIdentityLite, which runs post-goto.
 *
 * A returning visitor with no draft lands on the New-or-Open start screen (spec
 * 111), so the script also points an empty hash at `#survey`: the walks below
 * start at identity as before, with no track recorded, so the walk defaults
 * to copy at the base choice. The start screen itself is covered by
 * open-existing-keyboard.spec.ts.
 *
 * This is draft-safe: it only sets the visited flag, unlike clicking
 * WelcomeScreen's "Continue as guest" button, which additionally clears any resumable
 * draft (see WelcomeScreen.tsx). Explicit navigation to `#welcome` still
 * reaches the WelcomeScreen afterward — StudioShell's router honors an
 * explicit `#welcome` hash for returning visitors; the gate only forces the
 * redirect for genuine first-timers.
 */
export async function seedReturningVisitor(page: Page): Promise<void> {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("ks.visited", "1");
    } catch {
      // Quota / private-mode — the welcome-gate fallback is harmless here too.
    }
    if (location.hash === "") history.replaceState(history.state, "", "#survey");
  });
}

/**
 * Type free text into an autocomplete combobox (spec 030 identity-lite Q1-Q3/Q4
 * render as `role="combobox"` inputs), then close any suggestion list so the
 * subsequent survey-advance click lands on the button, not a highlighted option.
 * Free text is always accepted by these questions, which keeps the walk
 * deterministic and — for il_language_english — avoids resolving a
 * region-ambiguous langtags entry that would insert il_language_region.
 */
async function fillComboboxFreeText(
  page: Page,
  selector: string,
  value: string,
): Promise<void> {
  await page.waitForSelector(selector, { timeout: 15_000 });
  await page.fill(selector, value);
  // Escape closes the suggestion listbox without clearing the typed value.
  await page.press(selector, "Escape");
}

/**
 * Poll for an optional/conditional question's field to appear within a short
 * window, without blocking the whole helper if it never shows up. Used for
 * identity-lite questions that IdentityLite's `getNextOverride` may skip
 * entirely (see `driveIdentityLite`).
 */
async function isConditionalQuestionPresent(
  page: Page,
  selector: string,
  timeout = 2_000,
): Promise<boolean> {
  return page
    .waitForSelector(selector, { timeout, state: "visible" })
    .then(() => true)
    .catch(() => false);
}

/**
 * Locator equivalent of {@link isConditionalQuestionPresent}: waits UP TO
 * `timeout` for `locator` to become visible, resolving `true`/`false` rather
 * than throwing. Deliberately NOT `locator.isVisible({timeout})` — Playwright
 * deprecated and ignores that option (isVisible always reads the CURRENT DOM
 * state with no wait at all), which is exactly the kind of false "it's not
 * there" read that made driveConvenienceStep race against a late render (see
 * that helper's doc comment). Every presence check in this module that needs
 * to survive a genuine render/recompute delay should use this, not
 * `.isVisible({timeout})`.
 */
async function waitVisible(locator: Locator, timeout: number): Promise<boolean> {
  return locator
    .waitFor({ state: "visible", timeout })
    .then(() => true)
    .catch(() => false);
}

/**
 * Drive the identity-lite step to completion (spec 036 language-identify flow).
 *
 * Question order (spec 030 US3, spec 036, spec 064 US1):
 *   1. il_language_english (autocomplete) — free text
 *   2. il_language_region (CONDITIONAL datalist) — only inserted by
 *      IdentityLite's getNextOverride when the resolved langtags entry for
 *      the English name is region-ambiguous (hasRegionVariants). The
 *      deterministic free-text fixtures used by these specs never resolve to
 *      a langtags entry, so this question is normally ABSENT and the flow
 *      advances straight to il_language_autonym.
 *   3. il_language_autonym (autocomplete) — free text, always present
 *   4. il_language_code (optional-VALUE autocomplete) — always rendered
 *      (its `next` is static, unconditional); the value itself may be left
 *      blank.
 *   5. il_target_script (select) — choose a script
 *   6. il_script_not_supported (terminal notice, if CJK/Ethi/Hang) — never
 *      reached by this helper, since it always picks the "other" script.
 *
 * (#1901: the author/copyright questions — il_author_name, il_author_email,
 * il_copyright_holder — are no longer part of this flow. They form the
 * attribution step; see driveAttributionStep, which walks call
 * after confirmCopyTrack.)
 *
 * This helper detects presence rather than assuming the fixed sequence above,
 * since il_language_region is conditional and may not render at all:
 *   - fills English name (arbitrary free text, e.g. "Test")
 *   - if region shows up within a short poll, advances past it (leaves blank);
 *     otherwise proceeds directly (it was skipped)
 *   - fills autonym (arbitrary free text, e.g. "Test Autonym") — waited for
 *     directly, since it is reliably the next field either way
 *   - il_language_code is always rendered (unconditional `next`); advances
 *     past it leaving it blank
 *   - selects target script "other" (keeps routing generic, avoids CJK/Ethiopic/Hangul stub)
 *   - waits for the base-keyboard picker combobox to appear (phase boundary)
 */
export async function driveIdentityLite(
  page: Page,
  options?: {
    english?: string;
    autonym?: string;
    script?: string;
    /**
     * ISO 639 language subtag to type at `il_language_code`. OMIT to leave the
     * field blank, which is the default every existing walk relies on.
     *
     * Supply it when the walk needs a real composed BCP47 tag downstream — the
     * package descriptor's declared language is the case this exists for (spec
     * 057 FR-001): with the code blank the composed tag is empty and the
     * descriptor falls back to its `und` placeholder, which cannot distinguish
     * "the author's tag" from "no tag".
     */
    languageCode?: string;
  },
): Promise<void> {
  const english = options?.english ?? "Test";
  const autonym = options?.autonym ?? "Test Autonym";
  const script = options?.script ?? "other";
  const languageCode = options?.languageCode;

  // Q1: English name (autocomplete) — spec 036 starts here
  await fillComboboxFreeText(page, "#il_language_english", english);
  await surveyAdvance(page).click();

  // Q2: Region — CONDITIONAL. Only present when the English name resolved to
  // a region-ambiguous langtags entry (see IdentityLite.getNextOverride).
  // Detect presence with a short poll instead of assuming it always renders.
  if (await isConditionalQuestionPresent(page, "#il_language_region")) {
    await surveyAdvance(page).click();
  }

  // Q3: Autonym (autocomplete) — always present; free text
  await fillComboboxFreeText(page, "#il_language_autonym", autonym);
  await surveyAdvance(page).click();

  // Q4: Language code — ALWAYS rendered (its `next` is static/unconditional;
  // only the VALUE is optional). It renders TWO ways (spec 115 FR-033): the
  // picker input `#il_language_code` when the code is blank/unknown, or a
  // confirmation (`<strong data-testid="language-code-value">` + Change)
  // when the code already arrived from the chooser/typed resolution — a typed
  // name that resolves (e.g. "French" -> fr) takes the confirmation form, so
  // waiting for the input alone stalls the walk. Wait for either form with
  // the same timeout used elsewhere; a short-timeout presence poll here would
  // misread a slow cold-server render (>2s) as "absent," silently skip the
  // advance click, and desync the walk by one question instead of failing
  // loudly.
  await page.waitForSelector('#il_language_code, [data-testid="language-code-value"]', {
    timeout: 15_000,
  });
  const codeInput = page.locator("#il_language_code");
  const codeValue = page.locator('[data-testid="language-code-value"]');
  if ((await codeInput.count()) > 0) {
    if (languageCode !== undefined) {
      // Same autocomplete control as il_language_english/il_language_autonym:
      // typing a real code like "fr" opens a suggestion listbox, and a stray
      // option (e.g. "Arpitan — France (frp)") sitting over the Next button
      // would otherwise intercept the click below. Fill the value, then
      // dismiss the listbox with a keyboard Escape — NOT a locator press on
      // the input: filling a valid code flips the field to its confirmation
      // form and unmounts the input, and a locator press would wait on the
      // unmounted element until the test budget dies.
      await codeInput.fill(languageCode);
      await page.keyboard.press("Escape");
    }
  } else if (languageCode !== undefined) {
    // Confirmation form: the code arrived from the resolution above. It must
    // be the code the caller asked for — otherwise the typed name resolved
    // to a different language than the walk expects.
    await expect(codeValue).toHaveText(languageCode, { timeout: 15_000 });
  }
  await surveyAdvance(page).click();

  // Q5: Target script (select) — required. A ui/SelectMenu, not a native
  // <select>; see selectMenuOption above for why the option cannot be reached
  // through the trigger's parent.
  await selectMenuOption(page, page.locator("#il_target_script"), script);
  await surveyAdvance(page).click();

  // The identity flow ends here (#1901): a supported script completes the
  // step and hands off to the layout step. The author/copyright questions
  // are the attribution step's (driveAttributionStep).

  // Community-layout step (spec 076 A4): sits between identity and the base
  // picker. Confirm the studio's suggested Windows layout (the default,
  // "Yes, use this layout") — the e2e walks never override the proposal.
  await page.waitForSelector('[data-testid="layout-step"]', { timeout: 15_000 });
  await page.getByTestId("layout-continue").click();

  // Robustness check for the phase boundary: the layout step hands off
  // to the base keyboard picker. Wait on that landmark rather than trusting
  // the question count above. StartResolution.tsx renders its root with
  // data-testid="base-picker" (the visible field inside is a "Search
  // keyboards" labeled input, not a role=combobox named "Base keyboard").
  await expect(page.getByTestId("base-picker")).toBeVisible({
    // Cold-start guard: the base picker enumerates the entire ../keyboards
    // clone from disk on first render, which can take well over 20s on a cold
    // dev server. This wait is the single cold-start margin for every walk
    // spec (all pass through driveIdentityLite before pickStartKeyboard), so it
    // stays at 90s rather than the 15s used for warm intra-survey transitions.
    timeout: 90_000,
  });
}

/**
 * Resolve the base keyboard via the StartKeyboardPicker combobox.
 *
 * Two paths:
 *   - Fast: if the keyboard appears as a ranked suggestion card, click it directly.
 *   - Robust: search the full catalog by keyboard ID and select the exact result.
 *
 * @param page Page instance
 * @param keyboardId The keyboard ID to select (e.g. "bj_cree_woods", "basic_kbdfr")
 */
export async function pickStartKeyboard(
  page: Page,
  keyboardId: string,
): Promise<void> {
  const card = page.getByTestId(`base-card-${keyboardId}`);
  if (await card.isVisible({ timeout: 5_000 }).catch(() => false)) {
    // Fast path: ranked suggestion card. Clicking the card SELECTS it — the
    // step still has to be confirmed, exactly as on the search path below.
    // (Specs whose base is not a ranked suggestion never exercise this branch,
    // which is why the missing confirm went unnoticed: the walk simply parked
    // on the picker until the test timed out.)
    await card.click();
    const cardConfirm = page.getByTestId("base-confirm");
    if (await cardConfirm.isVisible({ timeout: 5_000 }).catch(() => false)) {
      // "Preparing preview…" parses the base artifact before the confirm
      // enables — on a cold or loaded machine that takes longer than a
      // 5s guess (sil_cameroon_qwerty wedged past it while a corpus run
      // owned the VM). Playwright's own default action timeout is 30s;
      // match it rather than failing a healthy walk on a slow parse.
      await expect(cardConfirm).toBeEnabled({ timeout: 30_000 });
      await cardConfirm.click();
    }
    return;
  }

  // Robust path: search by ID in the full catalog
  await page.getByTestId("search-scope-all").click();
  const search = page.getByPlaceholder(/Type to search by name/i);
  await search.fill(keyboardId);
  await page.locator(`[id$="-opt-${keyboardId}"]`).first().click({ timeout: 15_000 });
  const confirm = page.getByTestId("base-confirm");
  await expect(confirm).toBeEnabled({ timeout: 30_000 });
  await confirm.click();
}

/**
 * Open `keyboardId` from the start screen ("Open an existing keyboard", spec 111)
 * and land on the first step of the Open walk (Languages). Starts from a cold
 * page, so a first-time visitor sees the welcome screen; callers that seeded a
 * returning visitor must not use this. Returns the interactions the author
 * performed (search, choose, open) so a spec can assert SC-009.
 */
export async function openExistingKeyboard(page: Page, keyboardId: string): Promise<number> {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue as guest" }).click();

  // toBeInViewport, not toBeVisible: a card clipped below an overflow:hidden
  // pane still counts as "visible" to Playwright, which is how the entry once
  // shipped unreachable under the welcome screen.
  const create = page.getByTestId("start-new");
  await expect(create).toBeInViewport({ timeout: 30_000 });
  const entry = page.getByRole("region", { name: /open an existing keyboard/i });
  await expect(entry).toBeInViewport();

  let interactions = 0;

  // Interaction 1: search by id in the entry's picker.
  await entry.getByRole("combobox").fill(keyboardId);
  interactions += 1;

  // Interaction 2: choose the keyboard from the results.
  await entry.locator(`[id$="-opt-${keyboardId}"]`).first().click({ timeout: 15_000 });
  interactions += 1;

  // Interaction 3: open it. The button stays disabled while both
  // repositories are being checked.
  const open = entry.getByRole("button", { name: /open this keyboard/i });
  await expect(open).toBeEnabled({ timeout: 30_000 });
  await open.click();
  interactions += 1;
  return interactions;
}

/**
 * Press the Continue of the walk step on screen. Steps carry it under their own
 * test ids (`osk-continue`, `touch-continue`, `survey-advance`, ...), and the
 * Languages page has a plain Continue button. Returns the control pressed.
 */
export async function continueOpenWalk(page: Page): Promise<string> {
  const control = page
    .locator(
      '[data-testid$="-continue"], [data-testid="survey-advance"], [data-testid="gallery-intro-start"], [data-testid="touch-seed-confirm"]',
    )
    .or(page.getByRole("button", { name: /^continue$/i }))
    .first();
  await control.waitFor({ state: "visible", timeout: 30_000 });
  const id = (await control.getAttribute("data-testid")) ?? "continue";
  // The Documentation step asks a required description when the keyboard has none
  // to prefill from; answer it so the walk can go on (the only typing in this walk).
  if (await control.isDisabled()) {
    await page.getByRole("textbox").first().fill("A keyboard for typing English on a US layout.");
  }
  await control.click();
  return id;
}

/**
 * Press Continue through the Open walk until `testId` is visible, then return
 * (the caller drives from there). Walk order is pinned by inputs and outputs,
 * so this asserts only that the target step is reached, not the steps between.
 */
export async function continueOpenWalkUntil(page: Page, testId: string): Promise<void> {
  const target = page.getByTestId(testId);
  for (let step = 0; step < 40; step += 1) {
    if (await target.first().isVisible().catch(() => false)) return;
    await continueOpenWalk(page);
    await page.waitForTimeout(500);
  }
  await expect(target.first()).toBeVisible({ timeout: 15_000 });
}

/**
 * The member of an emitted zip named `source/<id>.<extension>`, whatever `<id>`
 * is. The Copy track mints its own keyboard id from the project name, so a walk
 * finds its output by shape rather than by the copied keyboard's id.
 */
export function zipSourceEntry(
  entries: Record<string, Uint8Array>,
  extension: string,
): Uint8Array | undefined {
  const name = Object.keys(entries).find((n) => n.startsWith("source/") && !n.slice(7).includes("/") && n.endsWith(`.${extension}`));
  return name === undefined ? undefined : entries[name];
}

/**
 * Confirm the walk is on the Copy track (Track 1, copy-edit path) past the
 * base choice.
 *
 * The track question is gone: after the base is confirmed the walk lands
 * on attribution directly, with copy in force (the start screen records
 * copy for New, or StudioShell defaults it). There is nothing to click —
 * this waits for the attribution step's author-name field as the proof
 * the walk arrived there on the copy track.
 */
export async function confirmCopyTrack(page: Page): Promise<void> {
  const nameField = page.locator("#il_author_name");
  await nameField.waitFor({ state: "visible", timeout: 15_000 });
}

/**
 * Drive the attribution step (#1901) — the author/copyright questions,
 * asked after the base choice (call after confirmCopyTrack, before acceptProjectName / confirmPrefill):
 *
 *   1. il_author_name (text) — REQUIRED (validate() rejects blank). Unseeded
 *      in an unauthenticated e2e run (the profile seed comes from
 *      useGitHubAuth(), which returns no name for a guest), so this helper
 *      types a value or the walk parks here forever. A value already in
 *      the field (an asked record on re-entry, or a profile seed) is
 *      confirmed as-is unless `authorName` is passed explicitly.
 *   2. il_author_email (text) — optional (required: false; a private GitHub
 *      email must never block emission per spec 064). Left blank unless
 *      `authorEmail` is passed.
 *   3. il_copyright_holder (text) — optional, terminal for the flow. On the
 *      copy track it is blank, and blank defaults to the author name (D1).
 */
export async function driveAttributionStep(
  page: Page,
  options?: {
    authorName?: string;
    authorEmail?: string;
    copyrightHolder?: string;
  },
): Promise<void> {
  const nameField = page.locator("#il_author_name");
  await nameField.waitFor({ state: "visible", timeout: 15_000 });
  if (options?.authorName !== undefined) {
    await nameField.fill(options.authorName);
  } else if ((await nameField.inputValue()) === "") {
    await nameField.fill("Test Author");
  }
  await surveyAdvance(page).click();

  const emailField = page.locator("#il_author_email");
  await emailField.waitFor({ state: "visible", timeout: 15_000 });
  if (options?.authorEmail !== undefined) {
    await emailField.fill(options.authorEmail);
  }
  await surveyAdvance(page).click();

  const holderField = page.locator("#il_copyright_holder");
  await holderField.waitFor({ state: "visible", timeout: 15_000 });
  if (options?.copyrightHolder !== undefined) {
    await holderField.fill(options.copyrightHolder);
  }
  await surveyAdvance(page).click();
}

/**
 * Accept the pre-filled project name and advance through project_name step.
 *
 * The project_name phase has two sub-steps:
 *   1. Display name (pre-filled from identity autonym)
 *   2. Derived keyboard ID (pre-filled from display name)
 *
 * Both are usually pre-filled; we accept as-is.
 */
export async function acceptProjectName(page: Page): Promise<void> {
  const advance = '[data-testid="survey-advance"]';
  await page.waitForSelector(advance, { timeout: 15_000 });
  await expect(page.getByTestId("survey-advance")).not.toBeDisabled({ timeout: 5_000 });
  await page.click(advance); // Step 1: display name

  // Step 2: check if we're on the keyboard-id step (only renders if phase has 2 steps)
  const onStep2 = await page
    .getByText(/Step 2 of/i)
    .isVisible({ timeout: 8_000 })
    .catch(() => false);
  if (onStep2) {
    await expect(page.getByTestId("survey-advance")).not.toBeDisabled({ timeout: 5_000 });
    await page.click(advance);
  }
}

/**
 * Confirm the prefill summary and advance to Phase B.
 *
 * The prefill confirmation screen shows derived values (target script,
 * base keyboard, language). Confirm by clicking the prefill-continue button.
 */
export async function confirmPrefill(page: Page): Promise<void> {
  await page.waitForSelector('[data-testid="prefill-continue"]', { timeout: 15_000 });
  await page.click('[data-testid="prefill-continue"]');
}

/**
 * Complete Phase B using the "Add your whole alphabet" method.
 *
 * Flow:
 *   1. IntroChooser — click "Continue" (build-list is default)
 *   2. BuildListView — add one character
 *   3. Click Done
 *
 * @param page Page instance
 * @param charToAdd Character to add (e.g. "é")
 */
/**
 * Text-sample prompt (#1784) — after a characters Done, the completion may
 * defer behind the text-sample prompt when the alphabet's marks lack pairing
 * evidence (shouldPromptTextSample): the prompt's Continue is "Continue
 * without a text sample" (footer nav, testId marks-text-sample-prompt-skip),
 * NOT the step's own Continue. A resolved language's exemplar data can put
 * marks on the alphabet that free-text entry never did (spec 115: typing
 * "Bafut" now resolves to bfd, so Bafut's tone marks arrive), which is how
 * walks that never met the prompt before stall on it. Dismiss it when
 * present; no-op when the completion advanced past it. Call after every
 * charlist-done click.
 */
export async function dismissTextSamplePrompt(page: Page): Promise<void> {
  const skip = page.getByTestId("marks-text-sample-prompt-skip");
  if (await skip.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await skip.click();
  }
}

export async function buildOneCharacterList(
  page: Page,
  charToAdd: string = "é",
): Promise<void> {
  // IntroChooser — click Continue
  await page.waitForSelector('[data-testid="charlist-continue"]', { timeout: 15_000 });
  await page.click('[data-testid="charlist-continue"]');

  // BuildListView — type a character and add it
  await page.waitForSelector('[aria-label="Character to add"]', { timeout: 10_000 });
  await page.fill('[aria-label="Character to add"]', charToAdd);
  await page.getByTestId("charlist-add").click();

  // Click Done
  await page.waitForSelector('[data-testid="charlist-done"]:not([disabled])', {
    timeout: 5_000,
  });
  await page.click('[data-testid="charlist-done"]');

  // The completion may defer behind the #1784 text-sample prompt (see
  // dismissTextSamplePrompt): dismiss it when it renders, else no-op.
  await dismissTextSamplePrompt(page);

  // The marks series (spec 071) sits immediately after alphabet confirmation,
  // BEFORE carve — a mark-bearing charToAdd (e.g. "é") makes it render here.
  // A marks-free alphabet auto-skips it (S0 gate) and this is a no-op.
  await driveMarksSeries(page);

  // The punctuation page sits between marks and convenience. It has no skip
  // gate (zero punctuation is a valid answer), so it always renders — the
  // walks accept it empty.
  await drivePunctuationStep(page);

  // The invisible-characters step (spec 075) sits between punctuation and
  // convenience and ALWAYS renders — a plain wait, no race.
  await driveInvisiblesStep(page);

  // The convenience question sits between invisibles and carve. A
  // one-character alphabet on a Latin base leaves almost all of a-z surplus,
  // so this one DOES render on the standard walks.
  await driveConvenienceStep(page);
}

/**
 * Punctuation step — the Phase-B-build-list clone between the marks series
 * and the convenience question, collecting the language's punctuation with a
 * right-pane character map. It has no computed skip gate: the walks simply
 * continue without choosing any punctuation ("Continue without punctuation").
 */
export async function drivePunctuationStep(page: Page): Promise<void> {
  const doneBtn = page.getByTestId("punctuation-done");
  const visible = await doneBtn.isVisible({ timeout: 5_000 }).catch(() => false);
  if (!visible) return;
  await doneBtn.click();
}

/**
 * Invisible-characters step (spec 075) — sits between punctuation and the
 * convenience question. Unlike its neighbours it has NO computed skip gate
 * and never renders null (FR-020), so this is a plain wait for its Continue
 * control rather than a race against the next landmark: a step that stopped
 * rendering must STALL the walk here, not be skipped past (SC-009). Nothing
 * is selected on the standard walks ("Continue without invisible characters").
 */
export async function driveInvisiblesStep(page: Page): Promise<void> {
  const continueBtn = page.getByTestId("invisibles-continue");
  await continueBtn.waitFor({ state: "visible", timeout: 20_000 });
  await continueBtn.click();
}

/**
 * Convenience-letters step — sits between the marks series and carve: which
 * basic-Latin letters the orthography does not use should be kept anyway, for
 * borrowed words, email addresses, and web addresses.
 *
 * Its gate is a tri-state computation (spec 079, `computeConvenienceGate`),
 * not a plain boolean skip: a base with no surplus basic-Latin letters is
 * `not-applicable` and completes without a screen, exactly like the marks
 * series' S0. An UNCONFIRMED orthography signal is a DIFFERENT outcome,
 * `unknown` — per FR-064 that RENDERS (with an explanatory notice) rather
 * than skipping, so this helper never treats "alphabet not confirmed yet" as
 * a reason to expect "skipped". When the step does render — either `applies`
 * (real candidates) or `unknown` (the notice) — every candidate is
 * pre-checked, so clicking Continue accepts the proposal; that is what the
 * lenient default below does, and what the walks want, since a kept letter is
 * simply shielded from carve's removal recommendations rather than changing
 * the flow. Pass `{ expect: "shown" | "skipped" }` to assert the gate landed
 * on the side the walk actually expects, rather than silently going with
 * whichever one happened.
 *
 * Race-proof by construction (spec 057 Class-B diagnosis — see
 * specs/057-bulletproof-navigation/reviews/classB-diagnosis.md): the gate is
 * COMPUTED from a recompute that can legitimately land several seconds after
 * this helper starts polling (observed live: right after a mid-walk tab round
 * trip stresses the same recompute). A short "not visible yet" read is proof
 * only that the screen hasn't rendered YET, not that the gate skipped it —
 * treating the two as the same thing is what let the walk return early while
 * the app was still sitting on "Keep these letters for convenience?", timing
 * out downstream on the NEXT landmark it never reached. Races the step's own
 * control against the one landmark that ALWAYS follows it on the spine
 * (carve — see steps/manifest.ts), and only clicks Continue if the
 * convenience screen is the one that actually showed.
 */
export async function driveConvenienceStep(
  page: Page,
  options?: {
    /**
     * What the walk EXPECTS the gate to do. Omit for the lenient default above
     * (click Continue if the screen showed, otherwise carry on) — the standard
     * walks rely on it. Pass it when the walk is built so the outcome is known:
     *
     *   - "shown": the screen must render. Fails if carve arrives instead, so
     *     a gate that stopped opening turns the walk red rather than letting
     *     it pass through carve unnoticed. Does NOT click Continue — the
     *     caller asserts on the offered letters first, then continues.
     *   - "skipped": the screen must not render; carve must arrive directly.
     */
    expect?: "shown" | "skipped";
  },
): Promise<void> {
  const continueBtn = page.getByTestId("convenience-continue");
  const carveGallery = page.getByTestId("carve-gallery");
  if (options?.expect === "shown") {
    await expect(page.getByTestId("convenience-chars")).toBeVisible({ timeout: 20_000 });
    return;
  }
  if (options?.expect === "skipped") {
    await expect(carveGallery).toBeVisible({ timeout: 20_000 });
    await expect(continueBtn).toHaveCount(0);
    return;
  }
  await Promise.race([
    continueBtn.waitFor({ state: "visible", timeout: 20_000 }),
    carveGallery.waitFor({ state: "visible", timeout: 20_000 }),
  ]).catch(() => {
    // Neither landmark showed within the combined window — fall through to
    // the direct check below, which reports the real state; a genuinely
    // stuck walk still fails loudly at the caller's own subsequent wait.
  });
  if (await continueBtn.isVisible().catch(() => false)) {
    await continueBtn.click();
  }
}

/**
 * Marks series step (spec 071) — sits between characters and carve (the
 * combined-letter answers must be known before any key work begins).
 *
 * Its S0 gate is computed, never rendered: an alphabet with NO marks skips
 * the whole series (no screen appears — this helper returns immediately).
 * When the alphabet carries marks (e.g. buildOneCharacterList(page, "é")),
 * stations S1-S5 render in sequence, everything prefilled propose-then-confirm;
 * each click of data-testid="marks-continue" accepts the current station's
 * proposal and advances, and the last one completes the step. The station
 * count varies with the alphabet (at most 5, SC-006), so this loops rather
 * than assuming a fixed count.
 *
 * Race-proof by construction — the same hardening as driveConvenienceStep
 * above (see its doc comment): races the step's own control against the
 * landmarks that follow it on the spine (the convenience step's control, or —
 * if that is ALSO gated away — the carve gallery itself), rather than trusting
 * a fixed-timeout absence read to mean "the S0 gate skipped this".
 */
export async function driveMarksSeries(page: Page): Promise<void> {
  const continueBtn = page.getByTestId("marks-continue");
  const nextLandmarks = [
    page.getByTestId("convenience-continue"),
    page.getByTestId("carve-gallery"),
  ];
  // 6 iterations: at most 5 stations (SC-006), and a station count at the
  // budget's edge must still complete. (#2374 removed the guard station,
  // returning the budget to its pre-104 size.)
  for (let i = 0; i < 6; i++) {
    const timeout = i === 0 ? 20_000 : 5_000;
    await Promise.race([
      continueBtn.waitFor({ state: "visible", timeout }),
      ...nextLandmarks.map((l) => l.waitFor({ state: "visible", timeout })),
    ]).catch(() => {
      // Nothing showed within the combined window — fall through to the
      // direct visibility check below.
    });
    if (!(await continueBtn.isVisible().catch(() => false))) return; // skipped, or just completed
    await continueBtn.click();
  }
}

/**
 * Carve gallery (CarveGalleryV2) — discard ONE character the base produces.
 *
 * Cells are addressed by their accessible name, which carries the U+XXXX
 * codepoint label (CarveGalleryV2's CharacterCellButton), exactly as
 * carve.spec.ts does. A character can render twice (in a "suggested to
 * discard" group AND in the main grid) and both copies share one discard
 * state, so the first match is clicked and every copy must then read
 * aria-pressed="true". Does NOT click carve-continue — the caller owns that.
 */
export async function carveCharacter(page: Page, ch: string): Promise<void> {
  const label = [...ch]
    .map((c) => "U+" + (c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0"))
    .join(" ");
  const cells = page.getByTestId("carve-gallery").locator(`button[aria-label*="— ${label}"]`);
  await expect(cells.first()).toBeVisible({ timeout: 30_000 });
  // Spec 106 FR-042: a suggested-to-discard character arrives marked for
  // discard (carve-continue applies it), so it needs no click.
  if ((await cells.first().getAttribute("aria-pressed")) !== "true") {
    await cells.first().click();
  }
  const count = await cells.count();
  for (let i = 0; i < count; i++) {
    await expect(cells.nth(i)).toHaveAttribute("aria-pressed", "true");
  }
}

/**
 * Deadkeys step (spec 083) — sits on the spine between carve and rules
 * (steps/manifest.ts derived order: carve → deadkeys → rules →
 * mechanisms). The walks define no deadkeys, so this is a pass-through:
 * wait for the step, then click its Continue.
 *
 * Race-proof by construction, like driveConvenienceStep / driveMarksSeries
 * above: races the step's own control against the landmark that follows
 * it (rules-continue). The step renders unconditionally for every fixture
 * walked so far (verified live, #2053 — bj_cree_woods, bambara,
 * pid_piaroa), but if a future gate ever completes it without a screen
 * for some fixture, the walk must carry on to rules rather than park here
 * until the test timeout — the exact failure mode #2053 fixed, where
 * specs that clicked rules-continue directly after carve sat on this
 * step for the full 240s. Only clicks Continue if the deadkeys screen is
 * the one that actually showed.
 */
export async function driveDeadkeysStep(page: Page): Promise<void> {
  const deadkeysContinue = page.getByTestId("deadkeys-continue");
  const rulesContinue = page.getByTestId("rules-continue");
  await Promise.race([
    deadkeysContinue.waitFor({ state: "visible", timeout: 30_000 }),
    rulesContinue.waitFor({ state: "visible", timeout: 30_000 }),
  ]).catch(() => {
    // Neither landmark showed within the combined window — fall through
    // to the direct check below; a genuinely stuck walk still fails
    // loudly at the caller's own subsequent wait for rules-continue.
  });
  if (await deadkeysContinue.isVisible().catch(() => false)) {
    await deadkeysContinue.click();
  }
}

/**
 * Mechanisms step — handle the empty-diff exit when no new characters
 * remain after base-inventory comparison.
 *
 * MechanismGallery gates its first render behind a one-time intro splash
 * with a "Start the mechanism gallery" button. After dismissing it, if the
 * gallery is in empty-diff state (no new characters), a "No new characters
 * to add." message appears with a "mechanisms-continue" button.
 */
export async function confirmMechanismsEmpty(page: Page): Promise<void> {
  // The marks series (spec 071) now runs before carve and is driven inside
  // buildOneCharacterList — nothing marks-related can render here.
  const startButton = page.getByRole("button", { name: "Start the mechanism gallery" });
  if (await startButton.isVisible().catch(() => false)) {
    await startButton.click();
  }

  await expect(page.getByText("No new characters to add.")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("mechanisms-continue").click();
}

/** A real key placement for driveMechanismsGallery's `opts.placements`. */
export interface MechanismPlacement {
  /** Physical key the character is assigned to, e.g. "K_A". */
  key: string;
  /** Modifier layers for the combo, e.g. ["RALT"]; empty/absent = base layer. */
  layers?: readonly string[];
}

/**
 * Mechanism Gallery (Phase C) — walks EVERY character in the gallery's
 * lettersToAdd worklist to completion, however many it holds.
 *
 * Before spec 071/#1411 landed, a Phase B build-list walk placing ONE new
 * letter (e.g. "é") meant exactly one character to configure here, and the
 * per-spec `driveMechanismsPlaceLetter` helpers (now retired — see
 * specs/057-bulletproof-navigation/reviews/classB-diagnosis.md) could name it
 * directly and click its "Apply method for é" button. That assumption no
 * longer holds: an accepted marks-series proposal (spec 071) puts the
 * DECOMPOSED combining mark into this same worklist alongside the letter, and
 * the case-pair uppercase companion (#1411) adds the uppercase counterpart
 * too — a one-character placement can now widen to a 3-character walk here,
 * and the FIRST uncovered character in collation order need not be the one
 * the spec fixture named. Hard-coding "click Apply for THIS char" against
 * that widened, reordered list is what hung (evidence: touch-derivation-us2's
 * AS4 test waited 240s for "Apply method for é" because the gallery opened on
 * the combining mark instead).
 *
 * This driver instead walks whatever is actually there:
 *   - dismisses the one-time intro splash ("Start the mechanism gallery"),
 *   - handles the empty-diff exit ("No new characters to add.") — a
 *     marks-free alphabet on a base that already produces everything added
 *     leaves nothing to place here at all, and this is a clean no-op for that
 *     case (mirrors confirmMechanismsEmpty's shape above);
 *   - otherwise, for each character in turn: if the generic "Apply method for
 *     X" button is already enabled (the §3c decomposable-accented deadkey
 *     default is Apply-ready with zero field edits, and so — for the SAME
 *     reason — is its uppercase counterpart), click it directly; otherwise
 *     (e.g. a bare combining mark, whose default "Assign to a key" method
 *     starts with no physical key chosen, so Apply starts disabled) falls
 *     back to "Type a sequence" with a synthetic, per-character-unique
 *     (content, indicator) pair. A sequence-only mechanism satisfies the same
 *     coverage gate a real key assignment would (hasSequenceForChar /
 *     uncoveredTargets both count it — see MechanismGallery.tsx's canGoNext
 *     and lib/unimplementedInventory.ts) without ever colliding with a real
 *     physical-key rule the base keyboard, or an earlier iteration of this
 *     same loop, already owns — the synthetic content string embeds the
 *     character's own codepoint, so no two iterations can ever share a
 *     (content, indicator) pair.
 *   - advances via "Next character"/"Continue" until the gallery completes.
 *
 * Does not name or return which character was which — callers that need to
 * prove a SPECIFIC placed letter landed correctly do so from the emitted
 * output (the .kmn/.keyman-touch-layout ZIP contents), not from an assertion
 * made mid-gallery.
 *
 * `opts.placements` pins a REAL key placement for named characters instead of
 * the generic default/fallback: for a listed character the driver uses the
 * "Assign to a key" card (the per-character default method) — picks the
 * physical key, adds each modifier layer in order, and applies. A walk that
 * must prove a genuinely new letter is typeable from a real key (not a
 * synthetic sequence) names it here; every other character in the worklist
 * still takes the generic path above.
 */
export async function driveMechanismsGallery(
  page: Page,
  opts: { placements?: Readonly<Record<string, MechanismPlacement>> } = {},
): Promise<void> {
  // NOTE: Locator.isVisible()'s `timeout` option is deprecated/ignored by
  // Playwright — it never actually waits, only reads the CURRENT DOM state.
  // Every presence check below that needs to survive a real render/recompute
  // delay uses waitFor({state:"visible", timeout}) instead (see waitVisible),
  // the same mistake driveConvenienceStep's race fix exists to correct.
  const startButton = page.getByRole("button", { name: "Start the mechanism gallery" });
  const emptyNotice = page.getByText("No new characters to add.");
  const forwardButton = page.getByRole("button", { name: /^(Next character|Continue)$/ });
  const applyButton = page.getByRole("button", { name: /^Apply method for / });

  // Race the one-time intro splash against the gallery landmarks below
  // (the same race-proofing as the empty-diff race): a splash that
  // renders later than a short one-shot poll would be missed, the
  // gallery behind it would never open, and the walk would read the
  // missing forward button as "the gallery already completed".
  await Promise.race([
    waitVisible(startButton, 15_000),
    waitVisible(emptyNotice, 15_000),
    waitVisible(forwardButton, 15_000),
  ]);
  if (await startButton.isVisible().catch(() => false)) {
    await startButton.click();
  }

  // Empty-diff exit vs. the ordinary per-character walk: race the two
  // possible landmarks with a generous combined window, rather than checking
  // one first and treating its absence as proof the other applies (a check
  // that doesn't itself wait can't tell "not rendered yet" from "never
  // will" — see waitVisible's doc comment). Either the empty-diff notice or
  // the per-character forward button becoming visible resolves the race;
  // then read which one is ACTUALLY present.
  await Promise.race([
    waitVisible(emptyNotice, 15_000),
    waitVisible(forwardButton, 15_000),
  ]);
  if (await waitVisible(emptyNotice, 500)) {
    await page.getByTestId("mechanisms-continue").click();
    return;
  }

  for (let guard = 0; guard < 50; guard++) {
    const stillPresent = await waitVisible(forwardButton, 8_000);
    if (!stillPresent) return; // the gallery has completed (onComplete fired)

    if (await waitVisible(applyButton, 2_000)) {
      const ariaLabel = (await applyButton.getAttribute("aria-label")) ?? "";
      const currentChar = ariaLabel.replace(/^Apply method for /, "");
      const placement = opts.placements?.[currentChar];
      if (placement !== undefined) {
        await assignToKey(page, placement);
        await expect(applyButton).toBeEnabled({ timeout: 5_000 });
        await applyButton.click({ timeout: 15_000 });
      } else if (!(await applyButton.isDisabled())) {
        await applyButton.click({ timeout: 15_000 });
      } else {
        // The default method isn't Apply-ready (e.g. a bare combining mark's
        // "Assign to a key" default has no physical key chosen yet) — fall
        // back to "Type a sequence" with a synthetic, collision-free pair.
        const contentToken =
          "zzq" +
          [...currentChar]
            .map((cp) => (cp.codePointAt(0) ?? 0).toString(16))
            .join("");

        await page.getByRole("button", { name: "Type a sequence" }).click({ timeout: 10_000 });
        await page.getByTestId("sequences-content").fill(contentToken);
        await page.getByTestId("sequences-indicator").fill("j");
        await page.getByTestId("sequences-apply").click({ timeout: 10_000 });
      }

      // Discriminator (#2249): an Apply (or the sequence fallback) must
      // account for the character, which is observable as the forward
      // button enabling. Bound the wait and NAME the stuck state instead
      // of letting the forward click below consume the whole test budget
      // against a disabled button — a 240s click timeout reports nothing
      // about whether the write landed or the gate disagreed.
      const forwardEnabled = await expect(forwardButton)
        .toBeEnabled({ timeout: 30_000 })
        .then(() => true)
        .catch(() => false);
      if (!forwardEnabled) {
        const hint = await page
          .getByText(/still needs an assignment/)
          .first()
          .textContent()
          .catch(() => null);
        throw new Error(
          `driveMechanismsGallery: character "${currentChar}" still unaccounted 30s after Apply ` +
            `(forward button never enabled). Gallery hint: ${hint ?? "<none rendered>"}`,
        );
      }
    }

    await forwardButton.click({ timeout: 15_000 });
  }
  throw new Error(
    "driveMechanismsGallery: did not complete within the expected character count",
  );
}

/**
 * Fill the "Assign to a key" card for the gallery's current character: open
 * the card (it is the default method, but a decomposable character opens on
 * the deadkey card instead), pick the physical key, then add one layer slot
 * per modifier and choose it. Leaves the Apply click to the caller.
 */
async function assignToKey(page: Page, placement: MechanismPlacement): Promise<void> {
  const card = page.getByRole("button", { name: /^Assign to a key/ });
  if ((await card.getAttribute("aria-pressed")) !== "true") await card.click();
  await selectMenuOption(
    page,
    page.getByRole("button", { name: "Physical key for Assign to a key" }),
    placement.key,
  );
  const layers = placement.layers ?? [];
  for (let i = 0; i < layers.length; i++) {
    await page.getByRole("button", { name: "Add another layer" }).click();
    await selectMenuOption(
      page,
      page.getByRole("button", { name: `Layer ${i + 1} for layer-switch combo` }),
      layers[i]!,
    );
  }
}

/**
 * Touch step — first resolve the touch-layout starting point (seed source),
 * then configure a touch mechanism for every character in the inventory.
 *
 * Ahead of the per-character TouchGallery walk, TouchSeedSourcePanel.tsx
 * asks the author to pick a touch-layout starting point ("Import & adapt"
 * vs "Reseed from hardware layout" — data-testid="seed-source-import-adapt" /
 * "seed-source-reseed") and click data-testid="seed-source-confirm". This
 * helper accepts whichever option the panel defaults to (import-adapt when
 * the base ships a usable touch layout, else reseed-from-desktop — see
 * TouchSeedSourcePanel's `selected` default) rather than forcing a specific
 * choice; callers that need the explicit reseed path use their own wrapper.
 *
 * TouchGallery walks the WHOLE inventory (not just the one newly added in
 * Phase B; MechanismGallery's new-characters-only diff does not apply here).
 * "Skip this character" is pure navigation and records nothing — it does
 * NOT bypass the FR-008 completion gate (handleContinue in TouchGallery.tsx
 * refuses to complete while any inventory character has no reachable touch
 * mechanism), so skipping the final character alone hangs on an inline
 * "Cannot finish yet" gate forever. Instead this helper actually configures
 * the default "Long-press on a key" method (host key select, aria-label
 * "Host key for long-press") + Apply for every character, then advances via
 * "touch-continue" (which doubles as "Next character"/"Continue").
 *
 * It also has a one-time intro splash ("Start the touch gallery"), dismissed
 * first.
 *
 * Now load-bearing for a widened worklist (spec 057 Class-B diagnosis — see
 * specs/057-bulletproof-navigation/reviews/classB-diagnosis.md): a desktop
 * MechanismAssignment on ANY character (not just the one letter a spec
 * fixture names) makes that character a `desktopSuggestionTargets` entry and
 * therefore a touch-gallery walk stop (TouchGallery.tsx's `touchLettersToAdd`).
 * This driver already walks however many stops there are — unlike the
 * retired per-spec `driveTouchGalleryAcceptPlacement` helpers, which
 * hard-coded "accept the suggestion for THIS char, then click touch-continue
 * once" and hung when the gallery opened on a different character first.
 * Uses `waitVisible` (not `.isVisible({timeout})`, which Playwright ignores —
 * see that helper's doc comment) so a genuine render/recompute delay between
 * characters is never misread as "the gallery already completed".
 */
export async function driveOskEditor(page: Page): Promise<void> {
  const fallbackContinue = page.getByTestId("fallback-policy-continue");
  if (await waitVisible(fallbackContinue, 30_000)) {
    await fallbackContinue.click();
  }
  const oskContinue = page.getByTestId("osk-continue");
  if (await waitVisible(oskContinue, 30_000)) {
    await oskContinue.click();
  }
}

export async function driveTouchGallery(page: Page): Promise<void> {
  await driveOskEditor(page);

  const seedConfirm = page.getByTestId("seed-source-confirm");
  const startButton = page.getByRole("button", { name: "Start the touch gallery" });
  const continueButton = page.getByTestId("touch-continue");

  // Race the seed-source panel against the gallery's own landmarks
  // rather than polling for it alone with a short one-shot wait: a seed
  // panel that renders later than the poll (CI pace) would be missed,
  // and the loop below would then read "no touch-continue yet" as "the
  // gallery already completed" and return, stranding the walk on the
  // seed step until a downstream fill consumed the test timeout — the
  // same misread class as driveHelpPhase's font-guidance race. Whichever
  // landmark renders first says which screen the walk actually entered
  // on (a re-entered walk may skip the seed panel entirely).
  await Promise.race([
    waitVisible(seedConfirm, 30_000),
    waitVisible(startButton, 30_000),
    waitVisible(continueButton, 30_000),
  ]);
  if (await seedConfirm.isVisible().catch(() => false)) {
    await seedConfirm.click();
  }

  // Same race for the one-time intro splash: it follows the seed
  // confirm, and the gallery's continue control follows the splash.
  await Promise.race([
    waitVisible(startButton, 15_000),
    waitVisible(continueButton, 15_000),
  ]);
  if (await startButton.isVisible().catch(() => false)) {
    await startButton.click();
  }

  // The gallery opens on Manage Layout (the key grid); this walk places each
  // letter through the by-character view, so switch to Place Letters first.
  const placeLettersTab = page.getByTestId("touch-mode-tab-character");
  if (
    (await placeLettersTab.isVisible().catch(() => false)) &&
    (await placeLettersTab.getAttribute("aria-selected")) !== "true"
  ) {
    await placeLettersTab.click();
  }

  // A ui/SelectMenu like the target-script field above — its options are
  // portalled to document.body, so they go through selectMenuOption.
  const baseKeySelect = page.getByRole("button", { name: "Host key for long-press" });
  const applyButton = page.getByRole("button", { name: /^Apply touch method for/ });

  for (let guard = 0; guard < 200; guard++) {
    const stillPresent = await waitVisible(continueButton, 8_000);
    if (!stillPresent) return;

    // canGoNext (gates continueButton) requires the character to already be
    // configured; a fresh character always starts disabled (method/baseKey
    // reset on every currentChar change), so a disabled continueButton means
    // this character still needs the default long-press method + Apply.
    if (await continueButton.isDisabled()) {
      // A character with a touch SUGGESTION (a Phase C desktop assignment's
      // long-press/replace proposal, the decomposable-accent fallback, or
      // the corpus long-press tie-breaker) renders the suggestion card
      // INSTEAD of the method chooser — the "Host key for long-press"
      // select does not exist until the suggestion is resolved, so
      // reaching for it directly waits out selectMenuOption's timeout on
      // a control that was never going to render (the golden walk's
      // 2026-10-19 stall: first stop U+2010, corpus suggestion "long-press
      // z", chooser hidden). This walk's fixed answer is the default
      // long-press on K_A for every character, so it declines the proposal
      // ("Choose a different touch method" — propose-then-confirm's deny
      // path, which reveals the chooser) and proceeds exactly as before.
      // Ported from main's a52612c7 (fix(galleries): credit
      // composed-treatment marks in the coverage gate), which dev never
      // received — without it dev's golden walk stalls at this exact
      // step on both the PR code and the base-code capture.
      const denySuggestion = page.getByRole("button", {
        name: "Choose a different touch method",
      });
      if (await waitVisible(denySuggestion, 2_000)) {
        await denySuggestion.click();
      }
      await selectMenuOption(page, baseKeySelect, "K_A");
      await applyButton.click();
    }
    await continueButton.click();
  }
  throw new Error("driveTouchGallery: did not complete within the expected character count");
}

/**
 * Phase F prefix — walk the core Phase F questions up to the
 * more-detail gate, and stop there. Shared by driveHelpPhase (which
 * continues through the tail to the done panel) and walks that stop at
 * the Documentation step (docs-code-height).
 *
 *   1. Fills the welcome paragraph
 *   2. Advances past pf_font_guidance (Phase F revision, #2182) — a core-flow
 *      question spliced between the welcome paragraph and the first usage
 *      tip; optional, left blank ("common system fonts are sufficient")
 *   3. Fills the first usage tip
 *   4. Leaves the HISTORY proposal (pf_history_entry, spec 080 US5) undecided
 *      and advances past it — optional, so Next is enabled with no answer
 *   5. Answers pf_more_detail_gate "No" (the minimum-friction Phase F
 *      revision's required Yes/No gate, which unconditionally follows
 *      pf_history_entry) — the minimal path every existing walk wants,
 *      rather than opening the optional documentation battery
 *
 * @param page Page instance
 * @param welcomeText Welcome paragraph text (e.g. "Welcome to the keyboard.")
 * @param usageTipText First usage tip (e.g. "Type a consonant, then a vowel.")
 */
export async function drivePhaseFToGate(
  page: Page,
  welcomeText: string = "Welcome to the keyboard.",
  usageTipText: string = "Press a key to start.",
): Promise<void> {
  // The optional custom CSS step sits between touch and help. A walk that
  // arrives straight from the touch gallery lands on it first; continue past
  // it (empty CSS) so the welcome paragraph below is the next thing shown.
  const welcome = page.locator("#pf_welcome_paragraph");
  const cssContinue = page.getByTestId("css-continue");
  await Promise.race([
    welcome.waitFor({ state: "visible", timeout: 30_000 }),
    cssContinue.waitFor({ state: "visible", timeout: 30_000 }),
  ]).catch(() => {
    // Neither landmark showed: the fill below names the stall.
  });
  if (await cssContinue.isVisible().catch(() => false)) {
    await driveCssEditorStep(page);
  }
  await welcome.fill(welcomeText);
  await surveyAdvance(page).click();

  // pf_font_guidance (#2182) sits in the core flow between the welcome
  // paragraph and pf_usage_tip_1 — a walk that waits for the usage-tip
  // field here stalls until the test timeout (the golden-walk capture's
  // 1200s death on run 39159050050; the same stall, error-context parked
  // on the font-guidance question, killed both the capture and the
  // verify on run 39170610836 and the verify on nightly soak
  // 39264860097, on trees whose helpers had no font handling at all).
  // Optional and blank is a complete answer, so advance straight past
  // it when it shows.
  //
  // Race-proof by construction — the same hardening as
  // driveConvenienceStep / driveMarksSeries above: the first version of
  // this handling (3890d031, which passed once on PR #2279's run
  // 39163934900) polled for the font question ALONE with a 5s one-shot
  // wait. A render slower than 5s at CI pace reads as "question absent"
  // and the fill below then waits out the whole 1200s test timeout on a
  // question that was merely late — the exact misread class this file
  // keeps burning on. Race the font question against the usage-tip
  // field (the landmark that follows it): whichever renders first says
  // whether the font question is on this walk's path at all (these
  // helpers are also copied onto base code for the golden-walk baseline
  // capture, whose question set may predate #2182). And bound the
  // usage-tip wait itself, naming the stall instead of letting `.fill`
  // consume the test budget (the driveMechanismsGallery discriminator
  // pattern).
  const fontGuidance = page.locator("#pf_font_guidance");
  const usageTip = page.locator("#pf_usage_tip_1");
  await Promise.race([
    fontGuidance.waitFor({ state: "visible", timeout: 30_000 }),
    usageTip.waitFor({ state: "visible", timeout: 30_000 }),
  ]).catch(() => {
    // Neither landmark showed within the combined window — fall through
    // to the bounded check below, which names the stuck state.
  });
  if (await fontGuidance.isVisible().catch(() => false)) {
    await surveyAdvance(page).click();
  }
  const usageTipShown = await usageTip
    .waitFor({ state: "visible", timeout: 30_000 })
    .then(() => true)
    .catch(() => false);
  if (!usageTipShown) {
    throw new Error(
      "drivePhaseFToGate: #pf_usage_tip_1 never appeared within 30s after the " +
        `welcome paragraph (url: ${page.url()}) — the walk is parked on an ` +
        "unhandled Phase F question; the retained error-context snapshot " +
        "shows which one.",
    );
  }

  await usageTip.fill(usageTipText);
  await surveyAdvance(page).click();

  // pf_history_entry (spec 080 US5) — optional; leave undecided (stays
  // "proposed") and advance straight through to the gate.
  await surveyAdvance(page).click();

  // pf_more_detail_gate — required, and pf_history_entry's `next` points
  // here unconditionally when left undecided, so it is reliably the very
  // next question. "No" routes straight to pf_credits, skipping the opt-in
  // battery (scope/variety, provenance, canonical order, glossary, examples,
  // troubleshooting, related keyboards, limitations, further reading,
  // project URL).
  const moreDetailNo = page.getByRole("radio", { name: "No" });
  await moreDetailNo.waitFor({ state: "visible", timeout: 15_000 });
  await moreDetailNo.check();
  await surveyAdvance(page).click();
}

/**
 * Help (Phase F) step — fill required fields and advance to the done panel.
 *
 * Runs drivePhaseFToGate (steps 1-5 above), then:
 *   6. Advances through remaining optional questions in a bounded loop
 *   7. Detects arrival at the done panel (phase boundary)
 * (advanceThroughTailToDone).
 *
 * @param page Page instance
 * @param welcomeText Welcome paragraph text (e.g. "Welcome to the keyboard.")
 * @param usageTipText First usage tip (e.g. "Type a consonant, then a vowel.")
 */
export async function driveHelpPhase(
  page: Page,
  welcomeText: string = "Welcome to the keyboard.",
  usageTipText: string = "Press a key to start.",
): Promise<void> {
  await drivePhaseFToGate(page, welcomeText, usageTipText);
  await advanceThroughTailToDone(page);
}

/** Advance through optional Phase F tail questions, then the html/icon/trial/publish tail, until the done panel. */
export async function advanceThroughTailToDone(page: Page): Promise<void> {
  for (let guard = 0; guard < 20; guard++) {
    if (
      await page
        .getByRole("heading", { name: "Survey complete" })
        .isVisible()
        .catch(() => false)
    ) {
      return;
    }
    const next = surveyAdvance(page);
    if (await next.isVisible().catch(() => false)) {
      await expect(next).not.toBeDisabled({ timeout: 15_000 });
      await next.click();
      continue;
    }
    const editorContinue = page
      .getByTestId("html-continue")
      .or(page.getByTestId("css-continue"))
      .or(page.getByTestId("icon-continue"))
      .or(page.getByTestId("trial-continue"))
      .or(page.getByTestId("publish-finish"))
      .or(page.getByRole("button", { name: "Continue" }));
    if (await editorContinue.isVisible().catch(() => false)) {
      await editorContinue.click();
      continue;
    }
    throw new Error(
      `advanceThroughTailToDone: stuck before the done panel (url: ${page.url()}) — ` +
        "no survey-advance or editor Continue visible",
    );
  }
  throw new Error("advanceThroughTailToDone: did not reach the done panel within the step budget");
}

/** Optional custom CSS step (after touch): continue with empty CSS (no .css file). */
export async function driveCssEditorStep(page: Page): Promise<void> {
  // The CssEditor renders an optional "No custom CSS (skip)" button and an
  // unconditional Continue (testid css-continue). Click skip if present, then
  // continue. Race the testid against the accessible name — the testid is
  // preferred, but the name works if the testid is missing.
  const skip = page.getByRole("button", { name: "No custom CSS (skip)" });
  if (await skip.isVisible().catch(() => false)) {
    await skip.click();
  }
  const continueBtn = page.getByTestId("css-continue");
  const continueByName = page.getByRole("button", { name: "Continue" });
  // Wait for either locator to be visible.
  await Promise.race([
    continueBtn.waitFor({ state: "visible", timeout: 60_000 }),
    continueByName.waitFor({ state: "visible", timeout: 60_000 }),
  ]);
  if (await continueBtn.isVisible().catch(() => false)) {
    await continueBtn.click({ timeout: 30_000 });
  } else {
    await continueByName.click({ timeout: 30_000 });
  }
}

/**
 * The top-level tab route tokens, as they appear in the hash and therefore in
 * the nav link's `href`. These are ROUTE tokens, not labels — `preview` is the
 * route behind the tab the author sees as "Compare" (spec 057 FR-020 renames
 * the label only; contract §1 keeps the token so bookmarks and every existing
 * hash assertion survive).
 */
export type TabRoute = "survey" | "preview" | "output" | "trail" | "flowmap" | "criteria";

/**
 * Switch top-level tabs the way an author does — by clicking the nav link.
 *
 * The ONE tab-switch step driver (spec 057 FR-082): no spec assigns
 * `window.location.hash` inline, so a change to how tabs are reached lands
 * here once rather than in every walk.
 *
 * Selects by `nav a[href="#${route}"]`, deliberately NOT by visible label
 * text. The `preview` route's label flips from "Preview" to "Compare" inside
 * this feature, and a text-based selector would break this shared helper
 * across the red/green boundary — the href is the stable handle.
 *
 * Waits for the hash to actually settle before returning, so a caller can
 * assert on the destination without racing the hashchange listener.
 */
export async function switchTab(page: Page, route: TabRoute): Promise<void> {
  await page.click(`nav a[href="#${route}"]`);
  await page.waitForFunction(
    (expected) => window.location.hash.slice(1).split("/")[0] === expected,
    route,
    { timeout: 15_000 },
  );
}

/**
 * Go to the Publish step, where the release lives (spec 113).
 *
 * The `#output` tab is a redirect into the tail now: a finished walk lands
 * on Publish directly; mid-walk it lands on Trial, so Continue once. The
 * coverage gate must already be open, or Trial's Continue is disabled and
 * this waits out the timeout naming the stall.
 */
export async function navigateToPublish(page: Page): Promise<void> {
  await page.click('a[href="#output"]');
  const tail = page.locator('[data-testid="publish-step-root"], [data-testid="trial-step-root"]');
  await tail.first().waitFor({ state: "visible", timeout: 10_000 });
  const trialContinue = page.getByTestId("trial-continue");
  if (await trialContinue.isVisible().catch(() => false)) {
    await expect(trialContinue).toBeEnabled({ timeout: 15_000 });
    await trialContinue.click();
    await page.waitForSelector('[data-testid="publish-step-root"]', { timeout: 10_000 });
  }
}

/**
 * Go to the Trial step, where test builds live (spec 113).
 *
 * The `#output` tab is a redirect into the tail now: mid-walk it lands on
 * Trial. The coverage gate must already be open (the galleries walked), or
 * Trial mounts with Continue disabled — the builds themselves still work.
 * Callers that need a FINISHED walk must use navigateToPublish instead: once
 * the walk is done, `#output` redirects to Publish and Trial is behind.
 */
export async function navigateToTrial(page: Page): Promise<void> {
  await page.click('a[href="#output"]');
  await page.waitForSelector('[data-testid="trial-step-root"]', { timeout: 30_000 });
}

/** From the done panel, open the Publish step (spec 113: the walk ends at done; the release lives on Publish). */
export async function goToPublishFromDone(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Review the Publish step" }).click();
  await page.waitForSelector('[data-testid="publish-step-root"]', { timeout: 30_000 });
}

/**
 * Wait for the download button to be enabled and trigger the download.
 *
 * The download button is enabled when the keyboard compile succeeds
 * (stage.kind === "ready"). This is the compile-clean signal for the base
 * keyboard or the scaffolded working copy, depending on the flow path.
 *
 * @param page Page instance
 * @returns Download promise; await .path() to get the file path
 */
export async function triggerDownload(page: Page) {
  const downloadBtn = page.getByTestId("emit-download");
  await expect(downloadBtn).not.toBeDisabled({ timeout: 60_000 });

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    downloadBtn.click(),
  ]);

  return download;
}
