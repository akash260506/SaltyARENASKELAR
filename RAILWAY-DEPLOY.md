# SKeLaR Arena — Railway backend

This is the long-running Node.js backend for the Netlify frontend. It uses a persistent volume for `data/db.json` and maintains a Twitch IRC connection for the SaltyBet feed.

## Railway setup

1. Push this folder (`saltarena`) to a private GitHub repository. Do not commit `.env` or `data/`.
2. In Railway, create a project and deploy from that GitHub repository.
3. Add a Railway Volume and mount it at `/data`.
4. Add service variables:
   - `ADMIN_USER` = your chosen admin username
   - `ADMIN_PASS` = a new, unique, strong password
   - `DATA_DIR` = `/data`
   - `NO_CHAT` = `0` (or leave unset; chat is enabled by default)
5. Start command: `npm start` (also specified in railway.json).
6. Generate a public domain for the service. Use its HTTPS origin as Netlify's `ARENA_BACKEND_URL` (no trailing slash).

The app listens on Railway's `PORT` automatically. Keep this service to one replica: its JSON database is single-instance storage. Back up `/data/db.json` regularly.
