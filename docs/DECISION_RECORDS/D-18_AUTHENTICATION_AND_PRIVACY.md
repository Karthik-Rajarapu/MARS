# D-18 — Authentication (decided) and Privacy (open)

> Status: **Authentication decided** (2026-10-13, approved by the product owner). **Privacy, data retention, export and deletion remain open** and block access by external users.

## 1. Authentication — decision

- MARS uses a **managed OpenID Connect provider**. The integration is provider-neutral: any issuer that publishes OIDC discovery and a JWKS works. The provider is configured, not coded.
- The web app signs in with the **Authorization Code flow with PKCE** and sends the access token as `Authorization: Bearer` to the API, which is served from the same origin (no cross-origin requests, so CORS stays closed; bearer tokens are not sent automatically, so CSRF does not apply).
- The API verifies every token itself: signature against the issuer's JWKS, `iss`, `aud`, expiry. A student is identified by the pair (issuer, subject). MARS stores no passwords.
- Authorization is enforced on the server: every query is scoped to the authenticated student, and a resource of another student is reported as not found (`404`).
- **Development mode** (`AUTH_MODE=dev`) issues tokens from a local key so the app can be run and tested without a provider. The server refuses to start in dev mode when `NODE_ENV=production`.

## 2. Privacy — open questions (launch blockers)

| Question | Why it matters |
|---|---|
| Data retention period for facts and logs | Learning data is personal data (TECHNICAL_ARCHITECTURE §8). |
| Account deletion | Facts are append-only (A-08). Erasing a whole account must be allowed explicitly, including how backups age out. |
| Data export format | A student should be able to obtain their data. |
| Privacy policy and terms | Required before external users. |
| Applicable jurisdiction | Determines the above. |
| Sharing with an AI provider (Q-41, 2026-12-08) | When the optional Gemini suggestion layer is on, the student's free-text learning description is sent to Google. Consent, disclosure and Google's retention of that text must be covered before external users; with the flag off, nothing is sent. **Interim safeguards (2026-12-09):** the server refuses to start with `SUGGEST_LLM=gemini` when `NODE_ENV=production`; the flag is off by default. Only the student's text and the journey's unit list (id, title, chapter, topic) are sent, never a student or journey id; the text and the model's output are never stored or logged. Whenever Gemini produced the suggestions, the log page says so in one line: "Suggestions by Google Gemini: your text is sent to Google." This is a notice, not consent: consent and retention stay open here. |

Until these are decided, MARS may run for internal and invited demonstration only.
