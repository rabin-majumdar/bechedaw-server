# Bechedaw.com: API Server

Express.js + MongoDB REST API for Bechedaw.com, a community marketplace for pre-owned goods.

- **Live site:** https://bechedaw-client-ten.vercel.app
- **Live API:** https://bechedaw-server-ten.vercel.app
- **Client repository:** https://github.com/rabin-majumdar/bechedaw-client

## Test Credentials
Same demo accounts as the client README (Admin, Seller, User).

## Features
- Modular structure (`modules/<name>`: routes, controller, schema, service)
- JWT verification (`jose`) against BetterAuth's JWKS, plus role middleware and a pending-seller guard
- Zod validation on every write endpoint
- Listings search, filter, sort and pagination using MongoDB queries
- Stripe Checkout with server-side verification, webhook backup and refunds
- Aggregation pipelines for user, seller and admin analytics
- Gemini shopping assistant with function calling over real listing data
- Reviews, notifications, wishlist, seller applications and admin management APIs

## Environment Variables
`MONGODB_URI`, `CLIENT_URL`, `AUTH_URL`, `SERVER_URL`, `STRIPE_SECRET_KEY`,
`STRIPE_WEBHOOK_SECRET`, `STRIPE_CURRENCY`, `BDT_PER_USD`, `GEMINI_API_KEY`, `GEMINI_MODEL`
(see `.env.example`).

## Run Locally
    npm install
    cp .env.example .env
    npm run dev

## npm Packages
`express`, `mongodb`, `cors`, `helmet`, `morgan`, `dotenv`, `jose`, `zod`, `stripe`,
`@google/genai`, `typescript`, `tsx`.