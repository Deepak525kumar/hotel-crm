# 2026-12-13 — Web app /api proxy restored

Follows the open finding in [`2026-12-13-rollback-drill.md`](2026-12-13-rollback-drill.md).

- **Cause (most likely):** Vercel's `/api/*` rewrite (`frontend/next.config.ts`)
  pointed `BACKEND_INTERNAL_URL` at EC2 port 3001, which was closed to the
  internet on 2026-12-11. Web API calls hung 30 s and failed from then on;
  mobile apps were unaffected (they call `https://api.deepcleaninghub.de`).
- **Fix (owner, in Vercel):** Production `BACKEND_INTERNAL_URL` set to
  `https://api.deepcleaninghub.de`, redeployed. Port 3001 stays closed.
  The value is baked in at build time, so a change needs a redeploy.
- **Undo:** promote the previous Vercel deployment, or set the old value
  back and redeploy (the old value is with the owner).

| Check (via `https://deepcleaninghub.de`) | Result |
|---|---|
| `/api/v1/health/ready` | 200, 4 times over ~1 min, 0.3–1.3 s |
| `/api/v1/chatbot/commands` | 401 (flag on) |
| `POST /api/v1/auth/login`, fictional user | 401 (reaches the backend) |

Knowingly untested here: a real signed-in web session (no credentials used).
