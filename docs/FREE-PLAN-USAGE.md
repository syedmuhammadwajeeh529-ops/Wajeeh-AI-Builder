# Free plan usage policy

This document is the current source of truth for the launch Free plan. Paid plans are intentionally deferred until real users provide feedback and the product's actual usage costs are understood.

## Enforced Free allowances

| Allowance | Free limit | Enforcement |
| --- | ---: | --- |
| AI message credits | 125 per calendar month (UTC) | Enforced server-side |
| AI message daily cap | 25 per UTC day | Enforced server-side |
| Project-generation usage | One shared usage session for planning and all file batches | Enforced; retries and batches do not each consume another message credit |
| Integration credits | 500 per calendar month | Granted in the database; fractional action billing is available server-side |
| Saved projects | 25 total | Enforced server-side during project creation; deleting a project frees a slot |
| GitHub pushes | 10 successful pushes per rolling 7 days | Enforced server-side; pending pushes reserve a slot and failed pushes do not count |

A generation session that starts with available daily and monthly balance can finish its planned work. Actual provider-reported token usage is priced and recorded; a task may therefore overdraw its balance, and the next task is blocked when the balance is exhausted. Failed AI HTTP actions are refunded. Provider connection tests are not metered.

## Integration credit pricing

Integration actions have individual prices rather than a flat one-credit charge. Prices support two decimal places and can be overridden with the server environment variable `INTEGRATION_CREDIT_PRICES_JSON`. Only successful actions should call the server-side charge function, and every action must supply a unique idempotency key.

| Read-only integration action | Default cost |
| --- | ---: |
| Connection/status check | 0.1 |
| List projects | 0.2 |
| Get project details | 0.3 |
| List project files | 0.2 |
| Read one project file | 0.1 |
| Read multiple project files | 0.5 |
| Analyze a project | 1.5 |
| Deep architecture review | 2 |

These are initial defaults and can be tuned independently. The pricing catalog and transactional billing foundation are implemented; the Wajeeh AI Bridge tools themselves are not yet connected, so no integration action is currently consuming these credits.

## Not yet defined or enforced

The following must not be advertised as active Free limits until their rules and server-side enforcement are implemented:

- Project idea-generation count and reset period. The proposed count of nine has no confirmed daily, weekly, or monthly reset window yet.
- Any other project, export, storage, or automation quota not listed in the enforced table.

## GitHub connection and pushes

Users connect a GitHub fine-grained personal access token with access limited to the target repository and Contents: Read and write permission. The server verifies the token, encrypts it with the existing provider-credential AES-256-GCM storage, and never returns it to the client. A push creates a commit on the selected existing branch from the project's current safe source files. The rolling seven-day allowance is reserved transactionally to prevent concurrent requests from exceeding the limit. Only successful remote pushes count; failed attempts release their reservation.

## Paid plans

Plus and Pro checkout and entitlement activation are deferred. Do not add paid allowances or activate paid entitlements until user feedback establishes the features and limits, and those limits are implemented and tested. Existing Stripe foundation code does not mean paid plans are available to users.

Fractional integration-credit storage is enabled by `migrations/0020_fractional_integration_credits.sql`.

## Verification

The source values are seeded by `migrations/0005_credit_system.sql`; GitHub push usage is stored by `migrations/0019_github_push_attempts.sql`. The database-backed test `server/tests/credits.integration.test.js` verifies the Free plan name, monthly message allowance, daily cap, and integration grant when a new account receives its Free subscription.
