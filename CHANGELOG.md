# Changelog

## 0.1.2

- The User-Agent of every request is now `wbas_hubris.pro3572`, the value Wildberries issued to Hubris for its catalog of business solutions.

## 0.1.1

- Every request, including the credential test, carries `User-Agent: Hubris (n8n-nodes-wildberries; +https://hubris.pro)`, so Wildberries can count the sellers who use the package (see "Request label" in the README).

## 0.1.0

Initial version.

- **Wildberries API** credential: a seller API token and a Sandbox switch; tested with `/ping`.
- **Wildberries** node, usable as an AI Agent tool:
  - Feedback: Get Many, Get Many Archived, Get, Count Unanswered, Answer, Edit Answer.
  - Question: Get Many, Get, Count Unanswered, Answer, Reject, Mark as Viewed.
  - Chat: Get Many, Get Events, Send Message (with files), Download File.
  - Product: Get Many, Get.
  - Price: Get Many, Update, Get Upload Status.
  - Warehouse: Get Many. Stock: Get, Update, Delete.
  - Order (FBS): Get New, Get Many, Get Statuses.
  - Finance: Get Balance.
- **Wildberries Trigger** (polling): New Feedback, New Question, New Chat Message, New FBS Order. One request per poll, no history replay on activation, repeats dropped by ID.
- Edit Answer reads the answer first: WB answers success to an edit it does not apply (an answer under moderation).
- The token is checked before a request (expiry, categories, read-only, test token and sandbox). Rate limits: short waits are repeated, long ones fail with the time to wait; other 4xx are never repeated; reads are repeated after 5xx.
