# Video Takeaways & Implementation Checklist

## 1. Compliance & Legal Protections for AI-Generated Apps
**Source:** Facebook Reel (`1612390603153747`)

### Data Privacy & Analytics
* **Self-host web fonts:** Download and serve font files locally instead of linking to external font servers (such as Google Fonts) to prevent leaking user IP addresses under European privacy rulings.
* **Disable default keystroke logging:** Turn off automatic input and keystroke recording in session replay or analytics tools to avoid wiretapping/privacy fines (up to $5,000 per session under California privacy laws).

### Forms, Waitlists & Email Communications
* **Add age verification to sign-up flows:** Implement an age gate or birth-date check on user registration forms to prevent COPPA compliance violations (up to $53,000 per violation).
* **Include required email footer details:** Ensure every launch, waitlist, or marketing email contains a valid physical postal address and a functional one-click unsubscribe link (up to $53,000 per non-compliant email).

### Checkout & User Uploads
* **Disclose auto-renewal terms at checkout:** Place clear, explicit recurring billing and cancellation terms directly adjacent to the Stripe or payment submit button.
* **Add upload disclaimers:** Display content ownership and terms-of-use disclaimers wherever users can upload files or media.

---

## 2. Managing Tech Debt & Preventing Production Bugs in AI-Written Code
**Source:** Facebook Reel (`1274175121464493`)

### Step 1: Automate Pull Request Reviews
* Connect an AI code reviewer (such as CodeRabbit, Sorcery, or a custom Claude GitHub Action) to inspect every pull request and leave inline comments before code is merged.

### Step 2: Configure Prompts for Architecture & Risk, Not Syntax
* Instruct the AI reviewer to ignore formatting or style rules already handled by linters.
* Focus review prompts on catching high-impact production risks:
  * Flawed business logic and unhandled edge cases
  * SQL injection vectors and security vulnerabilities
  * Performance bottlenecks such as N+1 database queries
  * High-risk changes touching authentication, payments, or data deletion

### Step 3: Gate Merges & Stage Rollouts
* Require a passing GitHub status check on every pull request where critical security or logic issues block the merge while minor warnings remain informational.
* Pair pre-merge AI reviews with post-deployment canary rollouts to catch issues before full traffic exposure.
