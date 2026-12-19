import "dotenv/config";

const required = ["MONGODB_URI", "CLIENT_URL", "AUTH_URL"] as const;
for (const key of required) {
    if (!process.env[key]) throw new Error(`Missing env variable: ${key}`);
}

export const env = {
    port: Number(process.env.PORT) || 5000,
    mongoUri: process.env.MONGODB_URI!,
    clientUrl: process.env.CLIENT_URL!,
    authUrl: process.env.AUTH_URL!,
    stripeKey: process.env.STRIPE_SECRET_KEY || "",
    stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
    geminiKey: process.env.GEMINI_API_KEY || "",
};