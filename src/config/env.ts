import "dotenv/config";

const required = ["MONGODB_URI", "CLIENT_URL", "AUTH_URL"] as const;
for (const key of required) {
    if (!process.env[key]) throw new Error(`Missing env variable: ${key}`);
}

const port = Number(process.env.PORT) || 5000;

export const env = {
    port,
    mongoUri: process.env.MONGODB_URI!,
    clientUrl: process.env.CLIENT_URL!,
    authUrl: process.env.AUTH_URL!,
    serverUrl: process.env.SERVER_URL || `http://localhost:${port}`,
    stripeKey: process.env.STRIPE_SECRET_KEY || "",
    stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
    stripeCurrency: (process.env.STRIPE_CURRENCY || "bdt").toLowerCase(),
    bdtPerUsd: Number(process.env.BDT_PER_USD) || 120,
    geminiKey: process.env.GEMINI_API_KEY || "",
    geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
};