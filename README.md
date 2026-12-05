# SKeLaR Arena

Play-coin betting on the SaltyBet Twitch stream, plus arcade games. Coins have no real-world value.

## Run on your PC
1. Install Node.js 18 or newer from https://nodejs.org
2. Unzip, open a terminal in this folder, run: `node server.js`
3. Open http://localhost:3000 and log in with the admin account set in `.env`.

No `npm install` needed.

## Put it online
Twitch only plays inside HTTPS sites (localhost is the exception).

* Quick share from your PC: install cloudflared, then run `cloudflared tunnel --url http://localhost:3000`.
  It prints a temporary https address. Your PC must stay on.
* Always on: use a VPS or a Node host with a **persistent disk**. Start command `node server.js`.
  Set `ADMIN_USER` and `ADMIN_PASS` as environment variables and `DATA_DIR` to the disk's folder.
* Avoid free hosts that sleep or wipe files (Render's free tier does both): accounts and coins would be lost.

## Rules built in
* New accounts get 100 coins and one lucky spin (final stack 100 to 400).
* Under 10 coins: free refill to 100, once an hour.
* Bets open, lock and settle from SaltyBet's chat bot (WAIFU4u). Payouts use SaltyBet's pot ratio.
* Missed results and server restarts refund open bets.
* Admin tab: manual matches, announcements, edit coins, reset passwords, ban, delete, add admins.

## Keep safe
* `.env` holds your admin password. Never upload it publicly.
* `.env` only creates the admin the first time. To change the password later, use Admin > Reset password.
* All data is in `data/db.json`. Back it up.
