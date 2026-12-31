@AGENTS.md

## WCAG 2.2 Level A & AA Accessibility Standards (Established 2026-12-31)

When modifying UI, forms, modals, or styles in this repository, preserve the following rules:

- **Encoding:** Always write files as UTF-8 without BOM. Watch for mojibake in punctuation and symbols (`•`, `–`, `§`).
- **Focus Visible & Not Obscured (`2.4.7`, `2.4.11`):** Keep `html { scroll-padding-bottom: 100px; }` and `*:focus-visible { outline: 3px solid #d97706; outline-offset: 2px; }` in `input.css` so the fixed Cohort Concierge widget never covers focused controls.
- **Modals (`2.1.2`, `2.4.3`, `4.1.2`):** All modals must have `role="dialog"`, `aria-modal="true"`, and `aria-labelledby`, and icon-only close buttons (`×`) must have descriptive `aria-label`s. Add any new modal IDs to `MODAL_IDS` inside `initWcagModalFocus()` in `app.js` so focus trapping and focus restoration continue to work automatically.
- **Accessible Authentication (`3.3.8`):** Do not use `autocomplete="off"` on login/PIN fields or block paste. Keep `autocomplete="current-password"` on `#signInPin` and `autocomplete="one-time-code"` on `#signInOtpInput` and `#signUpOtpCode`.
- **Keyboard File Inputs (`2.1.1`):** Use `class="sr-only"` (never `hidden` / `display: none`) on `<input type="file">` so keyboard users can Tab to the control.
- **Live Regions & Counters (`3.3.2`, `4.1.3`):** Link dynamic counters/helpers to inputs via `aria-describedby` and keep `aria-live="polite"` on `#statNextClass`, `#commentCharCounter`, and `#signUpAliasCounter`.
- **Accordions (`4.1.2`):** Pair every `aria-expanded` toggle button with `aria-controls="<target-panel-id>"`.
- **Build & Verify:** Run `.\build-and-audit.ps1 -DryRun` before pushing, then deploy with `.\build-and-audit.ps1 -CommitMessage "..."`. Hard-refresh (`Ctrl+Shift+R`) after deploy because GitHub Pages uses `Cache-Control: max-age=600`.