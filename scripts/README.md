# End-to-end scripts

Checks of the Wildberries node against a real n8n instance and the real WB API. They are not part of the npm package.

Install the package into the n8n instance first, then set:

| Variable | Meaning |
| --- | --- |
| `N8N_URL` | Address of the n8n instance |
| `N8N_E2E_EMAIL`, `N8N_E2E_PASSWORD` | Owner account of that instance |
| `MODE` | `read` (default) or `sandbox` |
| `WB_TOKEN_FILE` | `MODE=read`: file with a live personal token (categories: Content, Prices and Discounts, Marketplace, Questions and Feedbacks, Buyers Chat, Finance) |
| `WB_SANDBOX_TOKEN_FILE` | `MODE=sandbox`: file with a test token |
| `ONLY` | Optional: regular expression, runs only the matching checks |
| `PAUSE_MS` | Optional: pause between checks, 1500 ms by default |

- `MODE=read node scripts/e2e-ops.mjs` runs every read operation against the live seller account: feedbacks, questions, chats and events, products, prices, warehouses, stocks, orders, balance. It writes nothing.
- `MODE=sandbox node scripts/e2e-ops.mjs` works in the WB sandbox. If the sandbox account has no product card or warehouse, the script creates them with direct API calls. It then checks Product Get Many and Get, Price Update and Get Upload Status, Stock Update, Get and Delete, the feedback and question methods (answers too, if the sandbox has feedbacks or questions), and that Chat and Finance are refused in the sandbox.

Answers to feedbacks and questions in the live account are never sent by the script; check them by hand.

The scripts read the tokens from files and do not print them.
